import { PasswordHasher } from '@nestjs/authentication';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryDisk } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import sharp from 'sharp';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { PUBLIC_DISK } from '../src/files/public-disk.js';
import { FilesService } from '../src/files/services/files.service.js';
import { QueueService } from '../src/rabbitmq/queue.service.js';
import { setupApp } from '../src/setup-app.js';
import { UsersService } from '../src/users/services/users.service.js';
import { TestQueues } from './support/test-queues.js';

const PASSWORD = 'a good password';
const PUBLIC_URL = 'https://files.test';
let nextPhone = 3_000_000;
const newPhone = () => `+2010${String(nextPhone++).padStart(8, '0')}`;

async function startApp(disk: InMemoryDisk | null) {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PasswordHasher)
    .useValue(new PasswordHasher({ logN: 10 }))
    .overrideProvider(QueueService)
    .useFactory({ factory: () => new TestQueues() })
    .overrideProvider(PUBLIC_DISK)
    .useValue(disk)
    .compile();
  const app = module.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.init();
  return app;
}

describe('Clinic logo (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let admin: string;
  let png: Buffer;
  let limiting = false;
  const disk = new InMemoryDisk({ publicUrl: PUBLIC_URL });

  const as = (
    token: string,
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    server = app,
  ) =>
    request(server.getHttpServer())
      [method](path)
      .set('Authorization', `Bearer ${token}`);
  const upload = (
    token: string,
    id: string,
    file = png,
    name = 'logo.png',
    server = app,
  ) =>
    as(token, 'put', `/dashboard/clinics/${id}/logo`, server).attach(
      'file',
      file,
      name,
    );
  const signIn = async (phone: string, password: string) =>
    (
      await request(app.getHttpServer())
        .post('/dashboard/auth/sign-in')
        .send({ phone, password })
        .expect(200)
    ).body.data.accessToken as string;
  const firstSignIn = async (phone: string, temporary: string) => {
    const token = await signIn(phone, temporary);
    await as(token, 'patch', '/dashboard/auth/password')
      .send({ currentPassword: temporary, newPassword: PASSWORD })
      .expect(204);
    return token;
  };
  async function newClinic() {
    const phone = newPhone();
    const { body } = await as(admin, 'post', '/dashboard/platform/clinics')
      .send({ nameAr: 'عيادة', owner: { nameAr: 'مالك', phone } })
      .expect(201);
    const { id, owner } = body.data;
    const [branch] = await dataSource.query(
      `INSERT INTO clinics (parent_id, name_ar) VALUES ($1, 'فرع') RETURNING id`,
      [id],
    );
    return {
      id: id as string,
      branchId: branch.id as string,
      owner: await firstSignIn(phone, owner.temporaryPassword),
    };
  }
  async function addUser(owner: string, clinicId: string, roleName: string) {
    const phone = newPhone();
    const roles = await as(owner, 'get', '/dashboard/roles').expect(200);
    const { id: roleId } = roles.body.data.find(
      (role: { name: string }) => role.name === roleName,
    );
    const { body } = await as(owner, 'post', '/dashboard/users')
      .send({ clinicId, roleId, nameAr: 'موظف', phone })
      .expect(201);
    return firstSignIn(phone, body.data.temporaryPassword);
  }
  /** The keys the database knows for this clinic. */
  const keysOf = async (clinicId: string): Promise<string[]> =>
    (
      await dataSource.query(
        `SELECT f.storage_key FROM files f
         JOIN clinics c ON c.logo_file_id = f.id WHERE f.clinic_id = $1`,
        [clinicId],
      )
    ).map((row: { storage_key: string }) => row.storage_key);
  const expectCode = async (
    test: request.Test,
    status: number,
    code: string,
  ) => {
    const { status: actual, body } = await test;
    expect([actual, body.code]).toEqual([status, code]);
  };

  beforeAll(async () => {
    app = await startApp(disk);
    dataSource = app.get(DataSource);
    const canActivate = ThrottlerGuard.prototype.canActivate;
    vi.spyOn(ThrottlerGuard.prototype, 'canActivate').mockImplementation(
      function (this: ThrottlerGuard, context) {
        return limiting
          ? canActivate.call(this, context)
          : Promise.resolve(true);
      },
    );
    png = await sharp({
      create: { width: 800, height: 400, channels: 4, background: '#0f08' },
    })
      .png()
      .toBuffer();
    const phone = newPhone();
    const { temporaryPassword } = await app
      .get(UsersService)
      .saveSuperAdmin(dataSource.manager, phone, 'Admin');
    admin = await firstSignIn(phone, temporaryPassword);
  });
  beforeEach(() => disk.clear());
  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('stores the logo as a small WebP on a public address', async () => {
    const { id, owner } = await newClinic();
    const { body } = await upload(owner, id).expect(200);
    const [key] = disk.keys();
    expect(disk.keys()).toHaveLength(1);
    expect(body.data).toEqual({
      url: `${PUBLIC_URL}/${key}`,
      smallUrl: null,
      width: 512,
      height: 256,
    });
    expect(await keysOf(id)).toEqual([key]);
    expect(await disk.stat(key)).toMatchObject({
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });
  });

  it('deletes the old logo when it is replaced or removed', async () => {
    const { id, owner } = await newClinic();
    await upload(owner, id).expect(200);
    const [first] = disk.keys();
    await upload(owner, id).expect(200);
    expect(disk.keys()).toHaveLength(1);
    expect(disk.keys()).not.toContain(first);

    for (let i = 0; i < 2; i++) {
      await as(owner, 'delete', `/dashboard/clinics/${id}/logo`).expect(204);
    }
    expect(disk.keys()).toEqual([]);
    const files = await dataSource.query(
      'SELECT 1 FROM files WHERE clinic_id = $1',
      [id],
    );
    expect(files).toEqual([]);
  });

  it('keeps one logo when several arrive together', async () => {
    const { id, owner } = await newClinic();
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => upload(owner, id)),
    );
    expect(answers.map(({ status }) => status)).toEqual(Array(8).fill(200));
    expect(disk.keys()).toEqual(await keysOf(id));
    expect(disk.keys()).toHaveLength(1);
  });

  it('keeps each clinic to its own logo', async () => {
    const [a, b] = [await newClinic(), await newClinic()];
    await upload(b.owner, b.id).expect(200);
    const before = disk.keys();
    const manager = await addUser(a.owner, a.branchId, 'مدير الفرع');
    await dataSource.query(
      `UPDATE roles SET permissions = '{clinic.update}'
       WHERE clinic_id = $1 AND name = 'مدير الفرع'`,
      [a.id],
    );
    for (const [token, id] of [
      [a.owner, b.id],
      [a.owner, a.branchId],
      [manager, a.id],
    ]) {
      await expectCode(upload(token, id), 404, 'NOT_FOUND');
      await expectCode(
        as(token, 'delete', `/dashboard/clinics/${id}/logo`),
        404,
        'NOT_FOUND',
      );
    }
    expect(disk.keys()).toEqual(before);

    // The database refuses it too.
    await expect(
      dataSource.query(
        `UPDATE clinics SET logo_file_id =
           (SELECT id FROM files WHERE clinic_id = $1) WHERE id = $2`,
        [b.id, a.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('refuses whoever may not change the clinic, before reading the file', async () => {
    const { id, owner } = await newClinic();
    const doctor = await addUser(owner, id, 'طبيب');
    // The wrong field: the answer would be 400 if the file were read.
    const send = (token: string) =>
      as(token, 'put', `/dashboard/clinics/${id}/logo`).attach(
        'other',
        png,
        'logo.png',
      );
    await expectCode(send(doctor), 403, 'FORBIDDEN');
    await expectCode(send('x'), 401, 'UNAUTHORIZED');
  });

  it('refuses a file over the limit', async () => {
    const { id, owner } = await newClinic();
    const large = Buffer.alloc(2 * 1024 * 1024 + 1);
    await expectCode(upload(owner, id, large), 413, 'PAYLOAD_TOO_LARGE');
    expect(disk.keys()).toEqual([]);
  });

  it('refuses a missing file and what is not an image', async () => {
    const { id, owner } = await newClinic();
    const url = `/dashboard/clinics/${id}/logo`;
    await expectCode(as(owner, 'put', url), 400, 'FILE_REQUIRED');
    for (const content of ['<html></html>', '<svg/>']) {
      await expectCode(
        upload(owner, id, Buffer.from(content)),
        415,
        'FILE_TYPE_NOT_ALLOWED',
      );
    }
    await expectCode(
      upload(owner, id, png.subarray(0, 100)),
      400,
      'IMAGE_UNREADABLE',
    );
    await expectCode(
      as(owner, 'put', url).attach('other', png, 'a.png'),
      400,
      'BAD_REQUEST',
    );
    expect(disk.keys()).toEqual([]);
  });

  it('keeps the old logo when the storage or the database fails', async () => {
    const { id, owner } = await newClinic();
    await upload(owner, id).expect(200);
    const before = disk.keys();

    const put = vi.spyOn(disk, 'put').mockRejectedValueOnce(new Error('down'));
    await expectCode(upload(owner, id), 503, 'SERVICE_UNAVAILABLE');
    put.mockRestore();

    const { id: uploadedBy } = (
      await as(owner, 'get', '/dashboard/auth/me').expect(200)
    ).body.data;
    await expect(
      app.get(FilesService).setImage(
        {
          purpose: 'clinicLogo',
          clinicId: id,
          uploadedBy,
          link: () => Promise.reject(new Error('database')),
        },
        png,
      ),
    ).rejects.toThrow('database');
    expect(disk.keys()).toEqual(before);
    expect(await keysOf(id)).toEqual(before);
  });

  it('tries again later when the old logo cannot be deleted', async () => {
    const { id, owner } = await newClinic();
    await upload(owner, id).expect(200);
    vi.spyOn(disk, 'delete').mockRejectedValueOnce(new Error('down'));
    await upload(owner, id).expect(200);
    await vi.waitFor(() => expect(disk.keys()).toHaveLength(1), 5000);
    expect(disk.keys()).toEqual(await keysOf(id));
  });

  it('stores two sizes of a large image, and lets only system images have no clinic', async () => {
    const { id, owner } = await newClinic();
    const { id: uploadedBy } = (
      await as(owner, 'get', '/dashboard/auth/me').expect(200)
    ).body.data;
    const files = app.get(FilesService);
    const link = () => Promise.resolve(null);
    const image = await files.setImage(
      { purpose: 'specializationImage', clinicId: null, uploadedBy, link },
      png,
    );
    expect(image).toMatchObject({ width: 800, height: 400 });
    expect(
      disk
        .keys()
        .map((key) => `${PUBLIC_URL}/${key}`)
        .sort(),
    ).toEqual([image.url, image.smallUrl].sort());

    for (const [purpose, clinicId] of [
      ['clinicLogo', null],
      ['specializationIcon', id],
    ] as const) {
      await expect(
        files.setImage({ purpose, clinicId, uploadedBy, link }, png),
      ).rejects.toMatchObject({ code: '23514' });
    }
  });

  it('limits uploads per user', async () => {
    const { id, owner } = await newClinic();
    limiting = true;
    try {
      const url = `/dashboard/clinics/${id}/logo`;
      for (let i = 0; i < 20; i++) await as(owner, 'put', url).expect(400);
      await expectCode(as(owner, 'put', url), 429, 'TOO_MANY_REQUESTS');
    } finally {
      limiting = false;
    }
  });

  it('runs without the storage settings, with uploading off', async () => {
    const { id, owner } = await newClinic();
    const server = await startApp(null);
    try {
      await as(owner, 'get', '/dashboard/auth/me', server).expect(200);
      await expectCode(
        upload(owner, id, png, 'logo.png', server),
        503,
        'FILES_OFF',
      );
    } finally {
      await server.close();
    }
  });
});
