@AGENTS.md

# Nabdora engineering rules

Nabdora is a multi-clinic management system. Dentistry is the first specialty; others come later, one at a time.
The owner builds step by step: do only the step asked for, and discuss design choices before coding them.

When rules conflict: correctness and data isolation first, then simplicity, then patterns.

## Architecture

- Modular monolith: one deployable app, one Nest module per business feature (`src/<feature>/`). No microservices, CQRS or event bus unless a measured need is agreed first.
- Every feature module has this layout. Create a folder only when it has a file to hold:

  ```
  src/<feature>/
    <feature>.module.ts
    <feature>.repository.ts    extends BaseRepository, for a table of clinic data
    dashboard/    controllers for the dashboard
    website/      controllers for the website
    services/     services shared by both
  ```

  - Dashboard and website controllers are separate classes with separate routes (`dashboard/<feature>`, `website/<feature>`), each with its own guards and response DTOs, so dashboard-only fields never reach the website.
  - A business rule is written once in `services/`, never copied into both sides.
  - Infrastructure modules without controllers, such as `src/database/`, do not need this layout.
- Dependencies point one way: controller → service → data access.
  - Controller: HTTP only (validate input, call one service method, return a response DTO). No business rules, no queries.
  - Service: business rules and transactions. No `Request`/`Response` objects.
  - Data access: queries only.
- A module uses another module only through the services it exports, never its tables or repositories. No circular imports; `forwardRef` means the boundary is wrong.
- Core modules (patients, appointments, visits, billing) contain nothing specialty-specific. Dental code lives in its own module that depends on core, never the reverse.

## System design

