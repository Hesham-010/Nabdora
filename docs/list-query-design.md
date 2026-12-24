# تصميم الـ query builder المشترك

**الحالة:** اتنفذ. الكود في `src/database/list-query.ts` و`src/database/list-query.dto.ts`.

## الخلاصة

الفكرة صح لو اتحددت بـ **صفحات القوايم بس** (list endpoints): بحث، فلاتر، ترتيب، وتقسيم صفحات. دي حاجة هتتكرر في كل module.

الفكرة تبقى غلط لو المقصود إن **كل** query في السيستم يعدي منها. TypeORM نفسه query builder، ولو غلفناه بالكامل هنكتب نسخة أضعف منه. جلب سجل واحد، والإضافة والتعديل والحذف في `BaseRepository`، والتقارير تتكتب بـ TypeORM جوه الـ repository بتاع الـ module.

اقتراحي: function واحدة اسمها `buildListQuery`، حوالي 80 سطر، من غير class ومن غير module.

## العيادات والفروع

العيادات والفروع في نفس جدول `clinics`، والفرع بيشاور على عيادته الرئيسية في نفس الجدول (self relation). أي جدول فيه بيانات عيادة فيه `clinic_id` بس، **ومفيش `branch_id`**. فهمي لكلامك إن الحاجة الخاصة بفرع بيتخزن رقم الفرع نفسه في `clinic_id`.

| مين بيسأل | `clinicIds` اللي السيرفر بيحسبها |
|---|---|
| موظف في فرع | رقم الفرع |
| صاحب العيادة | العيادة الرئيسية وكل فروعها |

ميزتها إن فيه شرط عزل واحد بدل اتنين. عيبها إن `clinic_id` لوحده ما بيقولش ده فرع ولا عيادة رئيسية، فلازم مكان واحد في الكود يحسب القايمة دي، ومحدش يحسبها بنفسه.

## رقم العيادة من الدخول لحد الـ query

القاعدة: كل جدول مربوط بجدول `clinics` بـ `clinic_id` إجباري (`NOT NULL` و foreign key)، وأي جلب أو تعديل أو حذف بيتفلتر بيه.

1. الدكتور أو صاحب العيادة أو الموظف يسجل دخول.
2. مع كل طلب، guard واحد يتأكد من الجلسة، ويجيب من قاعدة البيانات العيادات المسموحة للمستخدم، ويحطها في `request.user.clinicIds`.
3. الـ controller ياخد `clinicIds` من الـ request ويبعتها للـ service، ومنها لكل query.
4. أي سجل جديد، الـ service يتأكد إن الـ `clinic_id` بتاعه من ضمن القايمة دي.

السيرفر هو اللي بيحط `request.user.clinicIds`. لو المتصفح بعت رقم عيادة، ما بنثقش فيه، وإلا أي حد يغير الرقم ويشوف عيادة تانية. وبنقرا القايمة من قاعدة البيانات مع كل طلب، مش من الـ token، عشان الموظف اللي اتشال يتمنع فورًا.

الحساب الواحد تابع لعيادة واحدة، فـ `clinic_id` ودور المستخدم في جدول `users` نفسه، ومفيش جدول عضويات. والقايمة المسموحة بتتحسب بـ query واحدة:

```sql
-- $1 = users.clinic_id
SELECT id FROM clinics WHERE id = $1 OR parent_id = $1;
```

حساب على العيادة الرئيسية يشوفها هي وكل فروعها، وحساب على فرع يشوف الفرع بس. `parent_id` اسم مقترح للعمود اللي بيشاور على العيادة الرئيسية.

استثناءات لازم نتفق عليها:

- **جدول `clinics` نفسه:** بيتفلتر بالـ `id` بتاعه، لأنه هو العيادة.
- **دكتور بيشتغل في عيادتين مستقلتين:** ليه حسابين منفصلين.
- **صفحات الـ website:** الزائر مش مسجل دخول، فالعيادة بتتحدد من عنوان الموقع، ويشوف البيانات العامة بس.

## بتشتغل إزاي

```
GET /dashboard/appointments?search=ahmed&status=booked&sort=-startsAt&page=2&limit=20
```

1. **الـ controller** يتحقق من المدخلات ويرفض أي حاجة مش معروفة بـ 400.
2. **الـ service** يبعت `clinicIds` اللي جت من `request.user.clinicIds`، مش من الـ URL.
3. **`buildListQuery`** تجهز الـ query وترجعها **من غير ما تنفذها**.
4. **الـ data access** يضيف أي join محتاجه وينفذ بـ `getManyAndCount()`.

| المدخل | الناتج | القاعدة |
|---|---|---|
| `clinicIds` | `clinic_id = ANY($1)` | إجباري في الـ function، ولو القايمة فاضية بترمي error |
| الفلاتر | `AND ...` | الحقول المسموحة بس، والعملية (`eq`, `in`, `gte`, `lt`) السيرفر اللي يحددها |
| `search` | `AND (normalize(a) LIKE normalize($2) OR ...)` | جوه أقواس، وبيوحّد الحروف العربية، والرموز `%` و`_` بتتعامل كنص عادي |
| `sort` | `ORDER BY ...` | من قايمة مسموحة، و`-` معناها تنازلي |
| `page`, `limit` | `LIMIT / OFFSET` | الحد الأقصى 100 صف و10,000 صفحة، والـ `id` بيتضاف للترتيب عشان الصفوف المتساوية ما تتكررش بين الصفحات |

