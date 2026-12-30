import { randomUUID } from 'node:crypto';
import { NotificationsService } from '../src/notifications/services/notifications.service.js';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';
import {
  APPOINTMENTS,
  at,
  clinicAppointments,
  MINE,
} from './support/clinic-appointments.js';
import { clinicPatients, idsOf, PATIENTS } from './support/clinic-patients.js';

const VISITS = '/dashboard/visits';
const MANAGER = 'مدير الفرع';
const PDF = Buffer.from('%PDF-1.4\n%x-ray');
const RECEPTION = [
  'patients.view',
  'patients.viewAll',
  'patients.viewContact',
  'patients.create',
  'appointments.view',
  'appointments.viewAll',
  'appointments.create',
  'appointments.update',
  'appointments.cancel',
];

describe('Visits (e2e)', () => {
  let t: ClinicApp;
  let p: ReturnType<typeof clinicPatients>;
  let b: ReturnType<typeof clinicAppointments>;

  beforeAll(async () => {
    t = await startClinicApp();
    p = clinicPatients(t);
    b = clinicAppointments(t, p);
    vi.spyOn(t.app.get(NotificationsService), 'send').mockResolvedValue(true);
  });
  afterAll(() => t.close());

  const clinicWithDoctor = async () => {
    const clinic = await t.newClinic();
    const doctor = await b.addWorkingDoctor(clinic);
    return { clinic, doctor };
  };
  type Doctor = Awaited<ReturnType<typeof b.addWorkingDoctor>>;

  const get = (token: string, path: string) => t.as(token, 'get', path);
  const post = (token: string, path: string, body?: object) =>
    t.as(token, 'post', path).send(body);
  const patch = (token: string, id: string, body: object) =>
    t.as(token, 'patch', `${VISITS}/${id}`).send(body);
  const visit = (token: string, id: string, action: string, body?: object) =>
    post(token, `${VISITS}/${id}/${action}`, body);
  const canOpen = async (token: string, patientId: string) =>
    (await get(token, `${PATIENTS}/${patientId}`)).status === 200;

  const walkIn = (
    token: string,
    doctor: Doctor,
    patientId: string,
    data: object = {},
  ) =>
    post(token, `${VISITS}/walk-in`, {
      clinicId: doctor.placeId,
      clinicSpecializationId: doctor.specialization,
      doctorId: doctor.id,
      patientId,
      type: 'exam',
      ...data,
    });
  /** A visit the doctor is in now. */
  const started = async (owner: string, doctor: Doctor, patientId: string) => {
    const { body } = await walkIn(owner, doctor, patientId).expect(201);
    await visit(doctor.token, body.data.id, 'start').expect(200);
    return body.data.id as string;
  };
  const EXAM = { complaint: 'ألم', diagnosis: 'تسوس' };
  const closed = async (
    owner: string,
    doctor: Doctor,
    patientId: string,
    data: object = {},
  ) => {
    const id = await started(owner, doctor, patientId);
    await patch(doctor.token, id, { ...EXAM, ...data }).expect(200);
    await visit(doctor.token, id, 'complete').expect(200);
    return id;
  };
  /** An appointment that is today, `minutes` from now. */
  const bookToday = async (
    owner: string,
    doctor: Doctor,
    patientId: string,
    minutes = 0,
    data: object = {},
  ) => {
    const { body } = await b
      .book(owner, doctor, patientId, at('09:00'), data)
      .expect(201);
    await b.shift(body.data.id, new Date(Date.now() + minutes * 60_000));
    // Near midnight, `minutes` from now may be tomorrow.
    await t.dataSource.query(
      `UPDATE appointments SET work_day = (now() AT TIME ZONE 'Africa/Cairo')::date WHERE id = $1`,
      [body.data.id],
    );
    return body.data.id as string;
  };
  const arrive = async (token: string, id: string) =>
    (await post(token, `${APPOINTMENTS}/${id}/arrive`).expect(200)).body.data
      .visitId as string;

  const routes = (id: string, patientId: string) =>
    [
      ['get', `${VISITS}/${id}`],
      ['get', `${VISITS}?patientId=${patientId}`],
      ['patch', `${VISITS}/${id}`, EXAM],
      ['patch', `${VISITS}/${id}/diagnosis-visibility`, { isHidden: true }],
      ['post', `${VISITS}/${id}/start`],
      ['post', `${VISITS}/${id}/complete`],
      ['post', `${VISITS}/${id}/leave`],
      ['post', `${VISITS}/${id}/addenda`, { body: 'x' }],
    ] as ['get' | 'patch' | 'post', string, object?][];

  describe('who sees what', () => {
    it('never shows or changes the visits of another clinic, on any route', async () => {
      const a = await clinicWithDoctor();
      const other = await clinicWithDoctor();
      const patient = await p.newPatient(a.clinic.owner);
      const own = await p.newPatient(other.clinic.owner);
      const id = await started(a.clinic.owner, a.doctor, patient.id);
      const appointment = await bookToday(a.clinic.owner, a.doctor, patient.id);
      const { owner } = other.clinic;
      const upload = (token: string) =>
        t
          .as(token, 'post', `${VISITS}/${id}/files`)
          .field('kind', 'xray')
          .field('title', 'x')
          .attach('file', PDF, 'x.pdf');

      for (const token of [owner, other.doctor.token]) {
        for (const [method, path, body] of [
          ...routes(id, patient.id),
          ['post', `${APPOINTMENTS}/${appointment}/arrive`],
          ['get', `${APPOINTMENTS}/${appointment}/same-person`],
          [
            'post',
            `${APPOINTMENTS}/${appointment}/same-person`,
            { patientId: own.id },
          ],
        ] as ReturnType<typeof routes>) {
          expect(
            await errorOf(t.as(token, method, path).send(body)),
            `${method} ${path}`,
          ).toEqual([404, 'NOT_FOUND']);
        }
        expect(await errorOf(upload(token))).toEqual([404, 'NOT_FOUND']);
        expect(idsOf(await get(token, `${VISITS}/queue`))).toEqual([]);
      }
      for (const [patientId, data] of [
        [patient.id, {}],
        [own.id, { clinicId: a.clinic.id }],
        [own.id, { clinicSpecializationId: a.doctor.specialization }],
      ] as const) {
        expect(
          await errorOf(walkIn(owner, other.doctor, patientId, data)),
        ).toEqual([404, 'NOT_FOUND']);
      }
      // Nor as the visit that one of their own follows.
      const mine = await started(owner, other.doctor, own.id);
      expect(
        await errorOf(
          patch(other.doctor.token, mine, {
            type: 'followUp',
            followUpOfId: id,
          }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
      expect(
        await errorOf(
          b.book(owner, other.doctor, own.id, at('09:00'), {
            type: 'followUp',
            followUpOfVisitId: id,
          }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
    }, 20_000);

    it('refuses the super admin everywhere', async () => {
      const id = randomUUID();
      for (const [method, path, body] of [
        ...routes(id, id),
        ['get', `${VISITS}/queue`],
        ['post', `${VISITS}/walk-in`, {}],
        ['post', `${VISITS}/${id}/files`],
        ['post', `${APPOINTMENTS}/${id}/arrive`],
        ['get', `${APPOINTMENTS}/${id}/same-person`],
        ['post', `${APPOINTMENTS}/${id}/same-person`, {}],
      ] as ReturnType<typeof routes>) {
        expect(
          await errorOf(t.as(t.admin, method, path).send(body)),
          `${method} ${path}`,
        ).toEqual([403, 'FORBIDDEN']);
      }
    });

    it('lets a role without visits run the day, and never shows it anything medical', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { token } = await t.addUser(clinic.owner, clinic.id, MANAGER);
      await p.setRole(clinic.id, MANAGER, RECEPTION);
      const patient = await p.newPatient(token);
      const appointment = await bookToday(token, doctor, patient.id, 0, {
        reason: 'سر طبي',
      });
      const id = await arrive(token, appointment);
      await visit(doctor.token, id, 'start').expect(200);
      await patch(doctor.token, id, { diagnosis: 'سر طبي' }).expect(200);
      const next = await p.newPatient(token);
      const walked = await walkIn(token, doctor, next.id, { reason: 'سر طبي' });
      expect(walked.status).toBe(201);
      await visit(token, walked.body.data.id, 'leave').expect(204);

      const queue = await get(token, `${VISITS}/queue`).expect(200);
      expect(queue.body.data).toHaveLength(2);
      for (const body of [walked.body, queue.body]) {
        expect(JSON.stringify(body)).not.toMatch(/سر طبي|reason|diagnosis/);
      }
      for (const [method, path, body] of routes(id, patient.id)) {
        if (path.endsWith('leave')) continue;
        expect(
          await errorOf(t.as(token, method, path).send(body)),
          `${method} ${path}`,
        ).toEqual([403, 'FORBIDDEN']);
      }
      expect(
        (await get(doctor.token, `${VISITS}/queue`)).body.data[0].reason,
      ).toBe('سر طبي');
    });

    it('shows a visit to every doctor of the patient, before and now, and lets only its own write', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const second = await b.addWorkingDoctor(clinic);
      const stranger = await b.addWorkingDoctor(clinic);
      const { id: patientId } = await p.newPatient(clinic.owner);
      const id = await started(clinic.owner, doctor, patientId);
      await started(clinic.owner, second, patientId);
      for (const token of [clinic.owner, second.token]) {
        await get(token, `${VISITS}/${id}`).expect(200);
        for (const [method, path, body] of routes(id, patientId).slice(2)) {
          if (path.endsWith('leave')) continue;
          expect(
            await errorOf(t.as(token, method, path).send(body)),
            `${method} ${path}`,
          ).toEqual([403, 'NOT_YOUR_VISIT']);
        }
      }
      expect(await errorOf(get(stranger.token, `${VISITS}/${id}`))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      await post(
        clinic.owner,
        `${PATIENTS}/${patientId}/doctors/${second.id}/end`,
      ).expect(204);
      await get(second.token, `${VISITS}/${id}`).expect(200);
      const list = await get(
        second.token,
        `${VISITS}?patientId=${patientId}&doctorId=${doctor.id}`,
      ).expect(200);
      expect(idsOf(list)).toEqual([id]);
      expect(await p.actionsOf(patientId)).toEqual(
        expect.arrayContaining([
          'patientArrived',
          'visitStarted',
          'visitOpened',
          'visitsListed',
        ]),
      );
    });
  });

  describe('the queue', () => {
    it('puts the booked ones first by their time, then the others as they came', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const patients = [];
      for (let i = 0; i < 4; i++) patients.push(await p.newPatient(owner));
      const walked = (await walkIn(owner, doctor, patients[0].id)).body.data.id;
      const late = await arrive(
        owner,
        await bookToday(owner, doctor, patients[1].id, 60),
      );
      const early = await arrive(
        owner,
        await bookToday(owner, doctor, patients[2].id, -60),
      );
      const second = (await walkIn(owner, doctor, patients[3].id)).body.data.id;
      const queue = async (token: string, query = '') =>
        idsOf(await get(token, `${VISITS}/queue?${query}`).expect(200));
      expect(await queue(owner)).toEqual([early, late, walked, second]);

      // The order is a suggestion.
      await visit(doctor.token, second, 'start').expect(200);
      expect(await queue(owner, 'status=inProgress')).toEqual([second]);
      const other = await b.addWorkingDoctor(clinic);
      expect(await queue(other.token)).toEqual([]);
      expect(await queue(doctor.token)).toHaveLength(4);
      const branch = await t.addUser(owner, clinic.branchId, MANAGER);
      expect(await queue(branch.token)).toEqual([]);

      // A shift that passes midnight keeps who still waits, and yesterday's are gone.
      await t.dataSource.query(
        `UPDATE visits SET day = day - 1 WHERE id = ANY($1)`,
        [[walked, second]],
      );
      expect(await queue(owner)).toEqual([early, late, walked, second]);
      await visit(owner, walked, 'leave').expect(204);
      expect(await queue(owner)).toEqual([early, late, second]);
    });

    it('takes the arrival back until the doctor starts, and on the same day only', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const { id: patientId } = await p.newPatient(owner);
      const future = (await b.book(owner, doctor, patientId, at('09:00'))).body
        .data.id;
      expect(
        await errorOf(post(owner, `${APPOINTMENTS}/${future}/arrive`)),
      ).toEqual([409, 'APPOINTMENT_NOT_TODAY']);
      await post(owner, `${APPOINTMENTS}/${future}/cancel`, { reason: 'x' });

      const id = await bookToday(owner, doctor, patientId);
      const first = await arrive(owner, id);
      expect(
        await errorOf(post(owner, `${APPOINTMENTS}/${id}/arrive`)),
      ).toEqual([409, 'APPOINTMENT_CLOSED']);
      expect(await errorOf(walkIn(owner, doctor, patientId))).toEqual([
        409,
        'PATIENT_ALREADY_WAITING',
      ]);
      await post(owner, `${APPOINTMENTS}/${id}/reopen`).expect(204);
      expect(await errorOf(get(owner, `${VISITS}/${first}`))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      expect((await get(owner, `${VISITS}/queue`)).body.data).toEqual([]);
      expect(await canOpen(doctor.token, patientId)).toBe(true);

      const again = await arrive(owner, id);
      await visit(doctor.token, again, 'start').expect(200);
      expect(
        await errorOf(post(owner, `${APPOINTMENTS}/${id}/reopen`)),
      ).toEqual([409, 'VISIT_CLOSED']);
      expect(await errorOf(visit(owner, again, 'leave'))).toEqual([
        409,
        'VISIT_CLOSED',
      ]);
      expect((await get(owner, `${APPOINTMENTS}/${id}`)).body.data.status).toBe(
        'arrived',
      );
    });

    it('closes the file to a doctor whose patient left, and keeps it open once they started', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const { id: patientId } = await p.newPatient(owner);
      const id = (await walkIn(owner, doctor, patientId)).body.data.id;
      expect(await canOpen(doctor.token, patientId)).toBe(true);
      await visit(owner, id, 'leave').expect(204);
      expect(await canOpen(doctor.token, patientId)).toBe(false);

      const appointment = await b.book(owner, doctor, patientId, at('09:00'));
      await started(owner, doctor, patientId);
      await post(owner, `${APPOINTMENTS}/${appointment.body.data.id}/cancel`, {
        reason: 'x',
      }).expect(204);
      expect(await canOpen(doctor.token, patientId)).toBe(true);
    });
  });

  describe('what the doctor writes', () => {
    it('keeps the whole exam, and closes it only with a complaint and a diagnosis', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { id: patientId } = await p.newPatient(clinic.owner);
      const id = await started(clinic.owner, doctor, patientId);
      const text = {
        complaint: 'ألم',
        systolic: 120,
        diastolic: 80,
        pulse: 72,
        temperature: 37.2,
        weightKg: 70.55,
        heightCm: 175.5,
        examination: 'فحص',
        instructions: 'راحة',
        internalNotes: 'داخلي',
      };
      const medications = [
        { name: 'ب', dosage: 'مرتين', duration: 'أسبوع', note: null },
        { name: 'أ', dosage: null, duration: null, note: 'بعد الأكل' },
      ];
      await patch(doctor.token, id, { ...text, medications }).expect(200);
      expect(await errorOf(visit(doctor.token, id, 'complete'))).toEqual([
        409,
        'VISIT_INCOMPLETE',
      ]);
      // What is not sent stays, and a list that is sent replaces the old one.
      const { body } = await patch(doctor.token, id, {
        diagnosis: 'تسوس',
        examination: null,
        medications: medications.slice(0, 1),
      }).expect(200);
      expect(body.data).toMatchObject({
        ...text,
        examination: null,
        diagnosis: 'تسوس',
        medications: medications.slice(0, 1),
      });
      expect(await errorOf(patch(doctor.token, id, { systolic: 130 }))).toEqual(
        [400, 'BLOOD_PRESSURE_PAIR'],
      );
      expect(
        await errorOf(patch(doctor.token, id, { temperature: 372 })),
      ).toEqual([400, 'VALIDATION_ERROR']);
      const done = await visit(doctor.token, id, 'complete').expect(200);
      expect(done.body.data).toMatchObject({ status: 'done', ...EXAM });
    });

    it('never changes a closed visit, not even in the database', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { id: patientId } = await p.newPatient(clinic.owner);
      const id = await closed(clinic.owner, doctor, patientId, {
        medications: [{ name: 'دواء' }],
      });
      for (const attempt of [
        patch(doctor.token, id, { diagnosis: 'x' }),
        visit(doctor.token, id, 'start'),
        visit(doctor.token, id, 'complete'),
        visit(clinic.owner, id, 'leave'),
      ]) {
        expect(await errorOf(attempt)).toEqual([409, 'VISIT_CLOSED']);
      }
      for (const sql of [
        `UPDATE visits SET diagnosis = 'x' WHERE id = $1`,
        `UPDATE visits SET status = 'inProgress', ended_at = null WHERE id = $1`,
        'DELETE FROM visits WHERE id = $1',
        `UPDATE visit_medications SET name = 'x' WHERE visit_id = $1`,
        'DELETE FROM visit_medications WHERE visit_id = $1',
        `INSERT INTO visit_medications (clinic_id, visit_id, position, name)
         SELECT main_clinic_id, id, 9, 'x' FROM visits WHERE id = $1`,
      ]) {
        await expect(t.dataSource.query(sql, [id]), sql).rejects.toThrow(
          /never changed|only while/,
        );
      }
      await visit(doctor.token, id, 'addenda', { body: 'نسيت' }).expect(201);
      const { data } = (await get(clinic.owner, `${VISITS}/${id}`)).body;
      expect(data).toMatchObject({
        ...EXAM,
        addenda: [{ body: 'نسيت', createdBy: { id: doctor.id } }],
      });
      await expect(
        t.dataSource.query(
          `UPDATE visit_addenda SET body = 'x' WHERE visit_id = $1`,
          [id],
        ),
      ).rejects.toThrow('never changed');
      const open = await started(clinic.owner, doctor, patientId);
      expect(
        await errorOf(visit(doctor.token, open, 'addenda', { body: 'x' })),
      ).toEqual([409, 'VISIT_CLOSED']);
    });

    it('copies the services, so a new price does not touch an old visit', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const { id: patientId } = await p.newPatient(owner);
      const add = async (data: object, one = doctor) =>
        (
          await post(owner, '/dashboard/services', {
            clinicSpecializationId: one.specialization,
            ...data,
          }).expect(201)
        ).body.data.id as string;
      const fixed = await add({
        nameAr: 'حشو',
        priceType: 'fixed',
        price: 500,
      });
      const after = await add({ nameAr: 'خلع', priceType: 'after_exam' });
      const foreign = await add(
        { nameAr: 'حشو', priceType: 'fixed', price: 1 },
        await b.addWorkingDoctor(clinic),
      );
      const id = await started(owner, doctor, patientId);
      const services = (...list: object[]) =>
        patch(doctor.token, id, { services: list });
      expect(await errorOf(services({ serviceId: foreign }))).toEqual([
        409,
        'SERVICE_NOT_AVAILABLE',
      ]);
      expect(await errorOf(services({ serviceId: fixed, price: 1 }))).toEqual([
        409,
        'PRICE_IS_FIXED',
      ]);
      const first = await services(
        { serviceId: fixed, quantity: 2 },
        { serviceId: after },
      );
      expect(first.body.data.services).toMatchObject([
        { nameAr: 'حشو', quantity: 2, price: 500 },
        { nameAr: 'خلع', quantity: 1, price: null },
      ]);

      await t
        .as(owner, 'patch', `/dashboard/services/${fixed}`)
        .send({ nameAr: 'حشو جديد', price: 900 })
        .expect(200);
      await post(owner, `/dashboard/services/${fixed}/disable`);
      // The screen saves the list again while the visit is open.
      await services(
        { serviceId: fixed, quantity: 2 },
        { serviceId: after, price: 300 },
      );
      await patch(doctor.token, id, EXAM).expect(200);
      await visit(doctor.token, id, 'complete').expect(200);
      expect(
        (await get(owner, `${VISITS}/${id}`)).body.data.services,
      ).toMatchObject([
        { nameAr: 'حشو', quantity: 2, price: 500 },
        { nameAr: 'خلع', price: 300 },
      ]);
      expect(
        await errorOf(t.as(owner, 'delete', `/dashboard/services/${after}`)),
      ).toEqual([409, 'RECORD_IN_USE']);
    });

    it('links a file to the visit it was uploaded in', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { id: patientId } = await p.newPatient(clinic.owner);
      const waiting = (await walkIn(clinic.owner, doctor, patientId)).body.data
        .id as string;
      const upload = () =>
        t
          .as(doctor.token, 'post', `${VISITS}/${waiting}/files`)
          .field('kind', 'xray')
          .field('title', 'أشعة')
          .attach('file', PDF, 'x.pdf');
      expect(await errorOf(upload())).toEqual([409, 'VISIT_CLOSED']);
      await visit(doctor.token, waiting, 'start').expect(200);
      const { data } = (await upload().expect(201)).body;
      expect(data.visitId).toBe(waiting);
      const files = (query: string) =>
        get(doctor.token, `${PATIENTS}/${patientId}/files?${query}`);
      expect(idsOf(await files(`visitId=${waiting}`))).toEqual([data.id]);
      expect(idsOf(await files(`visitId=${randomUUID()}`))).toEqual([]);
    });
  });

  describe('the next visit', () => {
    it('is booked at once by the doctor, never over another one, and links back', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const { id: patientId } = await p.newPatient(owner);
      const account = await p.newAccount(clinic.id, patientId);
      const other = await p.newPatient(owner);
      await b.book(owner, doctor, other.id, at('09:00')).expect(201);
      const id = await closed(owner, doctor, patientId);
      const followUp = (time: string, data: object = {}) =>
        b.book(doctor.token, doctor, patientId, at(time), {
          type: 'followUp',
          followUpOfVisitId: id,
          ...data,
        });
      expect(await errorOf(followUp('09:00'))).toEqual([409, 'SLOT_TAKEN']);
      expect(await errorOf(followUp('10:00', { type: 'exam' }))).toEqual([
        409,
        'NOT_A_FOLLOW_UP',
      ]);
      expect(
        await errorOf(
          b.book(owner, doctor, other.id, at('10:00'), {
            type: 'followUp',
            followUpOfVisitId: id,
          }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
      const { data } = (await followUp('10:00').expect(201)).body;
      expect(data).toMatchObject({ type: 'followUp', followUpOfVisitId: id });
      expect(
        idsOf(await get(owner, `${APPOINTMENTS}?followUpOfVisitId=${id}`)),
      ).toEqual([data.id]);
      const mine = await get(
        account.token,
        `/website/my-files/${patientId}/visits`,
      ).expect(200);
      expect(mine.body.data[0].nextAppointment).toEqual({
        id: data.id,
        startsAt: at('10:00').toISOString(),
      });

      // The visit that comes of it follows the first one, until the doctor says it is a new case.
      await b.shift(data.id, new Date());
      const next = await arrive(owner, data.id);
      const begun = await visit(doctor.token, next, 'start').expect(200);
      expect(begun.body.data).toMatchObject({
        type: 'followUp',
        followUpOfId: id,
      });
      const changed = await patch(doctor.token, next, { type: 'exam' });
      expect(changed.body.data.followUpOfId).toBeNull();
      await patch(doctor.token, next, {
        type: 'followUp',
        followUpOfId: id,
      }).expect(200);
      expect(
        await errorOf(patch(doctor.token, next, { followUpOfId: next })),
      ).toEqual([404, 'NOT_FOUND']);
      // A follow-up needs no complaint: it is in the first exam.
      await visit(doctor.token, next, 'complete').expect(200);
    });
  });

  describe('the patient on the website', () => {
    it('sees the closed visits, without what is not for them', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const { id: patientId } = await p.newPatient(owner);
      const account = await p.newAccount(clinic.id, patientId);
      const stranger = await p.newAccount(clinic.id);
      const visits = `/website/my-files/${patientId}/visits`;
      const id = await started(owner, doctor, patientId);
      await patch(doctor.token, id, {
        complaint: 'شكوى',
        examination: 'فحص',
        diagnosis: 'تشخيص',
        isDiagnosisHidden: true,
        internalNotes: 'داخلي',
        instructions: 'راحة',
        medications: [{ name: 'دواء', dosage: 'مرتين' }],
      }).expect(200);
      expect((await get(account.token, visits).expect(200)).body.data).toEqual(
        [],
      );
      await visit(doctor.token, id, 'complete').expect(200);
      const { body } = await get(account.token, visits).expect(200);
      expect(body.data).toEqual([
        {
          id,
          type: 'exam',
          day: expect.any(String),
          place: expect.any(Object),
          specialization: expect.any(Object),
          doctor: { id: doctor.id, name: 'طبيب' },
          diagnosis: null,
          medications: [
            { name: 'دواء', dosage: 'مرتين', duration: null, note: null },
          ],
          instructions: 'راحة',
          nextAppointment: null,
        },
      ]);
      expect(JSON.stringify(body)).not.toMatch(/شكوى|فحص|تشخيص|داخلي/);
      await t
        .as(doctor.token, 'patch', `${VISITS}/${id}/diagnosis-visibility`)
        .send({ isHidden: false })
        .expect(204);
      expect((await get(account.token, visits)).body.data[0].diagnosis).toBe(
        'تشخيص',
      );
      expect(await errorOf(get(stranger.token, visits))).toEqual([
        404,
        'NOT_FOUND',
      ]);
    });
  });

  describe('the file of the patient', () => {
    it('joins the new file of the website to the old one once the staff confirm', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const { token } = await t.addUser(owner, clinic.id, MANAGER);
      await p.setRole(clinic.id, MANAGER, RECEPTION);
      const old = await p.newPatient(owner);
      const history = await closed(owner, doctor, old.id);
      const account = await p.newAccount(clinic.id);
      const booked = (
        await b
          .bookOnline(account.token, doctor, at('09:00'), {
            person: b.person({ phone: old.phone }),
          })
          .expect(201)
      ).body.data;
      const mine = async () =>
        idsOf(await get(account.token, '/website/my-files'));
      const samePerson = `${APPOINTMENTS}/${booked.id}/same-person`;
      const confirm = (patientId: string) =>
        post(token, samePerson, { patientId });
      // Only while the patient stands there.
      expect(await errorOf(get(token, samePerson))).toEqual([
        409,
        'PATIENT_NOT_ARRIVED',
      ]);
      await b.shift(booked.id, new Date());
      const waiting = await arrive(token, booked.id);
      expect(await mine()).toEqual([booked.patient.id]);
      const found = await get(token, samePerson).expect(200);
      expect(found.body.data).toEqual([
        {
          id: old.id,
          fileNumber: old.fileNumber,
          name: 'منى علي',
          isSameBirthDate: true,
          clinic: expect.objectContaining({ id: clinic.id }),
        },
      ]);
      const unrelated = await p.newPatient(owner, { name: 'اسم آخر' });
      expect(await errorOf(confirm(unrelated.id))).toEqual([404, 'NOT_FOUND']);

      await confirm(old.id).expect(204);
      expect(await mine()).toEqual([old.id]);
      expect(
        (await get(token, `${APPOINTMENTS}/${booked.id}`)).body.data.patient.id,
      ).toBe(old.id);
      expect(idsOf(await get(owner, `${VISITS}?patientId=${old.id}`))).toEqual([
        waiting,
        history,
      ]);
      await visit(doctor.token, waiting, 'start').expect(200);
      expect(
        idsOf(await get(account.token, `/website/my-files/${old.id}/visits`)),
      ).toEqual([history]);
    });

    it('does not join a file that a doctor has written in, or that the staff made', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const old = await p.newPatient(owner);
      const account = await p.newAccount(clinic.id);
      const booked = (
        await b.bookOnline(account.token, doctor, at('09:00'), {
          person: b.person({ phone: old.phone }),
        })
      ).body.data;
      await b.shift(booked.id, new Date());
      const id = await arrive(owner, booked.id);
      await visit(doctor.token, id, 'start').expect(200);
      const path = `${APPOINTMENTS}/${booked.id}/same-person`;
      expect(await errorOf(post(owner, path, { patientId: old.id }))).toEqual([
        409,
        'NOT_A_NEW_FILE',
      ]);

      const staffMade = await p.newPatient(owner, {
        phone: old.phone,
        isNewPerson: true,
      });
      const second = await b.addWorkingDoctor(clinic);
      const other = await bookToday(owner, second, staffMade.id);
      await arrive(owner, other);
      const found = await get(owner, `${APPOINTMENTS}/${other}/same-person`);
      expect(found.body.data).toEqual([]);
    });

    it('keeps the branch of a visit after a transfer, and moves the visits with a merge', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { owner } = clinic;
      const patient = await p.newPatient(owner);
      const kept = await p.newPatient(owner);
      const done = await closed(owner, doctor, patient.id);
      const open = await started(owner, doctor, patient.id);
      await post(owner, `${PATIENTS}/${patient.id}/transfer`, {
        clinicId: clinic.branchId,
      }).expect(200);
      const seen = await get(owner, `${VISITS}/${done}`).expect(200);
      expect(seen.body.data.clinic.id).toBe(clinic.id);
      const branch = await t.addUser(owner, clinic.branchId, MANAGER);
      await get(branch.token, `${VISITS}/${done}`).expect(200);
      // The doctor finishes the visit they are in.
      await patch(doctor.token, open, EXAM).expect(200);
      await visit(doctor.token, open, 'complete').expect(200);

      await post(owner, `${PATIENTS}/${kept.id}/merge`, {
        duplicateId: patient.id,
      }).expect(204);
      expect(idsOf(await get(owner, `${VISITS}?patientId=${kept.id}`))).toEqual(
        [open, done],
      );
      await get(doctor.token, `${VISITS}/${done}`).expect(200);
    });
  });

  it('keeps the website bookings of an account to its own files', async () => {
    const { clinic, doctor } = await clinicWithDoctor();
    const { id: patientId } = await p.newPatient(clinic.owner);
    const id = await closed(clinic.owner, doctor, patientId);
    const account = await p.newAccount(clinic.id, patientId);
    // Neither the type nor the link of a follow-up is the patient's to send.
    for (const extra of [{ type: 'followUp' }, { followUpOfVisitId: id }]) {
      expect(
        await errorOf(
          t.as(account.token, 'post', MINE).send({
            clinicId: clinic.id,
            clinicSpecializationId: doctor.specialization,
            doctorId: doctor.id,
            startsAt: at('09:00'),
            patientId,
            ...extra,
          }),
        ),
      ).toEqual([400, 'VALIDATION_ERROR']);
    }
  });
});
