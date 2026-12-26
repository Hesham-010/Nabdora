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
2. اعمل bucket باسم `nabdora-public`. ده للصور العامة بس، **ممنوع يتحط فيه أي ملف مريض**.
3. من صفحة الـ bucket، **Settings**، وتحت **Custom Domains** اختار **Add** واكتب عنوان زي `files.example.com`. الدومين لازم يكون مضاف في نفس حساب Cloudflare. من غير دومين، عنوان `r2.dev` من نفس الصفحة ينفع للتجربة بس.
4. من صفحة R2، جنب **API Tokens** اختار **Manage**، واعمل token بصلاحية **Object Read & Write** على الـ bucket ده لوحده. المفتاح السري بيظهر مرة واحدة.

| المتغير | القيمة منين |
|---|---|
| `S3_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. رقم الحساب من لوحة Cloudflare |
| `S3_ACCESS_KEY_ID` `S3_SECRET_ACCESS_KEY` | من خطوة 4 |
| `FILES_PUBLIC_BUCKET` | اسم الـ bucket من خطوة 2 |
| `FILES_PUBLIC_URL` | العنوان من خطوة 3، زي `https://files.example.com`، من غير `/` في الآخر |

## 4. قاعدة البيانات 🔴

لو لسه ما عملتش قاعدة البيانات، اعملها. حط اسم المستخدم واسم القاعدة اللي في `.env` بدل `postgres` و`nabdora` في كل الأوامر:

```powershell
createdb -h localhost -U postgres nabdora
```

شغّل الملفات دي بالترتيب، كل واحد مرة واحدة:

```powershell
psql -h localhost -U postgres -d nabdora -v ON_ERROR_STOP=1 -f database/001_search_normalize.sql
```

```powershell
psql -h localhost -U postgres -d nabdora -v ON_ERROR_STOP=1 -f database/002_auth.sql
```

```powershell
psql -h localhost -U postgres -d nabdora -v ON_ERROR_STOP=1 -f database/003_notifications.sql
```

```powershell
psql -h localhost -U postgres -d nabdora -v ON_ERROR_STOP=1 -f database/004_patient_language.sql
```

```powershell
psql -h localhost -U postgres -d nabdora -v ON_ERROR_STOP=1 -f database/005_files.sql
```

لو ظهر `already exists` يبقى الملف ده اتشغل قبل كده، ومفيش حاجة اتغيرت. كمل اللي بعده.

للتأكد إن الخمسة اتشغلوا، لازم كل الأعمدة تطلع `t`:

```powershell
psql -h localhost -U postgres -d nabdora -c "SELECT to_regproc('search_normalize') IS NOT NULL AS f001, to_regclass('users') IS NOT NULL AS f002, to_regclass('push_devices') IS NOT NULL AS f003, EXISTS (SELECT FROM information_schema.columns WHERE table_name = 'patient_accounts' AND column_name = 'lang') AS f004, to_regclass('files') IS NOT NULL AS f005"
```

| الملف | من غيره |
|---|---|
| `001_search_normalize.sql` | البحث في القوايم يفشل |
| `002_auth.sql` | مفيش حسابات ولا دخول |
| `003_notifications.sql` | مفيش أي رسالة تتبعت، ولا إيميل تأكيد الحساب |
| `004_patient_language.sql` | المرضى ما يقدروش يسجلوا ولا يدخلوا |
| `005_files.sql` | محدش يقدر يدخل الـ dashboard، لأن جدول العيادات ناقصه عمود اللوجو |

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
- [ ] **Website > Auth > Sign up** يسجل مريض، ورابط التأكيد يوصل على الإيميل، أو يظهر في الـ log لو `SMTP_URL` لسه فاضي.

- [ ] **Clinics > Upload clinic logo** لو ضبطت R2: اختار صورة، وافتح الـ `url` اللي في الرد في المتصفح. لازم الصورة تظهر. لو الرد `SERVICE_UNAVAILABLE` يبقى المفتاح أو اسم الـ bucket غلط، ولو الرفع نجح والرابط ما فتحش يبقى `FILES_PUBLIC_URL` غلط.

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
- [ ] `NODE_ENV=production`. ساعتها `SMTP_URL` و`MAIL_FROM` يبقوا إجباري.
- [ ] `TRUST_PROXY=1` لو السيرفر ورا proxy زي Nginx. من غيره كل الزوار يتحسبوا شخص واحد في حد المحاولات.
- [ ] `DATABASE_SSL=true` لو قاعدة البيانات على سيرفر تاني.
- [ ] الـ API والـ dashboard والموقع على نفس الدومين الأساسي، زي `api.example.com` و`app.example.com`، وكلهم HTTPS.
- [ ] نسخة احتياطية يومية لقاعدة البيانات.
- [ ] bucket ومفتاح تانيين للصور غير بتوع التجربة، وعلى دومين حقيقي مش `r2.dev`.
- [ ] ملفات الـ SQL الخمسة تتشغل على قاعدة البيانات الحقيقية كمان.
- [ ] التشغيل بـ `npm run build` وبعده `npm run start:prod`.
