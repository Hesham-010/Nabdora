import sharp from 'sharp';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';

const PLATFORM = '/dashboard/platform/specializations';
const OWN = '/dashboard/specializations';
const SITE = '/website/specializations';

describe('Specializations (e2e)', () => {
  let t: ClinicApp;
  let png: Buffer;
  let count = 0;

  /** Unique: every test shares the one list. */
  const newData = () => ({
    nameAr: `تخصص رقم ${++count}`,
    slug: `specialization-${count}`,
  });
  async function addToList(data: object = {}) {
    const { body } = await t
      .as(t.admin, 'post', PLATFORM)
      .send({ ...newData(), ...data })
      .expect(201);
    return body.data as { id: string; nameAr: string; slug: string };
  }
  async function choose(token: string, clinicId: string, data: object = {}) {
    const general = await addToList(data);
    const { body } = await t
      .as(token, 'post', OWN)
      .send({ clinicId, specializationId: general.id })
      .expect(201);
    return { ...general, generalId: general.id, id: body.data.id as string };
  }
  const time = (data: object) => ({
    weekday: 1,
    startsAt: '17:00',
    endsAt: '21:00',
    slotMinutes: 30,
    ...data,
  });

  beforeAll(async () => {
    t = await startClinicApp();
    png = await sharp({
      create: { width: 900, height: 600, channels: 3, background: '#0af' },
    })
      .png()
      .toBuffer();
  });
  beforeEach(() => t.disk.clear());
  afterAll(() => t.close());

  describe('the general list', () => {
    it('is changed by the super admin only', async () => {
      const { owner } = await t.newClinic();
      const { id } = await addToList();
      for (const [method, path] of [
        ['get', PLATFORM],
        ['get', `${PLATFORM}/${id}`],
        ['post', PLATFORM],
        ['patch', `${PLATFORM}/${id}`],
        ['post', `${PLATFORM}/${id}/disable`],
        ['delete', `${PLATFORM}/${id}`],
        ['put', `${PLATFORM}/${id}/icon`],
      ] as const) {
        expect(await errorOf(t.as(owner, method, path))).toEqual([
          403,
          'FORBIDDEN',
        ]);
      }
    });

    it('keeps every field, and clears one sent as null', async () => {
      const data = {
        ...newData(),
        nameEn: `Dentistry ${count}`,
        descriptionAr: 'وصف',
        color: '#1A2b3c',
        moduleKey: 'dental',
      };
      const { body } = await t
        .as(t.admin, 'post', PLATFORM)
        .send(data)
        .expect(201);
      expect(body.data).toMatchObject({
        ...data,
        descriptionEn: null,
        icon: null,
        image: null,
        disabledAt: null,
        clinicsCount: 0,
      });
      const path = `${PLATFORM}/${body.data.id}`;
      const changed = await t
        .as(t.admin, 'patch', path)
        .send({ nameEn: null, moduleKey: null })
        .expect(200);
      expect(changed.body.data).toMatchObject({
        nameAr: data.nameAr,
        nameEn: null,
        moduleKey: null,
      });
      await t.as(t.admin, 'patch', path).send({}).expect(200);
    });

    it.each([
      [{ slug: 'Dental Care' }, 'slug'],
      [{ slug: '-a' }, 'slug'],
      [{ color: 'red' }, 'color'],
      [{ moduleKey: 'unknown' }, 'moduleKey'],
      [{ nameAr: null }, 'nameAr'],
    ])('refuses %o', async (wrong, field) => {
      const { status, body } = await t
        .as(t.admin, 'post', PLATFORM)
        .send({ ...newData(), ...wrong });
      expect([status, body.errors[0].field]).toEqual([400, field]);
    });

    it('has each name once however it is written, also for two requests together', async () => {
      const send = (data: object) =>
        t.as(t.admin, 'post', PLATFORM).send({ ...newData(), ...data });
      const answers = await Promise.all([
        send({ nameAr: 'أسنان الأطفال' }),
        send({ nameAr: 'اسنان الاطفال' }),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(answers.find(({ status }) => status === 409)!.body.code).toBe(
        'SPECIALIZATION_NAME_TAKEN',
      );
      const { slug, id } = await addToList({ nameEn: `Heart ${count}` });
      expect(await errorOf(send({ slug }))).toEqual([
        409,
        'SPECIALIZATION_SLUG_TAKEN',
      ]);
      expect(
        await errorOf(
          t
            .as(t.admin, 'patch', `${PLATFORM}/${id}`)
            .send({ nameAr: 'أسنان الأطفال' }),
        ),
      ).toEqual([409, 'SPECIALIZATION_NAME_TAKEN']);
    });

    it('searches, filters and counts the clinics', async () => {
      const { id: clinicId, owner } = await t.newClinic();
      const used = await choose(owner, clinicId, { nameAr: 'جِلديّة خاصة' });
      const list = async (query: string) =>
        (
          await t.as(t.admin, 'get', `${PLATFORM}?limit=100&${query}`)
        ).body.data.map((row: { id: string }) => row.id);
      const { body } = await t
        .as(t.admin, 'get', `${PLATFORM}?search=${encodeURI('جلديه خاصه')}`)
        .expect(200);
      expect(body.meta.total).toBe(1);
      expect(body.data[0]).toMatchObject({
        id: used.generalId,
        clinicsCount: 1,
      });
      await t
        .as(t.admin, 'post', `${PLATFORM}/${used.generalId}/disable`)
        .expect(204);
      expect(await list('disabled=true')).toContain(used.generalId);
      expect(await list('disabled=false')).not.toContain(used.generalId);
      expect(
        await errorOf(t.as(t.admin, 'get', `${PLATFORM}?disabled=maybe`)),
      ).toEqual([400, 'VALIDATION_ERROR']);
    });

    it('stores the icon and the image, and deletes them with the row', async () => {
      const { id } = await addToList();
      const path = `${PLATFORM}/${id}`;
      const icon = await t
        .as(t.admin, 'put', `${path}/icon`)
        .attach('file', png, 'a.png')
        .expect(200);
      const image = await t
        .as(t.admin, 'put', `${path}/image`)
        .attach('file', png, 'a.png')
        .expect(200);
      expect(image.body.data.smallUrl).not.toBeNull();
      const { body } = await t.as(t.admin, 'get', path).expect(200);
      expect(body.data).toMatchObject({
        icon: icon.body.data,
        image: image.body.data,
      });
      expect(t.disk.keys()).toHaveLength(3);
      await t.as(t.admin, 'delete', `${path}/icon`).expect(204);
      expect(t.disk.keys()).toHaveLength(2);
      await t.as(t.admin, 'delete', path).expect(204);
      expect(t.disk.keys()).toEqual([]);
      expect(await errorOf(t.as(t.admin, 'get', path))).toEqual([
        404,
        'NOT_FOUND',
      ]);
    });

    it('does not delete one a clinic has, nor its images', async () => {
      const { id: clinicId, owner } = await t.newClinic();
      const { generalId } = await choose(owner, clinicId);
      const path = `${PLATFORM}/${generalId}`;
      await t
        .as(t.admin, 'put', `${path}/icon`)
        .attach('file', png, 'a.png')
        .expect(200);
      expect(await errorOf(t.as(t.admin, 'delete', path))).toEqual([
        409,
        'RECORD_IN_USE',
      ]);
      expect(t.disk.keys()).toHaveLength(1);
      const { body } = await t.as(t.admin, 'get', path).expect(200);
      expect(body.data.icon).not.toBeNull();
    });
  });

  describe('the specializations of a clinic', () => {
    it('are chosen once each, from those that are not disabled', async () => {
      const { id: clinicId, owner } = await t.newClinic();
      const { id: specializationId } = await addToList();
      const available = async () =>
        (
          await t
            .as(owner, 'get', `${OWN}/available?limit=100&clinicId=${clinicId}`)
            .expect(200)
        ).body.data.map((row: { id: string }) => row.id);
      const add = () =>
        t.as(owner, 'post', OWN).send({ clinicId, specializationId });

      expect(await available()).toContain(specializationId);
      await t
        .as(t.admin, 'post', `${PLATFORM}/${specializationId}/disable`)
        .expect(204);
      expect(await available()).not.toContain(specializationId);
      expect(await errorOf(add())).toEqual([409, 'SPECIALIZATION_DISABLED']);
      await t
        .as(t.admin, 'post', `${PLATFORM}/${specializationId}/enable`)
        .expect(204);
      const answers = await Promise.all([add(), add()]);
      expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(await errorOf(add())).toEqual([
        409,
        'SPECIALIZATION_ALREADY_ADDED',
      ]);
      expect(await available()).not.toContain(specializationId);
    });

    it('stay with the clinic when the general one is disabled', async () => {
      const { id: clinicId, owner } = await t.newClinic();
      const { id, generalId } = await choose(owner, clinicId);
      await t
        .as(t.admin, 'post', `${PLATFORM}/${generalId}/disable`)
        .expect(204);
      const site = await t.as('', 'get', `${SITE}?clinicId=${clinicId}`);
      expect(site.body.data).toHaveLength(1);
      await t.as(owner, 'patch', `${OWN}/${id}`).send({}).expect(200);
    });

    it('are out of reach of another clinic', async () => {
      const [a, b] = [await t.newClinic(), await t.newClinic()];
      const { id, generalId } = await choose(b.owner, b.id);
      const { body } = await t.as(a.owner, 'get', OWN).expect(200);
      expect(body.data).toEqual([]);
      for (const test of [
        t
          .as(a.owner, 'post', OWN)
          .send({ clinicId: b.id, specializationId: generalId }),
        t.as(a.owner, 'get', `${OWN}/available?clinicId=${b.id}`),
        t.as(a.owner, 'patch', `${OWN}/${id}`).send({ isVisible: false }),
        t.as(a.owner, 'delete', `${OWN}/${id}`),
        t.as(a.owner, 'get', `${OWN}/${id}/doctors`),
        t
          .as(a.owner, 'post', `${OWN}/${id}/doctors`)
          .send({ userId: a.ownerId }),
        t.as(a.owner, 'get', `${OWN}/${id}/times`),
        t
          .as(a.owner, 'post', `${OWN}/${id}/times`)
          .send(time({ clinicId: a.id, userId: a.ownerId })),
      ]) {
        expect(await errorOf(test)).toEqual([404, 'NOT_FOUND']);
      }
    });

    it('are seen but not changed from a branch', async () => {
      const { id: clinicId, branchId, owner } = await t.newClinic();
      const { id } = await choose(owner, clinicId);
      const other = await addToList();
      await t.dataSource.query(
        `UPDATE roles SET permissions = permissions || '{specializations.update}'
         WHERE clinic_id = $1 AND name = 'مدير الفرع'`,
        [clinicId],
      );
      const { token, id: userId } = await t.addUser(
        owner,
        branchId,
        'مدير الفرع',
      );
      const { body } = await t.as(token, 'get', OWN).expect(200);
      expect(body.data.map((row: { id: string }) => row.id)).toEqual([id]);
      for (const test of [
        t
          .as(token, 'post', OWN)
          .send({ clinicId: branchId, specializationId: other.id }),
        t.as(token, 'patch', `${OWN}/${id}`).send({ isVisible: false }),
        t.as(token, 'delete', `${OWN}/${id}`),
        t.as(token, 'post', `${OWN}/${id}/doctors`).send({ userId }),
      ]) {
        expect(await errorOf(test)).toEqual([403, 'FORBIDDEN']);
      }
    });

    it('take doctors of the clinic only, once each, without their phones', async () => {
      const [a, b] = [await t.newClinic(), await t.newClinic()];
      const { id } = await choose(a.owner, a.id);
      const doctor = await t.addUser(a.owner, a.branchId, 'طبيب', 'سارة');
      const add = (userId: string) =>
        t.as(a.owner, 'post', `${OWN}/${id}/doctors`).send({ userId });
      await add(doctor.id).expect(204);
      expect(await errorOf(add(doctor.id))).toEqual([
        409,
        'DOCTOR_ALREADY_ADDED',
      ]);
      expect(await errorOf(add(b.ownerId))).toEqual([404, 'NOT_FOUND']);

      const { body } = await t
        .as(a.owner, 'get', `${OWN}/${id}/doctors`)
        .expect(200);
      expect(body.data).toEqual([
        {
          userId: doctor.id,
          clinicId: a.branchId,
          nameAr: 'سارة',
          nameEn: null,
          disabledAt: null,
        },
      ]);
      expect(await errorOf(t.as(a.owner, 'delete', `${OWN}/${id}`))).toEqual([
        409,
        'RECORD_IN_USE',
      ]);
      const path = `${OWN}/${id}/doctors/${doctor.id}`;
      await t.as(a.owner, 'delete', path).expect(204);
      expect(await errorOf(t.as(a.owner, 'delete', path))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      await t.as(a.owner, 'delete', `${OWN}/${id}`).expect(204);
    });
  });

  describe('times', () => {
    async function withDoctors() {
      const clinic = await t.newClinic();
      const [first, second] = [
        await choose(clinic.owner, clinic.id),
        await choose(clinic.owner, clinic.id),
      ];
      const doctors = [
        await t.addUser(clinic.owner, clinic.id, 'طبيب', 'أحمد'),
        await t.addUser(clinic.owner, clinic.id, 'طبيب', 'منى'),
      ];
      for (const { id } of [first, second]) {
        for (const doctor of doctors) {
          await t
            .as(clinic.owner, 'post', `${OWN}/${id}/doctors`)
            .send({ userId: doctor.id })
            .expect(204);
        }
      }
      const add = (id: string, data: object, token = clinic.owner) =>
        t
          .as(token, 'post', `${OWN}/${id}/times`)
          .send(time({ clinicId: clinic.id, userId: doctors[0].id, ...data }));
      return { ...clinic, first: first.id, second: second.id, doctors, add };
    }

    it('may be together for two doctors, never for one', async () => {
      const { first, second, branchId, doctors, add } = await withDoctors();
      await add(first, {}).expect(201);
      await add(first, { userId: doctors[1].id }).expect(201);
      await add(first, { startsAt: '21:00', endsAt: '22:00' }).expect(201);
      for (const [id, data] of [
        [first, {}],
        [second, { startsAt: '20:30', endsAt: '23:00' }],
        [second, { clinicId: branchId, startsAt: '16:00', endsAt: '17:30' }],
      ] as const) {
        expect(await errorOf(add(id, data))).toEqual([
          409,
          'DOCTOR_TIME_OVERLAP',
        ]);
      }
    });

    it('overlap past midnight too, from Saturday to Sunday', async () => {
      const { first, add } = await withDoctors();
      await add(first, {
        weekday: 6,
        startsAt: '20:00',
        endsAt: '01:00',
      }).expect(201);
      expect(
        await errorOf(
          add(first, { weekday: 0, startsAt: '00:30', endsAt: '03:00' }),
        ),
      ).toEqual([409, 'DOCTOR_TIME_OVERLAP']);
      await add(first, {
        weekday: 0,
        startsAt: '01:00',
        endsAt: '03:00',
      }).expect(201);
    });

    it('keep one of two that arrive together', async () => {
      const { first, second, add } = await withDoctors();
      const answers = await Promise.all([add(first, {}), add(second, {})]);
      const statuses = answers.map(({ status }) => status).sort();
      expect(statuses[0]).toBe(201);
      // 503 when the database stops the two from waiting for each other.
      expect([409, 503]).toContain(statuses[1]);
    });

    it('are changed and deleted', async () => {
      const { first, second, owner, add } = await withDoctors();
      const { body } = await add(first, {}).expect(201);
      expect(body.data).toMatchObject({ startsAt: '17:00', endsAt: '21:00' });
      await add(first, { startsAt: '12:00', endsAt: '13:00' }).expect(201);
      const path = `${OWN}/${first}/times/${body.data.id}`;
      const changed = await t
        .as(owner, 'patch', path)
        .send({ startsAt: '18:00' })
        .expect(200);
      expect(changed.body.data).toEqual({ ...body.data, startsAt: '18:00' });
      expect(
        await errorOf(t.as(owner, 'patch', path).send({ startsAt: '12:30' })),
      ).toEqual([409, 'DOCTOR_TIME_OVERLAP']);
      expect(
        await errorOf(t.as(owner, 'patch', path).send({ startsAt: '20:45' })),
      ).toEqual([400, 'TIME_SHORTER_THAN_SLOT']);

      const list = await t.as(owner, 'get', `${OWN}/${first}/times`);
      expect(
        list.body.data.map((row: { startsAt: string }) => row.startsAt),
      ).toEqual(['12:00', '18:00']);
      const wrong = `${OWN}/${second}/times/${body.data.id}`;
      expect(await errorOf(t.as(owner, 'delete', wrong))).toEqual([
        404,
        'NOT_FOUND',
      ]);
      await t.as(owner, 'delete', path).expect(204);
      expect(await errorOf(t.as(owner, 'delete', path))).toEqual([
        404,
        'NOT_FOUND',
      ]);
    });

    it('go with the doctor', async () => {
      const { first, owner, doctors, add } = await withDoctors();
      await add(first, {}).expect(201);
      await t
        .as(owner, 'delete', `${OWN}/${first}/doctors/${doctors[0].id}`)
        .expect(204);
      const { body } = await t.as(owner, 'get', `${OWN}/${first}/times`);
      expect(body.data).toEqual([]);
    });

    it('of another branch are out of reach of a branch manager', async () => {
      const { id, branchId, first, owner, doctors, add } = await withDoctors();
      const { token } = await t.addUser(owner, branchId, 'مدير الفرع');
      const main = await add(first, {}).expect(201);
      const own = await add(
        first,
        { clinicId: branchId, weekday: 2 },
        token,
      ).expect(201);
      const list = await t.as(token, 'get', `${OWN}/${first}/times`);
      expect(list.body.data).toEqual([own.body.data]);
      const path = `${OWN}/${first}/times/${main.body.data.id}`;
      for (const test of [
        add(first, { clinicId: id, weekday: 3 }, token),
        t.as(token, 'patch', path).send({ slotMinutes: 15 }),
        t.as(token, 'delete', path),
      ]) {
        expect(await errorOf(test)).toEqual([404, 'NOT_FOUND']);
      }
      expect(
        await errorOf(add(first, { weekday: 3 }, doctors[0].token)),
      ).toEqual([403, 'FORBIDDEN']);
    });

    it.each([
      { startsAt: '25:00' },
      { startsAt: '5pm' },
      { weekday: 7 },
      { slotMinutes: 0 },
    ])('refuse %o', async (wrong) => {
      const { id: clinicId, owner, ownerId } = await t.newClinic();
      const { id } = await choose(owner, clinicId);
      expect(
        await errorOf(
          t
            .as(owner, 'post', `${OWN}/${id}/times`)
            .send(time({ clinicId, userId: ownerId, ...wrong })),
        ),
      ).toEqual([400, 'VALIDATION_ERROR']);
    });
  });

  describe('closures', () => {
    const URL = '/dashboard/closures';
    const days = { fromDate: '2027-03-20', toDate: '2027-03-22' };

    it('are added, listed and deleted in the allowed places only', async () => {
      const [a, b] = [await t.newClinic(), await t.newClinic()];
      const { token } = await t.addUser(a.owner, a.branchId, 'مدير الفرع');
      const add = (user: string, data: object) =>
        t.as(user, 'post', URL).send({ ...days, ...data });
      const main = await add(a.owner, {
        clinicId: a.id,
        userId: a.ownerId,
        reason: 'سفر',
      }).expect(201);
      expect(main.body.data).toMatchObject({
        ...days,
        userId: a.ownerId,
        reason: 'سفر',
      });
      const branch = await add(token, { clinicId: a.branchId }).expect(201);

      const idsFor = async (user: string, query = '') =>
        (await t.as(user, 'get', URL + query).expect(200)).body.data.map(
          (row: { id: string }) => row.id,
        );
      expect(await idsFor(token)).toEqual([branch.body.data.id]);
      expect(await idsFor(b.owner)).toEqual([]);
      expect(await idsFor(a.owner, '?from=2027-03-22')).toHaveLength(2);
      expect(await idsFor(a.owner, '?from=2027-03-23')).toEqual([]);

      const path = `${URL}/${main.body.data.id}`;
      for (const test of [
        add(b.owner, { clinicId: a.id }),
        add(a.owner, { clinicId: a.id, userId: b.ownerId }),
        t.as(token, 'delete', path),
        t.as(b.owner, 'delete', path),
      ]) {
        expect(await errorOf(test)).toEqual([404, 'NOT_FOUND']);
      }
      await t.as(a.owner, 'delete', path).expect(204);
    });

    it.each([
      [{ toDate: '2027-03-19' }, 'CLOSURE_DATES_REVERSED'],
      [{ toDate: '2027-02-30' }, 'VALIDATION_ERROR'],
      [{ toDate: '2027-03-22T10:00:00Z' }, 'VALIDATION_ERROR'],
      [{ toDate: '2027-04' }, 'VALIDATION_ERROR'],
    ])('refuse %o', async (wrong, code) => {
      const { id: clinicId, owner } = await t.newClinic();
      expect(
        await errorOf(
          t.as(owner, 'post', URL).send({ clinicId, ...days, ...wrong }),
        ),
      ).toEqual([400, code]);
    });
  });

  describe('the website', () => {
    it('shows only what the clinic chose and does not hide', async () => {
      const { id: clinicId, branchId, owner } = await t.newClinic();
      const shown = await choose(owner, clinicId, {
        descriptionAr: 'عام',
        descriptionEn: 'General',
      });
      const hidden = await choose(owner, clinicId);
      await t
        .as(owner, 'patch', `${OWN}/${hidden.id}`)
        .send({ isVisible: false })
        .expect(200);

      for (const id of [clinicId, branchId]) {
        const { body } = await t
          .as('', 'get', `${SITE}?clinicId=${id}`)
          .set('x-lang', 'en')
          .expect(200);
        expect(body.data).toEqual([
          {
            id: shown.id,
            slug: shown.slug,
            name: shown.nameAr, // no English name
            description: 'General',
            icon: null,
            image: null,
            color: null,
          },
        ]);
      }
      await t
        .as(owner, 'patch', `${OWN}/${shown.id}`)
        .send({ descriptionAr: 'خاص' })
        .expect(200);
      const page = await t
        .as('', 'get', `${SITE}/${shown.slug}?clinicId=${clinicId}`)
        .expect(200);
      expect(page.body.data.description).toBe('خاص');
      expect(
        await errorOf(
          t.as('', 'get', `${SITE}/${hidden.slug}?clinicId=${clinicId}`),
        ),
      ).toEqual([404, 'NOT_FOUND']);
    });

    it('shows the working doctors and their times in the open places', async () => {
      const { id: clinicId, branchId, owner } = await t.newClinic();
      const { id, slug } = await choose(owner, clinicId);
      const doctor = await t.addUser(owner, clinicId, 'طبيب', 'أحمد');
      const gone = await t.addUser(owner, clinicId, 'طبيب', 'منى');
      for (const { id: userId } of [doctor, gone]) {
        await t
          .as(owner, 'post', `${OWN}/${id}/doctors`)
          .send({ userId })
          .expect(204);
        for (const [weekday, place] of [clinicId, branchId].entries()) {
          await t
            .as(owner, 'post', `${OWN}/${id}/times`)
            .send(time({ clinicId: place, userId, weekday }))
            .expect(201);
        }
      }
      await t
        .as(owner, 'post', '/dashboard/closures')
        .send({
          clinicId,
          userId: doctor.id,
          fromDate: '2027-01-01',
          toDate: '2027-01-02',
          reason: 'سبب خاص',
        })
        .expect(201);
      await t
        .as(owner, 'post', `/dashboard/users/${gone.id}/disable`)
        .expect(204);

      const get = () =>
        t.as('', 'get', `${SITE}/${slug}?clinicId=${clinicId}`).expect(200);
      const { body, text } = await get();
      const shift = { startsAt: '17:00', endsAt: '21:00', slotMinutes: 30 };
      expect(body.data.doctors).toEqual([
        {
          id: doctor.id,
          name: 'أحمد',
          times: [
            { placeId: clinicId, weekday: 0, ...shift },
            { placeId: branchId, weekday: 1, ...shift },
          ],
        },
      ]);
      expect(body.data.places).toHaveLength(2);
      expect(text).not.toContain(doctor.phone);
      expect(text).not.toContain('سبب خاص');

      await t.dataSource.query(
        'UPDATE clinics SET disabled_at = now() WHERE id = $1',
        [branchId],
      );
      const after = await get();
      expect(after.body.data.doctors[0].times).toHaveLength(1);
      expect(after.body.data.places).toHaveLength(1);
    });

    it('does not show a disabled or unknown clinic', async () => {
      const { id: clinicId, owner } = await t.newClinic();
      const { slug } = await choose(owner, clinicId);
      await t
        .as(t.admin, 'post', `/dashboard/platform/clinics/${clinicId}/disable`)
        .expect(204);
      for (const path of [
        `${SITE}?clinicId=${clinicId}`,
        `${SITE}/${slug}?clinicId=${clinicId}`,
        `${SITE}?clinicId=11111111-1111-4111-8111-111111111111`,
      ]) {
        expect(await errorOf(t.as('', 'get', path))).toEqual([
          404,
          'NOT_FOUND',
        ]);
      }
    });
  });
});
