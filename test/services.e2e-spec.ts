import sharp from 'sharp';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';

const URL = '/dashboard/services';
const SITE = '/website/services';

describe('Services (e2e)', () => {
  let t: ClinicApp;
  let count = 0;

  async function clinicWithSpecialization() {
    const clinic = await t.newClinic();
    const { body } = await t
      .as(t.admin, 'post', '/dashboard/platform/specializations')
      .send({ nameAr: `تخصص خدمات ${++count}`, slug: `services-${count}` })
      .expect(201);
    const own = await t
      .as(clinic.owner, 'post', '/dashboard/specializations')
      .send({ clinicId: clinic.id, specializationId: body.data.id })
      .expect(201);
    const clinicSpecializationId = own.body.data.id as string;
    return {
      ...clinic,
      clinicSpecializationId,
      add: (data: object = {}, token = clinic.owner) =>
        t.as(token, 'post', URL).send({
          clinicSpecializationId,
          nameAr: `خدمة ${++count}`,
          priceType: 'fixed',
          price: 25000,
          ...data,
        }),
    };
  }

  beforeAll(async () => {
    t = await startClinicApp();
  });
  beforeEach(() => t.disk.clear());
  afterAll(() => t.close());

  it('are added, changed, searched and deleted', async () => {
    const { id, owner, clinicSpecializationId, add } =
      await clinicWithSpecialization();
    const { body } = await add({ nameAr: 'حشو أسنان' }).expect(201);
    expect(body.data).toMatchObject({
      clinicId: id,
      clinicSpecializationId,
      price: 25000,
      showPrice: false,
      isVisible: true,
      image: null,
      durationMinutes: null,
    });
    const other = await add({ priceType: 'after_exam', price: null });
    expect(other.body.data.price).toBeNull();

    const path = `${URL}/${body.data.id}`;
    const changed = await t
      .as(owner, 'patch', path)
      .send({ price: 30000, durationMinutes: 45 })
      .expect(200);
    expect(changed.body.data).toMatchObject({
      nameAr: 'حشو أسنان',
      priceType: 'fixed',
      price: 30000,
      durationMinutes: 45,
    });
    await t.as(owner, 'patch', path).send({}).expect(200);

    const found = await t
      .as(owner, 'get', `${URL}?search=${encodeURI('اسنان')}`)
      .expect(200);
    expect(found.body.data).toHaveLength(1);
    await t.as(owner, 'post', `${path}/disable`).expect(204);
    const enabled = await t.as(owner, 'get', `${URL}?disabled=false`);
    expect(enabled.body.data).toHaveLength(1);
    await t.as(owner, 'post', `${path}/enable`).expect(204);
    await t.as(owner, 'delete', path).expect(204);
    expect(await errorOf(t.as(owner, 'get', path))).toEqual([404, 'NOT_FOUND']);
  });

  it.each([
    [{ price: -1 }, 'VALIDATION_ERROR'],
    [{ price: 10.5 }, 'VALIDATION_ERROR'],
    [{ price: '100' }, 'VALIDATION_ERROR'],
    [{ price: null }, 'PRICE_TYPE_MISMATCH'],
    [{ priceType: 'after_exam' }, 'PRICE_TYPE_MISMATCH'],
  ])('refuse %o', async (wrong, code) => {
    const { owner, add } = await clinicWithSpecialization();
    expect(await errorOf(add(wrong))).toEqual([400, code]);
    const { body } = await add().expect(201);
    if (Object.keys(wrong)[0] !== 'price') return;
    expect(
      await errorOf(t.as(owner, 'patch', `${URL}/${body.data.id}`).send(wrong)),
    ).toEqual([400, code]);
  });

  it('have each name once in a specialization, also for two requests together', async () => {
    const { add } = await clinicWithSpecialization();
    const answers = await Promise.all([
      add({ nameAr: 'خلع ضرس العقل' }),
      add({ nameAr: 'خَلع ضرس العقل' }),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await errorOf(add({ nameAr: 'خلع ضرس العقل' }))).toEqual([
      409,
      'SERVICE_NAME_TAKEN',
    ]);
    const other = await clinicWithSpecialization();
    await other.add({ nameAr: 'خلع ضرس العقل' }).expect(201);
  });

  it('are out of reach of another clinic', async () => {
    const [a, b] = [
      await clinicWithSpecialization(),
      await clinicWithSpecialization(),
    ];
    const { body } = await b.add().expect(201);
    const path = `${URL}/${body.data.id}`;
    const list = await t.as(a.owner, 'get', URL).expect(200);
    expect(list.body.data).toEqual([]);
    for (const test of [
      a.add({ clinicSpecializationId: b.clinicSpecializationId }),
      t.as(a.owner, 'get', path),
      t.as(a.owner, 'patch', path).send({ price: 1 }),
      t.as(a.owner, 'post', `${path}/disable`),
      t.as(a.owner, 'delete', path),
      t.as(a.owner, 'delete', `${path}/image`),
    ]) {
      expect(await errorOf(test)).toEqual([404, 'NOT_FOUND']);
    }
    // The database refuses it as well.
    await expect(
      t.dataSource.query(
        'UPDATE services SET clinic_specialization_id = $1 WHERE id = $2',
        [a.clinicSpecializationId, body.data.id],
      ),
    ).rejects.toThrow('foreign key');
  });

  it('are seen but not changed from a branch', async () => {
    const { branchId, owner, add } = await clinicWithSpecialization();
    const { body } = await add().expect(201);
    const path = `${URL}/${body.data.id}`;
    const { token } = await t.addUser(owner, branchId, 'مدير الفرع');
    await t.as(token, 'get', path).expect(200);
    for (const test of [
      add({}, token),
      t.as(token, 'patch', path).send({ price: 1 }),
      t.as(token, 'delete', path),
    ]) {
      expect(await errorOf(test)).toEqual([403, 'FORBIDDEN']);
    }
  });

  it('keep their specialization in the clinic', async () => {
    const { owner, clinicSpecializationId, add } =
      await clinicWithSpecialization();
    await add().expect(201);
    expect(
      await errorOf(
        t.as(
          owner,
          'delete',
          `/dashboard/specializations/${clinicSpecializationId}`,
        ),
      ),
    ).toEqual([409, 'RECORD_IN_USE']);
  });

  it('delete their image with them', async () => {
    const { owner, add } = await clinicWithSpecialization();
    const { body } = await add().expect(201);
    const path = `${URL}/${body.data.id}`;
    const png = await sharp({
      create: { width: 900, height: 600, channels: 3, background: '#0af' },
    })
      .png()
      .toBuffer();
    const image = await t
      .as(owner, 'put', `${path}/image`)
      .attach('file', png, 'a.png')
      .expect(200);
    const read = await t.as(owner, 'get', path).expect(200);
    expect(read.body.data.image).toEqual(image.body.data);
    expect(t.disk.keys()).toHaveLength(2);
    await t.as(owner, 'delete', path).expect(204);
    expect(t.disk.keys()).toEqual([]);
  });

  it('show on the website without hidden ones and hidden prices', async () => {
    const { id, owner, clinicSpecializationId, add } =
      await clinicWithSpecialization();
    const open = await add({
      nameAr: 'أ',
      nameEn: 'Filling',
      showPrice: true,
    }).expect(201);
    const secret = await add({ nameAr: 'ب', price: 98765 }).expect(201);
    await add({ isVisible: false }).expect(201);
    const off = await add().expect(201);
    await t.as(owner, 'post', `${URL}/${off.body.data.id}/disable`).expect(204);

    const get = (query = '') =>
      t
        .as('', 'get', `${SITE}?clinicId=${id}${query}`)
        .set('x-lang', 'en')
        .expect(200);
    const { body, text } = await get();
    const common = {
      clinicSpecializationId,
      description: null,
      image: null,
      durationMinutes: null,
    };
    expect(body.data).toEqual([
      {
        ...common,
        id: open.body.data.id,
        name: 'Filling',
        priceType: 'fixed',
        price: 25000,
      },
      {
        ...common,
        id: secret.body.data.id,
        name: 'ب',
        priceType: 'hidden',
        price: null,
      },
    ]);
    expect(text).not.toContain('98765');
    expect(
      await errorOf(t.as('', 'get', `${SITE}?clinicId=${id}&sort=price`)),
    ).toEqual([400, 'VALIDATION_ERROR']);
    const filtered = await get(
      `&clinicSpecializationId=${clinicSpecializationId}`,
    );
    expect(filtered.body.data).toHaveLength(2);

    await t
      .as(
        owner,
        'patch',
        `/dashboard/specializations/${clinicSpecializationId}`,
      )
      .send({ isVisible: false })
      .expect(200);
    expect((await get()).body.data).toEqual([]);
  });
});