السجلات المحذوفة soft delete، TypeORM بيستبعدها لوحده لو الـ entity فيها `@DeleteDateColumn`.

## الاستخدام

كل قايمة بتعرّف المسموح ليها. الـ dashboard والـ website كل واحد ليه config منفصل، فحقل داخلي ما يبقاش قابل للبحث من الـ website.

```ts
const appointmentList: ListConfig = {
  alias: 'appointment',
  filters: {
    clinicId: { column: 'appointment.clinicId', op: 'eq' },
    status: { column: 'appointment.status', op: 'in' },
    from: { column: 'appointment.startsAt', op: 'gte' },
    to: { column: 'appointment.startsAt', op: 'lt' },
  },
  search: ['patient.fullName'],
  sort: { startsAt: 'appointment.startsAt' },
  defaultSort: '-startsAt',
};

const [items, total] = await buildListQuery(repository, clinicIds, query, appointmentList)
  .innerJoinAndSelect('appointment.patient', 'patient')
  .getManyAndCount();
```

فلتر `clinicId` هنا عشان صاحب العيادة يختار فرع واحد. هو بيضيّق جوه القايمة المسموحة بس، ومستحيل يوسعها.

## التحقق من المدخلات

كل قايمة بتورث `ListQueryDto` وتضيف فلاترها:

```ts
class AppointmentListDto extends ListQueryDto {
  @IsOptional()
  @ToArray()
  @IsIn(['booked', 'done'], { each: true })
  status?: string[];

  @IsOptional()
  @IsIn(sortOptions(appointmentList.sort))
  declare sort?: string;
}
```

أي حقل مش معرّف في الـ DTO بيترفض بـ 400 في المشروع كله.

## اللي جربته

شغلت الكود ده بره المشروع على **PostgreSQL 17 حقيقي** ومؤقت (قفلته بعد التجربة)، وفحص الـ types عدى:

- صاحب العيادة شاف الرئيسية والفروع، ولما اختار فرع واحد رجع الفرع ده بس.
- صاحب العيادة طلب `clinicId` بتاع عيادة تانية: رجع صفر نتايج.
- موظف مسموح له بفرع واحد طلب فرع تاني: رجع صفر نتايج.
- "احمد" لقت "أحمد"، و"فاطمه" لقت "فاطمة"، و"فتحى" لقت "فتحي"، و"٥٠" لقت "50".
- التنقل بين الصفحات ما كررش ولا ضيّع صفوف مع مواعيد في نفس الوقت بالظبط.
- الـ index اشتغل على بحث المرضى في جدول فيه 100 ألف مريض، والـ query خدت حوالي 2ms.

## نقط الضعف وحلولها

| المشكلة | الحل | الحالة |
|---|---|---|
| `.where()` أو `.orWhere()` بعد الـ function تكسر العزل | الاتنين بيرموا error، و`andWhere` بس المسموحة | اتحلت في الكود |
| `OR` مكتوبة جوه `andWhere` تكسر العزل | إعداد `isolateWhereStatements: true` في TypeORM بيحط كل شرط جوه أقواس | اتحلت، سطر واحد في `database.module.ts` |
| موظف يطلب فرع مش مسموح له | `clinicIds` من السيرفر، وفلتر العميل بيضيّق جواها بس | اتحلت في الكود، وحساب القايمة ييجي مع خطوة الصلاحيات |
| `findOne` والتعديل والحذف بره الحماية | `BaseRepository` بيفلترهم بـ `clinicIds`، و Row Level Security في PostgreSQL للـ queries المكتوبة بالإيد | الأول اتنفذ، والتاني متجرب وبيتنفذ مع خطوة العيادات |
| البحث العربي | function اسمها `search_normalize` في قاعدة البيانات، بتتطبق على العمود وكلمة البحث | الحل متجرب، ومحتاج SQL يتنفذ مرة على قاعدة البيانات |
| البحث البطيء | `pg_trgm` index على كل عمود بحث | الحل متجرب، ومحتاج SQL يتنفذ مرة على قاعدة البيانات |
| الصفحات البعيدة بتبطأ | ما اتحلتش | مقبولة عن قصد: المستخدم بيبحث أو يفلتر، مش بيفتح صفحة 500 |

