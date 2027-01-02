# خطوات أول تشغيل

كل اللي محتاج تعمله بنفسك، بالترتيب. الأوامر بتتكتب في PowerShell من جوه فولدر `nabdora-api`.

علامة 🔴 معناها السيرفر مش هيشتغل صح من غيرها. الباقي ممكن يستنى.

## 1. البرامج 🔴

- [ ] Node.js 20 أو أحدث
- [ ] PostgreSQL (المشروع متجرب على 17)
- [ ] RabbitMQ (متجرب على 4.2)
- [ ] Redis (متجرب على 5)

السيرفر بيشتغل حتى لو Redis أو RabbitMQ واقعين: من غير Redis أبطأ، ومن غير RabbitMQ الرسايل بتتبعت على طول من غير إعادة محاولة. بس عناوينهم لازم تكون مكتوبة في `.env`.

للتأكد إنهم شغالين على Windows:

```powershell
Get-Service *postgres*, *redis*, *rabbit*
```

## 2. المكتبات 🔴

```powershell
npm install
```

## 3. ملف `.env` 🔴

لو الملف مش موجود، انسخ `.env.example` باسم `.env`. ما ترفعوش على GitHub أبدًا.

أي قيمة `change-me` معناها لسه ما اتملتش. لو فيه قيمة أساسية ناقصة أو غلط، السيرفر بيقف ويكتب اسمها. بعد أي تغيير أعد تشغيل السيرفر.

**أساسي:**

| المتغير | القيمة منين |
|---|---|
| `DATABASE_HOST` `DATABASE_PORT` `DATABASE_USER` `DATABASE_PASSWORD` `DATABASE_NAME` | بيانات PostgreSQL عندك. أو `DATABASE_URL` واحد بدلهم كلهم، ولو موجود هو اللي بيتاخد بيه |
| `JWT_SECRET` | 32 حرف على الأقل. ولّده بالأمر اللي تحت الجدول |
| `WEBSITE_URL` | عنوان موقع المرضى، زي `http://localhost:3001`. الروابط اللي في الإيميلات بتفتح عليه |
| `DASHBOARD_URL` | عنوان الـ dashboard، زي `http://localhost:3002`. روابط إيميلات أصحاب العيادات بتفتح عليه. على جهازك ممكن تسيبه، وفي الـ production إجباري |
| `REDIS_URL` | `redis://localhost:6379` على جهازك |
| `RABBITMQ_URL` | `amqp://guest:guest@localhost:5672` على جهازك |

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

**لما يبقى عندك frontend:**

| المتغير | القيمة منين |
|---|---|
| `CORS_ORIGINS` | عناوين الموقع والـ dashboard، بينهم فاصلة ومن غير `/` في الآخر، زي `http://localhost:3001,http://localhost:3002`. من غيره المتصفح هيمنعهم من استخدام الـ API |

**عشان الرسايل توصل فعلًا:**