- A clinic is the tenant and has one or more branches. Clinics and branches are rows in the same `clinics` table, a branch pointing to its main clinic (self relation). Every table is linked to `clinics` by a required `clinic_id`, and every read, update and delete is scoped by it. Agree any exception with the owner first; `clinics` itself is scoped by its own `id`. There is no `branch_id`: a row that belongs to a branch stores the branch's id in `clinic_id`.
- Take the allowed clinic ids from the authenticated user's own `clinic_id`: that place only, or the main clinic with all its branches when the role has `branches.viewAll` (owner's decision). One account belongs to exactly one clinic, so there is no memberships table. The sign-in strategy loads them on every request into `request.user.clinicIds`; controllers take `@CurrentUser() user: AuthUser` and pass it, or its `clinicIds`, to services. Never take them on trust from the body, query or URL. A client may only narrow within them. Every feature touching clinic data has a test proving clinic A cannot read or change clinic B's data.
- The tables come from the numbered files of `database/`. The server runs the ones a database has not run yet when it starts (owner's decision), in `src/database/apply-sql-files.ts`. A change to the tables is a new file with the next number: never edit or rename one that was pushed, because databases that ran it will not run it again. Each file is one transaction, so it holds no `BEGIN` or `COMMIT`. No TypeORM migrations, and never turn on `synchronize`: it drops the constraints and indexes that the entities do not have. Enforce invariants in the database too (foreign keys, unique, not null, checks).
- Writes that must succeed together share one transaction. Never call an external service inside it.
- Store money as integer minor units or `numeric`, never as a float. Store times as `timestamptz`.
- List endpoints are paginated. Index the columns used to filter and sort, usually starting with `clinic_id`.
- Never put patient data, passwords or tokens in logs or error messages.

## Configuration

Every server setting is a field of `AppConfig` (`src/config/app-config.ts`), with its type, default and validation rule. The server does not start when one is missing or wrong.

- Inject `AppConfig` and read `config.JWT_SECRET`. Never use `process.env` or `ConfigService` anywhere else in `src/`.
- A new setting is a field there and a line in `.env.example`, added with the feature that uses it.
- Error messages name the variable, never its value.
- `change-me` in `.env` means not filled in yet, and counts as missing.
- Only what differs between environments, or is secret, belongs there. Fixed rules, such as token lifetimes and sign-in limits, stay constants beside their code; settings of one clinic belong in the database.

## Query builder

Every query that returns a list goes through `buildListQuery` (`src/database/list-query.ts`), which `BaseRepository.list()` calls. Never hand-write its clinic filter, search, filters, sorting or pagination.

- For a list with joins, call `buildListQuery(this.repository, clinicIds, query, config)` in the feature's repository. It returns a TypeORM query without running it; add joins, then finish with `getManyAndCount()`.
- `clinicIds` comes from `user.clinicIds` (`AuthUser`), never from the client.
- `query` is a DTO extending `ListQueryDto`. Use `@ToArray()` on `in` filters and `@IsIn(sortOptions(config.sort))` on `sort`.
- `config` (`ListConfig`) lists the only fields a client may filter, search and sort by. Dashboard and website each have their own.
- After it, add conditions with `andWhere` only: `where` and `orWhere` throw because they would break clinic isolation. Do not name parameters `lq_*`, and keep `isolateWhereStatements` on in `database.module.ts`.
- Search uses the function `search_normalize` of `database/001_search_normalize.sql`.

- A table that belongs to no clinic, such as `specializations`, uses `buildSystemListQuery`, which has no clinic filter. Never use it for clinic data.

Example and reasons: `docs/list-query-design.md`.

## Base repository

Each table of clinic data has one repository extending `BaseRepository` (`src/database/base.repository.ts`): `list`, `findById`, `insert`, `update`, `delete`. All take `clinicIds` first.

- Services inject the feature's repository, never TypeORM's `Repository`, whose methods are not limited to the allowed clinics.
- `findById` returns null, and `update` and `delete` return false, for a missing row and for another clinic's row alike. The service turns that into `new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND')`.
- Custom queries and reports are methods of the feature's repository, use `this.repository`, and always filter by `clinicIds`.
- It does not check foreign keys: before saving a `patientId` from the client, the service checks that the patient is in the allowed clinics.
- `clinics` and `patient_accounts` have no `clinic_id`, so their repositories do not extend `BaseRepository`.
- Add a method to `BaseRepository` only when every table needs it.

## Sign-in and permissions

Design and reasons: `docs/auth-design.md`.

- Every route is closed until it declares one of these (`src/auth/access.decorators.ts`); a route with none answers 403:
  - `@RequirePermission('patients.create')`: dashboard, with that permission.
  - `@SignedInUser()`: dashboard, any signed-in user.
  - `@SignedInPatient()`: website, a patient with a confirmed email. `{ verifiedEmail: false }` also lets in one who has not confirmed it.
  - `@Public()`: anyone, such as a website visitor.
- Permissions live in `src/auth/permissions.ts`, by section. A new feature adds its section there and nowhere else. The super admin has them all, except changing roles, which belong to each clinic's owner, and the sections of patients' files: patients, appointments, medical history, files, visits, treatment plans and dental chart (owner's decision). A clinic starts with three roles only: owner, branch manager and doctor. The owner adds any other role and its permissions, so never add a default role (owner's decision). Owners get a new permission at once; other roles get it when the owner ticks it. Never check a role's name in code, only a permission.
- A permission says what a user may do, `clinicIds` says to whose data. A route needs both.
- The access token is a JWT of 10 minutes that holds only ids. Role, permissions, clinics and the device session are read from the database on every request, so never put them in the token.
- `patient_accounts` has no `clinic_id` (owner's decision): one patient may go to several clinics with the same account. The medical file is separate per clinic (owner's decision): it has a `clinic_id`, and no clinic sees another clinic's file. A main clinic and its branches share one file per patient. A booking on the website links the account to its file by itself (owner's decision); never link them by phone number.
- `sessions`, `refresh_tokens` and `email_tokens` have no `clinic_id` either: they belong to an account. A super admin's row in `users` has a null `clinic_id`.
- The super admin stays (owner's decision). Two-step verification for it must be built before production; until then, do not release to production.
- Creating accounts, giving roles and resetting passwords go through `UsersService`, which stops anyone from managing an account with more permissions than theirs.
- Put `@LimitAttempts()` on every route that checks a password, and `@LimitEmails()` on every route that sends an email.
- `StaffEmailsService` confirms staff emails and resets forgotten passwords, for a confirmed email only and never for a super admin. Its links open on `DASHBOARD_URL`.
- The e2e tests start their own temporary PostgreSQL (`test/support/postgres.ts`) and never touch the database in `.env`.

## Cache

`CacheService` (`src/redis/cache.service.ts`) is the only way to use Redis.

- `getOrLoad(clinicId, key, ttlSeconds, load)` and `delete(clinicId, key)`. The clinic id comes from `user.clinicIds`, never from the client.
- Whatever changes the data calls `delete` after its transaction commits. When Redis is down that `delete` is lost, so the old value can live until its `ttlSeconds`: choose one the feature can bear.
- Never cache sessions, roles or permissions: they are read from the database on every request.
- Cache only what is measured to be slow or read very often. The API must give the same answer without Redis.

## Queues

`QueueService` (`src/rabbitmq/queue.service.ts`) is the only way to use RabbitMQ.

- `send(queue, data)` from a service, after the transaction commits. It throws when RabbitMQ is down: the service decides whether its main action fails, or does the job directly as `NotificationsService` does.
- `consume(queue, handle)` in `onModuleInit` of a provider in the feature's `services/`. A failing message is retried every minute, 10 times, then kept in `nabdora.<queue>.failed`; `handle` gets `lastTry` as its second argument.
- A message can arrive twice, so handling it again must do no harm.
- Send ids, with the `clinicId`, not patient data. The handler reads the row by that clinic id. A message that must hold a secret is encrypted, as in `src/notifications/services/message-seal.ts`.
- An error thrown by a handler is logged, so keep patient data out of it.
- To change how a queue is declared, delete the old queue first: RabbitMQ refuses to declare it with other options.
- The e2e tests need RabbitMQ on `localhost:5672` and `redis-server` in PATH. A test that imports `AppModule` overrides `QueueService` with `TestQueues` (`test/support/test-queues.ts`), or it takes messages from the real queues.

## Notifications

`NotificationsService.send()` (`src/notifications/services/notifications.service.ts`) is the only way to send an email, an SMS or a push. Design and reasons: `docs/notifications-design.md`.

- Standing rule (owner's decision): when a new part of the system needs a notification, build it through this module in the same task, without asking first.
- A new notification is one line in `notification-types.ts`, its `notification.<type>.title` and `.body` in `messages.ts`, and a call to `send()` after the transaction commits, with the `clinicId` it is about.
- `send()` never throws. It returns false when nothing was sent or queued: check it only when the message is the whole job, as `patient-mailer.ts` does.
- SMS and push show on a locked screen, so their texts and params never hold medical details, such as a diagnosis, a treatment or a specialty.
- Mark a type `required` only when people cannot use their account without it: the super admin cannot switch it off.
- Each channel is a strategy (`NotificationChannel`). SMS goes through Twilio and push through Firebase (owner's decision). Another SMS company is another `SmsSender`: follow the rule on failures in `sms-sender.ts`, or one SMS may be paid for twice.
- Every message is in the reader's language only, and in Arabic when it is not known (owner's decision). Pass `to.lang`: for a patient with an account it is `PatientAccountsService.langOf(id)`. Staff have no stored language yet. Keep the texts short: an SMS is paid by its length.
- The super admin's switches are for the whole system, so `notification_settings` has no `clinic_id`. `notification_deliveries.clinic_id` is null for messages of an account, and `push_devices` belongs to a session. Never store an address or a text in them.

## Files

`FilesService` (`src/files/services/files.service.ts`) is the only way to store, replace or delete a public image: clinic logos, and images of specializations and services.

- `src/files` has no routes. Each feature has the upload route of its own images, `PUT` and `DELETE <feature>/:id/<image>`, with its own permission and `@UploadImage(purpose)`.
- A new public image is a line in `imageRules` (`src/files/images.ts`), a `<image>_file_id` column on the feature's table, and a `link` function passed to `setImage` and `removeImage`. The column has a foreign key on `(<image>_file_id, clinic_id)` to `files (id, clinic_id)`, so the database refuses another clinic's file. `link` locks the row with `for_no_key_update`: `clinics.repository.ts` is the example.
- The service checks that the user may change the row before calling `setImage`. It reads the images of its rows with `imagesOf(fileIds)`, and deletes a row that has images through `deleteWithImages`, or the files stay in the storage.
- `files.clinic_id` is null only for `specializationIcon` and `specializationImage` (owner's decision), and a check in the database enforces it.
- Images are drawn again as WebP, which drops the photo's location and anything hidden in the file. Never store an upload as it came. SVG, GIF and HEIC are refused.
- `PUBLIC_DISK` is a Cloudflare R2 bucket that anyone can read. Patients' files are in the same bucket (owner's decision), so **never put one in it unencrypted**: `PrivateFilesService` is the only way to store or read one. Never return its storage key.
- Without the storage settings the server runs and uploads answer `FILES_OFF`. The e2e tests use `InMemoryDisk` in place of `PUBLIC_DISK`.

## Clinics and branches

- `RegistrationService.open` (`src/registration`) is the only way to open a clinic: with its roles and its owner, in one transaction. The owner registers it, or the super admin adds it (owner's decision).
- A clinic that registers itself is `unconfirmed` until its owner confirms the email: nobody signs in, and it is deleted after 7 days. Then it is `pending`: the dashboard works, and the website shows nothing until the super admin approves it. One the super admin adds is confirmed and approved from the start.
- The settings, logo and `slug` belong to the main clinic. The clinic changes its settings; only the super admin changes the `slug` and the approval. A main clinic without a `slug` has no page.
- `branches.create` and `branches.disable` need `branches.viewAll` in the same role.
- Disabling the main clinic does not touch its branches, so enabling it does not open a branch that was disabled on its own.
- A place has 10 photos at most, in `clinic_images`. The first is the cover.
- The database refuses a branch of a branch.

## Specializations and services

- `specializations` is one list for the whole system and has no `clinic_id` (owner's decision). Only the super admin changes it, in `src/platform/dashboard`. It starts empty: no data in the SQL files.
- `clinic_specializations` is what each clinic chose. Doctors, times, services and, later, bookings link to its `id`, never to the general one. In the API that id is `clinicSpecializationId`.
- `clinic_specializations`, their doctors, and `services` belong to the main clinic. Read them with `user.roleClinicIds`, so a branch account sees them; change them only when `user.clinicIds` has the main clinic, else `FORBIDDEN`.
- Times and closures belong to a place, the main clinic or a branch: read and change them with `user.clinicIds`.
- Any account the clinic puts in a specialization is a doctor in it. Never tell a doctor by the role's name.
- `doctor_times_no_overlap` in the database keeps a doctor in one place at a time, past midnight too.
- Specialty screens open by `module_key`, never by the name. A new one is a line in `specialtyModules`.
- A service has one price for all branches (owner's decision), in piasters. An invoice must copy its name and price, never read the current ones.
- Choosing a service is optional when booking (owner's decision).
- The website finds the clinic with `ClinicsService.openPlacesOf(clinicId)`, which answers 404 for one that is disabled, hidden or not approved. Doctors' phones, the reason of a closure and a price the clinic hides never reach it.

## Patients

`src/patients`. One file per patient for a main clinic and its branches; another clinic has its own.

- `patients.clinic_id` is the place the patient is in now, and `main_clinic_id` the main clinic. The tables under a patient hold the main clinic in `clinic_id`, with a foreign key on `(patient_id, clinic_id)`, so a transfer changes one row and the database refuses another clinic's patient.
- Who sees a patient (owner's decision): a branch its own patients, the main clinic with `branches.viewAll` everyone, and an account without `patients.viewAll` only those it follows or followed. A doctor who followed them once reads and does not change.
- `PatientAccessService` is the only way in. `open` to read and `change` to write: they answer 404 for a patient the user may not see, lock the row, refuse an archived one and write `patient_activity` in the same transaction. Never read a table of patients around it.
- `patient_activity` records who opened or changed what, by the names of the fields, never their values. The database refuses to change or delete it, and `consent_texts`.
- Without `patients.viewContact` the phones and the address are left out of a response, never null.
- Moving a patient to another branch needs `patients.transfer` (owner's decision).
- Nothing about a patient is deleted: a patient is archived, a file is hidden, an item of the medical history ends or is voided.
- **A new table with a `patient_id` must join the merge**, or merging two files loses its rows. In the patients module it extends `PatientRecordsRepository` and joins the list in `PatientMergeService`. Another module gives its repository a `moveAll` and calls `PatientMergeService.addTable` in `onModuleInit`, as `appointments.module.ts` does.
- A booking reaches a patient through `PatientBookingsService`. The booked doctor sees the file: `patient_doctors.open_bookings` counts the bookings that rest on it, and at 0 the file closes. Null is a doctor who follows whatever happens.
- What the clinic hides from the patient never reaches `website/my-files`.

## Appointments

`src/appointments`. An appointment is a booked time, not a visit.

- `clinic_id` is the place and `main_clinic_id` the main clinic. A transfer of the patient does not move it.
- Who sees one: with `appointments.viewAll` every appointment of the places the account sees, and without it only the doctor's own, in any branch. Read them through `AppointmentsRepository` with a `ScheduleScope`.
- Every day and hour is Egypt's: use `src/time/cairo-time.ts`, never `getHours` or adding 24 hours. `work_day` is the day of the doctor's shift, so 00:30 may belong to the day before.
- Free times come from `src/appointments/slots.ts` for both the website and the staff. Two bookings of one time are refused by the database, not by a check before.
- Inside a transaction lock in this order: the account, the patient, the appointment, the doctor (`AppointmentsRepository.lockFor`), the visit, the step of a treatment plan, the invoices from the oldest, the clinic's counter of invoice numbers. Another order can make two bookings wait for each other for ever.
- The staff may book outside the doctor's hours once they confirm it, never on a day off. The clinic's booking rules limit the website only.
- On the website a booking is confirmed at once and is always an exam. The doctor sets the follow-ups, so a patient cancels one and never moves it (owner's decision).
- Nothing is cancelled by itself. A day off, a doctor who left or a patient who moved puts the appointment in `dashboard/appointments/conflicts`.
- A message holds the clinic and the time only, never the doctor, the specialization, the service or the reason: it shows on a locked screen. Send with `AppointmentNotifierService`, after the commit.
- The reminder goes out one hour before (owner's decision), by a job every minute that marks the rows it takes, so two servers never send it twice.
- `reason` is medical: it needs `visits.view`, and is left out without it.

## Visits

`src/visits`. A visit is what happened once the patient came. `appointments` depends on `visits`, and `visits` on `patients`, never the reverse.

- `ScheduleScope` and `RecordDetailsService` are shared by appointments and visits: who sees whose day, and the names on a row.
- The queue (`QueueService`) is for whoever runs the day, with the permissions of appointments. Nothing medical passes there. The medical part (`VisitsService`) needs `visits.view` and a patient whose file the user may open.
- Only the doctor of the visit writes in it, whatever anyone else's permissions are (owner's decision). Do not add a way around it.
- A closed visit never changes, and the database refuses it by triggers in `011_visits.sql`. What was forgotten is an addendum. A new table under a visit needs the same trigger.
- Services keep a copy of their names and price, so an invoice must read the visit and never the service. The price is null when the doctor did not set it, and the invoice sets it.
- A visit keeps the place it was in after a transfer.
- A new file from the website joins an old one only when the staff confirm it, after the patient arrived (`same-person`). Never tell the website that a file with the same name and phone exists.
- The website shows closed visits only, without the complaint, the examination, the measurements, the internal notes or a hidden diagnosis.
- Opening a visit is logged in `patient_activity`. Saving while the doctor types is not.

## Treatment plans

`src/treatment-plans`. How a patient is treated, in any specialization: medicines at home, steps in the clinic, or both. Either is enough alone (owner's decision), so never require a step, a price, an acceptance or a visit for medicines. It depends on `visits` and `appointments`, `payments` depends on it, never the reverse: `PaymentsModule` gives `PlanStepsService` what it needs of invoices when it starts.

- Only the doctor of the plan writes in it. Anyone with `treatmentPlans.update` records what the patient decided: accept, reject, stop, resume (owner's decision).
- The status is never stored. `treatment_plan_status()` in `013_treatment_plans.sql` is the one place that works it out.
- A step the patient accepted never changes, its price included, and a medicine the patient was told to take is stopped and never edited. Triggers refuse it. To change one, close it and add another.
- Accepting needs the `version` of the plan the patient saw. Every change of a plan goes through `updateWith`, which raises it.
- The work of a step is written with its visit (`PlanStepsService.record`) and is final when the visit closes. It puts the service in the visit with its `step_id` and the accepted price. Saving the other services of a visit keeps those lines.
- A step is invoiced once, from the plan or from a visit. Whatever counts what is invoiced goes by service and step together, and by step across every invoice, not by visit.
- Nothing checks that medicines fit together or the patient's allergies: that is the doctor's work. Never let a screen or a text suggest otherwise.
- A reminder of a medicine is push only, for the accounts that turned it on, without the name of the medicine (owner's decision).

## Dental chart

`src/dental`. What is true of each tooth now, and what was before. For specializations with `module_key` `dental` only. It depends on `treatment-plans`, `visits` and `services`, and nothing depends on it: it gives `PlanStepsService` what it knows of teeth when it starts.

- `chart.ts` holds the kinds, the surfaces and every rule of what can be true of a tooth, without the database. They are general knowledge until a dentist has reviewed them: change them there and nowhere else. A kind that is in use is never renamed.
- A record is never edited or deleted once its visit is closed. A later visit closes it: `replaced` by the server, `resolved` or `mistake` by the doctor. What is true now is the open ones.
- Every change goes through `DentalChartService.rebuild`, which undoes what the visit did and does it again, so taking something back also reopens what it had closed. What the doctor wrote and what a plan did are two parts: each is sent without the other.
- Two open visits never write on the same tooth (`TOOTH_BUSY`).
- `dental_service_effects` says what a service does to the tooth, apart from the core table of services. It changes the chart with the last session of a step.
- The website shows the numbers of the teeth in a plan and never the chart (owner's decision): it may show a diagnosis the doctor hid.

## Payments

`src/payments`. What the patient was asked for (invoices) and the money that moved (entries). It depends on `visits`, `treatment-plans` and `patients`, never the reverse. Every amount is in piasters.

- An invoice never changes once it is issued, and an entry never at all: triggers in `012_payments.sql` refuse it. A mistake is a new entry, or a voided invoice and a new one. Never add an edit or a delete.
- What is owed is always worked out from the entries (`dueOf` in `billing.ts`), never stored.
- Everything that moves money is one transaction that locks the patient, then the invoices, and reads the sums after that. Write it through `PaymentsService`. A trigger on the entries checks the balance again.
- `requestId` comes from the screen: the same one twice is one payment, and one that was used for something else answers 409. A new route that takes money needs it.
- An invoice keeps the place of the work (`clinic_id`). An entry has the place whose drawer the money went in or out of, and the daily totals count by that.
- Who sees an invoice: the places the account sees, and wherever the patient is now, so the new branch collects after a transfer. Read them through `InvoicesRepository` with an `InvoiceScope`.
- There are no instalments set in advance: the patient pays any part, any time (owner's decision).
- The super admin never sees the money of a clinic's patients, and a doctor has no permission for it until the owner gives it.
- A message says that money moved, and its amount in the email only. Never what it was for.
- No online payment and no electronic tax receipt yet (owner's decision), so a printed invoice always shows `print.notice`.

## Responses

Every successful JSON response has one shape, built by `ResponseInterceptor` (`src/response/response.interceptor.ts`). A list also has `meta`:

```json
{ "data": [], "meta": { "page": 1, "limit": 20, "total": 0 } }
```

- Controllers return the plain response DTO, never `{ data }` themselves. Returning nothing gives `{ "data": null }`.
- A list returns `new Page(items, total, query)`, with `items` already mapped to response DTOs. Pagination never goes anywhere else.
- The HTTP status is the real one and is not repeated in the body. Clients tell success from failure by it; errors have their own shape below.
- A file download returns `StreamableFile`, which is sent as it is. The first SSE, streaming or dynamic redirect route needs an opt-out added to the interceptor.
- Do not use `@Res()` without `passthrough: true`: it skips the shape.

## Errors

Every error response has one shape, built by `AllExceptionsFilter` (`src/errors/exception.filter.ts`). Never build an error body or catch an error in a controller to format it.

```json
{ "statusCode": 400, "code": "VALIDATION_ERROR", "message": "...", "errors": [{ "field": "items.0.price", "code": "min", "message": "..." }] }
```

- `code` never changes with the language; clients branch on it, never on `message`. `errors` is empty except for validation.
- Services throw `new AppException(HttpStatus.CONFLICT, 'APPOINTMENT_OVERLAP', params?)`. Add the code to `messages.ts` first. The text of Nest's own exceptions (`NotFoundException('...')`) never reaches the client; only their status does.
- Validation messages come from the rule's name. For a special message, pass a key: `@Matches(/.../, { message: 'SOME_KEY' satisfies MessageKey })`.
- Database errors are mapped in `ERROR_CODES` as a safety net with a general message. When the user needs to know what is duplicated or overlaps, name the constraint in the SQL file and turn it into its own code with `.catch(onConstraint({ constraint_name: 'CODE' }))` (`src/errors/on-constraint.ts`): a check before the write misses two requests at the same moment.
- 5xx and database errors are logged on the server. Query values are left out because they may be patient data, so keep TypeORM's `error` logging off and pass values as query parameters, never inside the SQL.

## Translation

- Every fixed text the server sends is a key in `src/i18n/messages.ts` with `ar` and `en`; a missing language does not compile. Never write such a text anywhere else.
- The language comes from the `x-lang` header: `en` is English; missing or anything else is Arabic.
- Services do not know the language: they throw or return keys. For a text that is not an error, the controller takes `@ReqLang() lang: Lang` and calls `translate(lang, key, params)`.
- Placeholders are `{name}`. Word Arabic so that a number needs no plural form.
- Clinic data shown on the website is stored in both languages (owner's decision), in two columns per field: `name_ar` (`not null`) and `name_en` (nullable). No translations table.
  - Both languages: clinic and branch name and address, doctor name and specialty, service name and description.
  - One language: internal data, such as patient names, doctor's notes and expenses.
  - The website shows the `x-lang` language, and the Arabic text when the English is missing.

## SOLID

- **Single responsibility:** a class has one reason to change. Split by responsibility, not by line count.
- **Open/closed:** when a second real variant appears, add a class instead of growing a `switch`. Do not build extension points for variants nobody asked for.
- **Liskov:** a subtype honours its parent's whole contract. If an override would throw "not supported", do not inherit.
- **Interface segregation:** callers depend only on the methods they use. No catch-all `BaseService` or `IRepository`. `BaseRepository` is the one agreed base class (owner's decision).
- **Dependency inversion:** inject dependencies through the constructor; never `new` a service. Put an interface and injection token in front of external systems (payments, SMS, storage), not in front of every class.

## OOP

- Prefer composition to inheritance.
- Keep state `private`, and `readonly` where possible. Change it through methods named after the business action (`cancel()`, not `setStatus('cancelled')`), so an object cannot reach an invalid state.
- Providers are singletons: never keep request, user or clinic data in their fields.

## Design patterns

Use a pattern only for a problem that exists now, and name that problem when proposing it. If a plain function or class is enough, use that.

- **Strategy:** several interchangeable versions of one rule.
- **Adapter:** wrapping a third-party API.
- **Factory:** creation that has real branching or invariants.
- **Repository:** every table of clinic data, through `BaseRepository`, so clinic isolation is written once.
- **Observer/events:** side effects that may fail without failing the main action.

Nest already provides dependency injection, singletons, guards, pipes and interceptors. Do not reimplement them.

## Postman collection

`postman/nabdora.postman_collection.json` holds every endpoint (owner's decision). Adding, changing or removing an endpoint updates it in the same task.

- Two top-level folders only: `Website` and `Dashboard`, with a subfolder per feature. Super admin routes are in `Dashboard`.
- Each request has its `x-lang` header, example body, path params, every query param (optional ones disabled), a description with the field rules, permission and error codes, and saved example responses taken from a real run.
- Both top-level folders set the bearer token for their requests; a `@Public()` route sets `noauth`. Reuse the collection variables, and save a created id in one with a test script.
- Placeholders only: never a real password, token, phone or patient, and nothing from `.env`.

## Setup file

`SETUP.md` lists, in order and in Egyptian Arabic, everything the owner does by hand to run the project (owner's decision). A change that adds such a step, like a setting in `.env` or an outside account, adds it there in the same task. Never a real secret in it.

## Before calling a task done

- Run `npm run build`, `npm run lint`, `npm test` and `npm run test:e2e`, and report any failure as it is.
- The Postman collection has every endpoint you added or changed.
- New business rules have unit tests, including the failure cases.
- When all of that passes, commit and push to `main` without asking (owner's decision). First check that no secret and no `.env` is in the commit. If `origin/main` has commits this device lacks, or the push is refused, stop and tell the owner: never force it.
- If a request breaks a rule here, say so and suggest the alternative before writing the code.
