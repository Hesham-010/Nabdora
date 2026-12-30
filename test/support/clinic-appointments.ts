import { addDays, momentOf, today } from '../../src/time/cairo-time.js';
import type { ClinicApp } from './clinic-app.js';
import type { clinicPatients } from './clinic-patients.js';

export const APPOINTMENTS = '/dashboard/appointments';
export const MINE = '/website/my-appointments';

/** A few days from now, so the hour the tests run at never matters. */
export const DAY = addDays(today(), 3);
export const at = (time: string, day = DAY) => momentOf(day, time);

/** Doctors with hours, and ways to book them from both sides. */
export function clinicAppointments(
  t: ClinicApp,
  p: ReturnType<typeof clinicPatients>,
) {
  const mainOf = 'SELECT coalesce(parent_id, id) FROM clinics WHERE id = $1';

  /** 09:00 to 12:00 every day in this place, half an hour each. */
  async function addTimes(
    userId: string,
    placeId: string,
    specialization: string,
    [startsAt, endsAt] = ['09:00', '12:00'],
  ) {
    await t.dataSource.query(
      `WITH doctor AS (
         INSERT INTO clinic_specialization_doctors (clinic_id, clinic_specialization_id, user_id)
         VALUES ((${mainOf}), $2, $3)
         ON CONFLICT (clinic_specialization_id, user_id) DO UPDATE SET user_id = excluded.user_id
         RETURNING id
       )
       INSERT INTO clinic_specialization_times
         (clinic_id, clinic_specialization_doctor_id, user_id, weekday, starts_at, ends_at, slot_minutes)
       SELECT $1, doctor.id, $3, day, $4, $5, 30 FROM doctor, generate_series(0, 6) day`,
      [placeId, specialization, userId, startsAt, endsAt],
    );
  }

  /** A doctor with hours, in a specialization of their own. */
  async function addWorkingDoctor(
    clinic: { id: string; owner: string },
    placeId = clinic.id,
    nameAr = 'طبيب',
  ) {
    const doctor = await p.addDoctor(clinic, placeId, nameAr);
    const [{ id }] = await t.dataSource.query(
      'SELECT clinic_specialization_id AS id FROM clinic_specialization_doctors WHERE user_id = $1',
      [doctor.id],
    );
    await addTimes(doctor.id, placeId, id as string);
    return { ...doctor, placeId, specialization: id as string };
  }
  type Doctor = Awaited<ReturnType<typeof addWorkingDoctor>>;

  const bodyFor = (doctor: Doctor, startsAt: Date) => ({
    clinicId: doctor.placeId,
    clinicSpecializationId: doctor.specialization,
    doctorId: doctor.id,
    startsAt,
  });

  const book = (
    token: string,
    doctor: Doctor,
    patientId: string,
    startsAt: Date,
    data: object = {},
  ) =>
    t.as(token, 'post', APPOINTMENTS).send({
      ...bodyFor(doctor, startsAt),
      patientId,
      type: 'exam',
      ...data,
    });

  const person = (data: object = {}) => ({
    name: 'منى علي',
    phone: t.newPhone(),
    gender: 'female',
    birthDate: '1990-05-01',
    ...data,
  });
  const bookOnline = (
    token: string,
    doctor: Doctor,
    startsAt: Date,
    data: object = { person: person() },
  ) =>
    t.as(token, 'post', MINE).send({ ...bodyFor(doctor, startsAt), ...data });

  /** What time it is for an appointment: moves it, as if days had passed. */
  const shift = (id: string, startsAt: Date) =>
    t.dataSource.query(
      `UPDATE appointments SET starts_at = $2, ends_at = $2::timestamptz + interval '30 minutes',
         work_day = ($2::timestamptz AT TIME ZONE 'Africa/Cairo')::date
       WHERE id = $1`,
      [id, startsAt],
    );

  return { addTimes, addWorkingDoctor, book, person, bookOnline, shift };
}
