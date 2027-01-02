import { randomUUID } from 'node:crypto';
import { NotificationsService } from '../src/notifications/services/notifications.service.js';
import { addDays, today } from '../src/time/cairo-time.js';
import {
  type ClinicApp,
  errorOf,
  startClinicApp,
} from './support/clinic-app.js';
import {
  APPOINTMENTS,
  at,
  clinicAppointments,
} from './support/clinic-appointments.js';
import { clinicPatients, idsOf, PATIENTS } from './support/clinic-patients.js';

const INVOICES = '/dashboard/invoices';
const PAYMENTS = '/dashboard/payments';
const VISITS = '/dashboard/visits';
const MANAGER = 'مدير الفرع';
const reason = 'خطأ في الكتابة';

describe('Payments (e2e)', () => {
  let t: ClinicApp;
  let p: ReturnType<typeof clinicPatients>;
  let b: ReturnType<typeof clinicAppointments>;
  const send = vi.fn().mockResolvedValue(true);

  beforeAll(async () => {
    t = await startClinicApp();
    p = clinicPatients(t);
    b = clinicAppointments(t, p);
    vi.spyOn(t.app.get(NotificationsService), 'send').mockImplementation(send);
  });
  afterAll(() => t.close());

  type Doctor = Awaited<ReturnType<typeof b.addWorkingDoctor>>;
  const get = (token: string, path: string) => t.as(token, 'get', path);
  const post = (token: string, path: string, body?: object) =>
    t.as(token, 'post', path).send(body);
  const sql = (query: string, values: unknown[] = []) =>
    t.dataSource.query(query, values);

  const addService = async (
    owner: string,
    doctor: Doctor,
    data: object = { priceType: 'fixed', price: 500 },
  ) => {
    const { body } = await post(owner, '/dashboard/services', {
      nameAr: 'حشو',
      clinicSpecializationId: doctor.specialization,
      ...data,
    }).expect(201);
    return body.data.id as string;
  };

  /** A clinic with a doctor, a patient and a service of 500. */
  const setup = async (place: 'main' | 'branch' = 'main') => {
    const clinic = await t.newClinic();
    const { owner } = clinic;
    const placeId = place === 'main' ? clinic.id : clinic.branchId;
    const doctor = await b.addWorkingDoctor(clinic, placeId);
    const patient = await p.newPatient(owner, { clinicId: placeId });
    const service = await addService(owner, doctor);
    return { clinic, owner, doctor, patient, service };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  const walkIn = async (
    { owner, doctor }: Pick<Setup, 'owner' | 'doctor'>,
    patientId: string,
    type = 'exam',
  ) =>
    (
      await post(owner, `${VISITS}/walk-in`, {
        clinicId: doctor.placeId,
        clinicSpecializationId: doctor.specialization,
        doctorId: doctor.id,
        patientId,
        type,
      }).expect(201)
    ).body.data.id as string;
  const finish = async (doctor: Doctor, id: string, services: object[]) => {
    await post(doctor.token, `${VISITS}/${id}/start`).expect(200);
    await t
      .as(doctor.token, 'patch', `${VISITS}/${id}`)
      .send({ complaint: 'ألم', diagnosis: 'تسوس', services })
      .expect(200);
    await post(doctor.token, `${VISITS}/${id}/complete`).expect(200);
  };
  const closed = async (s: Setup, services: object[], type?: string) => {
    const id = await walkIn(s, s.patient.id, type);
    await finish(s.doctor, id, services);
    return id;
  };

  const issue = (token: string, body: object) =>
    post(token, INVOICES, { requestId: randomUUID(), ...body });
  const without = ({ doctor, patient }: Setup) => ({
    patientId: patient.id,
    clinicId: doctor.placeId,
    clinicSpecializationId: doctor.specialization,
    doctorId: doctor.id,
  });
  /** An invoice without a visit, of `quantity` times 500. */
  const owing = async (s: Setup, quantity = 2, token = s.owner) =>
    (
      await issue(token, {
        ...without(s),
        lines: [{ serviceId: s.service, quantity }],
      }).expect(201)
    ).body.data.id as string;
  const pay = (token: string, id: string, amount: number, data: object = {}) =>
    post(token, `${INVOICES}/${id}/payments`, {
      requestId: randomUUID(),
      method: 'cash',
      amount,
      ...data,
    });
  const discount = (
    token: string,
    id: string,
    amount: number,
    data: object = {},
  ) =>
    post(token, `${INVOICES}/${id}/discounts`, {
      requestId: randomUUID(),
      reason,
      amount,
      ...data,
    });
  const refund = (
    token: string,
    id: string,
    amount: number,
    data: object = {},
  ) =>
    post(token, `${INVOICES}/${id}/refunds`, {
      requestId: randomUUID(),
      method: 'cash',
      reason,
      stillOwed: false,
      amount,
      ...data,
    });
  const cancel = (token: string, id: string, entryId: string) =>
    post(token, `${INVOICES}/${id}/entries/${entryId}/cancel`, { reason });
  const voided = (token: string, id: string) =>
    post(token, `${INVOICES}/${id}/void`, { reason });
  const read = async (token: string, id: string) =>
    (await get(token, `${INVOICES}/${id}`).expect(200)).body.data;
  const statuses = (all: { status: number }[]) =>
    all.map(({ status }) => status).sort();
  const twenty = <T>(run: (index: number) => PromiseLike<T>) =>
    Promise.all(Array.from({ length: 20 }, (_, index) => run(index)));

  const routes = (id: string, patientId: string, entryId = randomUUID()) => {
    const money = { requestId: randomUUID(), amount: 1, method: 'cash' };
    return [
      ['get', `${INVOICES}/${id}`],
      ['get', `${INVOICES}/balance/${patientId}`],
      ['post', `${INVOICES}/${id}/payments`, money],
      [
        'post',
        `${INVOICES}/${id}/discounts`,
        { requestId: money.requestId, amount: 1, reason },
      ],
      [
        'post',
        `${INVOICES}/${id}/refunds`,
        { ...money, reason, stillOwed: false },
      ],
      ['post', `${INVOICES}/${id}/entries/${entryId}/cancel`, { reason }],
      ['post', `${INVOICES}/${id}/void`, { reason }],
      ['post', PAYMENTS, { ...money, patientId }],
    ] as ['get' | 'post', string, object?][];
  };

  describe('who sees what', () => {
    it('never shows or changes the money of another clinic, on any route', async () => {
      const a = await setup();
      const other = await setup();
      const id = await owing(a);
      const visitId = await closed(a, [{ serviceId: a.service, quantity: 1 }]);
      for (const [method, path, body] of routes(id, a.patient.id)) {
        expect([
          path,
          await errorOf(t.as(other.owner, method, path).send(body)),
        ]).toEqual([path, [404, 'NOT_FOUND']]);
      }
      for (const path of ['', '/unbilled', '/attention']) {
        const { body } = await get(other.owner, `${INVOICES}${path}`).expect(
          200,
        );
        expect(body.data).toEqual([]);
      }
      expect(
        (await get(other.owner, `${PAYMENTS}/daily`)).body.data.rows,
      ).toEqual([]);
      const lines = [{ serviceId: other.service }];
      const own = without(other);
      for (const body of [
        { visitId },
        { ...own, patientId: a.patient.id },
        { ...own, clinicId: a.clinic.id },
        { ...own, clinicSpecializationId: a.doctor.specialization },
      ]) {
        expect(await errorOf(issue(other.owner, { ...body, lines }))).toEqual([
          404,
          'NOT_FOUND',
        ]);
      }
      expect(
        await errorOf(
          issue(other.owner, { ...own, doctorId: a.doctor.id, lines }),
        ),
      ).toEqual([409, 'NOT_A_DOCTOR']);
      expect(
        (
          await issue(other.owner, {
            ...own,
            lines: [{ serviceId: a.service }],
          })
        ).status,
      ).toBeGreaterThanOrEqual(404);
      const drawer = await owing(other);
      expect(
        await errorOf(pay(other.owner, drawer, 1, { clinicId: a.clinic.id })),
      ).toEqual([404, 'NOT_FOUND']);
      expect(
        (
          await get(
            other.owner,
            `/dashboard/clinics/${a.clinic.id}/payment-settings`,
          )
        ).status,
      ).toBe(404);
      expect((await read(a.owner, id)).entries).toEqual([]);
    });

    it('keeps the super admin and the doctor out', async () => {
      const s = await setup();
      const id = await owing(s);
      for (const token of [t.admin, s.doctor.token]) {
        for (const [method, path, body] of [
          ...routes(id, s.patient.id),
          ['get', INVOICES],
          ['get', `${INVOICES}/unbilled`],
          ['get', `${INVOICES}/attention`],
          ['get', `${PAYMENTS}/daily`],
          [
            'post',
            INVOICES,
            {
              requestId: randomUUID(),
              ...without(s),
              lines: [{ serviceId: s.service }],
            },
          ],
        ] as ['get' | 'post', string, object?][]) {
          const { status } = await t.as(token, method, path).send(body);
          expect([path, status]).toEqual([path, 403]);
        }
      }
    });

    it('needs its own permission for a discount and for giving money back', async () => {
      const s = await setup();
      await p.setRole(s.clinic.id, MANAGER, [
        'payments.view',
        'payments.create',
      ]);
      const { token } = await t.addUser(s.owner, s.clinic.id, MANAGER);
      const id = await owing(s, 2, token);
      await pay(token, id, 100).expect(201);
      const [entry] = (await read(token, id)).entries;
      for (const test of [
        discount(token, id, 1),
        refund(token, id, 1),
        cancel(token, id, entry.id),
        voided(token, id),
        issue(token, {
          ...without(s),
          lines: [{ serviceId: s.service }],
          discount: { amount: 1, reason },
        }),
      ]) {
        expect((await test).status).toBe(403);
      }
      // Only what they took themselves, until they have `payments.viewTotals`.
      await pay(s.owner, id, 200).expect(201);
      const daily = async () =>
        (await get(token, `${PAYMENTS}/daily`).expect(200)).body.data.received;
      expect(await daily()).toBe(100);
      await p.setRole(s.clinic.id, MANAGER, [
        'payments.view',
        'payments.viewTotals',
      ]);
      expect(await daily()).toBe(300);
    });

    it('lets the new branch collect after a transfer, and keeps the place of the work', async () => {
      const s = await setup();
      const second = await t.addUser(s.owner, s.clinic.branchId, MANAGER);
      const id = await owing(s);
      expect((await get(second.token, `${INVOICES}/${id}`)).status).toBe(404);
      await post(s.owner, `${PATIENTS}/${s.patient.id}/transfer`, {
        clinicId: s.clinic.branchId,
      }).expect((res) => expect(res.status).toBeLessThan(300));
      await pay(second.token, id, 300).expect(201);
      const invoice = await read(second.token, id);
      expect(invoice).toMatchObject({
        clinic: { id: s.clinic.id },
        paid: 300,
        due: 700,
      });
      const { rows } = (await get(s.owner, `${PAYMENTS}/daily`)).body.data;
      expect(rows).toMatchObject([
        {
          clinic: { id: s.clinic.branchId },
          user: { id: second.id },
          method: 'cash',
          received: 300,
          net: 300,
        },
      ]);
      const own = await get(
        s.owner,
        `${PAYMENTS}/daily?clinicId=${s.clinic.id}`,
      );
      expect(own.body.data.received).toBe(0);
    });
  });

  describe('an invoice', () => {
    it('bills a closed visit in parts, never twice, and again once it is voided', async () => {
      const s = await setup();
      const visitId = await closed(s, [{ serviceId: s.service, quantity: 3 }]);
      const unbilled = async () =>
        (await get(s.owner, `${INVOICES}/unbilled`).expect(200)).body.data.map(
          ({ lines }: { lines: { quantity: number }[] }) =>
            lines.map(({ quantity }) => quantity),
        );
      const bill = (quantity: number) =>
        issue(s.owner, {
          visitId,
          lines: [{ serviceId: s.service, quantity }],
        });
      expect(await unbilled()).toEqual([[3]]);
      const { body } = await bill(2).expect(201);
      expect(body.data).toMatchObject({
        number: 1,
        status: 'unpaid',
        total: 1000,
        due: 1000,
        visitId,
        print: { taxNumber: null, notice: expect.any(String) },
      });
      expect(await unbilled()).toEqual([[1]]);
      expect(await errorOf(bill(2))).toEqual([409, 'ALREADY_INVOICED']);
      await bill(1).expect(201);
      expect(await unbilled()).toEqual([]);

      const again = await voided(s.owner, body.data.id).expect(200);
      expect(again.body.data).toMatchObject({
        status: 'voided',
        due: 0,
        voidReason: reason,
        number: 1,
      });
      expect(await unbilled()).toEqual([[2]]);
      expect(await errorOf(voided(s.owner, body.data.id))).toEqual([
        409,
        'INVOICE_CHANGED',
      ]);
      expect(await errorOf(pay(s.owner, body.data.id, 1))).toEqual([
        409,
        'INVOICE_CHANGED',
      ]);
      expect((await bill(2).expect(201)).body.data.number).toBe(3);
      expect(await p.actionsOf(s.patient.id)).toEqual(
        expect.arrayContaining(['invoiceIssued', 'invoiceVoided']),
      );
    });

    it('takes the price of the clinic, then of the doctor, then of the staff', async () => {
      const s = await setup();
      const from = await addService(s.owner, s.doctor, {
        nameAr: 'تقويم',
        priceType: 'from',
        price: 1000,
      });
      const after = await addService(s.owner, s.doctor, {
        nameAr: 'خلع',
        priceType: 'after_exam',
      });
      const byDoctor = await addService(s.owner, s.doctor, {
        nameAr: 'جذور',
        priceType: 'after_exam',
      });
      const visitId = await closed(s, [
        { serviceId: s.service, quantity: 1 },
        { serviceId: from, quantity: 1 },
        { serviceId: after, quantity: 1 },
        { serviceId: byDoctor, quantity: 1, price: 700 },
      ]);
      const bill = (serviceId: string, price?: number) =>
        issue(s.owner, { visitId, lines: [{ serviceId, price }] });
      expect(await errorOf(bill(s.service, 400))).toEqual([
        409,
        'PRICE_IS_FIXED',
      ]);
      expect(await errorOf(bill(byDoctor, 600))).toEqual([
        409,
        'PRICE_IS_FIXED',
      ]);
      expect(await errorOf(bill(from, 999))).toEqual([409, 'PRICE_TOO_LOW']);
      expect(await errorOf(bill(after))).toEqual([400, 'PRICE_REQUIRED']);
      const { body } = await issue(s.owner, {
        visitId,
        lines: [
          { serviceId: s.service },
          { serviceId: from, price: 1500 },
          { serviceId: after, price: 300 },
          { serviceId: byDoctor },
        ],
      }).expect(201);
      expect(body.data.total).toBe(3000);

      // A later change of the service does not touch it.
      await t
        .as(s.owner, 'patch', `/dashboard/services/${s.service}`)
        .send({ nameAr: 'جديد', price: 900 })
        .expect(200);
      expect((await read(s.owner, body.data.id)).lines[0]).toMatchObject({
        nameAr: 'حشو',
        price: 500,
      });
    });

    it('is paid before the exam, and the exam is not asked for twice', async () => {
      const s = await setup();
      const visitId = await walkIn(s, s.patient.id);
      const body = {
        visitId,
        lines: [{ serviceId: s.service }],
        payment: { amount: 500, method: 'card', reference: '123' },
      };
      const { body: first } = await issue(s.owner, body).expect(201);
      expect(first.data).toMatchObject({ status: 'paid', paid: 500, due: 0 });
      expect(await errorOf(issue(s.owner, body))).toEqual([
        409,
        'ALREADY_INVOICED',
      ]);
      await finish(s.doctor, visitId, [{ serviceId: s.service, quantity: 1 }]);
      expect((await get(s.owner, `${INVOICES}/unbilled`)).body.data).toEqual(
        [],
      );
      expect(
        await errorOf(
          issue(s.owner, { visitId, lines: [{ serviceId: s.service }] }),
        ),
      ).toEqual([409, 'ALREADY_INVOICED']);
    });

    it('still counts after "arrived" is undone and pressed again', async () => {
      const s = await setup();
      const { body } = await b
        .book(s.owner, s.doctor, s.patient.id, at('09:00'))
        .expect(201);
      const id = body.data.id as string;
      await b.shift(id, new Date());
      await sql(`UPDATE appointments SET work_day = $2 WHERE id = $1`, [
        id,
        today(),
      ]);
      const arrive = async () =>
        (await post(s.owner, `${APPOINTMENTS}/${id}/arrive`).expect(200)).body
          .data.visitId as string;
      const attention = async () =>
        idsOf(await get(s.owner, `${INVOICES}/attention`).expect(200));
      const first = await arrive();
      const paid = await issue(s.owner, {
        visitId: first,
        lines: [{ serviceId: s.service }],
        payment: { amount: 500, method: 'cash' },
      }).expect(201);
      expect(await attention()).toEqual([]);
      await post(s.owner, `${APPOINTMENTS}/${id}/reopen`).expect((res) =>
        expect(res.status).toBeLessThan(300),
      );
      expect(await attention()).toEqual([paid.body.data.id]);
      const second = await arrive();
      expect(second).not.toBe(first);
      expect(await attention()).toEqual([]);
      expect(
        await errorOf(
          issue(s.owner, {
            visitId: second,
            lines: [{ serviceId: s.service }],
          }),
        ),
      ).toEqual([409, 'ALREADY_INVOICED']);
    });

    it('lists money of a patient who left, until it is given back', async () => {
      const s = await setup();
      const visitId = await walkIn(s, s.patient.id);
      const { body } = await issue(s.owner, {
        visitId,
        lines: [{ serviceId: s.service }],
        payment: { amount: 500, method: 'cash' },
      }).expect(201);
      await post(s.owner, `${VISITS}/${visitId}/leave`).expect(204);
      const attention = async () =>
        idsOf(await get(s.owner, `${INVOICES}/attention`));
      expect(await attention()).toEqual([body.data.id]);
      await refund(s.owner, body.data.id, 500).expect(201);
      expect(await attention()).toEqual([]);
      expect(await read(s.owner, body.data.id)).toMatchObject({
        paid: 0,
        due: 0,
      });
    });

    it('asks about an exam without services, not about a follow-up', async () => {
      const s = await setup();
      await closed(s, [], 'followUp');
      const exam = await closed(s, []);
      const { body } = await get(s.owner, `${INVOICES}/unbilled`).expect(200);
      expect(
        body.data.map(({ visitId }: { visitId: string }) => visitId),
      ).toEqual([exam]);
      await issue(s.owner, {
        visitId: exam,
        lines: [{ serviceId: s.service }],
      }).expect(201);
      expect((await get(s.owner, `${INVOICES}/unbilled`)).body.data).toEqual(
        [],
      );
    });

    it('leaves nothing behind when a part of it fails', async () => {
      const s = await setup();
      const fails = (data: object) =>
        issue(s.owner, {
          ...without(s),
          lines: [{ serviceId: s.service }],
          ...data,
        });
      const money = { method: 'cash' };
      expect(
        await errorOf(fails({ payment: { ...money, amount: 501 } })),
      ).toEqual([409, 'AMOUNT_OVER_DUE']);
      expect(
        await errorOf(
          fails({
            discount: { amount: 100, reason },
            payment: { ...money, amount: 401 },
          }),
        ),
      ).toEqual([409, 'AMOUNT_OVER_DUE']);
      expect((await get(s.owner, INVOICES)).body.data).toEqual([]);
      expect(await p.actionsOf(s.patient.id)).not.toContain('invoiceIssued');
      const { body } = await fails({
        discount: { amount: 100, reason },
        payment: { ...money, amount: 400 },
      }).expect(201);
      expect(body.data).toMatchObject({
        number: 1,
        status: 'paid',
        discount: 100,
        paid: 400,
      });
    });

    it('is never changed or deleted, even by direct SQL', async () => {
      const s = await setup();
      const id = await owing(s);
      await pay(s.owner, id, 100).expect(201);
      const entry = (data: string) =>
        `INSERT INTO invoice_entries (clinic_id, main_clinic_id, invoice_id, kind, paid, discount, method, reason, request_id, day, created_by)
         SELECT clinic_id, main_clinic_id, id, ${data}, gen_random_uuid(), current_date, issued_by FROM invoices WHERE id = $1`;
      for (const query of [
        'UPDATE invoices SET total = 1 WHERE id = $1',
        'DELETE FROM invoices WHERE id = $1',
        'UPDATE invoice_lines SET price = 1 WHERE invoice_id = $1',
        'DELETE FROM invoice_lines WHERE invoice_id = $1',
        'UPDATE invoice_entries SET paid = 1 WHERE invoice_id = $1',
        'DELETE FROM invoice_entries WHERE invoice_id = $1',
        `UPDATE invoices SET voided_at = now(), voided_by = issued_by, void_reason = 'x' WHERE id = $1`,
        `INSERT INTO invoice_lines (clinic_id, invoice_id, position, service_id, name_ar, quantity, price)
         SELECT clinic_id, id, 9, service_id, 'x', 1, 5 FROM services, LATERAL (SELECT $1::uuid AS id) i, LATERAL (SELECT id AS service_id) x LIMIT 1`,
        entry(`'payment', 901, 0, 'cash', NULL`),
        entry(`'refund', -101, 101, 'cash', 'x'`),
        entry(`'discount', 0, 901, NULL, 'x'`),
      ]) {
        await expect(sql(query, [id]), query).rejects.toThrow();
      }
      expect(await read(s.owner, id)).toMatchObject({
        total: 1000,
        paid: 100,
        due: 900,
      });
    });
  });

  describe('money', () => {
    it('is paid in any parts, over several visits or at once', async () => {
      const s = await setup();
      const first = await owing(s);
      const second = await owing(s, 1);
      const third = await owing(s, 1);
      const body = (amount: number, requestId = randomUUID()) => ({
        requestId,
        patientId: s.patient.id,
        amount,
        method: 'instapay',
        reference: 'x1',
      });
      const due = async () =>
        (await get(s.owner, `${INVOICES}/balance/${s.patient.id}`).expect(200))
          .body.data;
      await pay(s.owner, first, 250).expect(201);
      expect(await due()).toMatchObject({
        due: 1750,
        unpaid: [
          { id: first, due: 750, status: 'partial' },
          { id: second },
          { id: third },
        ],
      });
      const again = body(1000);
      for (let i = 0; i < 2; i++) {
        const { body: answer } = await post(s.owner, PAYMENTS, again).expect(
          201,
        );
        expect(answer.data).toMatchObject({
          due: 750,
          unpaid: [
            { id: second, due: 250 },
            { id: third, due: 500 },
          ],
        });
        expect([...answer.data.invoiceIds].sort()).toEqual(
          [first, second].sort(),
        );
      }
      expect(await errorOf(post(s.owner, PAYMENTS, body(751)))).toEqual([
        409,
        'AMOUNT_OVER_DUE',
      ]);
      expect(
        await errorOf(post(s.owner, PAYMENTS, { ...again, amount: 5 })),
      ).toEqual([409, 'REQUEST_REUSED']);
      const unpaid = async () =>
        idsOf(
          await get(s.owner, `${INVOICES}?unpaid=true&sort=createdAt`).expect(
            200,
          ),
        );
      expect(await unpaid()).toEqual([second, third]);
      await post(s.owner, PAYMENTS, body(750)).expect(201);
      expect(await due()).toEqual({ due: 0, unpaid: [] });
      expect(await unpaid()).toEqual([]);
    });

    it('goes back, comes off the price, or is undone on the same day only', async () => {
      const s = await setup();
      const id = await owing(s);
      await discount(s.owner, id, 200).expect(201);
      expect(await errorOf(discount(s.owner, id, 801))).toEqual([
        409,
        'AMOUNT_OVER_DUE',
      ]);
      await pay(s.owner, id, 600).expect(201);
      expect(await errorOf(refund(s.owner, id, 601))).toEqual([
        409,
        'AMOUNT_OVER_PAID',
      ]);
      const { body } = await refund(s.owner, id, 100).expect(201);
      expect(body.data).toMatchObject({ paid: 500, discount: 300, due: 200 });
      expect(
        (await refund(s.owner, id, 100, { stillOwed: true }).expect(201)).body
          .data,
      ).toMatchObject({ paid: 400, due: 300 });
      expect(await errorOf(voided(s.owner, id))).toEqual([
        409,
        'INVOICE_HAS_MONEY',
      ]);

      const [off, payment, back] = body.data.entries;
      expect(await errorOf(cancel(s.owner, id, payment.id))).toEqual([
        409,
        'ENTRY_NEEDED',
      ]);
      await cancel(s.owner, id, back.id).expect(200);
      expect(await errorOf(cancel(s.owner, id, back.id))).toEqual([
        409,
        'ENTRY_CANCELLED',
      ]);
      await cancel(s.owner, id, off.id).expect(200);
      const now = await read(s.owner, id);
      expect(now).toMatchObject({ paid: 500, discount: 0, due: 500 });
      expect(await errorOf(cancel(s.owner, id, now.entries.at(-1).id))).toEqual(
        [404, 'NOT_FOUND'],
      );

      const old = await owing(s);
      await sql(
        `INSERT INTO invoice_entries (clinic_id, main_clinic_id, invoice_id, kind, paid, discount, method, request_id, day, created_by)
         SELECT clinic_id, main_clinic_id, id, 'payment', 50, 0, 'cash', gen_random_uuid(), $2, issued_by FROM invoices WHERE id = $1`,
        [old, addDays(today(), -1)],
      );
      const [{ id: yesterday }] = (await read(s.owner, old)).entries;
      expect(await errorOf(cancel(s.owner, old, yesterday))).toEqual([
        409,
        'ENTRY_TOO_OLD',
      ]);
    });

    it('adds up the day by method, without what was undone', async () => {
      const s = await setup();
      const id = await owing(s);
      await pay(s.owner, id, 300).expect(201);
      await pay(s.owner, id, 200, { method: 'card' }).expect(201);
      const { entries } = await read(s.owner, id);
      await cancel(
        s.owner,
        id,
        entries.find(({ method }: { method: string }) => method === 'card').id,
      ).expect(200);
      await refund(s.owner, id, 50).expect(201);
      const { body } = await get(
        s.owner,
        `${PAYMENTS}/daily?day=${today()}`,
      ).expect(200);
      expect(body.data).toMatchObject({
        received: 300,
        returned: 50,
        net: 250,
      });
      expect(body.data.rows).toMatchObject([
        { method: 'card', received: 0, returned: 0, net: 0 },
        { method: 'cash', received: 300, returned: 50, net: 250 },
      ]);
      expect(
        (await get(s.owner, `${PAYMENTS}/daily?day=${addDays(today(), -1)}`))
          .body.data.rows,
      ).toEqual([]);
    });

    it('follows the methods the clinic takes', async () => {
      const s = await setup();
      const path = `/dashboard/clinics/${s.clinic.id}/payment-settings`;
      const change = (body: object) => t.as(s.owner, 'patch', path).send(body);
      expect((await get(s.owner, path)).body.data.methods).toHaveLength(5);
      await change({
        methods: ['cash'],
        taxNumber: '123-456-789',
        invoiceNote: 'شكرًا',
      }).expect(200);
      expect((await change({ taxNumber: null }).expect(200)).body.data).toEqual(
        { methods: ['cash'], taxNumber: null, invoiceNote: 'شكرًا' },
      );
      for (const body of [{ methods: [] }, { methods: ['bitcoin'] }]) {
        expect((await change(body)).status).toBe(400);
      }
      const id = await owing(s);
      expect(await errorOf(pay(s.owner, id, 1, { method: 'card' }))).toEqual([
        409,
        'PAYMENT_METHOD_OFF',
      ]);
      await pay(s.owner, id, 1).expect(201);
      expect((await read(s.owner, id)).print.note).toBe('شكرًا');
    });

    it('refuses an amount that is not a whole number above zero', async () => {
      const s = await setup();
      const id = await owing(s);
      for (const amount of [0, -5, 1.5, '10', null, 2 ** 40]) {
        expect((await pay(s.owner, id, amount as number)).status).toBe(400);
      }
      expect((await pay(s.owner, id, 1, { requestId: 'x' })).status).toBe(400);
    });
  });

  describe('at the same moment', () => {
    it('never takes more than is owed, whichever way it is paid', async () => {
      const s = await setup();
      const id = await owing(s);
      const answers = await twenty((i) =>
        i % 2
          ? pay(s.owner, id, 300)
          : post(s.owner, PAYMENTS, {
              requestId: randomUUID(),
              patientId: s.patient.id,
              amount: 300,
              method: 'cash',
            }),
      );
      expect(statuses(answers)).toEqual([
        201,
        201,
        201,
        ...Array(17).fill(409),
      ]);
      expect(await read(s.owner, id)).toMatchObject({ paid: 900, due: 100 });
    }, 20_000);

    it('records one payment, one discount and one invoice for one request', async () => {
      const s = await setup();
      const id = await owing(s);
      const requestId = randomUUID();
      const lines = [{ serviceId: s.service }];
      expect(
        new Set(
          statuses(await twenty(() => pay(s.owner, id, 100, { requestId }))),
        ),
      ).toEqual(new Set([201]));
      const other = randomUUID();
      await twenty(() => discount(s.owner, id, 100, { requestId: other }));
      expect(await read(s.owner, id)).toMatchObject({
        paid: 100,
        discount: 100,
        due: 800,
      });
      const third = randomUUID();
      const issued = await twenty(() =>
        issue(s.owner, {
          requestId: third,
          ...without(s),
          lines,
          payment: { amount: 50, method: 'cash' },
        }),
      );
      expect(new Set(issued.map(({ body }) => body.data.id)).size).toBe(1);
      expect(issued[0].body.data.paid).toBe(50);
      // The id of another invoice's payment is never a silent success.
      const second = await owing(s);
      expect(await errorOf(pay(s.owner, second, 100, { requestId }))).toEqual([
        409,
        'REQUEST_REUSED',
      ]);
    }, 20_000);

    it('gives consecutive numbers, and none to an invoice that fails', async () => {
      const s = await setup();
      const patients = [s.patient.id, (await p.newPatient(s.owner)).id];
      const answers = await twenty((i) =>
        issue(s.owner, {
          ...without(s),
          patientId: patients[i % 2],
          lines: [{ serviceId: s.service }],
          ...(i % 4 === 0 && { payment: { amount: 501, method: 'cash' } }),
        }),
      );
      const numbers = answers
        .filter(({ status }) => status === 201)
        .map(({ body }) => body.data.number as number)
        .sort((x, y) => x - y);
      expect(numbers).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    }, 20_000);

    it('bills a visit once', async () => {
      const s = await setup();
      const visitId = await closed(s, [{ serviceId: s.service, quantity: 1 }]);
      const answers = await twenty(() =>
        issue(s.owner, { visitId, lines: [{ serviceId: s.service }] }),
      );
      expect(statuses(answers)).toEqual([201, ...Array(19).fill(409)]);
    }, 20_000);

    it('gives money back once, and cancels once', async () => {
      const s = await setup();
      const id = await owing(s);
      await pay(s.owner, id, 500).expect(201);
      expect(statuses(await twenty(() => refund(s.owner, id, 400)))).toEqual([
        201,
        ...Array(19).fill(409),
      ]);
      const next = await owing(s);
      await pay(s.owner, next, 500).expect(201);
      const [{ id: entry }] = (await read(s.owner, next)).entries;
      expect(
        statuses(await twenty(() => cancel(s.owner, next, entry))),
      ).toEqual([200, ...Array(19).fill(409)]);
      expect(await read(s.owner, next)).toMatchObject({ paid: 0, due: 1000 });
    }, 20_000);

    it('either voids or pays, never both', async () => {
      const s = await setup();
      for (let round = 0; round < 5; round++) {
        const id = await owing(s);
        const [a, c] = await Promise.all([
          voided(s.owner, id),
          pay(s.owner, id, 100),
        ]);
        expect(
          [a.status, c.status].filter((status) => status < 300),
        ).toHaveLength(1);
        const { status, paid } = await read(s.owner, id);
        expect([status, paid]).toEqual(
          a.status === 200 ? ['voided', 0] : ['partial', 100],
        );
      }
    }, 20_000);

    it('keeps every payment through a merge of two files', async () => {
      const s = await setup();
      const old = await p.newPatient(s.owner);
      const from = { ...s, patient: old } as Setup;
      const id = await owing(from);
      const [merge, ...paid] = await Promise.all([
        post(s.owner, `${PATIENTS}/${s.patient.id}/merge`, {
          duplicateId: old.id,
        }),
        ...Array.from({ length: 5 }, () => pay(s.owner, id, 100)),
      ]);
      expect([merge.status < 300, merge.body.code]).toEqual([true, undefined]);
      for (const { status } of paid) expect([201, 404, 409]).toContain(status);
      const invoice = await read(s.owner, id);
      expect(invoice.patient.id).toBe(s.patient.id);
      expect(invoice.paid).toBe(
        100 * paid.filter(({ status }) => status === 201).length,
      );
    }, 20_000);
  });

  describe('the patient', () => {
    it('sees their own invoices on the website, without the staff or what was undone', async () => {
      const s = await setup();
      const id = await owing(s);
      const wrong = await owing(s);
      await voided(s.owner, wrong).expect(200);
      await pay(s.owner, id, 300).expect(201);
      await pay(s.owner, id, 400).expect(201);
      await discount(s.owner, id, 100).expect(201);
      const { entries } = await read(s.owner, id);
      await cancel(s.owner, id, entries[1].id).expect(200);
      const mine = await p.newAccount(s.clinic.id, s.patient.id);
      const stranger = await p.newAccount(s.clinic.id);
      const path = `/website/my-files/${s.patient.id}/invoices`;
      const { body } = await get(mine.token, path).expect(200);
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({
        id,
        status: 'partial',
        total: 1000,
        discount: 100,
        paid: 300,
        due: 600,
        lines: [{ name: 'حشو', quantity: 2, price: 500 }],
        payments: [{ kind: 'payment', amount: 300, method: 'cash' }],
      });
      expect(JSON.stringify(body)).not.toContain(reason);
      expect(JSON.stringify(body)).not.toContain(s.clinic.ownerId);
      expect((await get(stranger.token, path)).status).toBe(404);
      expect((await get(s.owner, path)).status).toBe(401);
      expect(await p.actionsOf(s.patient.id)).toContain('invoicesListed');
    });

    it('is told about money once it moved, and never what for', async () => {
      const s = await setup();
      await p.newAccount(s.clinic.id, s.patient.id);
      const id = await owing(s);
      send.mockClear();
      expect((await pay(s.owner, id, 5000)).status).toBe(409);
      await discount(s.owner, id, 100).expect(201);
      expect(send).not.toHaveBeenCalled();
      const requestId = randomUUID();
      await pay(s.owner, id, 300, { requestId }).expect(201);
      await pay(s.owner, id, 300, { requestId }).expect(201);
      await refund(s.owner, id, 100).expect(201);
      const calls = send.mock.calls.map(([one]) => one);
      expect(calls.map(({ type, only }) => [type, ...only])).toEqual([
        ['paymentReceived', 'email'],
        ['paymentReceived', 'push'],
        ['paymentRefunded', 'email'],
        ['paymentRefunded', 'push'],
      ]);
      expect(calls[0]).toMatchObject({
        clinicId: s.clinic.id,
        params: { amount: '3 جنيه' },
      });
      expect(calls[1].params.amount).toBe('مبلغًا');
      expect(JSON.stringify(calls)).not.toContain('حشو');
    });
  });
});