| المتغير | القيمة منين |
|---|---|
| `SMTP_URL` | من شركة الإيميل، بالشكل ده: `smtps://user:password@smtp.example.com`. لو في اليوزر أو الباسورد رموز زي `@` اكتبها مشفرة (`%40`). من غيره الإيميلات بتتكتب في الـ log بس |
| `MAIL_FROM` | الاسم والإيميل اللي يظهروا للمريض: `Nabdora <no-reply@example.com>` |
| `TWILIO_ACCOUNT_SID` `TWILIO_AUTH_TOKEN` | الصفحة الرئيسية في [Twilio Console](https://console.twilio.com) |
| `TWILIO_FROM` | رقم Twilio زي `+15551234567`، أو اسم مرسل مسجل لحد 11 حرف وفيه حروف إنجليزي، زي `Nabdora` |
| `FIREBASE_SERVICE_ACCOUNT` | [Firebase console](https://console.firebase.google.com) ← Project settings ← Service accounts ← Generate new private key. حط محتوى ملف الـ JSON كله بين علامتين `'` |

للإرسال في مصر، سجل اسم المرسل عند Twilio بدري: بياخد حوالي 3 أسابيع للشركات المصرية ([التفاصيل](https://www.twilio.com/en-us/guidelines/eg/sms)).

**عشان رفع الصور يشتغل (Cloudflare R2):**

من غير الخمس قيم دول السيرفر شغال عادي، بس رفع أي صورة بيرجع `FILES_OFF`.

1. اعمل حساب على [Cloudflare](https://dash.cloudflare.com)، وفعّل R2 من **Storage & databases > R2 > Overview**. أول 10 جيجا مجاني، والزيادة بتتحاسب شهريًا.
2. اعمل bucket باسم `nabdora-public`. ده لصور العيادات، ولملفات المرضى **بعد ما السيرفر يشفرها**. ما ترفعش فيه أي ملف مريض بإيدك.
3. من صفحة الـ bucket، **Settings**، وتحت **Custom Domains** اختار **Add** واكتب عنوان زي `files.example.com`. الدومين لازم يكون مضاف في نفس حساب Cloudflare. من غير دومين، عنوان `r2.dev` من نفس الصفحة ينفع للتجربة بس.
4. من صفحة R2، جنب **API Tokens** اختار **Manage**، واعمل token بصلاحية **Object Read & Write** على الـ bucket ده لوحده. المفتاح السري بيظهر مرة واحدة.

| المتغير | القيمة منين |
|---|---|
| `S3_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. رقم الحساب من لوحة Cloudflare |
| `S3_ACCESS_KEY_ID` `S3_SECRET_ACCESS_KEY` | من خطوة 4 |
| `FILES_PUBLIC_BUCKET` | اسم الـ bucket من خطوة 2 |
| `FILES_PUBLIC_URL` | العنوان من خطوة 3، زي `https://files.example.com`، من غير `/` في الآخر |

**عشان رفع أشعة وملفات المرضى يشتغل:**

محتاج الخمس قيم اللي فوق، ومعاهم المفتاح ده. من غيره رفع أي ملف مريض بيرجع `FILES_OFF`.

| المتغير | القيمة منين |
|---|---|
| `PATIENT_FILES_KEY` | ولّده بالأمر اللي تحت |

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

⚠️ **لو المفتاح ده ضاع أو اتغير، كل ملفات المرضى المرفوعة مش هتتفتح تاني، ومفيش طريقة ترجعها.** احفظ نسخة منه في مكان آمن بعيد عن السيرفر، زي برنامج باسوردات، وما تحطوش مع النسخة الاحتياطية لقاعدة البيانات.

## 4. قاعدة البيانات 🔴

لو لسه ما عملتش قاعدة البيانات، اعملها. حط اسم المستخدم واسم القاعدة اللي في `.env` بدل `postgres` و`nabdora` في الأمر:

```powershell
createdb -h localhost -U postgres nabdora
```

**الجداول بتتعمل لوحدها.** السيرفر أول ما يقوم بيشغل ملفات `database/*.sql` اللي القاعدة دي لسه ما شغلتهاش، ويكتب `Applied database/...` لكل ملف. مش محتاج تشغل أي ملف SQL بإيدك، لا دلوقتي ولا لما ينضاف module جديد.

لو ملف فشل، السيرفر بيقف ويكتب اسمه، ومفيش حاجة منه بتتحفظ. ولو الرسالة `already exists` يبقى الجداول اتعملت قبل كده بطريقة تانية: ابدأ بقاعدة فاضية جديدة لو مفيهاش بيانات مهمة.

ممنوع `synchronize: true`: بيمسح الروابط وقيود منع التكرار من الجداول.

## 5. حساب الـ super admin 🔴

```powershell
npm run create-super-admin -- 01001234567 "الاسم"
```

حط رقمك واسمك. هيطبع باسورد مؤقت **مرة واحدة**، احفظه. لو نسيته بعدين شغّل نفس الأمر بنفس الرقم.

## 6. شغّل السيرفر

```powershell
npm run start:dev
```

لازم يظهر `Nest application successfully started` و`Connected to RabbitMQ` و`Connected to Redis`.

## 7. اتأكد إنه شغال

استورد `postman/nabdora.postman_collection.json` في Postman، واكتب رقمك والباسورد المؤقت في `dashboardPhone` و`dashboardPassword` من Variables. لو غيرت `PORT` غيّر `baseUrl` كمان. وبعدها بالترتيب:

- [ ] **Dashboard > Auth > Sign in** يرجع 200.
- [ ] **Change my password** يرجع 204. لازم تغير الباسورد المؤقت الأول، وغير كده أي طلب تاني هيرد `PASSWORD_CHANGE_REQUIRED`.
- [ ] **Platform clinics > Create clinic** ينشئ أول عيادة. احفظ الباسورد المؤقت بتاع صاحبها، بيظهر مرة واحدة.
- [ ] **Platform specializations > Create specialization** يضيف أول تخصص. القايمة بتبدأ فاضية، ومفيش عيادة تقدر تختار تخصص قبل ما تضيفه.
- [ ] **Website > Auth > Sign up** يسجل مريض، ورابط التأكيد يوصل على الإيميل، أو يظهر في الـ log لو `SMTP_URL` لسه فاضي.

- [ ] **Dashboard > Auth > Register clinic** يسجل عيادة بنفسها. رابط التأكيد في الإيميل أو في الـ log: خد الـ `token` منه وابعته في **Verify email**. بعدها ادخل بحسابك تاني، وراجعها من **Platform clinics > Get clinic**، ووافق من **Approve clinic**. صفحتها تظهر في **Website > Clinics > Get clinic page**.
- [ ] العيادات اللي عملتها قبل التحديث ده مالهاش صفحة على الموقع لحد ما تكتب لها رابط من **Platform clinics > Change clinic link**.
- [ ] **Clinics > Upload clinic logo** لو ضبطت R2: اختار صورة، وافتح الـ `url` اللي في الرد في المتصفح. لازم الصورة تظهر. لو الرد `SERVICE_UNAVAILABLE` يبقى المفتاح أو اسم الـ bucket غلط، ولو الرفع نجح والرابط ما فتحش يبقى `FILES_PUBLIC_URL` غلط.

**المرضى** (الـ super admin ما يشوفش ملفات المرضى، فادخل بحساب صاحب العيادة):

- [ ] العيادات اللي عملتها قبل التحديث ده: صاحب العيادة ياخد الصلاحيات الجديدة لوحده. الأدوار التانية، زي مدير الفرع والطبيب، صاحب العيادة يعلّم عليها من **Roles > Update role**، زي `patients.viewAll` و`patients.viewContact` لمدير الفرع و`patientFiles.view` للطبيب.
- [ ] **Patients > Create patient** يعمل ملف وياخد رقم 1.
- [ ] **Patient files > Add patient file** يرفع أشعة، و**Open patient file** يرجعها زي ما هي.
- [ ] **Platform consent texts > Add consent text** بحساب الـ super admin يضيف نص الموافقة. من غيره تسجيل الموافقات بيرجع `CONSENT_TEXT_MISSING`.

**المواعيد:**

- [ ] العيادات اللي عملتها قبل التحديث ده: صاحب العيادة يعلّم من **Roles > Update role** على `appointments.viewAll` لمدير الفرع ولأي دور بيحجز للمرضى. من غيرها الحساب يشوف ويحجز مواعيده هو بس كدكتور.
- [ ] **Doctor times** فيها مواعيد للدكتور. من غيرها مفيش أوقات فاضية.
- [ ] **Appointments > List free times** ترجع أوقات، و**Book appointment** يحجز واحد منهم. الوقت ده يختفي من القايمة.
- [ ] **Website > My appointments > Book** بحساب مريض، وبعدها **Website > My files** يظهر فيها ملفه لوحده.
- [ ] **Clinics > Update booking settings** لو عايز تغير قواعد الحجز من الموقع. البداية: مفتوح، قبل الميعاد بساعتين على الأقل، لحد 30 يوم، والتغيير والإلغاء لحد 4 ساعات قبله.

**الزيارات** (ادخل بحساب الدكتور عشان تكشف):

- [ ] **Queue > Add walk-in patient** يدخل مريض من غير ميعاد، ويظهر في **Queue > Get queue**.
- [ ] **Visits > Start visit** ثم **Update visit** ثم **Complete visit**. بعدها **Update visit** لازم يرد `VISIT_CLOSED`، لأن الزيارة المقفولة ما بتتعدلش.
- [ ] **Appointments > Book appointment** بـ `type` متابعة و`followUpOfVisitId` يحجز الزيارة الجاية.
- [ ] **Website > My files > List my visits** بحساب المريض يظهر فيها الزيارة المقفولة بالتشخيص والروشتة.

**الفواتير والمدفوعات** (بحساب صاحب العيادة. كل المبالغ بالقرش: 500 جنيه = 50000):

- [ ] العيادات اللي عملتها قبل التحديث ده: صاحب العيادة يعلّم من **Roles > Update role** على `payments.viewTotals` للي يشوف إجمالي اليوم كله. من غيرها الموظف يشوف اللي هو استلمه بس.
- [ ] **Clinics > Update payment settings** يحدد طرق الدفع والرقم الضريبي اللي على الفاتورة.
- [ ] **Invoices > List unbilled visits** يظهر فيها الزيارة المقفولة، و**Issue invoice** يعمل لها فاتورة رقم 1.
- [ ] **Pay invoice** يدفع جزء، و**Get patient balance** يرجع الباقي. ابعت مبلغ أكبر من الباقي، ولازم يرد `AMOUNT_OVER_DUE`.
- [ ] **Payments > Get daily totals** يطلع اللي دخل النهارده لكل طريقة دفع.

**خطط العلاج** (بحساب الدكتور):

- [ ] **Treatment plans > Create plan** ثم **Add medicines** ثم **Present plan**. الحالة تبقى `active` من غير موافقة ولا سعر ولا زيارة.
- [ ] خطة تانية بـ **Add steps** ثم **Present plan** ثم **Accept plan**. ابعت `version` اللي في آخر رد. بعدها **Update step** لازم يرد `STEP_ACCEPTED`.
- [ ] في زيارة مفتوحة من نفس التخصص: **Visits > Record plan work**. الخدمة تنزل في الزيارة بسعر الخطة، وبعد **Complete visit** تظهر في **Invoices > List unbilled visits**.
- [ ] **Website > My files > List my treatment plans** بحساب المريض. **Set medicine reminders** يشغل تذكير الدوا، ومحتاج جهاز مسجل للـ push.

**خريطة الأسنان:**

- [ ] **Platform specializations > Update specialization** بحساب الـ super admin: `moduleKey` بـ `dental` لتخصص الأسنان. من غيرها الخريطة بترد `NOT_DENTAL`.
- [ ] **Dental chart > Set dental effect** بحساب صاحب العيادة: الخدمة بتعمل إيه في السنة، زي حشو أو خلع.
- [ ] في زيارة أسنان مفتوحة بحساب الدكتور: **Record teeth** يسجل تسوس، و**Get dental chart** يظهره.
- [ ] خطة فيها خدمة الخلع ومعاها `teeth`: بعد **Record plan work** السنة تبقى `extracted` لوحدها.
- [ ] العيادات اللي عملتها قبل كده: لو الدكتور بيرد عليه `FORBIDDEN`، صاحب العيادة يعلّم له على `dentalChart.view` و`dentalChart.update` من **Roles > Update role**.

## 8. قنوات الإشعارات

من فولدر **Platform notifications (super admin)** في Postman:

- [ ] **Get notification settings**: `provider` لازم يبقى `smtp` للإيميل، و`twilio` للـ SMS، و`firebase` للـ push. لو `null` يبقى بياناتها ناقصة في `.env`.
- [ ] **Change notification setting**: شغّل الـ SMS بـ `{ "channel": "sms", "enabled": true }`، لأنها بتبدأ مقفولة عشان بفلوس.
- [ ] **Send test notification**: ابعت لنفسك على كل قناة. الـ SMS التجريبية بفلوس. الـ push محتاج جهاز مسجل من تطبيق أو موقع.
- [ ] **List notification deliveries**: الحالة لازم تبقى `sent`. لو `failed` أو `retrying` شوف `errorCode`.

`sent` معناها إن الشركة استلمت الرسالة، فاتأكد بنفسك إنها وصلت لموبايلك.

## قبل السيرفر الحقيقي (production)

- [ ] الـ GitHub repository يبقى Private.
- [ ] التحقق بخطوتين لحساب الـ super admin. **لسه ما اتبناش، وما ينفعش نطلع من غيره.**
- [ ] `.env` جديد على السيرفر بباسوردات و`JWT_SECRET` غير اللي على جهازك.
- [ ] `NODE_ENV=production`. ساعتها `SMTP_URL` و`MAIL_FROM` و`DASHBOARD_URL` يبقوا إجباري.
- [ ] `TRUST_PROXY=1` لو السيرفر ورا proxy زي Nginx. من غيره كل الزوار يتحسبوا شخص واحد في حد المحاولات.
- [ ] `DATABASE_SSL=true` لو قاعدة البيانات على سيرفر تاني.
- [ ] الـ API والـ dashboard والموقع على نفس الدومين الأساسي، زي `api.example.com` و`app.example.com`، وكلهم HTTPS.
- [ ] نسخة احتياطية يومية لقاعدة البيانات، **ومتشفرة**: فيها التاريخ المرضي وأرقام المرضى.
- [ ] `PATIENT_FILES_KEY` جديد للسيرفر، ونسخة منه محفوظة بعيد عنه.
- [ ] دكتور أسنان يراجع حالات الأسنان وقواعدها في `src/dental/chart.ts`، **قبل أول عيادة أسنان حقيقية**.
- [ ] محامي يراجع نص الموافقة وطريقة حفظ بيانات المرضى حسب القانون المصري لحماية البيانات، **قبل أول مريض حقيقي**.
- [ ] محاسب يراجع الفواتير والضرايب، **قبل أول عيادة حقيقية**. الفاتورة اللي بتطلع مش إيصال ضريبي إلكتروني.
- [ ] لو فيه Nginx: `client_max_body_size 21m;` عشان الأشعة تترفع، والـ access log يتكتب بـ `$uri` بدل `$request`، عشان اسم المريض اللي في البحث ما يتسجلش.
- [ ] bucket ومفتاح تانيين للصور غير بتوع التجربة، وعلى دومين حقيقي مش `r2.dev`.
- [ ] نسخة احتياطية من قاعدة البيانات قبل كل تحديث فيه ملف SQL جديد، لأن السيرفر هيشغله أول ما يقوم.
- [ ] التشغيل بـ `npm run build` وبعده `npm run start:prod`.
