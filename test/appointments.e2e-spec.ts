import { randomUUID } from 'node:crypto';
import { AppointmentRemindersService } from '../src/appointments/services/appointment-reminders.service.js';
import {
  type Notification,
  NotificationsService,
} from '../src/notifications/services/notifications.service.js';
import { addDays, today } from '../src/time/cairo-time.js';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';
import {
  APPOINTMENTS,
  at,
  clinicAppointments,
  DAY,
  MINE,
} from './support/clinic-appointments.js';
import { clinicPatients, idsOf, PATIENTS } from './support/clinic-patients.js';

const MANAGER = 'مدير الفرع';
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
type Slots = { day: string; slots: { startsAt: string }[] }[];

describe('Appointments (e2e)', () => {
  let t: ClinicApp;
  let p: ReturnType<typeof clinicPatients>;
  let b: ReturnType<typeof clinicAppointments>;
  let sent: Notification[];

  beforeAll(async () => {
    t = await startClinicApp();
    p = clinicPatients(t);
    b = clinicAppointments(t, p);
    vi.spyOn(t.app.get(NotificationsService), 'send').mockImplementation(
      (notification) => {
        sent.push(notification);
        return Promise.resolve(true);
      },
    );
  });
  beforeEach(() => {
    sent = [];
  });
  afterAll(() => t.close());

  const clinicWithDoctor = async () => {
    const clinic = await t.newClinic();
    const doctor = await b.addWorkingDoctor(clinic);
    return { clinic, doctor };
  };
  type Doctor = Awaited<ReturnType<typeof b.addWorkingDoctor>>;

  const starts = (days: Slots, day = DAY) =>
    days
      .filter((one) => one.day === day)
      .flatMap(({ slots }) => slots.map(({ startsAt }) => startsAt));
  const slots = async (token: string, doctor: Doctor, query = '') =>
    (
      await t
        .as(
          token,
          'get',
          `${APPOINTMENTS}/slots?clinicSpecializationId=${doctor.specialization}&from=${DAY}&days=1${query}`,
        )
        .expect(200)
    ).body.data as Slots;
  const websiteSlots = (
    doctor: Doctor,
    clinicId = doctor.placeId,
    from = DAY,
  ) =>
    t.as(
      '',
      'get',
      `/website/slots?clinicId=${clinicId}&clinicSpecializationId=${doctor.specialization}&from=${from}&days=1`,
    );
  const seen = async (token: string, query = '') =>
    idsOf(await t.as(token, 'get', `${APPOINTMENTS}?${query}`).expect(200));
  const post = (token: string, id: string, action: string, body?: object) =>
    t.as(token, 'post', `${APPOINTMENTS}/${id}/${action}`).send(body);
  const patch = (token: string, id: string, body: object) =>
    t.as(token, 'patch', `${APPOINTMENTS}/${id}`).send(body);
  const canOpen = async (token: string, patientId: string) =>
    (await t.as(token, 'get', `${PATIENTS}/${patientId}`)).status === 200;
  const types = () => [...new Set(sent.map(({ type }) => type))];

  const routes = (id: string, patientId: string) =>
    [
      ['get', `${APPOINTMENTS}/${id}`],
      ['patch', `${APPOINTMENTS}/${id}`, { type: 'followUp' }],
      ['post', `${APPOINTMENTS}/${id}/cancel`, { reason: 'x' }],
      ['post', `${APPOINTMENTS}/${id}/no-show`],
      ['post', `${APPOINTMENTS}/${id}/reopen`],
      ['get', `${APPOINTMENTS}/missed/${patientId}`],
    ] as ['get' | 'patch' | 'post', string, object?][];

  describe('who sees what', () => {
    it('never shows or changes the appointments of another clinic, on any route', async () => {
      const a = await clinicWithDoctor();
      const other = await clinicWithDoctor();
      const patient = await p.newPatient(a.clinic.owner);
      const own = await p.newPatient(other.clinic.owner);
      const { id } = (
        await b.book(a.clinic.owner, a.doctor, patient.id, at('09:00'))
      ).body.data;
      const { owner } = other.clinic;

      for (const [method, path, body] of routes(id, patient.id)) {
        expect(
          await errorOf(t.as(owner, method, path).send(body)),
          `${method} ${path}`,
        ).toEqual([404, 'NOT_FOUND']);
      }
      expect(await seen(owner)).toEqual([]);
      expect(await seen(owner, `clinicId=${a.clinic.id}`)).toEqual([]);
      const { body } = await t
        .as(owner, 'post', `${APPOINTMENTS}/cancel`)
        .send({ ids: [id], reason: 'x' });
      expect(body.data).toEqual({ cancelled: [], skipped: [id] });
      expect(
        await errorOf(
          t.as(
            owner,
            'get',
            `${APPOINTMENTS}/slots?clinicSpecializationId=${a.doctor.specialization}`,
          ),
        ),
      ).toEqual([404, 'NOT_FOUND']);
      expect(
        await errorOf(
          t.as(
            owner,
            'get',
            `/dashboard/clinics/${a.clinic.id}/booking-settings`,
          ),
        ),
      ).toEqual([404, 'NOT_FOUND']);
      // Every id of the booking must be the clinic's own.
      for (const [patientId, data] of [
        [patient.id, {}],
        [own.id, { clinicId: a.clinic.id }],
        [own.id, { clinicSpecializationId: a.doctor.specialization }],
      ] as const) {
        expect(
          await errorOf(
            b.book(owner, other.doctor, patientId, at('09:00'), data),
          ),
        ).toEqual([404, 'NOT_FOUND']);
      }
      expect(
        await errorOf(
          b.book(owner, other.doctor, own.id, at('09:00'), {
            doctorId: a.doctor.id,
          }),
        ),
      ).toEqual([409, 'NOT_A_DOCTOR']);
      expect(await seen(a.clinic.owner)).toEqual([id]);
    }, 15_000);

    it('refuses the super admin everywhere', async () => {
      const id = randomUUID();
      for (const [method, path, body] of [
        ...routes(id, id),
        ['get', APPOINTMENTS],
        ['post', APPOINTMENTS, {}],
        ['get', `${APPOINTMENTS}/slots`],
        ['get', `${APPOINTMENTS}/conflicts`],
        ['post', `${APPOINTMENTS}/cancel`, {}],
      ] as ['get' | 'patch' | 'post', string, object?][]) {
        expect(
          await errorOf(t.as(t.admin, method, path).send(body)),
          `${method} ${path}`,
        ).toEqual([403, 'FORBIDDEN']);
      }
    });

    it('shows a branch its own, the main clinic everything, and a doctor theirs in every branch', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const branch = await t.addUser(clinic.owner, clinic.branchId, MANAGER);
      const second = await b.addWorkingDoctor(clinic, clinic.branchId);
      // The first doctor also works in the branch, in the evening.
      await b.addTimes(doctor.id, clinic.branchId, doctor.specialization, [
        '18:00',
        '20:00',
      ]);
      const patient = await p.newPatient(clinic.owner);
      const inBranch = await p.newPatient(branch.token);
      const book = async (...args: Parameters<typeof b.book>) =>
        (await b.book(...args).expect(201)).body.data.id as string;
      const x = await book(clinic.owner, doctor, patient.id, at('09:00'));
      const y = await book(branch.token, second, inBranch.id, at('09:00'));
      const z = await book(
        branch.token,
        { ...doctor, placeId: clinic.branchId },
        inBranch.id,
        at('18:00'),
      );

      expect((await seen(clinic.owner)).sort()).toEqual([x, y, z].sort());
      expect(await seen(clinic.owner, `clinicId=${clinic.id}`)).toEqual([x]);
      expect((await seen(branch.token)).sort()).toEqual([y, z].sort());
      expect(await seen(doctor.token)).toEqual([x, z]);
      expect(await seen(second.token)).toEqual([y]);
      expect(
        await errorOf(t.as(branch.token, 'get', `${APPOINTMENTS}/${x}`)),
      ).toEqual([404, 'NOT_FOUND']);
      expect(
        await errorOf(post(second.token, z, 'cancel', { reason: 'x' })),
      ).toEqual([404, 'NOT_FOUND']);

      // A branch does not book elsewhere, and a doctor books only with themselves.
      expect(
        await errorOf(b.book(branch.token, doctor, inBranch.id, at('10:00'))),
      ).toEqual([404, 'NOT_FOUND']);
      expect(
        await errorOf(b.book(second.token, doctor, inBranch.id, at('10:00'))),
      ).toEqual([403, 'FORBIDDEN']);
      expect(await slots(second.token, doctor)).toEqual([]);
      expect(starts(await slots(doctor.token, doctor))).toHaveLength(8);
    });

    it('lets a role without visits run the day, and never shows it the reason', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { token } = await t.addUser(clinic.owner, clinic.id, MANAGER);
      await p.setRole(clinic.id, MANAGER, RECEPTION);
      const patient = await p.newPatient(token);
      const booked = await b
        .book(token, doctor, patient.id, at('09:00'), { reason: 'ألم شديد' })
        .expect(201);
      const { id } = booked.body.data;
      expect(booked.body.data.patient.phone).toBe(patient.phone);
      const changed = await patch(token, id, { startsAt: at('10:00') });
      const list = await t.as(token, 'get', APPOINTMENTS).expect(200);
      const conflicts = await t.as(token, 'get', `${APPOINTMENTS}/conflicts`);
      for (const { body } of [booked, changed, list, conflicts]) {
        expect(JSON.stringify(body)).not.toContain('reason"');
        expect(JSON.stringify(body)).not.toContain('ألم');
      }
      expect(
        (await t.as(clinic.owner, 'get', `${APPOINTMENTS}/${id}`)).body.data
          .reason,
      ).toBe('ألم شديد');
      // The doctor has no patients.viewContact.
      expect(
        (await t.as(doctor.token, 'get', `${APPOINTMENTS}/${id}`)).body.data
          .patient,
      ).not.toHaveProperty('phone');
    });
  });

  describe('free times', () => {
    it('leaves out what is booked and closed, and gives a cancelled time back at once', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const patient = await p.newPatient(clinic.owner);
      expect(starts(await slots(clinic.owner, doctor))).toHaveLength(6);
      const { id } = (
        await b.book(clinic.owner, doctor, patient.id, at('09:30'))
      ).body.data;
      const left = starts(await slots(clinic.owner, doctor));
      expect(left).toHaveLength(5);
      expect(left).not.toContain(at('09:30').toISOString());
      expect(starts((await websiteSlots(doctor)).body.data.days)).toEqual(left);
      // One hour needs two visits next to each other.
      expect(
        starts(await slots(clinic.owner, doctor, '&minutes=60')),
      ).toHaveLength(3);

      await post(clinic.owner, id, 'cancel', { reason: 'سفر' }).expect(204);
      expect(starts(await slots(clinic.owner, doctor))).toHaveLength(6);

      await t
        .as(clinic.owner, 'post', '/dashboard/closures')
        .send({ clinicId: clinic.id, fromDate: DAY, toDate: DAY })
        .expect(201);
      expect(await slots(clinic.owner, doctor)).toEqual([]);
      expect(
        await errorOf(
          b.book(clinic.owner, doctor, patient.id, at('09:30'), {
            allowOutsideHours: true,
          }),
        ),
      ).toEqual([409, 'DOCTOR_OFF']);
    });

    it('keeps what is after midnight on the day of the shift', async () => {
      const clinic = await t.newClinic();
      const doctor = await p.addDoctor(clinic);
      const [{ id: specialization }] = await t.dataSource.query(
        'SELECT clinic_specialization_id AS id FROM clinic_specialization_doctors WHERE user_id = $1',
        [doctor.id],
      );
      await b.addTimes(doctor.id, clinic.id, specialization, [
        '23:00',
        '01:00',
      ]);
      const night = { ...doctor, placeId: clinic.id, specialization };
      const patient = await p.newPatient(clinic.owner);
      const late = at('00:30', addDays(DAY, 1));
      expect(starts(await slots(clinic.owner, night))).toContain(
        late.toISOString(),
      );
      const { data } = (
        await b.book(clinic.owner, night, patient.id, late).expect(201)
      ).body;
      expect(data.day).toBe(DAY);
      expect(await seen(clinic.owner, `day=${DAY}`)).toEqual([data.id]);
      expect(await seen(clinic.owner, `day=${addDays(DAY, 1)}`)).toEqual([]);
    });

    it('shows a visitor nothing of a clinic that is hidden, or of a hidden specialization', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { body } = await websiteSlots(doctor).expect(200);
      expect(body.data.isOnline).toBe(true);
      expect(Object.keys(body.data.days[0]).sort()).toEqual([
        'day',
        'doctor',
        'place',
        'slots',
      ]);
      await t.dataSource.query(
        'UPDATE clinic_specializations SET is_visible = false WHERE id = $1',
        [doctor.specialization],
      );
      expect(await errorOf(websiteSlots(doctor))).toEqual([404, 'NOT_FOUND']);
      const account = await p.newAccount(clinic.id);
      expect(
        await errorOf(b.bookOnline(account.token, doctor, at('09:00'))),
      ).toEqual([404, 'NOT_FOUND']);
    });
  });

  describe('booking by the staff', () => {
    it('gives one time to one of 20 who ask at the same moment', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const patients = await Promise.all(
        Array.from({ length: 20 }, () => p.newPatient(clinic.owner)),
      );
      const results = await Promise.all(
        patients.map(({ id }) =>
          errorOf(b.book(clinic.owner, doctor, id, at('09:00'))),
        ),
      );
      expect(results.filter(([status]) => status === 201)).toHaveLength(1);
      expect(results.filter(([, code]) => code === 'SLOT_TAKEN')).toHaveLength(
        19,
      );
    });

    it('refuses two appointments of one patient at one time', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const second = await b.addWorkingDoctor(clinic);
      const { id } = await p.newPatient(clinic.owner);
      const results = await Promise.all(
        [doctor, second].map((one) =>
          errorOf(b.book(clinic.owner, one, id, at('09:00'))),
        ),
      );
      expect(results.map(([, code]) => String(code)).sort()).toEqual([
        'PATIENT_BUSY',
        'undefined',
      ]);
    });

    it('books outside the hours only once confirmed, and never in the past', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { id } = await p.newPatient(clinic.owner);
      const book = (startsAt: Date | string, data = {}) =>
        b.book(clinic.owner, doctor, id, startsAt as Date, data);
      expect(await errorOf(book(at('15:00')))).toEqual([
        409,
        'OUTSIDE_DOCTOR_HOURS',
      ]);
      expect(await errorOf(book(at('11:30'), { minutes: 60 }))).toEqual([
        409,
        'OUTSIDE_DOCTOR_HOURS',
      ]);
      const { data } = (
        await book(at('15:00'), { allowOutsideHours: true }).expect(201)
      ).body;
      expect(data).toMatchObject({ isOutsideHours: true, day: DAY });
      expect(await errorOf(book(at('09:00', addDays(today(), -1))))).toEqual([
        409,
        'APPOINTMENT_IN_PAST',
      ]);
      // Without a time zone it could mean two moments.
      expect(await errorOf(book(`${DAY}T09:00`))).toEqual([
        400,
        'VALIDATION_ERROR',
      ]);
    });

    it('takes a service of the specialization only, and keeps it from deletion', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const second = await b.addWorkingDoctor(clinic);
      const { id } = await p.newPatient(clinic.owner);
      const add = async (clinicSpecializationId: string) =>
        (
          await t
            .as(clinic.owner, 'post', '/dashboard/services')
            .send({
              clinicSpecializationId,
              nameAr: 'حشو',
              priceType: 'fixed',
              price: 100,
            })
            .expect(201)
        ).body.data.id as string;
      const serviceId = await add(doctor.specialization);
      const foreign = await add(second.specialization);
      expect(
        await errorOf(
          b.book(clinic.owner, doctor, id, at('09:00'), { serviceId: foreign }),
        ),
      ).toEqual([409, 'SERVICE_NOT_AVAILABLE']);
      const { data } = (
        await b
          .book(clinic.owner, doctor, id, at('09:00'), { serviceId })
          .expect(201)
      ).body;
      expect(data.service.nameAr).toBe('حشو');
      expect(
        await errorOf(
          t.as(clinic.owner, 'delete', `/dashboard/services/${serviceId}`),
        ),
      ).toEqual([409, 'RECORD_IN_USE']);
    });

    it('opens the file to the booked doctor, and closes it when nothing is left', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const second = await b.addWorkingDoctor(clinic);
      const { id } = await p.newPatient(clinic.owner);
      const book = async (time: string) =>
        (await b.book(clinic.owner, doctor, id, at(time)).expect(201)).body.data
          .id as string;
      expect(await canOpen(doctor.token, id)).toBe(false);
      const [first, other] = [await book('09:00'), await book('10:00')];
      expect(await canOpen(doctor.token, id)).toBe(true);
      await post(clinic.owner, first, 'cancel', { reason: 'x' }).expect(204);
      expect(await canOpen(doctor.token, id)).toBe(true);
      await patch(clinic.owner, other, { doctorId: second.id })
        .expect(409) // Not a doctor of that specialization.
        .then(({ body }) => expect(body.code).toBe('NOT_A_DOCTOR'));
      await b.addTimes(second.id, clinic.id, doctor.specialization, [
        '13:00',
        '14:00',
      ]);
      await patch(clinic.owner, other, {
        doctorId: second.id,
        startsAt: at('13:00'),
      }).expect(200);
      expect(await canOpen(doctor.token, id)).toBe(false);
      expect(await canOpen(second.token, id)).toBe(true);

      // One the staff added stays, whatever happens to the bookings.
      const again = await book('09:00');
      await t
        .as(clinic.owner, 'post', `${PATIENTS}/${id}/doctors`)
        .send({ userId: doctor.id })
        .expect(204);
      await post(clinic.owner, again, 'cancel', { reason: 'x' }).expect(204);
      expect(await canOpen(doctor.token, id)).toBe(true);
    });

    it('marks who did not come, and takes it back on the same day only', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const { id: patientId } = await p.newPatient(clinic.owner);
      const { id } = (
        await b.book(clinic.owner, doctor, patientId, at('09:00'))
      ).body.data;
      expect(await errorOf(post(clinic.owner, id, 'no-show'))).toEqual([
        409,
        'APPOINTMENT_NOT_STARTED',
      ]);
      await b.shift(id, new Date(Date.now() - 1000));
      await post(clinic.owner, id, 'no-show').expect(204);
      expect(await canOpen(doctor.token, patientId)).toBe(false);
      const missed = () =>
        t
          .as(clinic.owner, 'get', `${APPOINTMENTS}/missed/${patientId}`)
          .then(({ body }) => body.data);
      expect(await missed()).toEqual({ noShows: 1, cancellations: 0 });
      await post(clinic.owner, id, 'reopen').expect(204);
      expect(await canOpen(doctor.token, patientId)).toBe(true);
      expect(await errorOf(post(clinic.owner, id, 'reopen'))).toEqual([
        409,
        'APPOINTMENT_CLOSED',
      ]);

      await b.shift(id, at('09:00', addDays(today(), -2)));
      await post(clinic.owner, id, 'no-show').expect(204);
      expect(await errorOf(post(clinic.owner, id, 'reopen'))).toEqual([
        409,
        'APPOINTMENT_NOT_TODAY',
      ]);

      // Only what the patient asked for counts against them.
      for (const byPatient of [true, false]) {
        const next = (
          await b.book(clinic.owner, doctor, patientId, at('09:00'))
        ).body.data.id;
        await post(clinic.owner, next, 'cancel', {
          reason: 'x',
          byPatient,
        }).expect(204);
      }
      expect(await missed()).toEqual({ noShows: 1, cancellations: 1 });
    });

    it('moves the appointments with a merge, unless two are at one time', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const second = await b.addWorkingDoctor(clinic);
      const kept = await p.newPatient(clinic.owner);
      const gone = await p.newPatient(clinic.owner);
      const first = (await b.book(clinic.owner, doctor, kept.id, at('09:00')))
        .body.data.id;
      const other = (await b.book(clinic.owner, second, gone.id, at('09:00')))
        .body.data.id;
      const merge = () =>
        t
          .as(clinic.owner, 'post', `${PATIENTS}/${kept.id}/merge`)
          .send({ duplicateId: gone.id });
      expect(await errorOf(merge())).toEqual([409, 'PATIENT_BUSY']);
      await patch(clinic.owner, other, { startsAt: at('10:00') }).expect(200);
      await merge().expect(204);
      expect(await seen(clinic.owner, `patientId=${kept.id}`)).toEqual([
        first,
        other,
      ]);
      expect(await canOpen(second.token, kept.id)).toBe(true);
      await post(clinic.owner, other, 'cancel', { reason: 'x' }).expect(204);
      expect(await canOpen(second.token, kept.id)).toBe(false);
    });
  });

  describe('what needs someone', () => {
    it('lists the bookings that something changed under, and cancels none by itself', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const staying = await b.addWorkingDoctor(clinic);
      const patients = await Promise.all(
        Array.from({ length: 4 }, () => p.newPatient(clinic.owner)),
      );
      const ids: string[] = [];
      for (const [index, time] of ['09:00', '09:30', '10:00'].entries()) {
        const { body } = await b
          .book(clinic.owner, doctor, patients[index].id, at(time))
          .expect(201);
        ids.push(body.data.id);
      }
      const other = (
        await b.book(clinic.owner, staying, patients[3].id, at('09:00'))
      ).body.data.id;
      const conflicts = async () =>
        Object.fromEntries(
          (
            await t
              .as(clinic.owner, 'get', `${APPOINTMENTS}/conflicts`)
              .expect(200)
          ).body.data.map((row: { id: string; conflicts: string[] }) => [
            row.id,
            row.conflicts,
          ]),
        );
      expect(await conflicts()).toEqual({});

      await t
        .as(clinic.owner, 'post', `${PATIENTS}/${patients[3].id}/transfer`)
        .send({ clinicId: clinic.branchId })
        .expect(200);
      expect(await conflicts()).toEqual({ [other]: ['patientMoved'] });

      const closure = await t
        .as(clinic.owner, 'post', '/dashboard/closures')
        .send({
          clinicId: clinic.id,
          userId: doctor.id,
          fromDate: DAY,
          toDate: DAY,
        })
        .expect(201);
      expect(await conflicts()).toEqual({
        [other]: ['patientMoved'],
        ...Object.fromEntries(ids.map((id) => [id, ['closed']])),
      });
      expect(await seen(clinic.owner, 'status=booked')).toHaveLength(4);

      sent = [];
      const { body } = await t
        .as(clinic.owner, 'post', `${APPOINTMENTS}/cancel`)
        .send({ ids: ids.slice(0, 2), reason: 'إجازة سرية' })
        .expect(200);
      expect(body.data).toEqual({ cancelled: ids.slice(0, 2), skipped: [] });
      expect(types()).toEqual(['appointmentCancelled']);
      expect(JSON.stringify(sent)).not.toContain('سرية');

      await t
        .as(
          clinic.owner,
          'delete',
          `/dashboard/closures/${closure.body.data.id}`,
        )
        .expect(204);
      await t.dataSource.query(
        `UPDATE clinic_specialization_times SET starts_at = '11:00' WHERE user_id = $1`,
        [doctor.id],
      );
      expect((await conflicts())[ids[2]]).toEqual(['outsideHours']);
      await t
        .as(clinic.owner, 'post', `/dashboard/users/${doctor.id}/disable`)
        .expect(204);
      expect((await conflicts())[ids[2]]).toEqual(['doctorLeft']);
    });
  });

  describe('booking on the website', () => {
    it('makes a linked file with the first booking, and uses it for the next', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const second = await b.addWorkingDoctor(clinic, clinic.branchId);
      const account = await p.newAccount(clinic.id);
      const person = b.person();
      const first = await b
        .bookOnline(account.token, doctor, at('09:00'), {
          person,
          reason: 'ألم',
        })
        .expect(201);
      expect(first.body.data).toMatchObject({
        status: 'booked',
        type: 'exam',
        canCancel: true,
        canChange: true,
        reason: 'ألم',
        patient: { name: person.name },
      });
      // The same person again, written a little differently, in another branch.
      const next = await b
        .bookOnline(account.token, second, at('10:00'), {
          person: { ...person, name: 'مني  على' },
        })
        .expect(201);
      const patientId = first.body.data.patient.id;
      expect(next.body.data.patient.id).toBe(patientId);
      const files = await t.as(account.token, 'get', '/website/my-files');
      expect(idsOf(files)).toEqual([patientId]);
      expect(files.body.data[0].branch.id).toBe(clinic.id);
      const son = await b
        .bookOnline(account.token, doctor, at('11:00'), {
          person: {
            name: 'علي',
            gender: 'male',
            birthDate: '2020-01-01',
            guardianName: 'منى',
            guardianRelation: 'الأم',
            guardianPhone: person.phone,
          },
        })
        .expect(201);
      expect(son.body.data.patient.id).not.toBe(patientId);
      expect(await canOpen(doctor.token, patientId)).toBe(true);
      const mine = await t.as(account.token, 'get', MINE).expect(200);
      expect(mine.body.meta.total).toBe(3);
      expect((await p.actionsOf(patientId)).sort()).toEqual([
        'appointmentBooked',
        'appointmentBooked',
        'created',
        'opened',
      ]);
    });

    it('books once for two first bookings of an account at the same moment', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const account = await p.newAccount(clinic.id);
      const person = b.person();
      const results = await Promise.all(
        ['09:00', '10:00'].map((time) =>
          errorOf(b.bookOnline(account.token, doctor, at(time), { person })),
        ),
      );
      expect(results.map(([, code]) => String(code)).sort()).toEqual([
        'ALREADY_BOOKED_WITH_DOCTOR',
        'undefined',
      ]);
      const { body } = await t.as(clinic.owner, 'get', PATIENTS);
      expect(body.meta.total).toBe(1);
    });

    it('never opens an old file to whoever types its name and phone', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const old = await p.newPatient(clinic.owner);
      const stranger = await p.newAccount(clinic.id);
      const { body } = await b
        .bookOnline(stranger.token, doctor, at('09:00'), {
          person: b.person({ phone: old.phone }),
        })
        .expect(201);
      expect(body.data.patient.id).not.toBe(old.id);
      expect(
        idsOf(await t.as(stranger.token, 'get', '/website/my-files')),
      ).toEqual([body.data.patient.id]);
      expect(
        await errorOf(
          b.bookOnline(stranger.token, doctor, at('10:00'), {
            patientId: old.id,
          }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
    });

    it('keeps an account out of the appointments of others', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const one = await p.newAccount(clinic.id);
      const other = await p.newAccount(clinic.id);
      const { id } = (await b.bookOnline(one.token, doctor, at('09:00'))).body
        .data;
      expect(
        await errorOf(t.as(other.token, 'post', `${MINE}/${id}/cancel`)),
      ).toEqual([404, 'NOT_FOUND']);
      expect(
        await errorOf(
          t
            .as(other.token, 'patch', `${MINE}/${id}`)
            .send({ startsAt: at('10:00') }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
      expect((await t.as(other.token, 'get', MINE)).body.data).toEqual([]);
      expect(await errorOf(t.as('', 'get', MINE))).toEqual([
        401,
        'UNAUTHORIZED',
      ]);
      expect(await errorOf(t.as(clinic.owner, 'get', MINE))).toEqual([
        401,
        'UNAUTHORIZED',
      ]);
    });

    it('takes only a free slot within the rules of the clinic', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const settings = `/dashboard/clinics/${clinic.id}/booking-settings`;
      const set = (rules: object) =>
        t.as(clinic.owner, 'patch', settings).send(rules).expect(200);
      expect((await t.as(clinic.owner, 'get', settings)).body.data).toEqual({
        isOnline: true,
        minNoticeHours: 2,
        maxDaysAhead: 30,
        changeUntilHours: 4,
      });
      const account = await p.newAccount(clinic.id);
      const book = (startsAt: Date) =>
        errorOf(b.bookOnline(account.token, doctor, startsAt));
      expect(await book(at('09:10'))).toEqual([409, 'SLOT_TAKEN']);
      expect(await book(at('15:00'))).toEqual([409, 'SLOT_TAKEN']);
      expect(await book(at('09:00', addDays(today(), 31)))).toEqual([
        409,
        'SLOT_TAKEN',
      ]);
      await set({ maxDaysAhead: 2 });
      expect(await book(at('09:00'))).toEqual([409, 'SLOT_TAKEN']);
      expect((await websiteSlots(doctor)).body.data.days).toEqual([]);
      await set({ maxDaysAhead: 30, minNoticeHours: 168 });
      expect(await book(at('09:00'))).toEqual([409, 'SLOT_TAKEN']);
      const off = await set({ minNoticeHours: 0, isOnline: false });
      expect(off.body.data).toMatchObject({
        minNoticeHours: 0,
        isOnline: false,
      });
      expect(await book(at('09:00'))).toEqual([409, 'ONLINE_BOOKING_OFF']);
      expect((await websiteSlots(doctor)).body.data).toEqual({
        isOnline: false,
        days: [],
      });
      const manager = await t.addUser(clinic.owner, clinic.id, MANAGER);
      expect(
        await errorOf(
          t.as(manager.token, 'patch', settings).send({ isOnline: true }),
        ),
      ).toEqual([403, 'FORBIDDEN']);
    });

    it('stops at three coming appointments, and one for each doctor', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const account = await p.newAccount(clinic.id);
      const { patient } = (
        await b.bookOnline(account.token, doctor, at('09:00'))
      ).body.data;
      const mine = { patientId: patient.id };
      expect(
        await errorOf(b.bookOnline(account.token, doctor, at('10:00'), mine)),
      ).toEqual([409, 'ALREADY_BOOKED_WITH_DOCTOR']);
      for (const time of ['10:00', '11:00']) {
        const next = await b.addWorkingDoctor(clinic);
        await b.bookOnline(account.token, next, at(time), mine).expect(201);
      }
      const last = await b.addWorkingDoctor(clinic);
      expect(
        await errorOf(b.bookOnline(account.token, last, at('09:30'), mine)),
      ).toEqual([409, 'TOO_MANY_APPOINTMENTS']);
    });

    it('changes and cancels an exam in time, and never moves a follow-up', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const account = await p.newAccount(clinic.id);
      const { id, patient } = (
        await b.bookOnline(account.token, doctor, at('09:00'))
      ).body.data;
      sent = [];
      const change = (one: string, startsAt: Date) =>
        t.as(account.token, 'patch', `${MINE}/${one}`).send({ startsAt });
      const cancel = (one: string) =>
        t.as(account.token, 'post', `${MINE}/${one}/cancel`);
      expect(
        (await change(id, at('10:00')).expect(200)).body.data.startsAt,
      ).toBe(at('10:00').toISOString());
      expect(types()).toEqual(['appointmentChanged', 'onlineChanged']);

      const followUp = (
        await b
          .book(clinic.owner, doctor, patient.id, at('09:00'), {
            type: 'followUp',
            reason: 'كلام العيادة',
          })
          .expect(201)
      ).body.data.id;
      const { data } = (await t.as(account.token, 'get', MINE)).body;
      const shown = data.find((row: { id: string }) => row.id === followUp);
      expect(shown).toMatchObject({
        canCancel: true,
        canChange: false,
        reason: null,
      });
      expect(await errorOf(change(followUp, at('11:00')))).toEqual([
        409,
        'FOLLOW_UP_FIXED',
      ]);
      await cancel(followUp).expect(204);

      await b.shift(id, new Date(Date.now() + 3 * 3_600_000));
      for (const attempt of [change(id, at('11:00')), cancel(id)]) {
        expect(await errorOf(attempt)).toEqual([409, 'TOO_LATE_TO_CHANGE']);
      }
      await b.shift(id, at('10:00'));
      sent = [];
      await cancel(id).expect(204);
      expect(types()).toEqual(['onlineCancelled']);
      expect(await canOpen(doctor.token, patient.id)).toBe(false);
      expect(await errorOf(cancel(id))).toEqual([409, 'APPOINTMENT_CLOSED']);
    });
  });

  describe('messages', () => {
    it('tells the patient and the staff the clinic and the time only', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const manager = await t.addUser(clinic.owner, clinic.id, MANAGER);
      const elsewhere = await t.addUser(clinic.owner, clinic.branchId, MANAGER);
      const account = await p.newAccount(clinic.id);
      const person = b.person({ name: 'اسم المريض' });
      await b
        .bookOnline(account.token, doctor, at('09:00'), {
          person,
          reason: 'سبب',
        })
        .expect(201);
      const toPatient = sent.filter(({ type }) => type === 'appointmentBooked');
      expect(
        toPatient.map(({ to, only }) => [to.accountId, to.phone, only]),
      ).toEqual([
        [account.id, undefined, ['email', 'push']],
        [undefined, person.phone, ['sms']],
      ]);
      const staff = sent
        .filter(({ type }) => type === 'onlineBooked')
        .map(({ to }) => to.accountId!);
      expect(staff.sort()).toEqual(
        [doctor.id, clinic.ownerId, manager.id].sort(),
      );
      expect(staff).not.toContain(elsewhere.id);
      for (const { params } of sent.filter(({ type }) =>
        /^(appointment|online)/.test(type),
      )) {
        expect(Object.keys(params!).sort()).toEqual(['clinic', 'when']);
        expect(JSON.stringify(params)).not.toMatch(/طبيب|المريض|سبب/);
      }
    });

    it('reminds once in the hour before, even when the job runs twice', async () => {
      const { clinic, doctor } = await clinicWithDoctor();
      const second = await b.addWorkingDoctor(clinic);
      const patient = await p.newPatient(clinic.owner);
      const book = async (one: Doctor, time: string) =>
        (await b.book(clinic.owner, one, patient.id, at(time)).expect(201)).body
          .data.id as string;
      const [due, cancelled, later] = [
        await book(doctor, '09:00'),
        await book(second, '10:00'),
        await book(doctor, '11:00'),
      ];
      const reminders = t.app.get(AppointmentRemindersService);
      const reminded = async () => {
        sent = [];
        await Promise.all([reminders.sendDue(), reminders.sendDue()]);
        return sent.filter(
          ({ type, to }) =>
            type === 'appointmentReminder' && to.phone === patient.phone,
        ).length;
      };
      expect(await reminded()).toBe(0);
      const minutes = (count: number) => new Date(Date.now() + count * 60_000);
      await post(clinic.owner, cancelled, 'cancel', { reason: 'x' });
      await b.shift(cancelled, minutes(20));
      await b.shift(later, minutes(90));
      await b.shift(due, minutes(50));
      expect(await reminded()).toBe(1);
      expect(await reminded()).toBe(0);

      // Moved: it is due again, before the new time.
      await patch(clinic.owner, due, { startsAt: at('09:30') }).expect(200);
      expect(await reminded()).toBe(0);
      await b.shift(due, minutes(10));
      expect(await reminded()).toBe(1);

      // The confirmation of one so near is enough.
      const near = await b
        .book(clinic.owner, second, patient.id, minutes(45), {
          allowOutsideHours: true,
          minutes: 5,
        })
        .expect(201);
      expect(near.body.data.isOutsideHours).toBeTypeOf('boolean');
      expect(await reminded()).toBe(0);
      // One that has passed is not reminded of.
      await b.shift(later, minutes(-60));
      expect(await reminded()).toBe(0);
    });
  });
});
