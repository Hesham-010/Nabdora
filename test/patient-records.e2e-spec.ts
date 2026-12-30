import { createHash } from 'node:crypto';
import type { InMemoryDisk } from '@nestjs/storage';
import sharp from 'sharp';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';
import { clinicPatients, idsOf, PATIENTS } from './support/clinic-patients.js';

const PDF = Buffer.from('%PDF-1.4 a lab result');
const TEXTS = '/dashboard/platform/consent-texts';

describe('Medical history, files, consents and merging (e2e)', () => {
  let t: ClinicApp;
  let p: ReturnType<typeof clinicPatients>;
  let png: Buffer;
  let log = '';

  beforeAll(async () => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((text) => {
        log += String(text);
        return true;
      });
    }
    t = await startClinicApp();
    p = clinicPatients(t);
    png = await sharp({
      create: { width: 900, height: 600, channels: 3, background: '#0af' },
    })
      .png()
      .toBuffer();
  });
  afterAll(async () => {
    await t.close();
    vi.restoreAllMocks();
  });

  const history = (id: string) => `${PATIENTS}/${id}/medical-history`;
  const addItem = (token: string, id: string, data: object = {}) =>
    t
      .as(token, 'post', `${history(id)}/items`)
      .send({ section: 'allergy', name: 'بنسلين', ...data });
  const section = (
    { body }: { body: { data: { sections: any[] } } },
    name = 'allergy',
  ) => body.data.sections.find((one) => one.section === name);
  const upload = (
    token: string,
    id: string,
    file = png,
    fields: Record<string, string> = {},
    name = 'a.png',
  ) => {
    const test = t
      .as(token, 'post', `${PATIENTS}/${id}/files`)
      .attach('file', file, name);
    const all = { kind: 'xray', title: 'أشعة', ...fields };
    for (const [key, value] of Object.entries(all)) test.field(key, value);
    return test;
  };
  const uploaded = async (...args: Parameters<typeof upload>) =>
    (await upload(...args).expect(201)).body.data.id as string;
  const open = (token: string, path: string) =>
    t.as(token, 'get', path).buffer(true).parse(binary);
  const consent = (token: string, id: string, fields: object = {}) => {
    const test = t
      .as(token, 'post', `${PATIENTS}/${id}/consents`)
      .attach('file', png, 'paper.png');
    const all = {
      signedBy: 'patient',
      signerName: 'منى',
      signedOn: '2026-01-01',
      ...fields,
    };
    for (const [key, value] of Object.entries(all)) test.field(key, value);
    return test;
  };

  describe('medical history', () => {
    it('tells "not asked" from "none"', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const read = () => t.as(a.owner, 'get', history(id)).expect(200);
      const answer = (state: string) =>
        t
          .as(a.owner, 'patch', history(id))
          .send({ sections: { allergy: state } });

      expect(section(await read()).state).toBe('notAsked');
      expect(section(await answer('none')).state).toBe('none');
      expect(section(await read(), 'chronic').state).toBe('notAsked');

      const added = await addItem(a.owner, id).expect(201);
      expect(section(added)).toMatchObject({ state: 'hasItems' });
      expect(await errorOf(answer('none'))).toEqual([409, 'SECTION_HAS_ITEMS']);

      // The item was a mistake, so nobody asked after all.
      const [{ id: itemId }] = section(added).items;
      const voided = await t
        .as(a.owner, 'post', `${history(id)}/items/${itemId}/void`)
        .expect(200);
      expect(section(voided)).toMatchObject({
        state: 'notAsked',
        items: [
          {
            name: 'بنسلين',
            createdBy: { id: a.ownerId },
            voidedBy: { id: a.ownerId },
          },
        ],
      });
      expect(
        await errorOf(
          t.as(a.owner, 'post', `${history(id)}/items/${itemId}/end`),
        ),
      ).toEqual([409, 'ITEM_ALREADY_CLOSED']);
    });

    it('shows an important item at the top of the file until it ends', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const alerts = async () =>
        (await t.as(a.owner, 'get', `${PATIENTS}/${id}`)).body.data.alerts.map(
          ({ name }: { name: string }) => name,
        );
      await addItem(a.owner, id);
      const added = await addItem(a.owner, id, {
        section: 'medication',
        name: 'وارفارين',
        isImportant: true,
      });
      expect(await alerts()).toEqual(['وارفارين']);
      const [{ id: itemId }] = section(added, 'medication').items;
      const ended = await t
        .as(a.owner, 'post', `${history(id)}/items/${itemId}/end`)
        .expect(200);
      expect(section(ended, 'medication').state).toBe('hasItems');
      expect(await alerts()).toEqual([]);
    });

    it('dates the answer about pregnancy, and logs every opening', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const { body } = await t
        .as(a.owner, 'patch', history(id))
        .send({ isPregnant: true, bloodType: 'O-', notes: 'سر' })
        .expect(200);
      expect(body.data).toMatchObject({
        isPregnant: true,
        bloodType: 'O-',
        pregnancyConfirmedOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      });
      await t.as(a.owner, 'get', history(id)).expect(200);
      expect(await p.actionsOf(id)).toEqual([
        'created',
        'historyUpdated',
        'historyOpened',
      ]);
    });

    it('refuses an item of another patient', async () => {
      const a = await t.newClinic();
      const [one, two] = [
        await p.newPatient(a.owner),
        await p.newPatient(a.owner),
      ];
      const [{ id: itemId }] = section(await addItem(a.owner, one.id)).items;
      expect(
        await errorOf(
          t.as(a.owner, 'post', `${history(two.id)}/items/${itemId}/end`),
        ),
      ).toEqual([404, 'NOT_FOUND']);
    });
  });

  describe('files', () => {
    const storageKeys = async (fileId: string) => {
      const [row] = await t.dataSource.query(
        'SELECT storage_key, preview_storage_key FROM patient_files WHERE id = $1',
        [fileId],
      );
      return [row.storage_key, row.preview_storage_key] as string[];
    };
    const stored = async (disk: InMemoryDisk, key: string) =>
      Buffer.concat(await (await disk.get(key)).body.toArray());

    it('stores it encrypted, and returns it exactly as it came', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const added = await upload(a.owner, id).expect(201);
      expect(JSON.stringify(added.body)).not.toMatch(/https?:|private\//);
      const fileId = added.body.data.id;
      const path = `${PATIENTS}/${id}/files/${fileId}`;

      const [key, previewKey] = await storageKeys(fileId);
      for (const name of [key, previewKey]) {
        const bytes = await stored(t.disk, name);
        expect(bytes.includes(Buffer.from('PNG'))).toBe(false);
        expect(bytes.includes(Buffer.from('WEBP'))).toBe(false);
      }
      const opened = await open(a.owner, path).expect(200);
      expect(hash(opened.body)).toBe(hash(png));
      expect(opened.headers).toMatchObject({
        'content-type': 'image/png',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      });
      const preview = await open(a.owner, `${path}?preview=true`).expect(200);
      expect((await sharp(preview.body).metadata()).width).toBe(400);
      expect(await p.actionsOf(id)).toEqual([
        'created',
        'fileAdded',
        'fileOpened',
        'filePreviewed',
      ]);

      const changed = await stored(t.disk, key);
      changed[changed.length - 1] ^= 1;
      await t.disk.put(key, changed);
      expect(await errorOf(t.as(a.owner, 'get', path))).toEqual([
        409,
        'FILE_DAMAGED',
      ]);
    });

    it('takes a PDF for download only, and refuses HTML with its name', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const pdf = await uploaded(a.owner, id, PDF, { kind: 'lab' }, 'a.pdf');
      const path = `${PATIENTS}/${id}/files/${pdf}`;
      const opened = await open(a.owner, path).expect(200);
      expect(opened.headers['content-disposition']).toBe(
        `attachment; filename="${pdf}.pdf"`,
      );
      expect(
        await errorOf(t.as(a.owner, 'get', `${path}?preview=true`)),
      ).toEqual([404, 'NOT_FOUND']);

      const html = Buffer.from('<script>alert(1)</script>');
      expect(await errorOf(upload(a.owner, id, html, {}, 'a.pdf'))).toEqual([
        415,
        'PATIENT_FILE_TYPE_NOT_ALLOWED',
      ]);
      expect(
        await errorOf(
          upload(a.owner, id, Buffer.alloc(20 * 1024 * 1024 + 1), {}, 'a.pdf'),
        ),
      ).toEqual([413, 'PAYLOAD_TOO_LARGE']);
      expect(
        await errorOf(upload(a.owner, id, png, { kind: 'consent' })),
      ).toEqual([400, 'VALIDATION_ERROR']);
    });

    it('hides a deleted file and keeps it in the storage', async () => {
      const a = await t.newClinic();
      const doctor = await p.addDoctor(a);
      const { id } = await p.newPatient(doctor.token);
      const fileId = await uploaded(doctor.token, id);
      const path = `${PATIENTS}/${id}/files`;
      expect(
        await errorOf(t.as(doctor.token, 'delete', `${path}/${fileId}`)),
      ).toEqual([403, 'FORBIDDEN']);
      const [key] = await storageKeys(fileId);
      await t.as(a.owner, 'delete', `${path}/${fileId}`).expect(204);
      expect(idsOf(await t.as(a.owner, 'get', path))).toEqual([]);
      expect(await errorOf(t.as(a.owner, 'get', `${path}/${fileId}`))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      expect(await t.disk.exists(key)).toBe(true);
    });

    it('stops at the space of the clinic, and leaves nothing behind', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      for (const n of [1, 2, 3]) {
        await t.dataSource.query(
          `INSERT INTO patient_files (clinic_id, patient_id, kind, title, mime_type, size_bytes, storage_key, uploaded_by, deleted_at)
           VALUES ($1, $2, 'xray', 'x', 'image/png', $3, $4, $5, now())`,
          [a.id, id, Math.floor((5 * 1024 ** 3) / 3), `${id}-${n}`, a.ownerId],
        );
      }
      expect(await errorOf(upload(a.owner, id))).toEqual([409, 'STORAGE_FULL']);
    });

    it('is refused by the database to a patient of another clinic', async () => {
      const [a, b] = [await t.newClinic(), await t.newClinic()];
      const { id } = await p.newPatient(a.owner);
      await expect(
        t.dataSource.query(
          `INSERT INTO patient_medical_items (clinic_id, patient_id, section, name, created_by)
           VALUES ($1, $2, 'allergy', 'x', $3)`,
          [b.id, id, b.ownerId],
        ),
      ).rejects.toThrow('foreign key');
    });
  });

  describe('consents', () => {
    const addText = (n: number) =>
      t
        .as(t.admin, 'post', TEXTS)
        .send({ bodyAr: `نص ${n} لـ{clinic}`, bodyEn: `Text ${n} {clinic}` })
        .expect(201);

    it('ties each to the text it was signed on', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const print = () => t.as(a.owner, 'get', `${PATIENTS}/consent-text`);
      const hasConsent = async () =>
        (await t.as(a.owner, 'get', `${PATIENTS}/${id}`)).body.data.hasConsent;

      expect(await errorOf(print())).toEqual([409, 'CONSENT_TEXT_MISSING']);
      expect(await errorOf(consent(a.owner, id))).toEqual([
        409,
        'CONSENT_TEXT_MISSING',
      ]);
      await addText(1);
      expect((await print()).body.data).toMatchObject({
        version: 1,
        bodyAr: 'نص 1 لـعيادة',
        bodyEn: 'Text 1 عيادة',
      });
      expect(await hasConsent()).toBe(false);
      const { body } = await consent(a.owner, id).expect(201);
      expect(body.data).toMatchObject([
        { version: 1, signedBy: 'patient', recordedBy: { id: a.ownerId } },
      ]);
      expect(await hasConsent()).toBe(true);

      await addText(2);
      const path = `${PATIENTS}/${id}/consents`;
      expect((await t.as(a.owner, 'get', path)).body.data[0].version).toBe(1);
      expect((await print()).body.data.version).toBe(2);
      await expect(
        t.dataSource.query(`UPDATE consent_texts SET body_ar = 'x'`),
      ).rejects.toThrow('never changed');
      expect(await errorOf(t.as(a.owner, 'post', TEXTS).send({}))).toEqual([
        403,
        'FORBIDDEN',
      ]);

      // The paper opens from here, and is not among the x-rays.
      const paper = `${path}/${body.data[0].id}/file`;
      expect(hash((await open(a.owner, paper).expect(200)).body)).toBe(
        hash(png),
      );
      const files = await t.as(a.owner, 'get', `${PATIENTS}/${id}/files`);
      expect(files.body.data).toEqual([]);
      const [{ file_id: fileId }] = await t.dataSource.query(
        'SELECT file_id FROM patient_consents WHERE patient_id = $1',
        [id],
      );
      for (const method of ['get', 'delete'] as const) {
        expect(
          await errorOf(
            t.as(a.owner, method, `${PATIENTS}/${id}/files/${fileId}`),
          ),
        ).toEqual([404, 'NOT_FOUND']);
      }

      const withdrawn = await t
        .as(a.owner, 'post', `${path}/${body.data[0].id}/withdraw`)
        .expect(200);
      expect(withdrawn.body.data[0].withdrawnBy.id).toBe(a.ownerId);
      expect(await hasConsent()).toBe(false);
    });

    it('needs the guardian under 15, and the paper', async () => {
      const a = await t.newClinic();
      await addText(3);
      const { id } = await p.newPatient(a.owner, {
        birthDate: '2015-01-01',
        guardianName: 'علي',
        guardianRelation: 'الأب',
        guardianPhone: t.newPhone(),
      });
      expect(await errorOf(consent(a.owner, id))).toEqual([
        400,
        'CONSENT_NEEDS_GUARDIAN',
      ]);
      expect(
        await errorOf(
          t.as(a.owner, 'post', `${PATIENTS}/${id}/consents`).send({
            signedBy: 'guardian',
            signerName: 'علي',
            signedOn: '2026-01-01',
          }),
        ),
      ).toEqual([400, 'FILE_REQUIRED']);
      await consent(a.owner, id, { signedBy: 'guardian' }).expect(201);
    });
  });

  describe('merging', () => {
    const merge = (token: string, id: string, duplicateId: string) =>
      t.as(token, 'post', `${PATIENTS}/${id}/merge`).send({ duplicateId });

    it('moves everything, and points the duplicate to the right file', async () => {
      const a = await t.newClinic();
      const doctor = await p.addDoctor(a);
      const kept = await p.newPatient(a.owner);
      const gone = await p.newPatient(a.owner, { clinicId: a.branchId });
      for (const { id } of [kept, gone]) {
        await t
          .as(a.owner, 'post', `${PATIENTS}/${id}/doctors`)
          .send({ userId: doctor.id })
          .expect(204);
      }
      const account = await p.newAccount(a.id, kept.id, gone.id);
      await t
        .as(a.owner, 'patch', history(kept.id))
        .send({ bloodType: 'A+', sections: { allergy: 'none' } });
      await t.as(a.owner, 'patch', history(gone.id)).send({
        bloodType: 'O+',
        smoking: 'never',
        sections: { chronic: 'none' },
      });
      await addItem(a.owner, gone.id);
      const fileId = await uploaded(a.owner, gone.id);
      await consent(a.owner, gone.id).expect(201);

      await merge(a.owner, kept.id, gone.id).expect(204);

      const merged = await t.as(a.owner, 'get', history(kept.id)).expect(200);
      expect(merged.body.data).toMatchObject({
        bloodType: 'A+',
        smoking: 'never',
      });
      expect(section(merged)).toMatchObject({
        state: 'hasItems',
        items: [{ name: 'بنسلين' }],
      });
      expect(section(merged, 'chronic').state).toBe('none');
      const files = await t.as(a.owner, 'get', `${PATIENTS}/${kept.id}/files`);
      expect(idsOf(files)).toEqual([fileId]);
      const doctors = await t.as(
        a.owner,
        'get',
        `${PATIENTS}/${kept.id}/doctors`,
      );
      expect(doctors.body.data).toHaveLength(1);
      const mine = await t.as(account.token, 'get', '/website/my-files');
      expect(idsOf(mine)).toEqual([kept.id]);

      const { body } = await t.as(a.owner, 'get', `${PATIENTS}/${gone.id}`);
      expect(body.data).toMatchObject({
        mergedIntoId: kept.id,
        canChange: false,
      });
      expect(
        await errorOf(t.as(a.owner, 'post', `${PATIENTS}/${gone.id}/restore`)),
      ).toEqual([409, 'PATIENT_MERGED']);
      expect(await errorOf(merge(a.owner, kept.id, gone.id))).toEqual([
        409,
        'PATIENT_MERGED',
      ]);
      expect(await errorOf(merge(a.owner, kept.id, kept.id))).toEqual([
        409,
        'CANNOT_MERGE_SELF',
      ]);
    });

    it('changes nothing when it fails in the middle', async () => {
      const a = await t.newClinic();
      const kept = await p.newPatient(a.owner);
      const gone = await p.newPatient(a.owner);
      await addItem(a.owner, gone.id);
      await t.as(a.owner, 'patch', history(gone.id)).send({ bloodType: 'O+' });
      await t.dataSource.query(
        `CREATE FUNCTION fail_links() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no'; END $$`,
      );
      await t.dataSource.query(
        `CREATE TRIGGER fail_links BEFORE UPDATE ON patients FOR EACH ROW
         WHEN (NEW.merged_into_id IS NOT NULL) EXECUTE FUNCTION fail_links()`,
      );
      try {
        expect((await merge(a.owner, kept.id, gone.id)).status).toBe(500);
      } finally {
        await t.dataSource.query('DROP FUNCTION fail_links CASCADE');
      }
      const [left, right] = await Promise.all(
        [kept, gone].map(({ id }) => t.as(a.owner, 'get', history(id))),
      );
      expect(left.body.data.bloodType).toBeNull();
      expect(section(left).items).toEqual([]);
      expect(section(right).items).toHaveLength(1);
    });

    it('is for whoever has the permission and sees both', async () => {
      const a = await t.newClinic();
      const branch = await t.addUser(a.owner, a.branchId, 'مدير الفرع');
      const own = await p.newPatient(branch.token);
      const other = await p.newPatient(a.owner);
      expect(await errorOf(merge(branch.token, own.id, other.id))).toEqual([
        403,
        'FORBIDDEN',
      ]);
      await p.setRole(a.id, 'مدير الفرع', [
        'patients.view',
        'patients.viewAll',
        'patients.merge',
      ]);
      expect(await errorOf(merge(branch.token, own.id, other.id))).toEqual([
        404,
        'NOT_FOUND',
      ]);
    });
  });

  describe('the patient on the website', () => {
    it('sees their own files only, without what the staff keeps', async () => {
      const a = await t.newClinic();
      const doctor = await p.addDoctor(a, a.id, 'د. هالة');
      const patient = await p.newPatient(doctor.token, {
        adminNotes: 'ملاحظة داخلية',
      });
      const child = await p.newPatient(a.owner, { name: 'علي' });
      const stranger = await p.newPatient(a.owner, { name: 'غريب' });
      const account = await p.newAccount(a.id, patient.id, child.id);
      const mine = '/website/my-files';
      const get = (path: string) => t.as(account.token, 'get', path);

      const list = await get(mine).expect(200);
      expect(idsOf(list)).toEqual([patient.id, child.id]);
      expect(list.body.data[0]).toMatchObject({
        clinic: { id: a.id, name: 'عيادة' },
        doctors: [{ name: 'د. هالة' }],
      });
      expect(JSON.stringify(list.body)).not.toMatch(/داخلية|\+20/);

      await addItem(doctor.token, patient.id);
      const wrong = await addItem(doctor.token, patient.id, { name: 'خطأ' });
      const wrongId = section(wrong).items[1].id;
      await t
        .as(
          doctor.token,
          'post',
          `${history(patient.id)}/items/${wrongId}/void`,
        )
        .expect(200);
      const read = await get(`${mine}/${patient.id}/medical-history`);
      expect(
        section(read).items.map(({ name }: { name: string }) => name),
      ).toEqual(['بنسلين']);
      expect(JSON.stringify(read.body)).not.toContain('createdBy');

      const shown = await uploaded(doctor.token, patient.id);
      const hidden = await uploaded(doctor.token, patient.id, png, {
        isHidden: 'true',
      });
      const documents = `${mine}/${patient.id}/documents`;
      expect(idsOf(await get(documents))).toEqual([shown]);
      const opened = await open(account.token, `${documents}/${shown}`);
      expect(hash(opened.body)).toBe(hash(png));
      expect(await errorOf(get(`${documents}/${hidden}`))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      await t
        .as(doctor.token, 'patch', `${PATIENTS}/${patient.id}/files/${hidden}`)
        .send({ isHidden: false })
        .expect(200);
      expect(idsOf(await get(documents))).toHaveLength(2);
      expect((await p.actionsOf(patient.id)).slice(-2)).toEqual([
        'fileUpdated',
        'filesListed',
      ]);

      for (const path of [
        `${mine}/${stranger.id}/medical-history`,
        `${mine}/${stranger.id}/documents`,
        `${mine}/${child.id}/documents/${shown}`,
      ]) {
        expect(await errorOf(get(path)), path).toEqual([404, 'NOT_FOUND']);
      }
      expect(await errorOf(t.as(a.owner, 'get', mine))).toEqual([
        401,
        'UNAUTHORIZED',
      ]);
      expect(await errorOf(get(PATIENTS))).toEqual([401, 'UNAUTHORIZED']);
    });

    it('loses the file at once when the clinic detaches the account', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const account = await p.newAccount(a.id, id);
      const path = `${PATIENTS}/${id}/accounts`;
      const { body } = await t.as(a.owner, 'get', path).expect(200);
      expect(body.data).toMatchObject([
        { accountId: account.id, email: account.email },
      ]);
      await t.as(a.owner, 'delete', `${path}/${account.id}`).expect(204);
      expect(
        await errorOf(
          t.as(account.token, 'get', `/website/my-files/${id}/medical-history`),
        ),
      ).toEqual([404, 'NOT_FOUND']);
    });

    it('needs a confirmed email', async () => {
      const a = await t.newClinic();
      const { id } = await p.newPatient(a.owner);
      const account = await p.newAccount(a.id, id);
      await t.dataSource.query(
        'UPDATE patient_accounts SET email_verified_at = NULL WHERE id = $1',
        [account.id],
      );
      expect(
        await errorOf(t.as(account.token, 'get', '/website/my-files')),
      ).toEqual([403, 'EMAIL_UNVERIFIED']);
    });
  });

  // Last: it reads what every test above left in the log, a failed query included.
  it('leaves nothing about a patient in the log', () => {
    expect(log).toContain('Database error');
    expect(log).not.toMatch(/منى|بنسلين|وارفارين|\+20|أشعة/);
  });
});

const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function binary(
  response: unknown,
  done: (error: Error | null, body: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  const stream = response as NodeJS.ReadableStream;
  stream.on('data', (chunk: Buffer) => chunks.push(chunk));
  stream.on('end', () => done(null, Buffer.concat(chunks)));
}