### البحث العربي وسرعته

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE FUNCTION search_normalize(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT translate(lower(value), 'أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩ًٌٍَُِّْـ', 'اااايهوي0123456789')
$$;

-- مع module المرضى
CREATE INDEX patients_search ON patients
  USING gin (search_normalize(full_name) gin_trgm_ops);
```

بتوحّد الهمزات و ى/ي و ة/ه والأرقام العربية، وبتشيل التشكيل. البحث بحرفين ما بيستفيدش من الـ index، لكنه مسموح عشان أسماء زي "مي". الحرف الواحد مرفوض.

### حماية كل الـ queries: Row Level Security

```sql
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
CREATE POLICY clinic_isolation ON patients
  USING (clinic_id = ANY (
    string_to_array(nullif(current_setting('app.clinic_ids', true), ''), ',')::uuid[]
  ));
```

قاعدة البيانات نفسها بتمنع القراءة والتعديل والحذف والإضافة لعيادة تانية، حتى لو المبرمج نسي الشرط. جربت الأربعة واتمنعوا، ولو أرقام العيادات مش متحددة بترجع صفر صفوف.

ليها تمن:

- كل طلب على بيانات عيادة لازم يشتغل جوه transaction تبدأ بـ `set_config('app.clinic_ids', ..., true)`.
- التطبيق لازم يتصل بمستخدم قاعدة بيانات مش superuser ومش صاحب الجداول، وإلا الحماية ما بتشتغلش. إنشاء الجداول وتعديلها يتم بمستخدم تاني.

أرشحها، لأن تسريب ملفات مرضى أخطر من التعقيد ده. لحد ما تتنفذ، `BaseRepository` بيحط شرط `clinicId` على جلب السجل والتعديل والحذف، وأي query مكتوبة بالإيد لازم تحطه بنفسها.

## اللي سبته عن قصد

- العميل يختار العملية بنفسه، زي `filter[age][gte]=5`: بيفتح استعلامات مش متوقعة ومحدش طلبها.
- شروط AND/OR متداخلة، واختيار الأعمدة أو الـ joins من الـ URL.
- `BaseService`: ممنوع في `CLAUDE.md`. أما `BaseRepository` فاتعمل بعد كده بقرار صاحب المشروع، في `src/database/base.repository.ts`.

**بديل جاهز:** مكتبة `nestjs-paginate` بتدعم إصدارات Nest وTypeORM اللي عندك، لكنها بتطلب `@nestjs/swagger` كمان. أرشح الكود بتاعنا لأنه صغير وبيخلي `clinicIds` إجباري. لو احتجنا فلاتر معقدة كتير، نرجع لها.

## القرارات

**اتحسمت:**

- الـ function للقوايم بس، وبكود بتاعنا.
- `page` و`limit` مع العدد الكلي، بحد أقصى 100.
- Row Level Security مع خطوة العيادات.
- التحقق من المدخلات بـ `class-validator`، من غير `zod`.
- من غير migrations.
- الحساب الواحد لعيادة واحدة بس، و`clinic_id` في جدول `users`.
- كل البيانات مربوطة بـ `clinics` وبتتفلتر بـ `clinic_id`، والأرقام المسموحة بتتحط في الـ request بعد تسجيل الدخول.
- `clinic_id` هو الربط الوحيد، والفروع صفوف في جدول `clinics`.
- "Soft relations" معناها علاقة جوه نفس الجدول: الفرع بيشاور على عيادته الرئيسية في `clinics`. الـ foreign keys تفضل موجودة عادي.

**لسه مفتوحة:**

| # | السؤال | ترشيحي |
|---|---|---|
| 1 | المريض يتسجل على العيادة الرئيسية ولا على الفرع؟ | الرئيسية، عشان ملفه يبقى واحد في كل الفروع. وقتها موظف الفرع محتاج رقم الرئيسية كمان في قايمة المرضى، ورقم فرعه بس في المواعيد |
| 2 | من غير migrations، الجداول هتتعمل وتتعدل إزاي؟ | ملفات SQL مرقمة جوه المشروع تنفذها بنفسك. `synchronize: true` خطر على بيانات حقيقية، لأنه ممكن يمسح عمود لما تغير اسمه |
| 3 | لو نفس الدكتور له حساب في عيادتين، ينفع يستخدم نفس الموبايل أو الإيميل في الاتنين؟ | لا، بيانات الدخول ما تتكررش في السيستم كله. لو اتكررت، صفحة الدخول لازم تسأله الأول هو داخل على أنهي عيادة |

## التنفيذ

**اتعمل:** `typeorm` و`pg` و`@nestjs/typeorm` و`@nestjs/config` اتسجلوا في `package.json`، ونسخة `typeorm` بقت كاملة. الـ build والـ lint والـ tests نجحوا بعدها.

**اتعمل كمان:** `buildListQuery`، و`ListQueryDto`، و`ValidationPipe` للمشروع كله، وإعداد `isolateWhereStatements`، والاختبارات.

**لسه:**

1. تشغيل `database/001_search_normalize.sql` مرة على قاعدة البيانات، قبل أول قايمة فيها بحث.
2. `request.user.clinicIds` والـ guard، مع خطوة الدخول.
3. مع أول module: الـ index بتاعه، واختبار يثبت إن عيادة A ما تشوفش بيانات B، وإن موظف فرع ما يشوفش فرع تاني.
