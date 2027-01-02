import { RegistrationService } from '../src/registration/services/registration.service.js';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';

const PASSWORD = 'a good password';
const PLATFORM = '/dashboard/platform/clinics';

describe('Clinics that register themselves (e2e)', () => {
  let t: ClinicApp;
  let next = 1;

  beforeAll(async () => {
    t = await startClinicApp();
  });
  afterAll(() => t.close());

  const newForm = () => {
    const n = next++;
    return {
      clinicNameAr: `عيادة ${n}`,
      slug: `self-${n}`,
      nameAr: 'مالك',
      phone: t.newPhone(),
      email: `owner${n}@example.com`,
      password: PASSWORD,
    };
  };
  type Form = ReturnType<typeof newForm>;
  const post = (path: string, data: object) =>
    t.as('', 'post', `/dashboard/auth/${path}`).send(data);
  const register = (form: Form) => post('register', form);
  const signIn = ({ phone, password }: Pick<Form, 'phone' | 'password'>) =>
    post('sign-in', { phone, password });
  const linkToken = (email: string, page: string) => {
    const mails = t.mailbox.filter({ to: email });
    const link = mails
      .map((mail) =>
        new RegExp(`http[^"<\\s]*${page}\\?token=([\\w-]+)`).exec(
          String(mail.html),
        ),
      )
      .findLast(Boolean);
    if (!link) throw new Error(`No ${page} email yet`);
    expect(link[0]).toContain('http://localhost:3002/');
    return link[1];
  };
  const confirm = async ({ email }: Form) => {
    const token = await vi.waitFor(() => linkToken(email, '/verify-email'));
    await post('email/verify', { token }).expect(204);
  };
  async function openClinic() {
    const form = newForm();
    const { body } = await register(form).expect(201);
    await confirm(form);
    const session = await signIn(form).expect(200);
    return {
      form,
      id: body.data.id as string,
      token: session.body.data.accessToken as string,
    };
  }
  const page = (slug: string) => t.as('', 'get', `/website/clinics/${slug}`);

  it('opens the dashboard after the email, and the website after the approval', async () => {
    await t.dataSource.query(
      `UPDATE users SET email = 'admin@example.com' WHERE is_super_admin`,
    );
    const form = newForm();
    const { body } = await register(form).expect(201);
    const { id } = body.data;
    expect(await errorOf(signIn(form))).toEqual([403, 'EMAIL_UNVERIFIED']);
    // A wrong password learns nothing.
    expect(
      await errorOf(signIn({ ...form, password: 'something else' })),
    ).toEqual([401, 'INVALID_CREDENTIALS']);
    const approve = () => t.as(t.admin, 'post', `${PLATFORM}/${id}/approve`);
    expect(await errorOf(approve())).toEqual([409, 'CLINIC_UNCONFIRMED']);

    await confirm(form);
    const token = (await signIn(form).expect(200)).body.data.accessToken;
    const me = await t.as(token, 'get', '/dashboard/auth/me').expect(200);
    expect(me.body.data).toMatchObject({
      mustChangePassword: false,
      clinic: { id },
      role: { name: 'صاحب العيادة' },
    });
    const roles = await t.as(token, 'get', '/dashboard/roles').expect(200);
    expect(
      roles.body.data.map(({ name }: { name: string }) => name).sort(),
    ).toEqual(['صاحب العيادة', 'طبيب', 'مدير الفرع']);
    await vi.waitFor(() =>
      expect(
        t.mailbox
          .filter({ to: 'admin@example.com' })
          .some((mail) => String(mail.html).includes(form.clinicNameAr)),
      ).toBe(true),
    );

    const waiting = await t
      .as(t.admin, 'get', `${PLATFORM}?status=pending&selfRegistered=true`)
      .expect(200);
    expect(waiting.body.data).toMatchObject([{ id, status: 'pending' }]);
    const review = await t.as(t.admin, 'get', `${PLATFORM}/${id}`).expect(200);
    expect(review.body.data.owners).toMatchObject([
      { phone: form.phone, email: form.email, emailVerified: true },
    ]);
    for (const path of [
      `clinics/${form.slug}`,
      `specializations?clinicId=${id}`,
      `services?clinicId=${id}`,
    ]) {
      expect(await errorOf(t.as('', 'get', `/website/${path}`))).toEqual([
        404,
        'NOT_FOUND',
      ]);
    }
    expect(
      await errorOf(t.as(token, 'post', `${PLATFORM}/${id}/approve`)),
    ).toEqual([403, 'FORBIDDEN']);

    await approve().expect(204);
    await approve().expect(204);
    await page(form.slug).expect(200);
    await vi.waitFor(() =>
      expect(
        t.mailbox
          .filter({ to: form.email })
          .filter((mail) => mail.subject === 'تمت الموافقة على عيادتك'),
      ).toHaveLength(1),
    );
  });

  it('is refused whole when the phone, the link or the email is taken', async () => {
    const { form } = await openClinic();
    const names: string[] = [];
    for (const [taken, code] of [
      [{ phone: form.phone }, 'PHONE_TAKEN'],
      [{ slug: form.slug }, 'CLINIC_SLUG_TAKEN'],
      [{ email: form.email }, 'EMAIL_TAKEN'],
    ] as const) {
      const refused = { ...newForm(), ...taken };
      names.push(refused.clinicNameAr);
      expect(await errorOf(register(refused))).toEqual([409, code]);
    }
    // By name: other test files add clinics to this database meanwhile.
    expect(
      await t.dataSource.query(
        'SELECT id FROM clinics WHERE name_ar = ANY($1)',
        [names],
      ),
    ).toEqual([]);
  });

  it('takes one of two at the same moment', async () => {
    const [a, b, c] = [newForm(), newForm(), newForm()];
    const race = async (forms: Form[]) =>
      (await Promise.all(forms.map((form) => errorOf(register(form)))))
        .map(([status, code]) => `${status} ${code ?? ''}`.trim())
        .sort();
    expect(await race([a, { ...b, phone: a.phone }])).toEqual([
      '201',
      '409 PHONE_TAKEN',
    ]);
    expect(await race([c, { ...newForm(), slug: c.slug }])).toEqual([
      '201',
      '409 CLINIC_SLUG_TAKEN',
    ]);
  });

  it('gives a confirmed email to one account only', async () => {
    const first = newForm();
    const second = { ...newForm(), email: first.email };
    await register(first).expect(201);
    const firstToken = await vi.waitFor(() =>
      linkToken(first.email, '/verify-email'),
    );
    await register(second).expect(201);
    const secondToken = await vi.waitFor(() => {
      const token = linkToken(first.email, '/verify-email');
      expect(token).not.toBe(firstToken);
      return token;
    });
    await post('email/verify', { token: firstToken }).expect(204);
    expect(await errorOf(post('email/verify', { token: secondToken }))).toEqual(
      [409, 'EMAIL_TAKEN'],
    );
    expect(await errorOf(signIn(second))).toEqual([403, 'EMAIL_UNVERIFIED']);
  });

  it('sends the link again, and answers alike for an unknown phone', async () => {
    const form = newForm();
    await register(form).expect(201);
    const sent = () => t.mailbox.filter({ to: form.email }).length;
    await vi.waitFor(() => expect(sent()).toBe(1));
    await post('email/resend', { phone: form.phone }).expect(204);
    await post('email/resend', { phone: t.newPhone() }).expect(204);
    await vi.waitFor(() => expect(sent()).toBe(2));
    await confirm(form);
    await signIn(form).expect(200);
  });

  it('resets a forgotten password, apart from a patient with the same email', async () => {
    const { form, token: session } = await openClinic();
    await t
      .as('', 'post', '/website/auth/sign-up')
      .send({ name: 'مريض', email: form.email, password: PASSWORD })
      .expect(201);
    await post('password/forgot', { email: 'nobody@example.com' }).expect(204);
    await post('password/forgot', { email: form.email }).expect(204);
    const token = await vi.waitFor(() =>
      linkToken(form.email, '/reset-password'),
    );
    const reset = () =>
      post('password/reset', { token, password: 'another password' });
    await reset().expect(204);
    expect(await errorOf(reset())).toEqual([400, 'INVALID_LINK']);
    await t.as(session, 'get', '/dashboard/auth/me').expect(401);
    await signIn({ ...form, password: 'another password' }).expect(200);
    await t
      .as('', 'post', '/website/auth/sign-in')
      .send({ email: form.email, password: PASSWORD })
      .expect(200);
  });

  it('asks for the email again once it changes', async () => {
    const { form, id, token } = await openClinic();
    const [{ id: userId }] = await t.dataSource.query(
      'SELECT id FROM users WHERE clinic_id = $1',
      [id],
    );
    await t
      .as(token, 'patch', `/dashboard/users/${userId}`)
      .send({ email: `new-${form.email}` })
      .expect(200);
    const [{ verified }] = await t.dataSource.query(
      'SELECT email_verified_at IS NOT NULL AS verified FROM users WHERE id = $1',
      [userId],
    );
    expect(verified).toBe(false);
    // The clinic stays open.
    await signIn(form).expect(200);
  });

  it('is deleted after a week without confirming, and nothing else is', async () => {
    const [old, recent] = [newForm(), newForm()];
    await register(old).expect(201);
    await register(recent).expect(201);
    const { form: open } = await openClinic();
    await t.dataSource.query(
      `UPDATE clinics SET created_at = now() - interval '8 days' WHERE slug = ANY($1)`,
      [[old.slug, open.slug]],
    );
    await t.app.get(RegistrationService).deleteExpired();
    const left = await t.dataSource.query(
      'SELECT slug FROM clinics WHERE slug = ANY($1) ORDER BY slug',
      [[old.slug, recent.slug, open.slug]],
    );
    expect(left.map(({ slug }: { slug: string }) => slug).sort()).toEqual(
      [recent.slug, open.slug].sort(),
    );
    await register(old).expect(201);
  });
});
