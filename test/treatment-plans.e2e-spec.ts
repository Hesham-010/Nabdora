import { randomUUID } from 'node:crypto';
import { NotificationsService } from '../src/notifications/services/notifications.service.js';
import { addDays, momentOf, today } from '../src/time/cairo-time.js';
import { MedicationRemindersService } from '../src/treatment-plans/services/medication-reminders.service.js';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';
import { at, clinicAppointments } from './support/clinic-appointments.js';
import { clinicPatients, idsOf, PATIENTS } from './support/clinic-patients.js';

const PLANS = '/dashboard/treatment-plans';
const VISITS = '/dashboard/visits';
const INVOICES = '/dashboard/invoices';
const reason = 'سفر المريض';

describe('Treatment plans (e2e)', () => {
  let t: ClinicApp;
  let p: ReturnType<typeof clinicPatients>;
  let b: ReturnType<typeof clinicAppointments>;
  const send = vi.fn().mockResolvedValue(true);

  beforeAll(async () => {
    t = await startClinicApp();
    p = clinicPatients(t);
    b = clinicAppointments(t, p);
    vi.spyOn(t.app.get(NotificationsService), 'send').mockImplementation(send);
  });
  afterAll(() => t.close());

  type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
  type Doctor = Awaited<ReturnType<typeof b.addWorkingDoctor>>;
  interface Step {
    id: string;
    status: string;
    done: number;
    invoiced?: number;
    price: number | null;
  }
  const get = (token: string, path: string) => t.as(token, 'get', path);
  const post = (token: string, path: string, body?: object) =>
    t.as(token, 'post', path).send(body);
  const sql = (query: string, values: unknown[] = []) =>
    t.dataSource.query(query, values);
  const statuses = (all: { status: number }[]) =>
    all.map(({ status }) => status).sort();
  const twenty = <T>(run: (index: number) => PromiseLike<T>) =>
    Promise.all(Array.from({ length: 20 }, (_, index) => run(index)));

  const addService = async (
    owner: string,
    specialization: string,
    data: object = { priceType: 'fixed', price: 500 },
  ) =>
    (
      await post(owner, '/dashboard/services', {
        nameAr: `جلسة ${randomUUID().slice(0, 8)}`,
        clinicSpecializationId: specialization,
        ...data,
      }).expect(201)
    ).body.data.id as string;
  const follow = (owner: string, patientId: string, userId: string) =>
    post(owner, `${PATIENTS}/${patientId}/doctors`, { userId }).expect(204);

  const setup = async () => {
    const clinic = await t.newClinic();
    const { owner } = clinic;
    const doctor = await b.addWorkingDoctor(clinic);
    const patient = await p.newPatient(owner);
    await follow(owner, patient.id, doctor.id);
    const service = await addService(owner, doctor.specialization);
    return { clinic, owner, doctor, patient, service };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  /** Another doctor of the same specialization. */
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

  const newPlan = async ({ doctor, patient }: Setup, data: object = {}) =>
    (
      await post(doctor.token, PLANS, {
        patientId: patient.id,
        clinicSpecializationId: doctor.specialization,
        title: 'خطة العلاج',
        internalNotes: 'سر داخلي',
        ...data,
      }).expect(201)
    ).body.data.id as string;
  const read = async (token: string, id: string) =>
    (await get(token, `${PLANS}/${id}`).expect(200)).body.data;
  const addSteps = (token: string, id: string, ...steps: object[]) =>
    post(token, `${PLANS}/${id}/steps`, { steps });
  const addMedications = (
    token: string,
    id: string,
    ...medications: object[]
  ) => post(token, `${PLANS}/${id}/medications`, { medications });
  const act = (token: string, id: string, action: string, body?: object) =>
    post(token, `${PLANS}/${id}/${action}`, body);
  const accept = async (token: string, id: string, stepIds?: string[]) => {
    const { version } = await read(token, id);
    return act(token, id, 'accept', { version, stepIds });
  };

  /** A plan the patient accepted, with these steps. */
  const accepted = async (s: Setup, ...steps: object[]) => {
    const id = await newPlan(s);
    await addSteps(s.doctor.token, id, ...steps).expect(201);
    await act(s.doctor.token, id, 'present').expect(200);
    const { status, body } = await accept(s.owner, id);
    expect(status).toBe(200);
    return { id, steps: body.data.steps as Step[] };
  };

  const open = async (
    { owner, patient }: Setup,
    doctor: Doctor,
    type = 'followUp',
  ) => {
    const { body } = await post(owner, `${VISITS}/walk-in`, {
      clinicId: doctor.placeId,
      clinicSpecializationId: doctor.specialization,
      doctorId: doctor.id,
      patientId: patient.id,
      type,
    }).expect(201);
    await post(doctor.token, `${VISITS}/${body.data.id}/start`).expect(200);
    return body.data.id as string;
  };
  const work = (token: string, visitId: string, ...rows: object[]) =>
    t.as(token, 'put', `${VISITS}/${visitId}/plan-work`).send({ work: rows });
  const complete = (token: string, visitId: string) =>
    post(token, `${VISITS}/${visitId}/complete`).expect(200);
  const visit = async (s: Setup, ...rows: object[]) => {
    const id = await open(s, s.doctor);
    await work(s.doctor.token, id, ...rows).expect(200);
    await complete(s.doctor.token, id);
    return id;
  };

  const issue = (token: string, body: object) =>
    post(token, INVOICES, { requestId: randomUUID(), ...body });
  const from = ({ doctor, patient }: Setup) => ({
    patientId: patient.id,
    clinicId: doctor.placeId,
    clinicSpecializationId: doctor.specialization,
    doctorId: doctor.id,
  });
  const unbilled = async (owner: string) =>
    (await get(owner, `${INVOICES}/unbilled`).expect(200)).body.data as {
      visitId: string;
      lines: { stepId: string | null; quantity: number; price: number }[];
    }[];

  describe('who sees what', () => {
    const routes = (id: string, step: string, medication: string) =>
      [
        ['get', id],
        ['patch', id, { title: 'أخرى' }],
        ['post', `${id}/medications`, { medications: [{ name: 'دواء' }] }],
        ['post', `${id}/medications/${medication}/stop`, { reason }],
        ['delete', `${id}/medications/${medication}`],
        ['post', `${id}/steps`, { steps: [{ serviceId: randomUUID() }] }],
        ['patch', `${id}/steps/${step}`, { quantity: 2 }],
        ['delete', `${id}/steps/${step}`],
        ['post', `${id}/steps/${step}/cancel`, { reason }],
        ['post', `${id}/present`],
        ['post', `${id}/finish`],
        ['post', `${id}/accept`, { version: 1 }],
        ['post', `${id}/reject`, {}],
        ['post', `${id}/stop`, { reason }],
        ['post', `${id}/resume`],
        ['patch', `${id}/doctor`, { doctorId: randomUUID() }],
      ] as [Method, string, object?][];

    it('never shows or changes a plan of another clinic, on any route', async () => {
      const a = await setup();
      const other = await setup();
      const { id, steps } = await accepted(a, { serviceId: a.service });
      await addMedications(a.doctor.token, id, { name: 'دواء' }).expect(201);
      const before = await read(a.doctor.token, id);
      const medication = before.medications[0].id;
      for (const token of [other.owner, other.doctor.token]) {
        for (const [method, path, body] of routes(
          id,
          steps[0].id,
          medication,
        )) {
          // A doctor may not give a plan to another doctor, whoever's it is.
          if (token !== other.owner && path.endsWith('/doctor')) continue;
          expect([
            path,
            await errorOf(t.as(token, method, `${PLANS}/${path}`).send(body)),
          ]).toEqual([path, [404, 'NOT_FOUND']]);
        }
      }
      for (const path of ['', '/stalled']) {
        expect(
          (await get(other.owner, `${PLANS}${path}`).expect(200)).body.data,
        ).toEqual([]);
      }
      expect(
        (await get(other.owner, `${PLANS}?patientId=${a.patient.id}`)).status,
      ).toBe(404);
      const own = await open(other, other.doctor);
      expect(
        await errorOf(work(other.doctor.token, own, { stepId: steps[0].id })),
      ).toEqual([404, 'NOT_FOUND']);
      expect(
        await errorOf(
          issue(other.owner, {
            ...from(other),
            lines: [{ serviceId: a.service, stepId: steps[0].id }],
          }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
      expect(await read(a.doctor.token, id)).toEqual(before);
    });

    it('keeps the super admin out, and a doctor who does not follow the patient', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, { serviceId: s.service });
      const stranger = await p.addDoctor(s.clinic);
      for (const [method, path, body] of [
        ...routes(id, steps[0].id, randomUUID()),
        ['get', ''],
        ['get', 'stalled'],
        [
          'post',
          '',
          {
            patientId: s.patient.id,
            clinicSpecializationId: s.doctor.specialization,
            title: 'خطة',
          },
        ],
      ] as [Method, string, object?][]) {
        const { status } = await t
          .as(t.admin, method, `${PLANS}/${path}`)
          .send(body);
        expect([path, status]).toEqual([path, 403]);
      }
      expect((await get(stranger.token, `${PLANS}/${id}`)).status).toBe(404);
      expect((await get(stranger.token, PLANS)).body.data).toEqual([]);
    });

    it('lets only its doctor write, and the staff record what the patient decided', async () => {
      const s = await setup();
      const id = await newPlan(s);
      await addSteps(s.doctor.token, id, { serviceId: s.service }).expect(201);
      const other = await colleague(s);
      for (const token of [s.owner, other.token]) {
        for (const test of [
          t.as(token, 'patch', `${PLANS}/${id}`).send({ title: 'أخرى' }),
          addMedications(token, id, { name: 'دواء' }),
          addSteps(token, id, { serviceId: s.service }),
          act(token, id, 'present'),
        ]) {
          expect(await errorOf(test)).toEqual([403, 'NOT_YOUR_PLAN']);
        }
      }
      await act(s.doctor.token, id, 'present').expect(200);
      expect((await accept(s.owner, id)).status).toBe(200);
      // Without `patients.assignDoctors` nobody opens a file to another doctor.
      const give = (token: string, doctorId: string) =>
        t.as(token, 'patch', `${PLANS}/${id}/doctor`).send({ doctorId });
      expect((await give(s.doctor.token, other.id)).status).toBe(403);
      expect(await errorOf(give(s.owner, s.clinic.ownerId))).toEqual([
        409,
        'NOT_A_DOCTOR',
      ]);
      await give(s.owner, other.id).expect(200);
      await t
        .as(other.token, 'patch', `${PLANS}/${id}`)
        .send({ title: 'أخرى' })
        .expect(200);
      expect(await p.actionsOf(s.patient.id)).toEqual(
        expect.arrayContaining([
          'planCreated',
          'planUpdated',
          'planAccepted',
          'planDoctorChanged',
        ]),
      );
    });

    it('shows what was invoiced and paid only with `payments.view`', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, { serviceId: s.service });
      await issue(s.owner, {
        ...from(s),
        lines: [{ serviceId: s.service, stepId: steps[0].id }],
        payment: { method: 'cash', amount: 200 },
      }).expect(201);
      expect(await read(s.owner, id)).toMatchObject({
        invoices: [{ total: 500, paid: 200, due: 300 }],
        steps: [{ invoiced: 1 }],
      });
      const seen = await read(s.doctor.token, id);
      expect(seen).not.toHaveProperty('invoices');
      expect(seen.steps[0]).not.toHaveProperty('invoiced');
    });
  });

  describe('treatment at home', () => {
    it('works with medicines only: no acceptance, price or visit, and finishes by itself', async () => {
      const s = await setup();
      const id = await newPlan(s);
      await addMedications(
        s.doctor.token,
        id,
        {
          name: 'دواء 500 مجم',
          dosage: 'قرص',
          times: ['21:00', '09:00'],
          food: 'after',
          route: 'oral',
          days: 7,
        },
        { name: 'مسكن', asNeeded: true, days: 3 },
      ).expect(201);
      expect((await read(s.doctor.token, id)).status).toBe('draft');
      const { body } = await act(s.doctor.token, id, 'present').expect(200);
      expect(body.data).toMatchObject({
        status: 'active',
        medications: [
          {
            times: ['09:00', '21:00'],
            startsOn: today(),
            endsOn: addDays(today(), 6),
          },
          { times: [], asNeeded: true },
        ],
        agreed: { total: 0, done: 0, hasUnpriced: false },
      });
      expect((await get(s.owner, `${PLANS}/stalled`)).body.data).toEqual([]);
      // As if the days had passed.
      await sql('ALTER TABLE treatment_plan_medications DISABLE TRIGGER USER');
      await sql(
        `UPDATE treatment_plan_medications SET starts_on = starts_on - 7, ends_on = ends_on - 7 WHERE plan_id = $1`,
        [id],
      );
      await sql('ALTER TABLE treatment_plan_medications ENABLE TRIGGER USER');
      expect((await read(s.doctor.token, id)).status).toBe('finished');
      expect(
        idsOf(await get(s.owner, `${PLANS}?status=finished`).expect(200)),
      ).toEqual([id]);
      expect(
        idsOf(await get(s.owner, `${PLANS}?status=active`).expect(200)),
      ).toEqual([]);
    });

    it('keeps an old dose in the history, and never changes what the patient was told', async () => {
      const s = await setup();
      const { token } = s.doctor;
      const id = await newPlan(s);
      await addMedications(token, id, { name: 'خطأ' }, { name: 'ضغط' }).expect(
        201,
      );
      const [wrong, old] = (await read(token, id)).medications;
      await t
        .as(token, 'delete', `${PLANS}/${id}/medications/${wrong.id}`)
        .expect(200);
      await act(token, id, 'present').expect(200);
      expect(
        await errorOf(
          t.as(token, 'delete', `${PLANS}/${id}/medications/${old.id}`),
        ),
      ).toEqual([409, 'PLAN_PRESENTED']);
      const stop = () =>
        act(token, id, `medications/${old.id}/stop`, { reason });
      expect(statuses(await Promise.all([stop(), stop()]))).toEqual([200, 409]);
      await addMedications(token, id, { name: 'ضغط', dosage: 'قرصان' }).expect(
        201,
      );
      const { medications, status } = await read(token, id);
      expect(status).toBe('active');
      expect(medications).toMatchObject([
        { name: 'ضغط', stopReason: reason },
        { dosage: 'قرصان', stoppedAt: null },
      ]);
      for (const query of [
        `UPDATE treatment_plan_medications SET dosage = 'x' WHERE plan_id = $1`,
        'DELETE FROM treatment_plan_medications WHERE plan_id = $1',
      ]) {
        await expect(sql(query, [id])).rejects.toThrow('never changed');
      }
      // One that goes on without an end runs until the doctor finishes the plan.
      expect((await act(token, id, 'finish')).body.data.status).toBe(
        'finished',
      );
      expect((await act(token, id, 'resume')).body.data.status).toBe('active');
    });

    it('refuses an empty plan and a medicine that makes no sense', async () => {
      const s = await setup();
      const { token } = s.doctor;
      const id = await newPlan(s);
      expect(await errorOf(act(token, id, 'present'))).toEqual([
        409,
        'PLAN_EMPTY',
      ]);
      expect(
        await errorOf(
          addMedications(token, id, {
            name: 'دواء',
            asNeeded: true,
            times: ['09:00'],
          }),
        ),
      ).toEqual([400, 'AS_NEEDED_HAS_TIMES']);
      for (const data of [
        { times: ['25:00'] },
        { times: ['09:00', '09:00'] },
        { weekdays: [7] },
        { weekdays: [] },
        { days: 0 },
        { startsOn: '2027-02-30' },
        { food: 'x' },
      ]) {
        expect(
          (await addMedications(token, id, { name: 'دواء', ...data })).status,
        ).toBe(400);
      }
      await t
        .as(token, 'patch', `${PLANS}/${id}`)
        .send({ instructions: 'كمادات دافئة' })
        .expect(200);
      expect((await act(token, id, 'present')).body.data.status).toBe('active');
    });
  });

  describe('steps', () => {
    it('keeps the price the patient accepted when the clinic changes it', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, {
        serviceId: s.service,
        quantity: 12,
      });
      await t
        .as(s.owner, 'patch', `/dashboard/services/${s.service}`)
        .send({ price: 900 })
        .expect(200);
      const visitId = await visit(s, { stepId: steps[0].id });
      const { body } = await get(s.doctor.token, `${VISITS}/${visitId}`);
      expect(body.data.services).toMatchObject([
        { serviceId: s.service, quantity: 1, price: 500, stepId: steps[0].id },
      ]);
      expect(await read(s.doctor.token, id)).toMatchObject({
        status: 'active',
        progress: { total: 12, done: 1 },
        agreed: { total: 6000, done: 500 },
      });
      const invoice = await issue(s.owner, {
        visitId,
        lines: [{ serviceId: s.service, stepId: steps[0].id }],
      }).expect(201);
      expect(invoice.body.data.total).toBe(500);
      for (const query of [
        'UPDATE treatment_plan_steps SET price = 1 WHERE plan_id = $1',
        'DELETE FROM treatment_plan_steps WHERE plan_id = $1',
      ]) {
        await expect(sql(query, [id])).rejects.toThrow('never changed');
      }
    });

    it('is edited until it is accepted, and the patient may accept a part', async () => {
      const s = await setup();
      const { token } = s.doctor;
      const id = await newPlan(s);
      const edit = (stepId: string, body: object) =>
        t.as(token, 'patch', `${PLANS}/${id}/steps/${stepId}`).send(body);
      const open = await addService(s.owner, s.doctor.specialization, {
        priceType: 'after_exam',
      });
      expect(
        await errorOf(addSteps(token, id, { serviceId: s.service, price: 1 })),
      ).toEqual([409, 'PRICE_IS_FIXED']);
      await addSteps(
        token,
        id,
        { serviceId: s.service, quantity: 2 },
        { serviceId: open },
        { serviceId: s.service },
      ).expect(201);
      const [first, second, third] = (await read(token, id)).steps as Step[];
      await edit(first.id, {}).expect(200);
      await edit(first.id, { quantity: 3, phase: 1, note: 'الأول' }).expect(
        200,
      );
      await t
        .as(token, 'delete', `${PLANS}/${id}/steps/${third.id}`)
        .expect(200);
      expect(await errorOf(act(s.owner, id, 'accept', { version: 1 }))).toEqual(
        [409, 'PLAN_NOT_PRESENTED'],
      );
      await act(token, id, 'present').expect(200);
      expect((await read(token, id)).status).toBe('offered');

      const { version } = await read(token, id);
      await edit(second.id, { price: 700 }).expect(200);
      expect(await errorOf(act(s.owner, id, 'accept', { version }))).toEqual([
        409,
        'PLAN_CHANGED',
      ]);
      expect((await accept(s.owner, id, [first.id])).status).toBe(200);
      expect((await read(token, id)).steps).toMatchObject([
        { status: 'accepted', quantity: 3, price: 500 },
        { status: 'offered', price: 700 },
      ]);
      expect(await errorOf(edit(first.id, { quantity: 1 }))).toEqual([
        409,
        'STEP_ACCEPTED',
      ]);
      const visitId = await open_(s);
      expect(
        await errorOf(work(token, visitId, { stepId: second.id })),
      ).toEqual([409, 'STEP_NOT_ACCEPTED']);
      expect(await errorOf(act(s.owner, id, 'reject', {}))).toEqual([
        409,
        'PLAN_ACCEPTED',
      ]);
    });
    const open_ = (s: Setup) => open(s, s.doctor);

    it('is rejected, stopped and resumed, and nothing is done of it meanwhile', async () => {
      const s = await setup();
      const bridge = await newPlan(s);
      await addSteps(s.doctor.token, bridge, { serviceId: s.service });
      await act(s.doctor.token, bridge, 'present').expect(200);
      expect((await act(s.owner, bridge, 'reject', {})).body.data.status).toBe(
        'rejected',
      );
      const { id, steps } = await accepted(s, {
        serviceId: s.service,
        quantity: 2,
      });
      const line = { stepId: steps[0].id };
      expect((await act(s.owner, id, 'stop', {})).status).toBe(400);
      expect(
        (await act(s.owner, id, 'stop', { reason })).body.data,
      ).toMatchObject({ status: 'stopped', closeReason: reason });
      const visitId = await open_(s);
      expect(await errorOf(work(s.doctor.token, visitId, line))).toEqual([
        409,
        'PLAN_CLOSED',
      ]);
      expect(
        await errorOf(
          issue(s.owner, {
            ...from(s),
            lines: [{ serviceId: s.service, ...line }],
          }),
        ),
      ).toEqual([409, 'STEP_ALREADY_INVOICED']);
      await act(s.owner, id, 'resume').expect(200);
      await work(s.doctor.token, visitId, line).expect(200);
    });

    it('goes into the visit and out of it, beside what the doctor wrote', async () => {
      const s = await setup();
      const { token } = s.doctor;
      const other = await addService(s.owner, s.doctor.specialization);
      const { id, steps } = await accepted(
        s,
        { serviceId: s.service, quantity: 3 },
        { serviceId: s.service, quantity: 1 },
      );
      const visitId = await open_(s);
      const save = (services: object[]) =>
        t.as(token, 'patch', `${VISITS}/${visitId}`).send({ services });
      const servicesOf = async () =>
        (
          (await get(token, `${VISITS}/${visitId}`)).body.data.services as {
            serviceId: string;
            stepId: string | null;
            quantity: number;
          }[]
        ).map((one) => [one.serviceId, one.stepId, one.quantity]);
      await save([{ serviceId: other, quantity: 1 }]).expect(200);
      await work(
        token,
        visitId,
        { stepId: steps[0].id, quantity: 2 },
        { stepId: steps[1].id, quantity: 0, note: 'بدأ فيها' },
      ).expect(200);
      await save([
        { serviceId: other, quantity: 2 },
        { serviceId: s.service, quantity: 1 },
      ]).expect(200);
      expect(await servicesOf()).toEqual([
        [other, null, 2],
        [s.service, null, 1],
        [s.service, steps[0].id, 2],
      ]);
      expect(
        await errorOf(
          work(token, visitId, { stepId: steps[0].id, quantity: 4 }),
        ),
      ).toEqual([409, 'STEP_DONE']);
      expect(
        (await work(token, visitId, { stepId: steps[0].id, quantity: 0 }))
          .status,
      ).toBe(400);
      await work(token, visitId).expect(200);
      expect(await servicesOf()).toEqual([
        [other, null, 2],
        [s.service, null, 1],
      ]);
      expect((await read(token, id)).progress.done).toBe(0);
    });

    it('finishes with the visit that did the last of it, which then never changes', async () => {
      const s = await setup();
      const { token } = s.doctor;
      const { id, steps } = await accepted(s, { serviceId: s.service });
      const visitId = await open_(s);
      await work(token, visitId, { stepId: steps[0].id }).expect(200);
      expect((await read(token, id)).status).toBe('active');
      await complete(token, visitId);
      expect((await read(token, id)).status).toBe('finished');
      expect((await work(token, visitId)).status).toBe(409);
      await expect(
        sql('DELETE FROM treatment_plan_work WHERE visit_id = $1', [visitId]),
      ).rejects.toThrow('only while the doctor');
    });

    it('is done by another doctor of the specialization, not of another one', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, { serviceId: s.service });
      const stranger = await b.addWorkingDoctor(s.clinic);
      const wrong = await open(s, stranger);
      expect(
        await errorOf(work(stranger.token, wrong, { stepId: steps[0].id })),
      ).toEqual([404, 'NOT_FOUND']);
      const other = await colleague(s);
      const right = await open(s, other);
      await work(other.token, right, { stepId: steps[0].id }).expect(200);
      await complete(other.token, right);
      expect((await read(s.owner, id)).status).toBe('finished');
    });

    it('lists running plans whose patient has no coming appointment', async () => {
      const s = await setup();
      const { id } = await accepted(s, { serviceId: s.service, quantity: 2 });
      const stalled = async () =>
        idsOf(await get(s.owner, `${PLANS}/stalled`).expect(200));
      expect(await stalled()).toEqual([id]);
      await b
        .book(s.owner, s.doctor, s.patient.id, at('09:00'), {
          type: 'exam',
        })
        .expect(201);
      expect(await stalled()).toEqual([]);
    });
  });

  describe('money', () => {
    it('bills two steps of one service at two prices, each once', async () => {
      const s = await setup();
      const service = await addService(s.owner, s.doctor.specialization, {
        priceType: 'after_exam',
      });
      const { steps } = await accepted(
        s,
        { serviceId: service, price: 300 },
        { serviceId: service, price: 800 },
      );
      const visitId = await visit(
        s,
        { stepId: steps[0].id },
        { stepId: steps[1].id },
      );
      expect(await unbilled(s.owner)).toMatchObject([
        {
          visitId,
          lines: [
            { stepId: steps[0].id, quantity: 1, price: 300 },
            { stepId: steps[1].id, quantity: 1, price: 800 },
          ],
        },
      ]);
      // Without its step, it would be asked for twice.
      expect(
        await errorOf(
          issue(s.owner, {
            visitId,
            lines: [{ serviceId: service, price: 1 }],
          }),
        ),
      ).toEqual([409, 'STEP_REQUIRED']);
      const lines = steps.map(({ id }) => ({ serviceId: service, stepId: id }));
      const { body } = await issue(s.owner, { visitId, lines }).expect(201);
      expect(body.data.total).toBe(1100);
      expect(await unbilled(s.owner)).toEqual([]);
      for (const line of lines) {
        expect(
          await errorOf(issue(s.owner, { ...from(s), lines: [line] })),
        ).toEqual([409, 'STEP_ALREADY_INVOICED']);
      }
      await post(s.owner, `${INVOICES}/${body.data.id}/void`, {
        reason,
      }).expect(200);
      expect((await unbilled(s.owner))[0].lines).toHaveLength(2);
    });

    it('is paid from the plan before it is done, and not asked for after', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, {
        serviceId: s.service,
        quantity: 4,
      });
      const line = { serviceId: s.service, stepId: steps[0].id };
      await issue(s.owner, {
        ...from(s),
        lines: [{ ...line, quantity: 2 }],
      }).expect(201);
      await visit(s, { stepId: steps[0].id });
      await visit(s, { stepId: steps[0].id });
      expect(await unbilled(s.owner)).toEqual([]);
      const third = await visit(s, { stepId: steps[0].id });
      expect(await unbilled(s.owner)).toMatchObject([
        { visitId: third, lines: [{ stepId: steps[0].id, quantity: 1 }] },
      ]);
      await issue(s.owner, { visitId: third, lines: [line] }).expect(201);
      expect(await unbilled(s.owner)).toEqual([]);
      expect((await read(s.owner, id)).steps[0].invoiced).toBe(3);
    });

    it('is not cancelled while it is on an invoice, until the money is settled', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, {
        serviceId: s.service,
        quantity: 3,
      });
      const line = { serviceId: s.service, stepId: steps[0].id };
      await visit(s, { stepId: steps[0].id });
      const { body } = await issue(s.owner, {
        ...from(s),
        lines: [{ ...line, quantity: 2 }],
      }).expect(201);
      const cancel = (data: object = {}) =>
        act(s.doctor.token, id, `steps/${steps[0].id}/cancel`, {
          reason,
          ...data,
        });
      expect(await errorOf(cancel())).toEqual([409, 'STEP_INVOICED']);
      await post(s.owner, `${INVOICES}/${body.data.id}/void`, {
        reason,
      }).expect(200);
      expect((await cancel().expect(200)).body.data).toMatchObject({
        status: 'finished',
        agreed: { total: 500, done: 500 },
      });
      // What was done is still owed, and no more.
      const many = { ...from(s), lines: [{ ...line, quantity: 2 }] };
      expect((await issue(s.owner, many)).status).toBe(409);
      await issue(s.owner, { ...from(s), lines: [line] }).expect(201);
      // Settled another way, such as a refund, the invoice keeps the step.
      const other = await accepted(s, { serviceId: s.service });
      const stepId = other.steps[0].id;
      await issue(s.owner, {
        ...from(s),
        lines: [{ serviceId: s.service, stepId }],
      }).expect(201);
      await act(s.doctor.token, other.id, `steps/${stepId}/cancel`, {
        reason,
        allowInvoiced: true,
      }).expect(200);
    });
  });

  describe('at the same time', () => {
    it('never does more than the patient accepted', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, { serviceId: s.service });
      const other = await colleague(s);
      const line = { stepId: steps[0].id };
      const a = await open(s, s.doctor);
      const z = await open(s, other);
      const results = await twenty((index) =>
        index % 2 ? work(other.token, z, line) : work(s.doctor.token, a, line),
      );
      // The winner repeats the same work, and the other visit never gets it.
      const won = results.map(({ status }, index) => [index % 2, status]);
      const winners = new Set(
        won.filter(([, status]) => status === 200).map(([side]) => side),
      );
      expect(winners.size).toBe(1);
      expect(won.filter(([, status]) => status === 409)).toHaveLength(10);
      expect((await read(s.owner, id)).steps[0].done).toBe(1);
      const [{ count }] = await sql(
        'SELECT count(*)::int FROM visit_services WHERE step_id = $1',
        [steps[0].id],
      );
      expect(count).toBe(1);
      // The last guard, whatever the code does.
      const loser = winners.has(0) ? z : a;
      await expect(
        sql(
          'INSERT INTO treatment_plan_work (clinic_id, step_id, visit_id, quantity) VALUES ($1, $2, $3, 1)',
          [s.clinic.id, steps[0].id, loser],
        ),
      ).rejects.toThrow('More work than');
    });

    it('bills a step once, from the plan or from the visit', async () => {
      const s = await setup();
      const { steps } = await accepted(s, { serviceId: s.service });
      const visitId = await visit(s, { stepId: steps[0].id });
      const lines = [{ serviceId: s.service, stepId: steps[0].id }];
      const results = await twenty((index) =>
        issue(s.owner, index % 2 ? { visitId, lines } : { ...from(s), lines }),
      );
      expect(statuses(results)).toEqual([201, ...Array(19).fill(409)]);
    });

    it('accepts the price the patient saw, or nothing', async () => {
      const s = await setup();
      const service = await addService(s.owner, s.doctor.specialization, {
        priceType: 'after_exam',
      });
      const id = await newPlan(s);
      await addSteps(s.doctor.token, id, { serviceId: service, price: 300 });
      await act(s.doctor.token, id, 'present').expect(200);
      const { version, steps } = await read(s.owner, id);
      const [saw, edited] = await Promise.all([
        act(s.owner, id, 'accept', { version }),
        t
          .as(s.doctor.token, 'patch', `${PLANS}/${id}/steps/${steps[0].id}`)
          .send({ price: 900 }),
      ]);
      expect(statuses([saw, edited])).toEqual([200, 409]);
      const [step] = (await read(s.owner, id)).steps;
      expect([step.status, step.price]).toEqual(
        saw.status === 200 ? ['accepted', 300] : ['offered', 900],
      );
    });

    it('either cancels a step or does it', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, { serviceId: s.service });
      const visitId = await open(s, s.doctor);
      const results = await Promise.all([
        act(s.doctor.token, id, `steps/${steps[0].id}/cancel`, { reason }),
        work(s.doctor.token, visitId, { stepId: steps[0].id }),
      ]);
      expect(statuses(results)).toEqual([200, 409]);
    });

    it('moves every plan through a merge of two files', async () => {
      const s = await setup();
      const { id, steps } = await accepted(s, {
        serviceId: s.service,
        quantity: 5,
      });
      const right = await p.newPatient(s.owner);
      const results = await Promise.all([
        post(s.owner, `${PATIENTS}/${right.id}/merge`, {
          duplicateId: s.patient.id,
        }),
        ...Array.from({ length: 5 }, () =>
          issue(s.owner, {
            ...from(s),
            lines: [{ serviceId: s.service, stepId: steps[0].id }],
          }),
        ),
      ]);
      expect(results[0].status).toBeLessThan(300);
      const made = results.filter(({ status }) => status === 201).length;
      const plan = await read(s.owner, id);
      expect(plan.patient.id).toBe(right.id);
      expect(plan.steps[0].invoiced).toBe(made);
    });
  });

  describe('the patient', () => {
    const mine = async (token: string, patientId: string) =>
      (
        await get(
          token,
          `/website/my-files/${patientId}/treatment-plans`,
        ).expect(200)
      ).body.data;

    it('sees the plan once it is presented, and never an internal note', async () => {
      const s = await setup();
      const account = await p.newAccount(s.clinic.id, s.patient.id);
      const stranger = await p.newAccount(s.clinic.id);
      const id = await newPlan(s, { instructions: 'بدون ملح' });
      await addMedications(s.doctor.token, id, {
        name: 'دواء سري',
        times: ['09:00'],
      }).expect(201);
      await addSteps(s.doctor.token, id, { serviceId: s.service }).expect(201);
      expect(await mine(account.token, s.patient.id)).toEqual([]);
      send.mockClear();
      await act(s.doctor.token, id, 'present').expect(200);
      expect(send.mock.calls).toMatchObject([
        [{ type: 'planUpdated', to: { accountId: account.id } }],
      ]);
      expect(JSON.stringify(send.mock.calls)).not.toContain('سري');
      const [plan] = await mine(account.token, s.patient.id);
      expect(plan).toMatchObject({
        id,
        instructions: 'بدون ملح',
        today: [{ medicationId: plan.medications[0].id, times: ['09:00'] }],
        steps: [{ status: 'offered', price: 500 }],
        hasReminders: false,
      });
      expect(JSON.stringify(plan)).not.toContain('سر داخلي');
      expect(
        (
          await get(
            stranger.token,
            `/website/my-files/${s.patient.id}/treatment-plans`,
          )
        ).status,
      ).toBe(404);
    });

    it('is reminded at the time of a medicine, once, only after turning it on, and until it stops', async () => {
      const s = await setup();
      const { token } = s.doctor;
      const account = await p.newAccount(s.clinic.id, s.patient.id);
      const silent = await p.newAccount(s.clinic.id, s.patient.id);
      const id = await newPlan(s);
      const day = addDays(today(), 2);
      const times = ['09:00', '21:00'];
      await addMedications(
        token,
        id,
        { name: 'دواء سري', times, startsOn: day },
        { name: 'آخر', times: ['09:00'], startsOn: day },
        { name: 'مسكن', asNeeded: true, startsOn: day },
      ).expect(201);
      const turn = (isOn: boolean) =>
        t
          .as(
            account.token,
            'put',
            `/website/my-files/${s.patient.id}/treatment-plans/${id}/reminders`,
          )
          .send({ isOn });
      // A draft does not exist for the patient.
      expect((await turn(true)).status).toBe(404);
      await act(token, id, 'present').expect(200);

      const job = t.app.get(MedicationRemindersService);
      const sentAt = async (time: string, on = day) => {
        send.mockClear();
        const now = momentOf(on, time);
        // Two servers.
        await Promise.all([job.sendDue(now), job.sendDue(now)]);
        return send.mock.calls
          .map(([one]) => one)
          .filter(({ to }) => [account.id, silent.id].includes(to.accountId));
      };
      expect(await sentAt('09:00')).toEqual([]);
      await turn(true).expect(204);
      expect((await mine(account.token, s.patient.id))[0].hasReminders).toBe(
        true,
      );
      expect(await sentAt('08:59')).toEqual([]);
      const sent = await sentAt('09:00');
      expect(sent).toMatchObject([
        { type: 'medicationReminder', to: { accountId: account.id } },
      ]);
      expect(JSON.stringify(sent)).not.toContain('سري');
      expect(await sentAt('09:01')).toEqual([]);

      const first = (await read(token, id)).medications.find(
        ({ name }: { name: string }) => name === 'دواء سري',
      );
      // A dose of hours ago is skipped, such as after the server was down.
      expect(await sentAt('22:00')).toEqual([]);
      const next = addDays(day, 1);
      await act(token, id, `medications/${first.id}/stop`, { reason });
      expect(await sentAt('09:00', next)).toHaveLength(1);
      expect(await sentAt('21:00', next)).toEqual([]);
      await turn(false).expect(204);
      expect(await sentAt('09:00', addDays(day, 2))).toEqual([]);
    });
  });
});
