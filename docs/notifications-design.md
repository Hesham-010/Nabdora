# الإشعارات

**الحالة:** اتنفذ. الإيميل اتجرب بإرسال SMTP حقيقي لسيرفر محلي. الـ push اتجرب مع رد Firebase مقلد، ومحتاج مشروع Firebase. الـ SMS عن طريق Twilio، واتجرب برد مقلد، ومحتاج حساب Twilio.

## قبل التشغيل

شغّل `database/003_notifications.sql` مرة واحدة على قاعدة البيانات، بعد `002_auth.sql`، وبعده `database/004_patient_language.sql`. من غير الأول مفيش أي رسالة هتتبعت، ومن غير التاني المرضى ما يقدروش يسجلوا ولا يدخلوا.

## اللغة

كل مريض بيستلم الإيميل والـ SMS والـ push بلغته بس (قرار صاحب المشروع، 24 ديسمبر 2026)، ولو لغته مش معروفة يستلم بالعربي. اللغة محفوظة في `patient_accounts.lang`: بتبدأ بلغة الموقع (`x-lang`) وقت التسجيل، والموقع يغيرها بـ `PATCH /website/auth/language`.

## الطريق

`NotificationsService.send({ type, to, clinicId, params })` ← لكل قناة شغالة سطر في `notification_deliveries` ورسالة متشفرة في `nabdora.notifications.<channel>` ← الـ consumer يبعت من خلال الـ strategy بتاعة القناة.

- **الـ strategies:** ‏`EmailChannel` و`SmsChannel` و`PushChannel` في `src/notifications/channels/`.
- **RabbitMQ واقع:** الإرسال مباشر من غير queue.
- **مزود الخدمة واقع:** إعادة كل دقيقة 10 مرات، وبعدها `failed`.
- **الرسالة وصلت من الـ queue مرتين:** تتبعت مرة واحدة، لأن السطر بيتحجز قبل الإرسال.
- **الـ SMS بفلوس:** لو مش أكيد إنها ما اتبعتتش (زي timeout) ما تتبعتش تاني. لو السيرفر وقع في نص الإرسال تفضل `sending`، ومعناها ممكن تكون وصلت.
- **الـ push:** الجهاز مربوط بالـ session، فتسجيل الخروج أو إيقاف الحساب يوقفه لوحده.

## تحكم الـ super admin

- يشغل ويقفل قناة كاملة، أو نوع إشعار على قناة. ده للسيستم كله، مش لكل عيادة.
- البداية: الإيميل والـ push شغالين، والـ SMS مقفول لأنه بفلوس.
- قفل قناة بيوقف كمان الرسايل المستنية في الـ queue، وحالتها تبقى `cancelled`.
- إيميل تأكيد الحساب واستعادة كلمة المرور `required`: يتبعتوا حتى لو الإيميل مقفول، لأن المريض من غيرهم ما يعرفش يدخل.
- يبعت رسالة تجريبية، ويشوف سجل الإرسال. السجل مفيهوش عنوان ولا نص.

## حالات السجل

`queued` مستنية، `sending` بتتبعت، `retrying` هتتعاد، `sent` المزود استلمها، `failed` فشلت، `expired` وقتها عدى، `cancelled` القناة أو النوع اتقفل.

## إعدادات القنوات في `.env`

أي قيمة `change-me` معناها لسه ما اتملتش: السيرفر بيشتغل عادي، والقناة تظهر `provider: null` وما تبعتش. الإيميل من غير `SMTP_URL` بيتكتب في الـ log.

| القناة | المتغيرات | منين |
|---|---|---|
| Email | `SMTP_URL` و`MAIL_FROM` | شركة الإيميل |
| SMS | `TWILIO_ACCOUNT_SID` و`TWILIO_AUTH_TOKEN` و`TWILIO_FROM` | Twilio Console |
| Push | `FIREBASE_SERVICE_ACCOUNT` | Firebase console > Project settings > Service accounts، محتوى الملف كله بين `'` و`'` |

بعد التغيير أعد تشغيل السيرفر، وشغّل قناة الـ SMS من الإعدادات لأنها بتبدأ مقفولة.

**مصر:** Twilio بتطلب تسجيل اسم المرسل قبل الإرسال لأرقام مصر، والأرقام العادية غالبًا بتتحجب: [إرشادات Twilio لمصر](https://www.twilio.com/en-us/guidelines/eg/sms).

## مطلوب من الـ frontend

بعد الدخول وعند كل فتح للتطبيق: ياخد التوكن من Firebase ويبعته لـ `PUT /dashboard/notifications/push-device` أو `PUT /website/notifications/push-device`.

## حدود معروفة

- الموظفين مش متسجل عليهم لغة، فرسايلهم عربي. الرسالة التجريبية بلغة `x-lang`.
- `sent` في الـ SMS معناها إن Twilio استلمتها، مش إنها وصلت للموبايل.
- السجل ما بيتمسحش لوحده.
- الـ queue القديمة `nabdora.link-emails` ما بقتش مستخدمة.
