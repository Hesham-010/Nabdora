import { randomUUID } from 'node:crypto';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { ConsentText } from '../src/patients/patient.entities.js';
import { ConsentTextsService } from '../src/patients/services/consent-texts.service.js';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';
import { clinicPatients, idsOf, PATIENTS } from './support/clinic-patients.js';

const MANAGER = 'مدير الفرع';

describe('Patients (e2e)', () => {
  let t: ClinicApp;
  let p: ReturnType<typeof clinicPatients>;

  beforeAll(async () => {
    t = await startClinicApp();
    p = clinicPatients(t);
  });
  afterAll(() => t.close());

  const list = (token: string, query = '') =>
    t.as(token, 'get', `${PATIENTS}?limit=100${query}`);
  const seen = async (token: string, query = '') =>
    idsOf(await list(token, query).expect(200)).sort();
  const get = (token: string, id: string) =>
    t.as(token, 'get', `${PATIENTS}/${id}`);
  const follow = (token: string, id: string, userId: string) =>
    t.as(token, 'post', `${PATIENTS}/${id}/doctors`).send({ userId });
  const transfer = (token: string, id: string, clinicId: string) =>
    t.as(token, 'post', `${PATIENTS}/${id}/transfer`).send({ clinicId });
  const lookUp = (token: string, by: object) =>
    t.as(token, 'post', `${PATIENTS}/transfer-lookup`).send(by);

  /** Every route of one patient, with a body that would work. */
  const routes = (id: string, other = id) => {
    const at = `${PATIENTS}/${id}`;
    return [
      ['get', at],
      ['patch', at, { name: 'x' }],
      ['post', `${at}/archive`],
      ['post', `${at}/restore`],
      ['post', `${at}/transfer`, { clinicId: other }],
      ['post', `${at}/merge`, { duplicateId: other }],
      ['get', `${at}/doctors`],
      ['post', `${at}/doctors/${other}/end`],
      ['delete', `${at}/doctors/${other}`],
      ['get', `${at}/accounts`],
      ['delete', `${at}/accounts/${other}`],
      ['get', `${at}/activity`],
      ['get', `${at}/medical-history`],
      ['patch', `${at}/medical-history`, { bloodType: 'A+' }],
      [
        'post',
        `${at}/medical-history/items`,
        { section: 'allergy', name: 'x' },
      ],
      ['post', `${at}/medical-history/items/${other}/end`],
      ['post', `${at}/medical-history/items/${other}/void`],
      ['get', `${at}/files`],
      ['post', `${at}/files`, { kind: 'xray', title: 'x' }],
      ['get', `${at}/files/${other}`],
      ['patch', `${at}/files/${other}`, { title: 'x' }],
      ['delete', `${at}/files/${other}`],
      ['get', `${at}/consents`],
      [
        'post',
        `${at}/consents`,
        { signedBy: 'patient', signerName: 'x', signedOn: '2026-01-01' },
      ],
      ['get', `${at}/consents/${other}/file`],
      ['post', `${at}/consents/${other}/withdraw`],
    ] as ['get' | 'post' | 'patch' | 'delete', string, object?][];
  };

  describe('who sees whom', () => {
    // Without a text, a consent stops before the patient is looked for.
    let text: { mockRestore(): void };
    beforeAll(() => {
      text = vi
        .spyOn(t.app.get(ConsentTextsService), 'current')
        .mockResolvedValue({ id: randomUUID() } as ConsentText);
    });
    afterAll(() => text.mockRestore());

    it('never shows a clinic the patients of another, on any route', async () => {
      const a = await t.newClinic();
      const b = await t.newClinic();
      const patient = await p.newPatient(a.owner);
      const own = await p.newPatient(b.owner);

      expect(await seen(b.owner)).toEqual([own.id]);
      expect(await seen(b.owner, `&clinicId=${a.id}`)).toEqual([]);
      expect(await seen(b.owner, `&search=منى`)).toEqual([own.id]);
      for (const [method, path, body] of routes(patient.id, own.id)) {
        // The place must be the clinic's own, or the 404 would be about it.
        const data = path.endsWith('/transfer') ? { clinicId: b.id } : body;
        expect(
          await errorOf(t.as(b.owner, method, path).send(data)),
          `${method} ${path}`,
        ).toEqual([404, 'NOT_FOUND']);
      }
      // A file cannot take one of another clinic, or move to one.
      expect(
        await errorOf(
          t
            .as(b.owner, 'post', `${PATIENTS}/${own.id}/merge`)
            .send({ duplicateId: patient.id }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
      expect(await errorOf(transfer(b.owner, own.id, a.id))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      expect(
        (await lookUp(b.owner, { phone: patient.phone })).body.data,
      ).toEqual([]);
      expect(await p.actionsOf(patient.id)).toEqual(['created']);
    });

    it('refuses the super admin everywhere', async () => {
      const a = await t.newClinic();
      const patient = await p.newPatient(a.owner);
      const all = [
        ['get', PATIENTS],
        ['get', `${PATIENTS}/consent-text`],
        ['post', PATIENTS, {}],
        ['post', `${PATIENTS}/transfer-lookup`, { fileNumber: 1 }],
        ...routes(patient.id, a.id),
      ] as ['get' | 'post' | 'patch' | 'delete', string, object?][];
      for (const [method, path, body] of all) {
        expect(
          await errorOf(t.as(t.admin, method, path).send(body)),
          `${method} ${path}`,
        ).toEqual([403, 'FORBIDDEN']);
      }
    });

    it('shows a branch its own, and the main clinic everyone with the branch', async () => {
      const a = await t.newClinic();
      const main = await t.addUser(a.owner, a.id, MANAGER);
      const branch = await t.addUser(a.owner, a.branchId, MANAGER);
      const atMain = await p.newPatient(main.token);
      const atBranch = await p.newPatient(branch.token);

      expect(await seen(branch.token)).toEqual([atBranch.id]);
      expect(await seen(main.token)).toEqual([atMain.id, atBranch.id].sort());
      expect(await seen(main.token, `&clinicId=${a.branchId}`)).toEqual([
        atBranch.id,
      ]);
      expect((await get(main.token, atBranch.id)).body.data.clinic).toEqual({
        id: a.branchId,
        nameAr: 'فرع',
        nameEn: null,
      });
      for (const [method, path, body] of routes(atMain.id, atBranch.id)) {
        if (path.endsWith('/transfer')) continue; // needs no sight, that is its job
        const [status] = await errorOf(
          t.as(branch.token, method, path).send(body),
        );
        // merge and activity are not a manager's.
        expect([403, 404], `${method} ${path}`).toContain(status);
      }
      expect(await errorOf(get(branch.token, atMain.id))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      // A branch opens files in itself only; the main clinic anywhere.
      expect(await errorOf(p.add(branch.token, { clinicId: a.id }))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      await p.add(main.token, { clinicId: a.branchId }).expect(201);

      const all = ['patients.view', 'patients.viewAll', 'branches.viewAll'];
      await p.setRole(a.id, MANAGER, all);
      expect(await seen(branch.token)).toHaveLength(3);
    });

    it('shows a doctor only the patients they follow or followed', async () => {
      const a = await t.newClinic();
      const doctor = await p.addDoctor(a);
      const other = await p.newPatient(a.owner);
      const mine = await p.newPatient(doctor.token, { name: 'سارة' });
      const followed = await p.newPatient(a.owner, { clinicId: a.branchId });

      expect(await seen(doctor.token)).toEqual([mine.id]);
      expect(await seen(doctor.token, '&search=منى')).toEqual([]);
      expect(await seen(doctor.token, '&fileNumber=1')).toEqual([]);
      for (const [method, path, body] of routes(other.id, mine.id)) {
        const [status] = await errorOf(
          t.as(doctor.token, method, path).send(body),
        );
        expect([403, 404], `${method} ${path}`).toContain(status);
      }
      for (const path of ['', '/medical-history', '/files', '/consents']) {
        expect(
          await errorOf(
            t.as(doctor.token, 'get', `${PATIENTS}/${other.id}${path}`),
          ),
        ).toEqual([404, 'NOT_FOUND']);
      }
      expect(await errorOf(follow(doctor.token, other.id, doctor.id))).toEqual([
        403,
        'FORBIDDEN',
      ]);

      // In any branch.
      await follow(a.owner, followed.id, doctor.id).expect(204);
      expect(await seen(doctor.token)).toEqual([mine.id, followed.id].sort());
      await t
        .as(doctor.token, 'patch', `${PATIENTS}/${followed.id}`)
        .send({ adminNotes: 'x' })
        .expect(200);
    });

    it('lets a former doctor read, and closes the file to one added by mistake', async () => {
      const a = await t.newClinic();
      const doctor = await p.addDoctor(a);
      const patient = await p.newPatient(a.owner);
      const at = `${PATIENTS}/${patient.id}`;
      await follow(a.owner, patient.id, doctor.id).expect(204);
      expect(await errorOf(follow(a.owner, patient.id, doctor.id))).toEqual([
        409,
        'DOCTOR_ALREADY_FOLLOWS',
      ]);

      await t.as(a.owner, 'post', `${at}/doctors/${doctor.id}/end`).expect(204);
      const { body } = await get(doctor.token, patient.id).expect(200);
      expect(body.data.canChange).toBe(false);
      await t.as(doctor.token, 'get', `${at}/medical-history`).expect(200);
      for (const [method, path, data] of [
        ['patch', at, { name: 'x' }],
        ['patch', `${at}/medical-history`, { smoking: 'never' }],
        [
          'post',
          `${at}/medical-history/items`,
          { section: 'allergy', name: 'x' },
        ],
        ['post', `${at}/files`, { kind: 'xray', title: 'x' }],
      ] as const) {
        expect(
          await errorOf(t.as(doctor.token, method, path).send(data)),
          path,
        ).toEqual([403, 'PATIENT_READ_ONLY']);
      }

      await t.as(a.owner, 'delete', `${at}/doctors/${doctor.id}`).expect(204);
      expect(await errorOf(get(doctor.token, patient.id))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      const doctors = await t.as(a.owner, 'get', `${at}/doctors`).expect(200);
      expect(doctors.body.data).toEqual([]);
    });

    it('accepts only an active doctor of the same clinic', async () => {
      const a = await t.newClinic();
      const b = await t.newClinic();
      const patient = await p.newPatient(a.owner);
      const staff = await t.addUser(a.owner, a.id, MANAGER);
      const stranger = await p.addDoctor(b);
      const disabled = await p.addDoctor(a);
      await t
        .as(a.owner, 'post', `/dashboard/users/${disabled.id}/disable`)
        .expect(204);
      for (const { id } of [staff, stranger, disabled]) {
        expect(await errorOf(follow(a.owner, patient.id, id))).toEqual([
          409,
          'NOT_A_DOCTOR',
        ]);
      }
    });

    it('hides the contact details without patients.viewContact', async () => {
      const a = await t.newClinic();
      const doctor = await p.addDoctor(a);
      const phone = t.newPhone();
      const patient = await p.newPatient(doctor.token, {
        phone,
        address: 'شارع 9',
      });
      const contact = ['phone', 'secondPhone', 'address', 'guardianPhone'];
      const details = (await get(doctor.token, patient.id)).body.data;
      const [item] = (await list(doctor.token)).body.data;
      for (const key of contact) {
        expect(patient).not.toHaveProperty(key);
        expect(details).not.toHaveProperty(key);
        expect(item).not.toHaveProperty(key);
      }
      expect(await seen(doctor.token, `&search=${phone.slice(4)}`)).toEqual([]);
      expect(await seen(a.owner, `&search=${phone.slice(4)}`)).toEqual([
        patient.id,
      ]);
      expect((await get(a.owner, patient.id)).body.data).toMatchObject({
        phone,
        address: 'شارع 9',
      });
      // What they do not see, they do not overwrite.
      expect(
        await errorOf(
          t
            .as(doctor.token, 'patch', `${PATIENTS}/${patient.id}`)
            .send({ phone: null }),
        ),
      ).toEqual([403, 'FORBIDDEN']);
    });

    it('keeps the medical part from a role that has none of it', async () => {
      const a = await t.newClinic();
      const { token } = await t.addUser(a.owner, a.id, MANAGER);
      await p.setRole(a.id, MANAGER, [
        'patients.view',
        'patients.viewAll',
        'patients.create',
        'patients.update',
      ]);
      const patient = await p.newPatient(token);
      expect((await get(token, patient.id)).body.data).not.toHaveProperty(
        'alerts',
      );
      for (const [method, path, body] of routes(patient.id)) {
        if (!/medical-history|files/.test(path)) continue;
        expect(
          await errorOf(t.as(token, method, path).send(body)),
          `${method} ${path}`,
        ).toEqual([403, 'FORBIDDEN']);
      }
    });
  });

  describe('data', () => {
    it('gives numbers in order, one sequence for the clinic and its branches', async () => {
      const a = await t.newClinic();
      const added = await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          p.newPatient(a.owner, index % 2 ? { clinicId: a.branchId } : {}),
        ),
      );
      expect(
        added.map(({ fileNumber }) => fileNumber).sort((x, y) => x - y),
      ).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
    });

    it('adds the same patient once, even at the same moment', async () => {
      const a = await t.newClinic();
      const phone = t.newPhone();
      const results = await Promise.all(
        [1, 2].map(() => p.add(a.owner, { phone })),
      );
      expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);

      const again = { phone, name: 'مني  علي' };
      const refused = await p.add(a.owner, again).set('x-lang', 'en');
      expect(refused.body.code).toBe('POSSIBLE_DUPLICATE');
      expect(refused.body.message).toContain('file number 1.');
      // Her child, with her phone, and someone who really has the same name.
      await p.add(a.owner, { phone, name: 'علي' }).expect(201);
      const twin = await p.newPatient(a.owner, { ...again, isNewPerson: true });
      expect(twin.fileNumber).toBe(3);
    });

    it('tells a branch that the patient is in another, and a doctor to ask', async () => {
      const a = await t.newClinic();
      const branch = await t.addUser(a.owner, a.branchId, MANAGER);
      const doctor = await p.addDoctor(a);
      const phone = t.newPhone();
      await p.newPatient(a.owner, { phone });

      expect(await errorOf(p.add(branch.token, { phone }))).toEqual([
        409,
        'PATIENT_IN_ANOTHER_BRANCH',
      ]);
      for (const isNewPerson of [false, true]) {
        expect(
          await errorOf(p.add(doctor.token, { phone, isNewPerson })),
        ).toEqual([409, 'PATIENT_ALREADY_REGISTERED']);
      }
      await p.add(branch.token, { phone, isNewPerson: true }).expect(201);
    });

    it('asks for a guardian under 18, and for one phone at least', async () => {
      const a = await t.newClinic();
      const guardian = {
        guardianName: 'علي',
        guardianRelation: 'الأب',
        guardianPhone: t.newPhone(),
      };
      const child = { birthDate: '2020-01-01', phone: undefined };
      const refused = async (data: object) =>
        (await errorOf(p.add(a.owner, data)))[1];

      expect(await refused(child)).toBe('GUARDIAN_REQUIRED');
      expect(
        await refused({ ...child, ...guardian, guardianRelation: null }),
      ).toBe('GUARDIAN_REQUIRED');
      expect(await refused({ phone: undefined })).toBe(
        'PATIENT_PHONE_REQUIRED',
      );
      expect(await refused({ birthDate: '2090-01-01' })).toBe('DATE_IN_FUTURE');
      expect(await refused({ birthDate: '1990-02-30' })).toBe(
        'VALIDATION_ERROR',
      );
      const { id } = await p.newPatient(a.owner, { ...child, ...guardian });
      expect(
        await errorOf(
          t
            .as(a.owner, 'patch', `${PATIENTS}/${id}`)
            .send({ guardianPhone: null }),
        ),
      ).toEqual([400, 'GUARDIAN_REQUIRED']);
    });

    it('searches and filters', async () => {
      const a = await t.newClinic();
      const ahmed = await p.newPatient(a.owner, {
        name: 'أحمد عبدالله',
        gender: 'male',
        oldFileNumber: 'K-77',
      });
      await p.newPatient(a.owner);
      for (const query of [
        '&search=احمد',
        '&search=k-77',
        '&gender=male',
        '&fileNumber=1',
      ]) {
        expect(await seen(a.owner, query), query).toEqual([ahmed.id]);
      }
      expect(await seen(a.owner, '&createdFrom=2099-01-01')).toEqual([]);
    });

    it('logs names of changed fields only, and nothing when nothing changed', async () => {
      const a = await t.newClinic();
      const patient = await p.newPatient(a.owner);
      const at = `${PATIENTS}/${patient.id}`;
      for (const address of ['شارع سري', 'شارع سري']) {
        await t.as(a.owner, 'patch', at).send({ address }).expect(200);
      }
      const { body } = await t
        .as(a.owner, 'get', `${at}/activity?action=updated`)
        .expect(200);
      expect(body.meta.total).toBe(1);
      expect(body.data[0]).toMatchObject({
        fields: ['address'],
        user: { id: a.ownerId, nameAr: 'مالك' },
      });
      expect(JSON.stringify(body)).not.toContain('سري');
      await expect(
        t.dataSource.query(
          'DELETE FROM patient_activity WHERE patient_id = $1',
          [patient.id],
        ),
      ).rejects.toThrow('never changed');
      const manager = await t.addUser(a.owner, a.id, MANAGER);
      expect(
        await errorOf(t.as(manager.token, 'get', `${at}/activity`)),
      ).toEqual([403, 'FORBIDDEN']);
    });

    it('archives and restores', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      await t.as(a.owner, 'post', `${PATIENTS}/${id}/archive`).expect(204);
      expect(await seen(a.owner)).toEqual([]);
      expect(await seen(a.owner, '&archived=true')).toEqual([id]);
      expect(
        await errorOf(
          t.as(a.owner, 'patch', `${PATIENTS}/${id}`).send({ name: 'x' }),
        ),
      ).toEqual([409, 'PATIENT_ARCHIVED']);
      expect((await get(a.owner, id)).body.data.canChange).toBe(false);
      await t.as(a.owner, 'post', `${PATIENTS}/${id}/restore`).expect(204);
      expect(await seen(a.owner)).toEqual([id]);
      expect(await p.actionsOf(id)).toEqual([
        'created',
        'archived',
        'opened',
        'restored',
      ]);
    });
  });

  describe('transfer', () => {
    it('opens the file to the new branch and closes it to the old one', async () => {
      const a = await t.newClinic();
      const old = await t.addUser(a.owner, a.id, MANAGER);
      await p.setRole(a.id, MANAGER, [
        'patients.view',
        'patients.viewAll',
        'patients.create',
        'patients.transfer',
      ]);
      const branch = await t.addUser(a.owner, a.branchId, MANAGER);
      const [{ id: second }] = await t.dataSource.query(
        `INSERT INTO clinics (parent_id, name_ar) VALUES ($1, 'فرع 2') RETURNING id`,
        [a.id],
      );
      const other = await t.addUser(a.owner, second, MANAGER);
      const doctor = await p.addDoctor(a, a.branchId);
      const phone = t.newPhone();
      const patient = await p.newPatient(branch.token, { phone });
      await follow(a.owner, patient.id, doctor.id).expect(204);

      // Nothing but these, and only for the whole number.
      const found = await lookUp(other.token, { phone });
      expect(found.status).toBe(200);
      const card = {
        id: patient.id,
        fileNumber: patient.fileNumber,
        name: 'منى علي',
        clinic: { id: a.branchId, nameAr: 'فرع', nameEn: null },
      };
      expect(found.body.data).toEqual([card]);
      expect(
        (await lookUp(other.token, { fileNumber: patient.fileNumber })).body
          .data,
      ).toEqual([card]);
      for (const by of [{ phone: phone.slice(0, 9) }, {}]) {
        expect(await errorOf(lookUp(other.token, by))).toEqual([
          400,
          'VALIDATION_ERROR',
        ]);
      }

      // A branch pulls to itself only.
      expect(await errorOf(transfer(other.token, patient.id, a.id))).toEqual([
        403,
        'FORBIDDEN',
      ]);
      const moved = await transfer(other.token, patient.id, second);
      expect(moved.body.data).toEqual({
        ...card,
        clinic: { id: second, nameAr: 'فرع 2', nameEn: null },
      });
      expect(await errorOf(transfer(other.token, patient.id, second))).toEqual([
        409,
        'PATIENT_ALREADY_HERE',
      ]);
      expect((await get(other.token, patient.id)).status).toBe(200);
      expect((await get(branch.token, patient.id)).status).toBe(404);
      expect((await get(old.token, patient.id)).body.data.clinic.nameAr).toBe(
        'فرع 2',
      );
      const read = await get(doctor.token, patient.id).expect(200);
      expect(read.body.data.canChange).toBe(false);

      // The main clinic moves from any place to any place.
      await transfer(old.token, patient.id, a.branchId).expect(200);
      const { body } = await t
        .as(a.owner, 'get', `${PATIENTS}/${patient.id}/activity`)
        .query({ action: 'transferred', sort: 'createdAt' });
      expect(
        body.data.map((row: Record<string, { id: string }>) => [
          row.fromClinic.id,
          row.toClinic.id,
        ]),
      ).toEqual([
        [a.branchId, second],
        [second, a.branchId],
      ]);
    });

    it('needs the permission, in the main clinic too', async () => {
      const a = await t.newClinic();
      const main = await t.addUser(a.owner, a.id, MANAGER);
      const branch = await t.addUser(a.owner, a.branchId, MANAGER);
      const patient = await p.newPatient(a.owner);
      await p.setRole(a.id, MANAGER, ['patients.view', 'patients.viewAll']);
      for (const { token } of [main, branch]) {
        expect(await errorOf(transfer(token, patient.id, a.branchId))).toEqual([
          403,
          'FORBIDDEN',
        ]);
        expect(await errorOf(lookUp(token, { fileNumber: 1 }))).toEqual([
          403,
          'FORBIDDEN',
        ]);
      }
    });

    it('limits the lookups of one user, whatever they look for', async () => {
      const a = await t.newClinic();
      const guard = vi.mocked(ThrottlerGuard.prototype.canActivate);
      guard.mockRestore();
      try {
        for (let n = 1; n <= 30; n++) {
          await lookUp(a.owner, { phone: t.newPhone() }).expect(200);
        }
        expect(await errorOf(lookUp(a.owner, { fileNumber: 1 }))).toEqual([
          429,
          'TOO_MANY_REQUESTS',
        ]);
      } finally {
        vi.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
          true,
        );
      }
    });

    it('ends in one branch when two take the patient at the same moment', async () => {
      const a = await t.newClinic();
      const patient = await p.newPatient(a.owner);
      const [{ id: second }] = await t.dataSource.query(
        `INSERT INTO clinics (parent_id, name_ar) VALUES ($1, 'فرع 2') RETURNING id`,
        [a.id],
      );
      const results = await Promise.all(
        [a.branchId, second].map((place) =>
          transfer(a.owner, patient.id, place),
        ),
      );
      expect(results.map(({ status }) => status)).toEqual([200, 200]);
      expect(await p.actionsOf(patient.id)).toEqual([
        'created',
        'transferred',
        'transferred',
      ]);
    });

    it('is refused by the database to a place of another clinic', async () => {
      const a = await t.newClinic();
      const b = await t.newClinic();
      const patient = await p.newPatient(a.owner);
      await expect(
        t.dataSource.query('UPDATE patients SET clinic_id = $2 WHERE id = $1', [
          patient.id,
          b.branchId,
        ]),
      ).rejects.toThrow('foreign key');
    });
  });
});
