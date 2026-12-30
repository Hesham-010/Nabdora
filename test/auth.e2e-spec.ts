import { Controller, Get } from '@nestjs/common';
import { PasswordHasher, Public } from '@nestjs/authentication';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { SignedInPatient } from '../src/auth/access.decorators.js';
import { QueueService } from '../src/rabbitmq/queue.service.js';
import { UsersService } from '../src/users/services/users.service.js';
import { setupApp } from '../src/setup-app.js';
import { TestQueues } from './support/test-queues.js';

@Controller('test')
class TestController {
  @Get('forgotten')
  forgotten() {
    return 'no decorator';
  }

  @Get('booking')
  @SignedInPatient()
  booking() {
    return 'ok';
  }

  @Get('public')
  @Public()
  open() {
    return 'ok';
  }
}

const PASSWORD = 'a good password';
let nextPhone = 1_000_000;
const newPhone = () => `+2010${String(nextPhone++).padStart(8, '0')}`;

interface Session {
  token: string;
  cookie: string;
}

describe('Authentication and permissions (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  const mailbox = new InMemoryMailTransport();
  let limiting = false;
  let admin: Session;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestController],
    })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(QueueService)
      .useFactory({ factory: () => new TestQueues() })
      .overrideProvider(MailTransport)
      .useValue(mailbox)
      .compile();
    app = module.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.init();
    dataSource = app.get(DataSource);
    // Every test signs in from one address: the limit has its own test.
    const canActivate = ThrottlerGuard.prototype.canActivate;
    vi.spyOn(ThrottlerGuard.prototype, 'canActivate').mockImplementation(
      function (this: ThrottlerGuard, context) {
        return limiting
          ? canActivate.call(this, context)
          : Promise.resolve(true);
      },
    );

    const phone = newPhone();
    const { temporaryPassword } = await app
      .get(UsersService)
      .saveSuperAdmin(dataSource.manager, phone, 'Admin');
    admin = await firstSignIn(phone, temporaryPassword);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const as = (
    { token }: Session,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
  ) => http()[method](path).set('Authorization', `Bearer ${token}`);

  const toSession = (response: request.Response): Session => ({
    token: response.body.data.accessToken,
    cookie: response.headers['set-cookie'][0].split(';')[0],
  });
  const signIn = async (phone: string, password = PASSWORD) =>
    toSession(
      await http()
        .post('/dashboard/auth/sign-in')
        .send({ phone, password })
        .expect(200),
    );
  async function firstSignIn(phone: string, temporaryPassword: string) {
    const session = await signIn(phone, temporaryPassword);
    await as(session, 'patch', '/dashboard/auth/password')
      .send({ currentPassword: temporaryPassword, newPassword: PASSWORD })
      .expect(204);
    return session;
  }

  async function newClinic() {
    const phone = newPhone();
    const { body } = await as(admin, 'post', '/dashboard/platform/clinics')
      .send({ nameAr: 'عيادة', owner: { nameAr: 'مالك', phone } })
      .expect(201);
    const { id, owner } = body.data;
    const session = await firstSignIn(phone, owner.temporaryPassword);
    const [branch] = await dataSource.query(
      `INSERT INTO clinics (parent_id, name_ar) VALUES ($1, 'فرع') RETURNING id`,
      [id],
    );
    const roles: { id: string; name: string }[] = (
      await as(session, 'get', '/dashboard/roles').expect(200)
    ).body.data;
    const role = (name: string) => roles.find((r) => r.name === name)!.id;
    return {
      id: id as string,
      branchId: branch.id as string,
      ownerId: owner.id as string,
      owner: session,
      ownerRole: role('صاحب العيادة'),
      managerRole: role('مدير الفرع'),
      doctorRole: role('طبيب'),
    };
  }

  async function addUser(actor: Session, clinicId: string, roleId: string) {
    const phone = newPhone();
    const { body } = await as(actor, 'post', '/dashboard/users')
      .send({ clinicId, roleId, nameAr: 'موظف', phone })
      .expect(201);
    const session = await firstSignIn(phone, body.data.temporaryPassword);
    return { id: body.data.id as string, phone, session };
  }

  const expectCode = async (
    test: request.Test,
    status: number,
    code: string,
  ) => {
    const { status: actual, body } = await test;
    expect([actual, body.code]).toEqual([status, code]);
  };

  describe('guards', () => {
    it('refuses a missing, forged or foreign token', async () => {
      const me = '/dashboard/auth/me';
      await expectCode(http().get(me), 401, 'UNAUTHORIZED');
      const [head, payload] = admin.token.split('.');
      for (const token of ['x', `${head}.${payload}.AAAA`]) {
        await expectCode(
          as({ token, cookie: '' }, 'get', me),
          401,
          'UNAUTHORIZED',
        );
      }
    });

    it('closes a route that declares nothing, even to the super admin', async () => {
      await expectCode(as(admin, 'get', '/test/forgotten'), 403, 'FORBIDDEN');
      await http().get('/test/public').expect(200);
    });

    it('blocks everything but the password change until the temporary password is replaced', async () => {
      const clinic = await newClinic();
      const phone = newPhone();
      const { body } = await as(clinic.owner, 'post', '/dashboard/users')
        .send({
          clinicId: clinic.id,
          roleId: clinic.managerRole,
          nameAr: 'م',
          phone,
        })
        .expect(201);
      const session = await signIn(phone, body.data.temporaryPassword);
      await expectCode(
        as(session, 'get', '/dashboard/users'),
        403,
        'PASSWORD_CHANGE_REQUIRED',
      );
      const me = await as(session, 'get', '/dashboard/auth/me').expect(200);
      expect(me.body.data.mustChangePassword).toBe(true);
    });

    it('checks the permissions of the role, as they are now', async () => {
      const clinic = await newClinic();
      const { session } = await addUser(
        clinic.owner,
        clinic.id,
        clinic.doctorRole,
      );
      await expectCode(
        as(session, 'get', '/dashboard/users'),
        403,
        'FORBIDDEN',
      );
      await as(clinic.owner, 'patch', `/dashboard/roles/${clinic.doctorRole}`)
        .send({ permissions: ['users.view'] })
        .expect(200);
      // The same token: permissions are not stored in it.
      await as(session, 'get', '/dashboard/users').expect(200);
    });

    it('keeps the platform to the super admin', async () => {
      const { owner } = await newClinic();
      await expectCode(
        as(owner, 'get', '/dashboard/platform/clinics'),
        403,
        'FORBIDDEN',
      );
      await as(admin, 'get', '/dashboard/platform/clinics').expect(200);
    });

    it('searches and sorts the main clinics by name', async () => {
      const [first, second] = [await newClinic(), await newClinic()];
      for (const [id, name] of [
        [first.id, 'عيادة الأمل ب'],
        [first.branchId, 'عيادة الأمل فرع'],
        [second.id, 'عيادة الأمل أ'],
      ]) {
        await dataSource.query(
          'UPDATE clinics SET name_ar = $1 WHERE id = $2',
          [name, id],
        );
      }
      const list = (query: string) =>
        as(admin, 'get', `/dashboard/platform/clinics?${query}`);
      const search = `search=${encodeURIComponent('الامل')}`;
      const { body } = await list(`${search}&sort=name`).expect(200);
      expect(body.data.map((row: { id: string }) => row.id)).toEqual([
        second.id,
        first.id,
      ]);
      expect(body.meta.total).toBe(2);
      await expectCode(list('sort=phone'), 400, 'VALIDATION_ERROR');
    });

    it('tells every account the name of its clinic', async () => {
      const clinic = await newClinic();
      const { session } = await addUser(
        clinic.owner,
        clinic.branchId,
        clinic.doctorRole,
      );
      const main = { id: clinic.id, nameAr: 'عيادة', nameEn: null };
      for (const [who, names] of [
        [
          session,
          {
            clinic: { id: clinic.branchId, nameAr: 'فرع', nameEn: null },
            mainClinic: main,
          },
        ],
        [clinic.owner, { clinic: main, mainClinic: null }],
        [admin, { clinic: null, mainClinic: null }],
      ] as const) {
        const me = await as(who, 'get', '/dashboard/auth/me').expect(200);
        expect(me.body.data).toMatchObject(names);
      }
    });
  });

  describe('sign-in', () => {
    it('accepts any way of writing the phone, and answers every failure alike', async () => {
      const clinic = await newClinic();
      const { phone } = await addUser(
        clinic.owner,
        clinic.id,
        clinic.doctorRole,
      );
      await signIn(phone.replace('+2', ''));
      const url = '/dashboard/auth/sign-in';
      const wrong = await http().post(url).send({ phone, password: 'wrong' });
      const unknown = await http()
        .post(url)
        .send({ phone: newPhone(), password: 'wrong' });
      expect([wrong.status, wrong.body.code]).toEqual([
        401,
        'INVALID_CREDENTIALS',
      ]);
      expect(unknown.body).toEqual(wrong.body);
    });

    it('keeps the refresh token in a cookie scripts cannot read', async () => {
      const clinic = await newClinic();
      const { phone } = await addUser(
        clinic.owner,
        clinic.id,
        clinic.doctorRole,
      );
      const response = await http()
        .post('/dashboard/auth/sign-in')
        .send({ phone, password: PASSWORD });
      expect(Object.keys(response.body.data).sort()).toEqual([
        'accessToken',
        'expiresIn',
      ]);
      expect(response.body.data.expiresIn).toBe(600);
      const [cookie] = response.headers['set-cookie'];
      for (const part of ['__Host-', 'HttpOnly', 'Secure', 'SameSite=Lax']) {
        expect(cookie).toContain(part);
      }
    });

    it('limits guesses for one account', async () => {
      limiting = true;
      try {
        const attempt = () =>
          http()
            .post('/dashboard/auth/sign-in')
            .send({ phone: '01099999999', password: 'wrong' });
        for (let i = 0; i < 5; i++) await attempt().expect(401);
        await expectCode(attempt(), 429, 'TOO_MANY_REQUESTS');
      } finally {
        limiting = false;
      }
    });
  });

  describe('devices', () => {
    const refresh = (cookie: string) =>
      http().post('/dashboard/auth/refresh').set('Cookie', cookie);
    const me = (session: Session) => as(session, 'get', '/dashboard/auth/me');
    const newUser = async () => {
      const clinic = await newClinic();
      return addUser(clinic.owner, clinic.id, clinic.doctorRole);
    };

    it('renews the access token, and signs the device out when a refresh token is reused', async () => {
      const { session } = await newUser();
      const next = toSession(await refresh(session.cookie).expect(200));
      expect(next.cookie).not.toBe(session.cookie);
      await me(next).expect(200);

      await refresh(session.cookie).expect(401);
      await refresh(next.cookie).expect(401);
      await me(next).expect(401);
    });

    it('lists devices and ends one without touching the others', async () => {
      const { phone, session } = await newUser();
      const other = await signIn(phone);
      const { body } = await as(
        session,
        'get',
        '/dashboard/auth/sessions',
      ).expect(200);
      expect(body.data).toHaveLength(2);
      const target = body.data.find((d: { current: boolean }) => !d.current);

      await as(
        session,
        'delete',
        `/dashboard/auth/sessions/${target.id}`,
      ).expect(204);
      await me(other).expect(401);
      await refresh(other.cookie).expect(401);
      await me(session).expect(200);
    });

    it('does not end the device of someone else', async () => {
      const [a, b] = [await newUser(), await newUser()];
      const { body } = await as(b.session, 'get', '/dashboard/auth/sessions');
      await expectCode(
        as(a.session, 'delete', `/dashboard/auth/sessions/${body.data[0].id}`),
        404,
        'NOT_FOUND',
      );
      await me(b.session).expect(200);
    });

    it('signs out at once, access token included', async () => {
      const { session } = await newUser();
      await http()
        .post('/dashboard/auth/sign-out')
        .set('Cookie', session.cookie)
        .expect(204);
      await me(session).expect(401);
      await refresh(session.cookie).expect(401);
    });

    it('signs the other devices out when the password changes', async () => {
      const { phone, session } = await newUser();
      const other = await signIn(phone);
      await as(session, 'patch', '/dashboard/auth/password')
        .send({ currentPassword: PASSWORD, newPassword: 'another password' })
        .expect(204);
      await me(session).expect(200);
      await me(other).expect(401);
    });
  });

  describe('users', () => {
    it('hides the users and roles of another clinic', async () => {
      const [a, b] = [await newClinic(), await newClinic()];
      const { body } = await as(a.owner, 'get', '/dashboard/users').expect(200);
      expect(body.data.map((u: { id: string }) => u.id)).toEqual([a.ownerId]);

      const user = `/dashboard/users/${b.ownerId}`;
      const role = `/dashboard/roles/${b.doctorRole}`;
      for (const test of [
        as(a.owner, 'patch', user).send({ nameAr: 'x' }),
        as(a.owner, 'post', `${user}/disable`),
        as(a.owner, 'post', `${user}/reset-password`),
        as(a.owner, 'patch', role).send({ name: 'x' }),
        as(a.owner, 'delete', role),
        as(a.owner, 'post', '/dashboard/roles').send({
          clinicId: b.id,
          name: 'x',
          permissions: [],
        }),
        as(a.owner, 'post', '/dashboard/users').send({
          clinicId: b.id,
          roleId: b.doctorRole,
          nameAr: 'x',
          phone: newPhone(),
        }),
        // A role of another clinic in the caller's own clinic.
        as(a.owner, 'post', '/dashboard/users').send({
          clinicId: a.id,
          roleId: b.doctorRole,
          nameAr: 'x',
          phone: newPhone(),
        }),
      ]) {
        await expectCode(test, 404, 'NOT_FOUND');
      }
    });

    it('limits a branch account to its branch', async () => {
      const clinic = await newClinic();
      const manager = await addUser(
        clinic.owner,
        clinic.branchId,
        clinic.managerRole,
      );
      const { body } = await as(manager.session, 'get', '/dashboard/users');
      expect(body.data.map((u: { id: string }) => u.id)).toEqual([manager.id]);
      const { body: all } = await as(clinic.owner, 'get', '/dashboard/users');
      expect(all.meta.total).toBe(2);
      await expectCode(
        as(manager.session, 'post', '/dashboard/users').send({
          clinicId: clinic.id,
          roleId: clinic.doctorRole,
          nameAr: 'x',
          phone: newPhone(),
        }),
        404,
        'NOT_FOUND',
      );
    });

    it('stops a manager from making or taking over an owner', async () => {
      const clinic = await newClinic();
      const manager = await addUser(
        clinic.owner,
        clinic.id,
        clinic.managerRole,
      );
      const doctor = await addUser(clinic.owner, clinic.id, clinic.doctorRole);
      const owner = `/dashboard/users/${clinic.ownerId}`;
      for (const test of [
        as(manager.session, 'post', `${owner}/reset-password`),
        as(manager.session, 'post', `${owner}/disable`),
        as(manager.session, 'patch', owner).send({ phone: newPhone() }),
        as(manager.session, 'patch', `/dashboard/users/${doctor.id}`).send({
          roleId: clinic.ownerRole,
        }),
      ]) {
        await expectCode(test, 403, 'ROLE_ABOVE_YOURS');
      }
      await as(
        manager.session,
        'post',
        `/dashboard/users/${doctor.id}/reset-password`,
      ).expect(200);
    });

    it('stops a disabled user at once, and lets them back when enabled', async () => {
      const clinic = await newClinic();
      const { id, phone, session } = await addUser(
        clinic.owner,
        clinic.id,
        clinic.doctorRole,
      );
      await as(clinic.owner, 'post', `/dashboard/users/${id}/disable`).expect(
        204,
      );
      await as(session, 'get', '/dashboard/auth/me').expect(401);
      await http()
        .post('/dashboard/auth/sign-in')
        .send({ phone, password: PASSWORD })
        .expect(401);
      await as(clinic.owner, 'post', `/dashboard/users/${id}/enable`).expect(
        204,
      );
      await signIn(phone);
    });

    it('protects the last owner and the own account', async () => {
      const clinic = await newClinic();
      const own = `/dashboard/users/${clinic.ownerId}`;
      await expectCode(
        as(clinic.owner, 'post', `${own}/disable`),
        403,
        'CANNOT_CHANGE_SELF',
      );
      await expectCode(
        as(clinic.owner, 'patch', own).send({ roleId: clinic.doctorRole }),
        403,
        'CANNOT_CHANGE_SELF',
      );
      await expectCode(as(admin, 'post', `${own}/disable`), 409, 'LAST_OWNER');
      await expectCode(
        as(admin, 'patch', own).send({ roleId: clinic.doctorRole }),
        409,
        'LAST_OWNER',
      );

      // Two owners who disable each other at the same moment: one stays.
      const second = await addUser(clinic.owner, clinic.id, clinic.ownerRole);
      await Promise.all([
        as(clinic.owner, 'post', `/dashboard/users/${second.id}/disable`),
        as(second.session, 'post', `${own}/disable`),
      ]);
      const [{ count }] = await dataSource.query(
        'SELECT count(*)::int FROM users WHERE role_id = $1 AND disabled_at IS NULL',
        [clinic.ownerRole],
      );
      expect(count).toBe(1);
    });

    it('moves a user between branches, and keeps owners on the main clinic', async () => {
      const clinic = await newClinic();
      const { id } = await addUser(clinic.owner, clinic.id, clinic.doctorRole);
      const { body } = await as(clinic.owner, 'patch', `/dashboard/users/${id}`)
        .send({ clinicId: clinic.branchId })
        .expect(200);
      expect(body.data.clinicId).toBe(clinic.branchId);
      await expectCode(
        as(clinic.owner, 'patch', `/dashboard/users/${id}`).send({
          roleId: clinic.ownerRole,
        }),
        409,
        'OWNER_NEEDS_MAIN_CLINIC',
      );
    });

    it('refuses a phone that any clinic already uses', async () => {
      const [a, b] = [await newClinic(), await newClinic()];
      const { phone } = await addUser(a.owner, a.id, a.doctorRole);
      await expectCode(
        as(b.owner, 'post', '/dashboard/users').send({
          clinicId: b.id,
          roleId: b.doctorRole,
          nameAr: 'x',
          phone,
        }),
        409,
        'PHONE_TAKEN',
      );
    });
  });

  describe('roles', () => {
    it('lets the owner add, change and delete a role that nobody holds', async () => {
      const clinic = await newClinic();
      const { body } = await as(clinic.owner, 'post', '/dashboard/roles')
        .send({
          clinicId: clinic.id,
          name: 'مساعد',
          permissions: ['patients.view'],
        })
        .expect(201);
      const role = `/dashboard/roles/${body.data.id}`;
      await as(clinic.owner, 'patch', role)
        .send({ name: 'مساعد طبيب' })
        .expect(200);
      await as(clinic.owner, 'delete', role).expect(204);

      await addUser(clinic.owner, clinic.id, clinic.doctorRole);
      await expectCode(
        as(clinic.owner, 'delete', `/dashboard/roles/${clinic.doctorRole}`),
        409,
        'RECORD_IN_USE',
      );
    });

    it('never puts role management or platform permissions in a role', async () => {
      const clinic = await newClinic();
      for (const permission of ['roles.update', 'platform.createClinic', 'x']) {
        await expectCode(
          as(
            clinic.owner,
            'patch',
            `/dashboard/roles/${clinic.managerRole}`,
          ).send({ permissions: [permission] }),
          400,
          'VALIDATION_ERROR',
        );
      }
      // Even when the row was edited by hand.
      await dataSource.query(
        `UPDATE roles SET permissions = '{roles.update,platform.createClinic,roles.view}' WHERE id = $1`,
        [clinic.managerRole],
      );
      const { session } = await addUser(
        clinic.owner,
        clinic.id,
        clinic.managerRole,
      );
      const me = await as(session, 'get', '/dashboard/auth/me');
      expect(me.body.data.permissions).toEqual(['roles.view']);
    });

    it('is closed to managers, and the owner role never changes', async () => {
      const clinic = await newClinic();
      const { session } = await addUser(
        clinic.owner,
        clinic.id,
        clinic.managerRole,
      );
      await expectCode(
        as(session, 'patch', `/dashboard/roles/${clinic.doctorRole}`).send({
          name: 'x',
        }),
        403,
        'FORBIDDEN',
      );
      await expectCode(
        as(clinic.owner, 'patch', `/dashboard/roles/${clinic.ownerRole}`).send({
          permissions: [],
        }),
        409,
        'OWNER_ROLE_FIXED',
      );
    });

    it('are the clinic owner’s: the super admin only sees them', async () => {
      const clinic = await newClinic();
      const role = `/dashboard/roles/${clinic.doctorRole}`;
      for (const change of [
        as(admin, 'post', '/dashboard/roles').send({
          clinicId: clinic.id,
          name: 'x',
          permissions: [],
        }),
        as(admin, 'patch', role).send({ permissions: [] }),
        as(admin, 'delete', role),
      ]) {
        await expectCode(change, 403, 'FORBIDDEN');
      }
      await as(admin, 'get', '/dashboard/roles').expect(200);
    });
  });

  describe('super admin', () => {
    it('resets the password of an owner', async () => {
      const clinic = await newClinic();
      const { body } = await as(
        admin,
        'post',
        `/dashboard/users/${clinic.ownerId}/reset-password`,
      ).expect(200);
      expect(body.data.temporaryPassword).toHaveLength(16);
      await as(clinic.owner, 'get', '/dashboard/auth/me').expect(401);
    });

    it('stops and restores a whole clinic, branches included', async () => {
      const clinic = await newClinic();
      const branchUser = await addUser(
        clinic.owner,
        clinic.branchId,
        clinic.doctorRole,
      );
      const url = `/dashboard/platform/clinics/${clinic.id}`;
      await as(admin, 'post', `${url}/disable`).expect(204);
      for (const session of [clinic.owner, branchUser.session]) {
        await as(session, 'get', '/dashboard/auth/me').expect(401);
      }
      await http()
        .post('/dashboard/auth/sign-in')
        .send({ phone: branchUser.phone, password: PASSWORD })
        .expect(401);
      await as(admin, 'post', `${url}/enable`).expect(204);
      await as(clinic.owner, 'get', '/dashboard/auth/me').expect(200);
    });

    it('leaves nothing behind when creating a clinic fails', async () => {
      const count = async () =>
        (await dataSource.query('SELECT count(*)::int FROM clinics'))[0].count;
      const before = await count();
      const phone = newPhone();
      const create = () =>
        as(admin, 'post', '/dashboard/platform/clinics').send({
          nameAr: 'عيادة',
          owner: { nameAr: 'مالك', phone },
        });
      const results = await Promise.all([create(), create()]);
      expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(await count()).toBe(before + 1);
    });

    it('is not listed to clinics', async () => {
      const { body } = await as(admin, 'get', '/dashboard/auth/me');
      await expectCode(
        as(admin, 'post', `/dashboard/users/${body.data.id}/disable`),
        404,
        'NOT_FOUND',
      );
    });
  });

  describe('patients', () => {
    let nextPatient = 1;
    const signUp = async () => {
      const email = `patient${nextPatient++}@example.com`;
      const response = await http()
        .post('/website/auth/sign-up')
        .send({
          name: 'مريض',
          email: ` ${email.toUpperCase()} `,
          password: PASSWORD,
        })
        .expect(201);
      return { email, session: toSession(response) };
    };
    const linkToken = (email: string, page: string) =>
      mailbox.assertSent({ to: email }).link(page).searchParams.get('token');

    it('signs up, confirms the email once, and only then uses protected routes', async () => {
      const { email, session } = await signUp();
      const me = await as(session, 'get', '/website/auth/me').expect(200);
      expect(me.body.data).toMatchObject({ email, emailVerified: false });
      await expectCode(
        as(session, 'get', '/test/booking'),
        403,
        'EMAIL_UNVERIFIED',
      );

      const token = await vi.waitFor(() => linkToken(email, '/verify-email'));
      const verify = () =>
        http().post('/website/auth/email/verify').send({ token });
      await verify().expect(204);
      await expectCode(verify(), 400, 'INVALID_LINK');
      await as(session, 'get', '/test/booking').expect(200);
      await expectCode(
        as(session, 'post', '/website/auth/email/resend'),
        409,
        'EMAIL_ALREADY_VERIFIED',
      );
    });

    it('keeps patients out of the dashboard, and users out of patient routes', async () => {
      const { session } = await signUp();
      const { body } = await as(session, 'get', '/website/auth/me');
      for (const path of [
        '/dashboard/auth/me',
        '/dashboard/users',
        '/dashboard/platform/clinics',
      ]) {
        await as(session, 'get', path).expect(401);
      }
      // A refresh on the other side gives no way in either.
      const renamed = session.cookie.replace('website', 'dashboard');
      const moved = toSession(
        await http()
          .post('/dashboard/auth/refresh')
          .set('Cookie', renamed)
          .expect(200),
      );
      await as(moved, 'get', '/dashboard/auth/me').expect(401);
      await as(admin, 'get', '/website/auth/me').expect(401);
      expect(body.data.emailVerified).toBe(false);
    });

    it('resets a forgotten password by email, and signs every device out', async () => {
      const { email, session } = await signUp();
      const forgot = (address: string) =>
        http().post('/website/auth/password/forgot').send({ email: address });
      await forgot('nobody@example.com').expect(204);
      await forgot(email).expect(204);
      const token = await vi.waitFor(() => linkToken(email, '/reset-password'));
      await http()
        .post('/website/auth/password/reset')
        .send({ token, password: 'a new password' })
        .expect(204);
      await as(session, 'get', '/website/auth/me').expect(401);
      await http()
        .post('/website/auth/sign-in')
        .send({ email, password: 'a new password' })
        .expect(200);
    });

    it('writes to each patient in their own language', async () => {
      const email = 'english@example.com';
      const subjects = () =>
        mailbox.filter({ to: email }).map((mail) => mail.subject);
      const session = toSession(
        await http()
          .post('/website/auth/sign-up')
          .set('x-lang', 'en')
          .send({ name: 'Sam', email, password: PASSWORD })
          .expect(201),
      );
      await vi.waitFor(() =>
        expect(subjects()).toContain('Confirm your email address'),
      );

      const change = (lang: string) =>
        as(session, 'patch', '/website/auth/language').send({ lang });
      await change('fr').expect(400);
      await change('ar').expect(204);
      const me = await as(session, 'get', '/website/auth/me').expect(200);
      expect(me.body.data.lang).toBe('ar');
      // The account's language counts, not that of the request.
      await http()
        .post('/website/auth/password/forgot')
        .set('x-lang', 'en')
        .send({ email })
        .expect(204);
      await vi.waitFor(() => linkToken(email, '/reset-password'));
      expect(subjects()).not.toContain('Reset your password');
    });

    it('limits confirmation emails to one inbox', async () => {
      const { session } = await signUp();
      limiting = true;
      try {
        const resend = () => as(session, 'post', '/website/auth/email/resend');
        for (let i = 0; i < 3; i++) await resend().expect(204);
        await expectCode(resend(), 429, 'TOO_MANY_REQUESTS');
      } finally {
        limiting = false;
      }
    });

    it('refuses an email that is taken', async () => {
      const { email } = await signUp();
      await expectCode(
        http()
          .post('/website/auth/sign-up')
          .send({ name: 'x', email, password: PASSWORD }),
        409,
        'EMAIL_TAKEN',
      );
    });

    it('refuses a write posted from another website', async () => {
      const { email } = await signUp();
      const post = (origin: string) =>
        http()
          .post('/website/auth/sign-in')
          .set('Origin', origin)
          .set('Sec-Fetch-Site', 'cross-site')
          .send({ email, password: PASSWORD });
      await post('https://evil.example').expect(403);
      await post('http://localhost:3001').expect(200);
    });
  });
});
