import { SchedulerRegistry } from '@nestjs/schedule';
import { PasswordHasher } from '@nestjs/authentication';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryDisk } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { PUBLIC_DISK } from '../../src/files/public-disk.js';
import { QueueService } from '../../src/rabbitmq/queue.service.js';
import { setupApp } from '../../src/setup-app.js';
import { UsersService } from '../../src/users/services/users.service.js';
import { TestQueues } from './test-queues.js';

const PASSWORD = 'a good password';

/** The whole app with a signed-in super admin, and ways to add clinics and staff. No sign-in or upload limits. */
export async function startClinicApp() {
  vi.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const disk = new InMemoryDisk({ publicUrl: 'https://files.test' });
  const mailbox = new InMemoryMailTransport();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PasswordHasher)
    .useValue(new PasswordHasher({ logN: 10 }))
    .overrideProvider(QueueService)
    .useFactory({ factory: () => new TestQueues() })
    .overrideProvider(MailTransport)
    .useValue(mailbox)
    .overrideProvider(PUBLIC_DISK)
    .useValue(disk)
    .compile();
  const app = module.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.init();
  // Test files share one database: a test runs a job itself.
  for (const job of app.get(SchedulerRegistry).getCronJobs().values()) {
    void job.stop();
  }
  const dataSource = app.get(DataSource);

  // Test files share one database.
  const newPhone = () =>
    `+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const as = (
    token: string,
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
  ) => {
    const test = request(app.getHttpServer())[method](path);
    return token ? test.set('Authorization', `Bearer ${token}`) : test;
  };
  const firstSignIn = async (phone: string, temporary: string) => {
    const { body } = await as('', 'post', '/dashboard/auth/sign-in')
      .send({ phone, password: temporary })
      .expect(200);
    const token = body.data.accessToken as string;
    await as(token, 'patch', '/dashboard/auth/password')
      .send({ currentPassword: temporary, newPassword: PASSWORD })
      .expect(204);
    return token;
  };

  const adminPhone = newPhone();
  const { temporaryPassword } = await app
    .get(UsersService)
    .saveSuperAdmin(dataSource.manager, adminPhone, 'Admin');
  const admin = await firstSignIn(adminPhone, temporaryPassword);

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
      ownerId: owner.id as string,
      owner: await firstSignIn(phone, owner.temporaryPassword),
    };
  }
  /** `roleName` is one of the roles a clinic starts with. */
  async function addUser(
    owner: string,
    clinicId: string,
    roleName: string,
    nameAr = 'موظف',
  ) {
    const phone = newPhone();
    const roles = await as(owner, 'get', '/dashboard/roles').expect(200);
    const { id: roleId } = roles.body.data.find(
      (role: { name: string }) => role.name === roleName,
    );
    const { body } = await as(owner, 'post', '/dashboard/users')
      .send({ clinicId, roleId, nameAr, phone })
      .expect(201);
    return {
      id: body.data.id as string,
      phone,
      token: await firstSignIn(phone, body.data.temporaryPassword),
    };
  }

  return {
    app,
    dataSource,
    disk,
    mailbox,
    admin,
    newPhone,
    as,
    newClinic,
    addUser,
    close: async () => {
      vi.restoreAllMocks();
      await app.close();
    },
  };
}
export type ClinicApp = Awaited<ReturnType<typeof startClinicApp>>;

/** `[status, code]` of an error answer. */
export const errorOf = async (test: request.Test) => {
  const { status, body } = await test;
  return [status, body.code];
};
