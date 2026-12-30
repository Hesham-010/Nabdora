import sharp from 'sharp';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';

const BRANCHES = '/dashboard/branches';

describe('Clinics and branches (e2e)', () => {
  let t: ClinicApp;
  let png: Buffer;

  beforeAll(async () => {
    t = await startClinicApp();
    png = await sharp({
      create: { width: 60, height: 40, channels: 3, background: '#0af' },
    })
      .png()
      .toBuffer();
  });
  afterAll(() => t.close());

  const settings = (id: string) => `/dashboard/clinics/${id}`;
  const setRole = (clinicId: string, name: string, permissions: string[]) =>
    t.dataSource.query(
      'UPDATE roles SET permissions = $3 WHERE clinic_id = $1 AND name = $2',
      [clinicId, name, permissions],
    );
  const addBranch = (token: string, clinicId: string, data: object = {}) =>
    t.as(token, 'post', BRANCHES).send({
      clinicId,
      nameAr: 'فرع المعادي',
      addressAr: 'شارع 9',
      ...data,
    });
  const upload = (token: string, path: string) =>
    t.as(token, 'post', `${path}/images`).attach('file', png, 'a.png');
  const idsOf = (body: { data: { id: string }[] }) =>
    body.data.map(({ id }) => id);

  describe('what each account sees', () => {
    it('is its own place, unless the role has branches.viewAll', async () => {
      const a = await t.newClinic();
      const other = await t.newClinic();
      const main = await t.addUser(a.owner, a.id, 'مدير الفرع');
      const branch = await t.addUser(a.owner, a.branchId, 'مدير الفرع');
      const seen = async (token: string) =>
        idsOf((await t.as(token, 'get', '/dashboard/users').expect(200)).body);

      expect((await seen(a.owner)).sort()).toEqual(
        [a.ownerId, main.id, branch.id].sort(),
      );
      expect((await seen(main.token)).sort()).toEqual(
        [a.ownerId, main.id].sort(),
      );
      expect(await seen(branch.token)).toEqual([branch.id]);

      await setRole(a.id, 'مدير الفرع', ['users.view', 'branches.viewAll']);
      for (const { token } of [main, branch]) {
        expect(await seen(token)).toHaveLength(3);
        expect(
          await errorOf(
            t.as(token, 'get', `/dashboard/users?clinicId=${other.id}`),
          ),
        ).toEqual([200, undefined]);
        expect(await seen(token)).not.toContain(other.ownerId);
      }
      await setRole(a.id, 'مدير الفرع', ['users.view']);
      expect(await seen(branch.token)).toEqual([branch.id]);
    });

    it('cannot be widened by someone without the permission', async () => {
      const a = await t.newClinic();
      const { token } = await t.addUser(a.owner, a.id, 'مدير الفرع');
      await setRole(a.id, 'طبيب', ['branches.viewAll']);
      const { id } = await t.addUser(a.owner, a.id, 'طبيب');
      const [{ role_id: roleId }] = await t.dataSource.query(
        'SELECT role_id FROM users WHERE id = $1',
        [id],
      );
      for (const attempt of [
        t.as(token, 'post', `/dashboard/users/${id}/reset-password`),
        t.as(token, 'post', '/dashboard/users').send({
          clinicId: a.id,
          roleId,
          nameAr: 'x',
          phone: t.newPhone(),
        }),
      ]) {
        expect(await errorOf(attempt)).toEqual([403, 'ROLE_ABOVE_YOURS']);
      }
    });

    it('goes with adding and disabling branches', async () => {
      const a = await t.newClinic();
      const add = (permissions: string[]) =>
        t
          .as(a.owner, 'post', '/dashboard/roles')
          .send({ clinicId: a.id, name: 'مدير الفروع', permissions });
      expect(await errorOf(add(['branches.create']))).toEqual([
        400,
        'NEEDS_VIEW_ALL_BRANCHES',
      ]);
      await add(['branches.create', 'branches.viewAll']).expect(201);
      // Even when the row was edited by hand.
      await setRole(a.id, 'مدير الفرع', ['branches.create']);
      const { token } = await t.addUser(a.owner, a.branchId, 'مدير الفرع');
      expect(await errorOf(addBranch(token, a.id))).toEqual([403, 'FORBIDDEN']);
    });
  });

  describe('settings', () => {
    it('are saved, cleared with null, and keep the Arabic first', async () => {
      const { id, owner } = await t.newClinic();
      const patch = (data: object) =>
        t.as(owner, 'patch', settings(id)).send(data);
      const { body } = await patch({
        nameAr: 'عيادة النور',
        aboutAr: 'نبذة',
        phone: '19123',
        whatsapp: '٠١٠٠١٢٣٤٥٦٧',
        mapUrl: 'https://maps.app.goo.gl/abc',
        facebookUrl: 'https://www.facebook.com/alnour',
      }).expect(200);
      expect(body.data).toMatchObject({
        nameAr: 'عيادة النور',
        aboutAr: 'نبذة',
        phone: '19123',
        whatsapp: '+201001234567',
        isPublished: true,
        status: 'active',
        slug: null,
        logo: null,
      });
      const cleared = await patch({ phone: null }).expect(200);
      expect(cleared.body.data).toMatchObject({ phone: null, aboutAr: 'نبذة' });
      expect(await errorOf(patch({ addressEn: 'Cairo' }))).toEqual([
        409,
        'ARABIC_TEXT_REQUIRED',
      ]);
      for (const wrong of [
        { facebookUrl: 'https://facebook.com.evil.test/x' },
        { facebookUrl: 'https://facebook.com@evil.test/x' },
        { mapUrl: 'javascript:alert(1)' },
        { instagramUrl: 'http://instagram.com/x' },
        { phone: 'abc' },
        { nameAr: null },
        // Only the super admin's.
        { slug: 'mine' },
        { approvedAt: '2026-01-01' },
      ]) {
        expect(await errorOf(patch(wrong))).toEqual([400, 'VALIDATION_ERROR']);
      }
    });

    it('belong to the main clinic, its staff and nobody else', async () => {
      const a = await t.newClinic();
      const b = await t.newClinic();
      const doctor = await t.addUser(a.owner, a.id, 'طبيب');
      const branchManager = await t.addUser(a.owner, a.branchId, 'مدير الفرع');
      for (const [token, id, expected] of [
        [b.owner, a.id, [404, 'NOT_FOUND']],
        [branchManager.token, a.id, [404, 'NOT_FOUND']],
        [a.owner, a.branchId, [404, 'NOT_FOUND']],
        [doctor.token, a.id, [403, 'FORBIDDEN']],
      ] as const) {
        expect(await errorOf(t.as(token, 'get', settings(id)))).toEqual(
          expected,
        );
      }
      expect(
        await errorOf(
          t.as(b.owner, 'patch', settings(a.id)).send({ nameAr: 'x' }),
        ),
      ).toEqual([404, 'NOT_FOUND']);
    });
  });

  describe('branches', () => {
    it('are added, changed and listed by whoever sees them', async () => {
      const a = await t.newClinic();
      const b = await t.newClinic();
      const { body } = await addBranch(a.owner, a.id, {
        phone: '0223456789',
      }).expect(201);
      expect(body.data).toMatchObject({
        clinicId: a.id,
        addressAr: 'شارع 9',
        phone: '0223456789',
        disabledAt: null,
      });
      expect(await errorOf(addBranch(a.owner, a.id))).toEqual([
        409,
        'BRANCH_NAME_TAKEN',
      ]);
      await addBranch(b.owner, b.id).expect(201);
      expect(
        await errorOf(addBranch(a.owner, a.id, { addressAr: undefined })),
      ).toEqual([400, 'VALIDATION_ERROR']);

      const list = await t.as(a.owner, 'get', BRANCHES).expect(200);
      expect(idsOf(list.body).sort()).toEqual(
        [a.branchId, body.data.id].sort(),
      );
      const { token } = await t.addUser(a.owner, a.branchId, 'مدير الفرع');
      const own = await t.as(token, 'get', BRANCHES).expect(200);
      expect(idsOf(own.body)).toEqual([a.branchId]);
      await t
        .as(token, 'patch', `${BRANCHES}/${a.branchId}`)
        .send({ nameAr: 'فرع جديد' })
        .expect(200);
      for (const attempt of [
        t.as(token, 'patch', `${BRANCHES}/${body.data.id}`).send({}),
        t.as(b.owner, 'get', `${BRANCHES}/${body.data.id}`),
        t.as(b.owner, 'post', `${BRANCHES}/${body.data.id}/disable`),
        t.as(a.owner, 'get', `${BRANCHES}/${a.id}`),
        addBranch(b.owner, a.id, { nameAr: 'دخيل' }),
        addBranch(a.owner, a.branchId, { nameAr: 'فرع الفرع' }),
      ]) {
        expect(await errorOf(attempt)).toEqual([404, 'NOT_FOUND']);
      }
    });

    it('never have branches, in the database itself', async () => {
      const a = await t.newClinic();
      const b = await t.newClinic();
      await expect(
        t.dataSource.query(
          `INSERT INTO clinics (parent_id, name_ar) VALUES ($1, 'x')`,
          [a.branchId],
        ),
      ).rejects.toThrow('clinics_parent_is_main');
      // A main clinic with branches cannot become a branch either.
      await expect(
        t.dataSource.query('UPDATE clinics SET parent_id = $1 WHERE id = $2', [
          b.id,
          a.id,
        ]),
      ).rejects.toThrow('clinics_parent_is_main');
    });

    it('stop their accounts when disabled, and take nobody new', async () => {
      const a = await t.newClinic();
      const { token } = await t.addUser(a.owner, a.branchId, 'طبيب');
      const mover = await t.addUser(a.owner, a.id, 'طبيب');
      const url = `${BRANCHES}/${a.branchId}`;
      await t.as(a.owner, 'post', `${url}/disable`).expect(204);
      await t.as(token, 'get', '/dashboard/auth/me').expect(401);
      const { body } = await t.as(a.owner, 'get', '/dashboard/users');
      expect(body.meta.total).toBe(3);
      expect(
        await errorOf(
          t
            .as(a.owner, 'patch', `/dashboard/users/${mover.id}`)
            .send({ clinicId: a.branchId }),
        ),
      ).toEqual([409, 'CLINIC_DISABLED']);

      // The main clinic going off and on does not open the branch.
      const main = `/dashboard/platform/clinics/${a.id}`;
      await t.as(t.admin, 'post', `${main}/disable`).expect(204);
      await t.as(t.admin, 'post', `${main}/enable`).expect(204);
      await t.as(token, 'get', '/dashboard/auth/me').expect(401);
      await t.as(a.owner, 'post', `${url}/enable`).expect(204);
      await t.as(token, 'get', '/dashboard/auth/me').expect(200);
    });
  });

  describe('photos', () => {
    it('are ordered, and deleted with their files', async () => {
      const { id, owner } = await t.newClinic();
      const path = settings(id);
      const [one, two] = [
        await upload(owner, path).expect(201),
        await upload(owner, path).expect(201),
      ].map(({ body }) => body.data);
      expect(one.url).toContain('https://files.test/');
      const order = (imageIds: string[]) =>
        t.as(owner, 'put', `${path}/images/order`).send({ imageIds });
      const { body } = await order([two.id, one.id]).expect(200);
      expect(idsOf(body)).toEqual([two.id, one.id]);
      expect(await errorOf(order([one.id]))).toEqual([409, 'IMAGES_CHANGED']);

      const key = one.url.split('/').at(-1);
      expect(await t.disk.exists(key)).toBe(true);
      await t.as(owner, 'delete', `${path}/images/${one.id}`).expect(204);
      expect(await t.disk.exists(key)).toBe(false);
      const left = await t.as(owner, 'get', `${path}/images`).expect(200);
      expect(idsOf(left.body)).toEqual([two.id]);
    });

    it('stop at 10, even when sent together', async () => {
      const { id, owner } = await t.newClinic();
      const answers = await Promise.all(
        Array.from({ length: 12 }, () => upload(owner, settings(id))),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([
        ...Array<number>(10).fill(201),
        409,
        409,
      ]);
      const [{ count }] = await t.dataSource.query(
        'SELECT count(*)::int FROM clinic_images WHERE clinic_id = $1',
        [id],
      );
      expect(count).toBe(10);
    });

    it('of another place are out of reach', async () => {
      const a = await t.newClinic();
      const b = await t.newClinic();
      const branch = `${BRANCHES}/${a.branchId}`;
      const { body } = await upload(a.owner, branch).expect(201);
      const { token } = await t.addUser(a.owner, a.id, 'مدير الفرع');
      for (const attempt of [
        upload(b.owner, settings(a.id)),
        upload(b.owner, branch),
        upload(token, branch),
        t.as(b.owner, 'get', `${branch}/images`),
        t.as(b.owner, 'delete', `${branch}/images/${body.data.id}`),
        // Their own clinic, with the photo of another one.
        t.as(b.owner, 'delete', `${settings(b.id)}/images/${body.data.id}`),
      ]) {
        expect(await errorOf(attempt)).toEqual([404, 'NOT_FOUND']);
      }
    });
  });

  describe('website page', () => {
    const page = (slug: string, lang = 'ar') =>
      t.as('', 'get', `/website/clinics/${slug}`).set('x-lang', lang);
    const setSlug = (id: string, slug: string | null) =>
      t
        .as(t.admin, 'patch', `/dashboard/platform/clinics/${id}`)
        .send({ slug });

    it('shows the clinic and its open branches, without internal fields', async () => {
      const a = await t.newClinic();
      const slug = `clinic-${a.id.slice(0, 8)}`;
      await setSlug(a.id, slug).expect(200);
      await t
        .as(a.owner, 'patch', settings(a.id))
        .send({ nameEn: 'Al Nour', aboutAr: 'نبذة' })
        .expect(200);
      const { body: closed } = await addBranch(a.owner, a.id).expect(201);
      await t
        .as(a.owner, 'post', `${BRANCHES}/${closed.data.id}/disable`)
        .expect(204);
      await upload(a.owner, `${BRANCHES}/${a.branchId}`).expect(201);

      const { body } = await page(slug, 'en').expect(200);
      expect(body.data).toMatchObject({ name: 'Al Nour', about: 'نبذة' });
      expect(body.data.branches).toHaveLength(1);
      expect(body.data.branches[0]).toMatchObject({
        id: a.branchId,
        name: 'فرع',
      });
      expect(body.data.branches[0].images).toHaveLength(1);
      expect(Object.keys(body.data).sort()).toEqual(
        [
          'about',
          'address',
          'branches',
          'email',
          'facebookUrl',
          'id',
          'images',
          'instagramUrl',
          'logo',
          'mapUrl',
          'name',
          'phone',
          'slug',
          'tiktokUrl',
          'whatsapp',
        ].sort(),
      );
    });

    it('goes with its specializations when hidden or disabled', async () => {
      const { id, owner } = await t.newClinic();
      const slug = `clinic-${id.slice(0, 8)}`;
      await setSlug(id, slug).expect(200);
      const statuses = async () => [
        (await page(slug)).status,
        ...(await Promise.all(
          ['specializations', 'services'].map(
            async (name) =>
              (await t.as('', 'get', `/website/${name}?clinicId=${id}`)).status,
          ),
        )),
      ];
      expect(await statuses()).toEqual([200, 200, 200]);
      const publish = (isPublished: boolean) =>
        t.as(owner, 'patch', settings(id)).send({ isPublished }).expect(200);
      await publish(false);
      expect(await statuses()).toEqual([404, 404, 404]);
      await publish(true);
      await t
        .as(t.admin, 'post', `/dashboard/platform/clinics/${id}/disable`)
        .expect(204);
      expect(await statuses()).toEqual([404, 404, 404]);
    });

    it('has a link nobody else has, that only the super admin changes', async () => {
      const [a, b] = [await t.newClinic(), await t.newClinic()];
      const slug = `clinic-${a.id.slice(0, 8)}`;
      await setSlug(a.id, slug).expect(200);
      expect(await errorOf(setSlug(b.id, slug))).toEqual([
        409,
        'CLINIC_SLUG_TAKEN',
      ]);
      for (const wrong of ['admin', 'ab', 'Al Nour', 'عيادة']) {
        expect(await errorOf(setSlug(b.id, wrong))).toEqual([
          400,
          'VALIDATION_ERROR',
        ]);
      }
      expect(
        await errorOf(
          t
            .as(a.owner, 'patch', `/dashboard/platform/clinics/${a.id}`)
            .send({ slug: 'other-link' }),
        ),
      ).toEqual([403, 'FORBIDDEN']);
      await setSlug(a.id, null).expect(200);
      expect(await errorOf(page(slug))).toEqual([404, 'NOT_FOUND']);
    });
  });
});
