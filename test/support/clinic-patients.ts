import type { ClinicApp } from './clinic-app.js';

export const PATIENTS = '/dashboard/patients';

/** Ways to add doctors, patients and website accounts to the clinics of a test. */
export function clinicPatients(t: ClinicApp) {
  const setRole = (clinicId: string, name: string, permissions: string[]) =>
    t.dataSource.query(
      'UPDATE roles SET permissions = $3 WHERE clinic_id = $1 AND name = $2',
      [clinicId, name, permissions],
    );

  /** An account with the doctor role, in a specialization of the clinic. */
  async function addDoctor(
    clinic: { id: string; owner: string },
    placeId = clinic.id,
    nameAr = 'طبيب',
  ) {
    const doctor = await t.addUser(clinic.owner, placeId, 'طبيب', nameAr);
    await makeDoctor(clinic.id, doctor.id);
    return doctor;
  }

  async function makeDoctor(mainClinicId: string, userId: string) {
    await t.dataSource.query(
      `WITH general AS (
         INSERT INTO specializations (name_ar, slug)
         VALUES (gen_random_uuid()::text, 's' || replace(gen_random_uuid()::text, '-', '')) RETURNING id
       ), own AS (
         INSERT INTO clinic_specializations (clinic_id, specialization_id)
         SELECT $1, id FROM general RETURNING id
       )
       INSERT INTO clinic_specialization_doctors (clinic_id, clinic_specialization_id, user_id)
       SELECT $1, id, $2 FROM own`,
      [mainClinicId, userId],
    );
  }

  const add = (token: string, data: object = {}) =>
    t.as(token, 'post', PATIENTS).send({
      name: 'منى علي',
      phone: t.newPhone(),
      gender: 'female',
      birthDate: '1990-05-01',
      ...data,
    });
  const newPatient = async (token: string, data: object = {}) =>
    (await add(token, data).expect(201)).body.data as {
      id: string;
      fileNumber: number;
      phone: string;
    };

  /** A website account with a confirmed email, linked to these patients as a booking will do. */
  async function newAccount(mainClinicId: string, ...patientIds: string[]) {
    const email = `p${Math.random().toString(36).slice(2)}@example.com`;
    const password = 'a good password';
    await t
      .as('', 'post', '/website/auth/sign-up')
      .send({ name: 'حساب', email, password });
    const [{ id }] = (
      await t.dataSource.query(
        'UPDATE patient_accounts SET email_verified_at = now() WHERE email = $1 RETURNING id',
        [email],
      )
    )[0] as { id: string }[];
    for (const patientId of patientIds) {
      await t.dataSource.query(
        'INSERT INTO patient_account_links (clinic_id, patient_id, account_id) VALUES ($1, $2, $3)',
        [mainClinicId, patientId, id],
      );
    }
    const { body } = await t
      .as('', 'post', '/website/auth/sign-in')
      .send({ email, password })
      .expect(200);
    return { id, email, token: body.data.accessToken as string };
  }

  const actionsOf = async (patientId: string) =>
    (
      (await t.dataSource.query(
        'SELECT action FROM patient_activity WHERE patient_id = $1 ORDER BY created_at, id',
        [patientId],
      )) as { action: string }[]
    ).map(({ action }) => action);

  return {
    setRole,
    addDoctor,
    makeDoctor,
    add,
    newPatient,
    newAccount,
    actionsOf,
  };
}

export const idsOf = ({ body }: { body: { data: { id: string }[] } }) =>
  body.data.map(({ id }) => id);
