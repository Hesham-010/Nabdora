import { randomUUID } from 'node:crypto';
import { type ClinicApp, startClinicApp } from './support/clinic-app.js';
import { clinicAppointments } from './support/clinic-appointments.js';
import { clinicPatients, PATIENTS } from './support/clinic-patients.js';

const PLANS = '/dashboard/treatment-plans';
const VISITS = '/dashboard/visits';
const SERVICES = '/dashboard/services';

describe('Dental chart (e2e)', () => {
  let t: ClinicApp;
  let p: ReturnType<typeof clinicPatients>;
  let b: ReturnType<typeof clinicAppointments>;

  beforeAll(async () => {
    t = await startClinicApp();
    p = clinicPatients(t);
    b = clinicAppointments(t, p);
  });
  afterAll(() => t.close());

  interface Row {
    id: string;
    kind: string;
    teeth: number[];
    pontics: number[];
    surfaces: string[];
    isHere: boolean | null;
    stepId: string | null;
    closed: { reason: string; visit: { id: string } } | null;
  }
  const errorOf = ({
    status,
    body,
  }: {
    status: number;
    body: { code: string };
  }) => [status, body.code];
  const get = (token: string, path: string) => t.as(token, 'get', path);
  const post = (token: string, path: string, body?: object) =>
    t.as(token, 'post', path).send(body);
  const sql = (query: string, values: unknown[] = []) =>
    t.dataSource.query(query, values);

  const makeDental = (specialization: string) =>
    sql(
      `UPDATE specializations SET module_key = 'dental'
       WHERE id = (SELECT specialization_id FROM clinic_specializations WHERE id = $1)`,
      [specialization],
    );
  const addService = async (
    owner: string,
    specialization: string,
    effect?: string,
  ) => {
    const { body } = await post(owner, SERVICES, {
      nameAr: `خدمة ${randomUUID().slice(0, 8)}`,
      clinicSpecializationId: specialization,
      priceType: 'fixed',
      price: 500,
    }).expect(201);
    const id = body.data.id as string;
    if (effect) await setEffect(owner, id, effect).expect(204);
    return id;
  };
  const setEffect = (token: string, id: string, effect: unknown) =>
    t.as(token, 'put', `${SERVICES}/${id}/dental-effect`).send({ effect });
  const follow = (owner: string, patientId: string, userId: string) =>
    post(owner, `${PATIENTS}/${patientId}/doctors`, { userId }).expect(204);

  const setup = async ({ dental = true } = {}) => {
    const clinic = await t.newClinic();
    const { owner } = clinic;
    const doctor = await b.addWorkingDoctor(clinic);
    if (dental) await makeDental(doctor.specialization);
    const patient = await p.newPatient(owner);
    await follow(owner, patient.id, doctor.id);
    return { clinic, owner, doctor, patient };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;
  const colleague = async ({ clinic, doctor, owner, patient }: Setup) => {
    const other = await t.addUser(owner, clinic.id, 'طبيب');
    await b.addTimes(other.id, clinic.id, doctor.specialization);
    await follow(owner, patient.id, other.id);
    return {
      ...other,
      placeId: clinic.id,
      specialization: doctor.specialization,
    };
  };

  const open = async (
    { owner, patient }: Setup,
    doctor: Setup['doctor'],
    patientId = patient.id,
  ) => {
    const { body } = await post(owner, `${VISITS}/walk-in`, {
      clinicId: doctor.placeId,
      clinicSpecializationId: doctor.specialization,
      doctorId: doctor.id,
      patientId,
      type: 'followUp',
    }).expect(201);
    await post(doctor.token, `${VISITS}/${body.data.id}/start`).expect(200);
    return body.data.id as string;
  };
  const complete = (token: string, id: string) =>
    post(token, `${VISITS}/${id}/complete`).expect(200);
  const record = (
    token: string,
    visitId: string,
    records: object[],
    closed: object[] = [],
  ) =>
    t
      .as(token, 'put', `${VISITS}/${visitId}/dental-records`)
      .send({ records, closed });
  const chart = async (token: string, patientId: string) =>
    (await get(token, `${PATIENTS}/${patientId}/dental-chart`).expect(200)).body
      .data as { records: Row[]; conflicts: number[]; planned?: object[] };
  const kinds = async (token: string, patientId: string) =>
    (await chart(token, patientId)).records
      .map(({ kind, teeth }) => `${kind} ${teeth.join()}`)
      .toSorted();
  const history = async (token: string, patientId: string, tooth: number) =>
    (
      await get(
        token,
        `${PATIENTS}/${patientId}/dental-chart/teeth/${tooth}`,
      ).expect(200)
    ).body.data as Row[];
  /** One closed visit that recorded this. */
  const visit = async (s: Setup, records: object[], closed: object[] = []) => {
    const id = await open(s, s.doctor);
    const { status, body } = await record(s.doctor.token, id, records, closed);
    expect({ status, body: status === 200 || body }).toEqual({
      status: 200,
      body: true,
    });
    await complete(s.doctor.token, id);
    return id;
  };
  const caries = (tooth = 16, surfaces = ['mesial']) => ({
    kind: 'caries',
    teeth: [tooth],
    surfaces,
  });
  const done = (kind: string, tooth = 16, data: object = {}) => ({
    kind,
    teeth: [tooth],
    isHere: true,
    ...data,
  });

  const addSteps = (token: string, id: string, ...steps: object[]) =>
    post(token, `${PLANS}/${id}/steps`, { steps });
  const newPlan = async ({ doctor, patient }: Setup) =>
    (
      await post(doctor.token, PLANS, {
        patientId: patient.id,
        clinicSpecializationId: doctor.specialization,
        title: 'خطة الأسنان',
      }).expect(201)
    ).body.data.id as string;
  const accepted = async (s: Setup, ...steps: object[]) => {
    const { token } = s.doctor;
    const id = await newPlan(s);
    await addSteps(token, id, ...steps).expect(201);
    await post(token, `${PLANS}/${id}/present`).expect(200);
    const { version } = (await get(token, `${PLANS}/${id}`)).body.data;
    const { body } = await post(token, `${PLANS}/${id}/accept`, {
      version,
    }).expect(200);
    return (body.data.steps as { id: string }[]).map((step) => step.id);
  };
  const work = (token: string, visitId: string, ...stepIds: string[]) =>
    t
      .as(token, 'put', `${VISITS}/${visitId}/plan-work`)
      .send({ work: stepIds.map((stepId) => ({ stepId })) });

  describe('who sees and who writes', () => {
    it('never shows or changes the teeth of another clinic, on any route', async () => {
      const s = await setup();
      const other = await setup();
      await visit(s, [caries()]);
      const service = await addService(
        s.owner,
        s.doctor.specialization,
        'filling',
      );
      const visitId = await open(s, s.doctor);
      const path = `${PATIENTS}/${s.patient.id}/dental-chart`;
      for (const token of [other.owner, other.doctor.token]) {
        await get(token, path).expect(404);
        await get(token, `${path}/teeth/16`).expect(404);
        await record(token, visitId, []).expect(404);
      }
      await setEffect(other.owner, service, null).expect(404);
      const { body } = await get(
        other.owner,
        '/dashboard/dental/service-effects',
      ).expect(200);
      expect(body.data).toEqual([]);
      for (const url of [path, `${path}/teeth/16`]) {
        await get(t.admin, url).expect(403);
      }
      await record(t.admin, visitId, []).expect(403);
      expect(await kinds(s.owner, s.patient.id)).toEqual(['caries 16']);
    });

    it('lets only the doctor of the visit write, and only in dentistry', async () => {
      const s = await setup();
      const other = await colleague(s);
      const visitId = await open(s, s.doctor);
      const refused = await record(other.token, visitId, [caries()]);
      expect(errorOf(refused)).toEqual([403, 'NOT_YOUR_VISIT']);

      const skin = await setup({ dental: false });
      const skinVisit = await open(skin, skin.doctor);
      const wrong = await record(skin.doctor.token, skinVisit, [caries()]);
      expect(errorOf(wrong)).toEqual([409, 'NOT_DENTAL']);
      const service = await addService(skin.owner, skin.doctor.specialization);
      expect(errorOf(await setEffect(skin.owner, service, 'crown'))).toEqual([
        409,
        'NOT_DENTAL',
      ]);
      const plan = await newPlan(skin);
      const step = await addSteps(skin.doctor.token, plan, {
        serviceId: service,
        teeth: [16],
      });
      expect(errorOf(step)).toEqual([409, 'NOT_DENTAL']);
    });

    it('logs who opened the chart', async () => {
      const s = await setup();
      await chart(s.doctor.token, s.patient.id);
      const rows = await sql(
        `SELECT 1 FROM patient_activity WHERE patient_id = $1 AND user_id = $2 AND action = 'chartOpened'`,
        [s.patient.id, s.doctor.id],
      );
      expect(rows).toHaveLength(1);
    });
  });

  describe('recording in a visit', () => {
    it('keeps every record, and shows only what is true now', async () => {
      const s = await setup();
      const first = await visit(s, [caries(), caries(16, ['distal'])]);
      const second = await visit(s, [
        done('filling', 16, { surfaces: ['mesial'] }),
      ]);
      const { records } = await chart(s.doctor.token, s.patient.id);
      expect(records.map(({ kind, surfaces }) => [kind, surfaces])).toEqual([
        ['caries', ['distal']],
        ['filling', ['mesial']],
      ]);
      const all = await history(s.doctor.token, s.patient.id, 16);
      expect(all).toHaveLength(3);
      expect(all.find(({ closed }) => closed)).toMatchObject({
        kind: 'caries',
        surfaces: ['mesial'],
        visit: { id: first },
        closed: { reason: 'replaced', visit: { id: second } },
      });
      expect(await history(s.doctor.token, s.patient.id, 17)).toEqual([]);
      await get(
        s.doctor.token,
        `${PATIENTS}/${s.patient.id}/dental-chart/teeth/99`,
      ).expect(400);
    });

    it('takes back what the visit said before, with what it had closed', async () => {
      const s = await setup();
      await visit(s, [caries()]);
      const id = await open(s, s.doctor);
      const { token } = s.doctor;
      await record(token, id, [done('extracted')]).expect(200);
      expect(await kinds(token, s.patient.id)).toEqual(['extracted 16']);
      await record(token, id, [caries(17)]).expect(200);
      expect(await kinds(token, s.patient.id)).toEqual([
        'caries 16',
        'caries 17',
      ]);
      await record(token, id, []).expect(200);
      expect(await kinds(token, s.patient.id)).toEqual(['caries 16']);
    });

    it('accepts an extraction and an implant in one visit, in any order', async () => {
      const s = await setup();
      await visit(s, [done('crown'), done('implant'), done('extracted')]);
      expect(await kinds(s.doctor.token, s.patient.id)).toEqual([
        'crown 16',
        'implant 16',
      ]);
    });

    it('refuses what cannot be true, and says which tooth', async () => {
      const s = await setup();
      await visit(s, [done('extracted')]);
      const id = await open(s, s.doctor);
      const filled = await record(s.doctor.token, id, [done('filling')]);
      expect(errorOf(filled)).toEqual([409, 'TOOTH_ABSENT']);
      expect(filled.body.message).toContain('16');
      const bad = [
        { kind: 'caries', teeth: [19] },
        { kind: 'caries', teeth: [] },
        { kind: 'caries', teeth: [11, 12] },
        { kind: 'caries', teeth: [11], surfaces: ['top'] },
        { kind: 'crown', teeth: [11] },
        { kind: 'mobility', teeth: [11], grade: 4 },
        { kind: 'nothing', teeth: [11] },
        { kind: 'bridge', teeth: [15, 16], isHere: true },
        { kind: 'bridge', teeth: [15, 16], pontics: [15, 16], isHere: true },
        { kind: 'bridge', teeth: [15, 17], pontics: [16], isHere: true },
      ];
      for (const one of bad) {
        const { status } = await record(s.doctor.token, id, [one]);
        expect([one, status]).toEqual([one, 400]);
      }
      expect(await kinds(s.owner, s.patient.id)).toEqual(['extracted 16']);
    });

    it('draws a bridge once over all its teeth', async () => {
      const s = await setup();
      await visit(s, [
        { kind: 'extracted', teeth: [16], isHere: false },
        {
          kind: 'bridge',
          teeth: [15, 16, 17],
          pontics: [16],
          isHere: true,
        },
      ]);
      const { records, conflicts } = await chart(s.owner, s.patient.id);
      expect(records.filter(({ kind }) => kind === 'bridge')).toHaveLength(1);
      expect(conflicts).toEqual([]);
      const id = await open(s, s.doctor);
      const pulled = await record(s.doctor.token, id, [done('extracted', 15)]);
      expect(errorOf(pulled)).toEqual([409, 'TOOTH_IN_BRIDGE']);
    });

    it('closes a wrong record from a new visit, and keeps it in the history', async () => {
      const s = await setup();
      await visit(s, [caries()]);
      const [wrong] = (await chart(s.owner, s.patient.id)).records;
      const closing = { recordId: wrong.id, reason: 'mistake', note: 'سنة 26' };
      await visit(s, [caries(26)], [closing]);
      expect(await kinds(s.owner, s.patient.id)).toEqual(['caries 26']);
      const [old] = await history(s.owner, s.patient.id, 16);
      expect(old.closed).toMatchObject({ reason: 'mistake', note: 'سنة 26' });

      const id = await open(s, s.doctor);
      const again = await record(s.doctor.token, id, [], [closing]);
      expect(errorOf(again)).toEqual([409, 'CHART_CHANGED']);
    });

    it('changes nothing once the visit is closed, in the database too', async () => {
      const s = await setup();
      const id = await visit(s, [caries()]);
      const late = await record(s.doctor.token, id, []);
      expect(errorOf(late)).toEqual([409, 'VISIT_CLOSED']);
      for (const query of [
        `UPDATE dental_records SET kind = 'crown' WHERE visit_id = $1`,
        `UPDATE dental_records SET closed_visit_id = visit_id, close_reason = 'mistake' WHERE visit_id = $1`,
        'DELETE FROM dental_records WHERE visit_id = $1',
      ]) {
        await expect(sql(query, [id])).rejects.toThrow(/changed|changes/);
      }
    });
  });

  describe('treatment plans', () => {
    it('wants the tooth of a service that changes one', async () => {
      const s = await setup();
      const { token, specialization } = s.doctor;
      const filling = await addService(s.owner, specialization, 'filling');
      const cleaning = await addService(s.owner, specialization);
      const plan = await newPlan(s);
      const add = async (step: object) =>
        errorOf(await addSteps(token, plan, step));
      expect(await add({ serviceId: filling })).toEqual([
        409,
        'TOOTH_REQUIRED',
      ]);
      for (const place of [
        { teeth: [19] },
        { teeth: [16, 17] },
        { teeth: [16], surfaces: ['top'] },
      ]) {
        expect(await add({ serviceId: filling, ...place })).toEqual([
          400,
          'TOOTH_INVALID',
        ]);
      }
      const { body } = await addSteps(
        token,
        plan,
        { serviceId: cleaning },
        { serviceId: filling, teeth: [16], surfaces: ['mesial'] },
      ).expect(201);
      const step = body.data.steps[1];
      expect(step).toMatchObject({ teeth: [16], surfaces: ['mesial'] });
      const change = (data: object) =>
        t.as(token, 'patch', `${PLANS}/${plan}/steps/${step.id}`).send(data);
      expect(errorOf(await change({ teeth: [] }))).toEqual([
        400,
        'TOOTH_INVALID',
      ]);
      const changed = await change({ teeth: [26] }).expect(200);
      expect(changed.body.data.steps[1].teeth).toEqual([26]);
      const { planned } = await chart(token, s.patient.id);
      expect(planned).toMatchObject([
        { status: 'draft', teeth: [26], effect: 'filling', planId: plan },
      ]);
    });

    it('changes the chart when a step is done, and back when it is not', async () => {
      const s = await setup();
      const { token, specialization } = s.doctor;
      await visit(s, [caries(48)]);
      const pull = await addService(s.owner, specialization, 'extracted');
      const [step] = await accepted(s, { serviceId: pull, teeth: [48] });
      expect((await chart(token, s.patient.id)).planned).toMatchObject([
        { stepId: step, status: 'accepted', effect: 'extracted' },
      ]);
      const id = await open(s, s.doctor);
      await work(token, id, step).expect(200);
      const now = await chart(token, s.patient.id);
      expect(now.records).toMatchObject([
        { kind: 'extracted', teeth: [48], isHere: true, stepId: step },
      ]);
      expect(now.planned).toEqual([]);

      // What the doctor writes by hand does not touch what the plan did.
      await record(token, id, [caries(11)]).expect(200);
      expect(await kinds(token, s.patient.id)).toEqual([
        'caries 11',
        'extracted 48',
      ]);
      await work(token, id).expect(200);
      expect(await kinds(token, s.patient.id)).toEqual([
        'caries 11',
        'caries 48',
      ]);
    });

    it('changes the chart with the last session only', async () => {
      const s = await setup();
      const { token, specialization } = s.doctor;
      const canal = await addService(s.owner, specialization, 'rootCanal');
      const [step] = await accepted(s, {
        serviceId: canal,
        teeth: [36],
        quantity: 2,
      });
      for (const expected of [[], ['rootCanal 36']]) {
        const id = await open(s, s.doctor);
        await work(token, id, step).expect(200);
        expect(await kinds(token, s.patient.id)).toEqual(expected);
        await complete(token, id);
      }
    });

    it('refuses the whole step when the tooth cannot take it', async () => {
      const s = await setup();
      const { token, specialization } = s.doctor;
      const filling = await addService(s.owner, specialization, 'filling');
      const [step] = await accepted(s, { serviceId: filling, teeth: [16] });
      await visit(s, [done('extracted')]);
      const id = await open(s, s.doctor);
      expect(errorOf(await work(token, id, step))).toEqual([
        409,
        'TOOTH_ABSENT',
      ]);
      const { body } = await get(token, `${VISITS}/${id}`).expect(200);
      expect(body.data.services).toEqual([]);
    });

    it('finds the false teeth of a planned bridge by itself', async () => {
      const s = await setup();
      const { token, specialization } = s.doctor;
      const bridge = await addService(s.owner, specialization, 'bridge');
      const [step] = await accepted(s, {
        serviceId: bridge,
        teeth: [45, 46, 47],
      });
      const id = await open(s, s.doctor);
      await work(token, id, step).expect(200);
      await record(token, id, [
        { kind: 'extracted', teeth: [46], isHere: false },
      ]).expect(200);
      const { records, conflicts } = await chart(token, s.patient.id);
      expect(records.find(({ kind }) => kind === 'bridge')?.pontics).toEqual([
        46,
      ]);
      expect(conflicts).toEqual([]);
    });

    it('lists the effects, changes one and removes it', async () => {
      const s = await setup();
      const service = await addService(
        s.owner,
        s.doctor.specialization,
        'filling',
      );
      const list = async () =>
        (await get(s.doctor.token, '/dashboard/dental/service-effects')).body
          .data;
      await setEffect(s.owner, service, 'crown').expect(204);
      expect(await list()).toEqual([{ serviceId: service, effect: 'crown' }]);
      await setEffect(s.owner, service, 'caries').expect(400);
      await setEffect(s.doctor.token, service, 'crown').expect(403);
      await setEffect(s.owner, service, null).expect(204);
      expect(await list()).toEqual([]);
    });
  });

  describe('at the same time', () => {
    it('lets one of two doctors write on a tooth', async () => {
      const s = await setup();
      const other = await colleague(s);
      const mine = await open(s, s.doctor);
      const theirs = await open(s, other);
      const results = await Promise.all([
        record(s.doctor.token, mine, [done('extracted')]),
        record(other.token, theirs, [done('filling')]),
      ]);
      expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
      const refused = results.find(({ status }) => status === 409)!;
      expect(errorOf(refused)).toEqual([409, 'TOOTH_BUSY']);
      expect((await chart(s.owner, s.patient.id)).records).toHaveLength(1);
      // Another tooth is free.
      await record(other.token, theirs, [caries(26)]).expect(200);
    });

    it('keeps one list when the screen saves twenty times at once', async () => {
      const s = await setup();
      const id = await open(s, s.doctor);
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          record(s.doctor.token, id, [caries(), done('filling', 26)]),
        ),
      );
      expect(new Set(results.map(({ status }) => status))).toEqual(
        new Set([200]),
      );
      expect(await kinds(s.owner, s.patient.id)).toEqual([
        'caries 16',
        'filling 26',
      ]);
    });

    it('moves the chart through a merge, and shows what does not agree', async () => {
      const s = await setup();
      await visit(s, [done('extracted')]);
      const right = await p.newPatient(s.owner);
      await follow(s.owner, right.id, s.doctor.id);
      await visit({ ...s, patient: right }, [caries(), caries(11)]);
      await post(s.owner, `${PATIENTS}/${right.id}/merge`, {
        duplicateId: s.patient.id,
      }).expect(204);
      const { records, conflicts } = await chart(s.owner, right.id);
      expect(records).toHaveLength(3);
      expect(conflicts).toEqual([16]);
    });
  });
});
