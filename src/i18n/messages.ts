export type Lang = 'ar' | 'en';

/**
 * Every text the server sends, in both languages. `{name}` is a placeholder.
 * Error keys are also the `code` the client receives, so never rename one.
 * `validation.*` keys are class-validator rule names; {0}, {1} are the rule's arguments.
 */
export const messages = {
  BAD_REQUEST: {
    ar: 'الطلب غير صالح. راجع البيانات المرسلة.',
    en: 'The request is not valid. Check the data you sent.',
  },
  VALIDATION_ERROR: {
    ar: 'بعض البيانات غير صحيحة. راجع الحقول الموضحة.',
    en: 'Some of the data is not valid. Check the listed fields.',
  },
  INVALID_DATA: {
    ar: 'لا يمكن حفظ هذه البيانات لأن إحدى القيم غير مقبولة.',
    en: 'This data cannot be used because one of the values is not accepted.',
  },
  UNAUTHORIZED: {
    ar: 'يجب تسجيل الدخول أولًا.',
    en: 'You need to sign in first.',
  },
  FORBIDDEN: {
    ar: 'ليس لديك صلاحية لتنفيذ هذا الإجراء.',
    en: 'You do not have permission to do this.',
  },
  NOT_FOUND: {
    ar: 'العنصر المطلوب غير موجود.',
    en: 'The requested item was not found.',
  },
  METHOD_NOT_ALLOWED: {
    ar: 'هذه العملية غير متاحة على هذا الرابط.',
    en: 'This method is not allowed on this URL.',
  },
  CONFLICT: {
    ar: 'هذه البيانات تتعارض مع بيانات موجودة.',
    en: 'This data conflicts with existing data.',
  },
  ALREADY_EXISTS: {
    ar: 'هذه البيانات مسجلة من قبل.',
    en: 'This data already exists.',
  },
  RECORD_IN_USE: {
    ar: 'لا يمكن الحذف لأن هناك بيانات أخرى مرتبطة بهذا العنصر.',
    en: 'This item cannot be deleted because other data is linked to it.',
  },
  REFERENCE_NOT_FOUND: {
    ar: 'أحد العناصر المرتبطة بهذه البيانات غير موجود.',
    en: 'An item this data is linked to does not exist.',
  },
  PAYLOAD_TOO_LARGE: {
    ar: 'حجم البيانات المرسلة أكبر من المسموح.',
    en: 'The data you sent is too large.',
  },
  UNSUPPORTED_MEDIA_TYPE: {
    ar: 'نوع البيانات المرسلة غير مدعوم.',
    en: 'This type of data is not supported.',
  },
  TOO_MANY_REQUESTS: {
    ar: 'عدد المحاولات كبير. انتظر قليلًا ثم حاول مرة أخرى.',
    en: 'Too many requests. Wait a little, then try again.',
  },
  INTERNAL_ERROR: {
    ar: 'حدث خطأ غير متوقع. حاول مرة أخرى لاحقًا.',
    en: 'Something went wrong. Try again later.',
  },
  SERVICE_UNAVAILABLE: {
    ar: 'الخدمة غير متاحة الآن. حاول مرة أخرى بعد قليل.',
    en: 'The service is not available right now. Try again shortly.',
  },

  INVALID_CREDENTIALS: {
    ar: 'بيانات الدخول غير صحيحة.',
    en: 'The sign-in details are not correct.',
  },
  PASSWORD_CHANGE_REQUIRED: {
    ar: 'يجب تغيير كلمة المرور المؤقتة أولًا.',
    en: 'You need to change your temporary password first.',
  },
  WRONG_CURRENT_PASSWORD: {
    ar: 'كلمة المرور الحالية غير صحيحة.',
    en: 'The current password is not correct.',
  },
  SAME_PASSWORD: {
    ar: 'يجب أن تختلف كلمة المرور الجديدة عن الحالية.',
    en: 'The new password must be different from the current one.',
  },
  PHONE_TAKEN: {
    ar: 'رقم الهاتف مسجل لحساب آخر.',
    en: 'This phone number belongs to another account.',
  },
  EMAIL_TAKEN: {
    ar: 'البريد الإلكتروني مسجل من قبل. سجل الدخول أو استعد كلمة المرور.',
    en: 'This email is already registered. Sign in or reset your password.',
  },
  EMAIL_UNVERIFIED: {
    ar: 'يجب تأكيد البريد الإلكتروني أولًا.',
    en: 'You need to confirm your email address first.',
  },
  EMAIL_ALREADY_VERIFIED: {
    ar: 'تم تأكيد البريد الإلكتروني من قبل.',
    en: 'This email address is already confirmed.',
  },
  INVALID_LINK: {
    ar: 'الرابط غير صالح أو انتهت مدته. اطلب رابطًا جديدًا.',
    en: 'The link is not valid or has expired. Ask for a new one.',
  },
  ROLE_ABOVE_YOURS: {
    ar: 'لا يمكنك إدارة دور أو حساب صلاحياته أعلى من صلاحياتك.',
    en: 'You cannot manage a role or an account with more permissions than yours.',
  },
  ROLE_NAME_TAKEN: {
    ar: 'يوجد دور آخر بنفس الاسم.',
    en: 'Another role has this name.',
  },
  OWNER_ROLE_FIXED: {
    ar: 'لا يمكن تعديل دور صاحب العيادة أو حذفه.',
    en: 'The owner role cannot be changed or deleted.',
  },
  OWNER_NEEDS_MAIN_CLINIC: {
    ar: 'حساب صاحب العيادة يجب أن يكون على العيادة الرئيسية.',
    en: 'An owner account must belong to the main clinic.',
  },
  LAST_OWNER: {
    ar: 'يجب أن يبقى للعيادة صاحب حساب واحد نشط على الأقل.',
    en: 'The clinic must keep at least one active owner.',
  },
  CANNOT_CHANGE_SELF: {
    ar: 'لا يمكنك تنفيذ هذا الإجراء على حسابك.',
    en: 'You cannot do this to your own account.',
  },
  FILE_REQUIRED: {
    ar: 'اختر ملفًا لرفعه.',
    en: 'Choose a file to upload.',
  },
  FILE_TYPE_NOT_ALLOWED: {
    ar: 'نوع الملف غير مسموح به. استخدم صورة JPEG أو PNG أو WebP.',
    en: 'This type of file is not allowed. Use a JPEG, PNG or WebP image.',
  },
  IMAGE_UNREADABLE: {
    ar: 'تعذر فتح الصورة. قد تكون تالفة أو أبعادها أكبر من المسموح.',
    en: 'The image could not be opened. It may be damaged or its dimensions too large.',
  },
  FILES_OFF: {
    ar: 'رفع الملفات غير متاح قبل إضافة إعدادات التخزين على السيرفر.',
    en: 'Files cannot be uploaded until the storage is set up on the server.',
  },
  SPECIALIZATION_NAME_TAKEN: {
    ar: 'يوجد تخصص آخر بنفس الاسم.',
    en: 'Another specialization has this name.',
  },
  SPECIALIZATION_SLUG_TAKEN: {
    ar: 'يوجد تخصص آخر بنفس الرابط.',
    en: 'Another specialization has this link name.',
  },
  SPECIALIZATION_ALREADY_ADDED: {
    ar: 'هذا التخصص مضاف إلى العيادة من قبل.',
    en: 'The clinic already has this specialization.',
  },
  SPECIALIZATION_DISABLED: {
    ar: 'هذا التخصص موقوف ولا يمكن إضافته.',
    en: 'This specialization is disabled and cannot be added.',
  },
  SLUG_INVALID: {
    ar: 'استخدم حروفًا إنجليزية صغيرة وأرقامًا وشرطة بينها، مثل internal-medicine.',
    en: 'Use lowercase English letters and digits with hyphens between them, such as internal-medicine.',
  },
  COLOR_INVALID: {
    ar: 'اكتب اللون بالشكل ‎#1a2b3c‎.',
    en: 'Write the color like #1a2b3c.',
  },
  DOCTOR_ALREADY_ADDED: {
    ar: 'هذا الطبيب مضاف إلى التخصص من قبل.',
    en: 'The specialization already has this doctor.',
  },
  DOCTOR_TIME_OVERLAP: {
    ar: 'لدى هذا الطبيب موعد آخر يتداخل مع هذا الوقت، في هذا التخصص أو في تخصص أو فرع آخر.',
    en: 'This doctor has another time that overlaps this one, in this specialization or in another one or another branch.',
  },
  TIME_SHORTER_THAN_SLOT: {
    ar: 'المدة من البداية إلى النهاية أقصر من مدة الكشف الواحد.',
    en: 'The time from start to end is shorter than one visit.',
  },
  CLOSURE_DATES_REVERSED: {
    ar: 'يجب ألا يكون آخر يوم قبل أول يوم.',
    en: 'The last day cannot be before the first day.',
  },
  SERVICE_NAME_TAKEN: {
    ar: 'توجد خدمة أخرى بنفس الاسم في هذا التخصص.',
    en: 'Another service in this specialization has this name.',
  },
  PRICE_TYPE_MISMATCH: {
    ar: 'اكتب السعر، أو اتركه فارغًا إذا كان يتحدد بعد الكشف.',
    en: 'Enter a price, or leave it empty when it is set after the exam.',
  },
  NEEDS_VIEW_ALL_BRANCHES: {
    ar: 'إضافة الفروع وإيقافها تحتاج أيضًا صلاحية رؤية كل الفروع.',
    en: 'Adding and disabling branches also needs the permission to see all branches.',
  },
  CLINIC_SLUG_TAKEN: {
    ar: 'هذا الرابط غير متاح. اختر رابطًا آخر.',
    en: 'This link name is not available. Choose another one.',
  },
  BRANCH_NAME_TAKEN: {
    ar: 'يوجد فرع آخر بنفس الاسم.',
    en: 'Another branch has this name.',
  },
  ARABIC_TEXT_REQUIRED: {
    ar: 'اكتب النص العربي أولًا، ثم أضف الإنجليزي.',
    en: 'Enter the Arabic text before the English one.',
  },
  CLINIC_DISABLED: {
    ar: 'هذا الفرع أو العيادة موقوف. شغّله أولًا.',
    en: 'This clinic or branch is disabled. Enable it first.',
  },
  CLINIC_UNCONFIRMED: {
    ar: 'لم يؤكد صاحب العيادة بريده الإلكتروني بعد.',
    en: 'The owner of this clinic has not confirmed the email address yet.',
  },
  TOO_MANY_IMAGES: {
    ar: 'أكبر عدد من الصور هو {max}. احذف صورة أولًا.',
    en: 'The highest number of images is {max}. Delete one first.',
  },
  IMAGES_CHANGED: {
    ar: 'تغيرت الصور. حدّث الصفحة ثم رتبها مرة أخرى.',
    en: 'The images have changed. Refresh the page, then order them again.',
  },
  PATIENT_FILE_TYPE_NOT_ALLOWED: {
    ar: 'نوع الملف غير مسموح به. استخدم صورة JPEG أو PNG أو WebP أو ملف PDF.',
    en: 'This type of file is not allowed. Use a JPEG, PNG or WebP image, or a PDF file.',
  },
  FILE_DAMAGED: {
    ar: 'تعذر فتح الملف لأنه تغير بعد رفعه، أو لأن مفتاح التشفير على السيرفر تغير.',
    en: 'The file could not be opened: it was changed after it was uploaded, or the encryption key on the server has changed.',
  },
  STORAGE_FULL: {
    ar: 'وصلت العيادة إلى الحد الأقصى لمساحة ملفات المرضى.',
    en: 'The clinic has used all of its space for patient files.',
  },
  POSSIBLE_DUPLICATE: {
    ar: 'يوجد مريض بنفس الاسم ورقم الهاتف، ورقم ملفه {number}. إذا كان شخصًا آخر فأكد ذلك.',
    en: 'A patient with the same name and phone has file number {number}. If this is someone else, confirm it.',
  },
  PATIENT_IN_ANOTHER_BRANCH: {
    ar: 'هذا المريض مسجل في فرع آخر. انقل ملفه بدلًا من إنشاء ملف جديد، أو أكد أنه شخص آخر.',
    en: 'This patient is registered in another branch. Transfer the file instead of adding a new one, or confirm that this is someone else.',
  },
  PATIENT_ALREADY_REGISTERED: {
    ar: 'هذا المريض مسجل في العيادة. اطلب من مدير الفرع إضافتك طبيبًا متابعًا له.',
    en: 'This patient is already registered in the clinic. Ask the branch manager to add you as their doctor.',
  },
  PATIENT_READ_ONLY: {
    ar: 'يمكنك قراءة هذا الملف فقط لأنك لم تعد تتابع المريض.',
    en: 'You can only read this file because you no longer follow the patient.',
  },
  PATIENT_ARCHIVED: {
    ar: 'ملف هذا المريض مؤرشف. أعده أولًا.',
    en: 'This patient is archived. Restore the file first.',
  },
  PATIENT_MERGED: {
    ar: 'تم دمج هذا الملف في ملف آخر، ولا يمكن التراجع عن ذلك.',
    en: 'This file was merged into another one, and that cannot be undone.',
  },
  CANNOT_MERGE_SELF: {
    ar: 'اختر ملفًا آخر لدمجه.',
    en: 'Choose another file to merge.',
  },
  PATIENT_ALREADY_HERE: {
    ar: 'المريض مسجل في هذا المكان بالفعل.',
    en: 'The patient is already in this place.',
  },
  PATIENT_PHONE_REQUIRED: {
    ar: 'اكتب رقم هاتف المريض أو رقم هاتف ولي الأمر.',
    en: 'Enter the phone of the patient or of the guardian.',
  },
  GUARDIAN_REQUIRED: {
    ar: 'اكتب اسم ولي الأمر وصلة القرابة ورقم هاتفه لأن المريض أقل من 18 سنة.',
    en: 'Enter the name, relation and phone of the guardian because the patient is under 18.',
  },
  DATE_IN_FUTURE: {
    ar: 'لا يمكن أن يكون التاريخ في المستقبل.',
    en: 'The date cannot be in the future.',
  },
  NOT_A_DOCTOR: {
    ar: 'هذا الحساب ليس طبيبًا نشطًا في تخصصات العيادة.',
    en: 'This account is not an active doctor in the specializations of the clinic.',
  },
  DOCTOR_ALREADY_FOLLOWS: {
    ar: 'هذا الطبيب يتابع المريض بالفعل.',
    en: 'This doctor already follows the patient.',
  },
  SECTION_HAS_ITEMS: {
    ar: 'يوجد بيانات في هذا القسم. أنهِها أو حدد أنها سُجلت بالخطأ أولًا.',
    en: 'This section has items. End them, or mark them as mistakes, first.',
  },
  ITEM_ALREADY_CLOSED: {
    ar: 'هذا البند منتهٍ أو مسجل بالخطأ من قبل.',
    en: 'This item has already ended or been marked as a mistake.',
  },
  CONSENT_TEXT_MISSING: {
    ar: 'لم يُضف نص الموافقة بعد. يضيفه مدير النظام أولًا.',
    en: 'The consent text has not been added yet. The system administrator adds it first.',
  },
  CONSENT_NEEDS_GUARDIAN: {
    ar: 'يجب أن يوقع ولي الأمر لأن المريض أقل من 15 سنة.',
    en: 'The guardian must sign because the patient is under 15.',
  },
  SERVICE_NOT_AVAILABLE: {
    ar: 'هذه الخدمة غير متاحة في هذا التخصص.',
    en: 'This service is not available in this specialization.',
  },
  SLOT_TAKEN: {
    ar: 'هذا الموعد لم يعد متاحًا. اختر موعدًا آخر.',
    en: 'This time is no longer available. Choose another one.',
  },
  PATIENT_BUSY: {
    ar: 'لدى المريض موعد آخر في نفس الوقت.',
    en: 'The patient has another appointment at the same time.',
  },
  OUTSIDE_DOCTOR_HOURS: {
    ar: 'هذا الوقت خارج مواعيد الطبيب. أكد أنك تريد الحجز فيه.',
    en: 'This time is outside the hours of the doctor. Confirm that you want to book it.',
  },
  DOCTOR_OFF: {
    ar: 'الطبيب أو المكان في إجازة في هذا اليوم.',
    en: 'The doctor or the place is off on this day.',
  },
  APPOINTMENT_IN_PAST: {
    ar: 'اختر وقتًا لم يمر بعد.',
    en: 'Choose a time that has not passed.',
  },
  APPOINTMENT_CLOSED: {
    ar: 'لا يمكن تنفيذ ذلك لأن حالة الموعد تغيرت. حدّث الصفحة.',
    en: 'This cannot be done because the status of the appointment has changed. Refresh the page.',
  },
  APPOINTMENT_NOT_TODAY: {
    ar: 'يمكن ذلك في يوم الموعد فقط.',
    en: 'This can be done on the day of the appointment only.',
  },
  APPOINTMENT_NOT_STARTED: {
    ar: 'لم يحن وقت الموعد بعد.',
    en: 'The time of the appointment has not come yet.',
  },
  ONLINE_BOOKING_OFF: {
    ar: 'الحجز من الموقع متوقف في هذه العيادة. احجز بالهاتف.',
    en: 'This clinic does not take bookings on the website. Book by phone.',
  },
  TOO_MANY_APPOINTMENTS: {
    ar: 'وصلت إلى أكبر عدد من المواعيد القادمة في هذه العيادة، وهو {max}.',
    en: 'You have the highest number of coming appointments in this clinic, which is {max}.',
  },
  ALREADY_BOOKED_WITH_DOCTOR: {
    ar: 'يوجد موعد قادم لهذا المريض مع نفس الطبيب.',
    en: 'This patient already has a coming appointment with this doctor.',
  },
  TOO_LATE_TO_CHANGE: {
    ar: 'انتهى وقت التغيير والإلغاء من الموقع. اتصل بالعيادة.',
    en: 'It is too late to change or cancel on the website. Call the clinic.',
  },
  FOLLOW_UP_FIXED: {
    ar: 'الطبيب هو من حدد وقت هذه المتابعة. لتغييره اتصل بالعيادة.',
    en: 'The doctor chose the time of this follow-up. Call the clinic to change it.',
  },
  NOT_A_FOLLOW_UP: {
    ar: 'اختر نوع متابعة لتربطها بزيارة سابقة.',
    en: 'Choose a follow-up to link it to an earlier visit.',
  },
  PATIENT_ALREADY_WAITING: {
    ar: 'المريض موجود بالفعل في قائمة انتظار هذا الطبيب.',
    en: 'The patient is already in the queue of this doctor.',
  },
  PATIENT_NOT_ARRIVED: {
    ar: 'سجّل وصول المريض أولًا.',
    en: 'Record that the patient has arrived first.',
  },
  NOT_A_NEW_FILE: {
    ar: 'هذا ليس ملفًا جديدًا من الموقع. ادمج الملفين من صفحة المريض.',
    en: 'This is not a new file from the website. Merge the two files from the page of the patient.',
  },
  NOT_YOUR_VISIT: {
    ar: 'طبيب الزيارة فقط هو من يكتب فيها.',
    en: 'Only the doctor of the visit writes in it.',
  },
  VISIT_CLOSED: {
    ar: 'لا يمكن تنفيذ ذلك لأن حالة الزيارة تغيرت. حدّث الصفحة.',
    en: 'This cannot be done because the status of the visit has changed. Refresh the page.',
  },
  VISIT_INCOMPLETE: {
    ar: 'اكتب الشكوى والتشخيص قبل إنهاء الكشف.',
    en: 'Write the complaint and the diagnosis before you finish the exam.',
  },
  BLOOD_PRESSURE_PAIR: {
    ar: 'اكتب رقمي ضغط الدم معًا.',
    en: 'Write both numbers of the blood pressure.',
  },
  PRICE_IS_FIXED: {
    ar: 'سعر هذه الخدمة ثابت. الخصم يكون في الفاتورة.',
    en: 'The price of this service is fixed. A discount goes in the invoice.',
  },
  PRICE_REQUIRED: {
    ar: 'اكتب سعر الخدمة، لأن الطبيب لم يكتبه.',
    en: 'Write the price of the service, because the doctor did not.',
  },
  PRICE_TOO_LOW: {
    ar: 'السعر أقل من بداية سعر الخدمة. لتقليله أضف خصمًا.',
    en: 'The price is below where the price of the service starts. To lower it, add a discount.',
  },
  ALREADY_INVOICED: {
    ar: 'هذه الخدمة محسوبة بالفعل في فاتورة لهذه الزيارة.',
    en: 'This service is already on an invoice of this visit.',
  },
  INVOICE_TOO_LARGE: {
    ar: 'إجمالي الفاتورة أكبر من المسموح.',
    en: 'The total of the invoice is too large.',
  },
  INVOICE_CHANGED: {
    ar: 'تغيرت الفاتورة أو أُلغيت. حدّث الصفحة.',
    en: 'The invoice has changed or was voided. Refresh the page.',
  },
  INVOICE_HAS_MONEY: {
    ar: 'على الفاتورة مبلغ مدفوع. ردّه أو ألغِ الدفعة أولًا.',
    en: 'There is money on the invoice. Refund it or cancel the payment first.',
  },
  AMOUNT_OVER_DUE: {
    ar: 'المبلغ أكبر من الباقي. الباقي: {due} جنيه.',
    en: 'The amount is more than what is owed. Owed: EGP {due}.',
  },
  AMOUNT_OVER_PAID: {
    ar: 'المبلغ أكبر من المدفوع. المدفوع: {paid} جنيه.',
    en: 'The amount is more than what was paid. Paid: EGP {paid}.',
  },
  PAYMENT_METHOD_OFF: {
    ar: 'العيادة لا تقبل طريقة الدفع هذه.',
    en: 'The clinic does not take this payment method.',
  },
  REQUEST_REUSED: {
    ar: 'رقم الطلب استُخدم من قبل لعملية أخرى. حدّث الصفحة وأعد المحاولة.',
    en: 'This request id was already used for something else. Refresh the page and try again.',
  },
  ENTRY_CANCELLED: {
    ar: 'أُلغيت هذه الحركة من قبل.',
    en: 'This was already cancelled.',
  },
  ENTRY_TOO_OLD: {
    ar: 'الإلغاء في نفس اليوم فقط. بعد ذلك سجّل استرجاعًا أو دفعة.',
    en: 'Only what was recorded today can be cancelled. After that, record a refund or a payment.',
  },
  ENTRY_NEEDED: {
    ar: 'ألغِ ما سُجل بعد هذه الحركة أولًا.',
    en: 'Cancel what was recorded after this first.',
  },
  'invoice.notTaxReceipt': {
    ar: 'هذه ليست إيصالًا ضريبيًا إلكترونيًا.',
    en: 'This is not an electronic tax receipt.',
  },
  'payment.amount': {
    ar: '{amount} جنيه',
    en: 'EGP {amount}',
  },
  'payment.someAmount': {
    ar: 'مبلغًا',
    en: 'a payment',
  },
  'notification.paymentReceived.title': {
    ar: 'تم تسجيل دفعتك',
    en: 'Your payment is recorded',
  },
  'notification.paymentReceived.body': {
    ar: 'استلمت {clinic} منك {amount}.',
    en: '{clinic} received {amount} from you.',
  },
  'notification.paymentRefunded.title': {
    ar: 'تم رد مبلغ إليك',
    en: 'You got a refund',
  },
  'notification.paymentRefunded.body': {
    ar: 'ردّت {clinic} إليك {amount}.',
    en: '{clinic} gave you back {amount}.',
  },
  'notification.paymentCancelled.title': {
    ar: 'تم إلغاء تسجيل مبلغ',
    en: 'A payment record was cancelled',
  },
  'notification.paymentCancelled.body': {
    ar: 'ألغت {clinic} ما سجلته على حسابك: {amount}.',
    en: '{clinic} cancelled what it recorded on your account: {amount}.',
  },
  NOT_YOUR_PLAN: {
    ar: 'طبيب الخطة فقط يكتب فيها.',
    en: 'Only the doctor of the plan writes in it.',
  },
  PLAN_CHANGED: {
    ar: 'تغيرت الخطة. حدّث الصفحة وراجعها.',
    en: 'The plan has changed. Refresh the page and review it.',
  },
  PLAN_CLOSED: {
    ar: 'هذه الخطة أو الخطوة مغلقة.',
    en: 'This plan or step is closed.',
  },
  PLAN_EMPTY: {
    ar: 'أضف دواءً أو خطوة أو تعليمات أولًا.',
    en: 'Add a medicine, a step or instructions first.',
  },
  PLAN_PRESENTED: {
    ar: 'الخطة معروضة على المريض. أوقف الدواء بدلًا من حذفه.',
    en: 'The patient already sees the plan. Stop the medicine instead of deleting it.',
  },
  PLAN_NOT_PRESENTED: {
    ar: 'اعرض الخطة على المريض أولًا.',
    en: 'Present the plan to the patient first.',
  },
  PLAN_ACCEPTED: {
    ar: 'وافق المريض على جزء من الخطة. أوقفها بدلًا من رفضها.',
    en: 'The patient accepted a part of the plan. Stop it instead of rejecting it.',
  },
  PLAN_HAS_STEPS: {
    ar: 'في الخطة خطوات لم تتم. ألغِ الباقي منها أولًا.',
    en: 'The plan has steps that are not done. Cancel what is left of them first.',
  },
  PLAN_TOO_LONG: {
    ar: 'الخطة أطول من المسموح.',
    en: 'The plan is too long.',
  },
  AS_NEEDED_HAS_TIMES: {
    ar: 'الدواء عند اللزوم ليس له مواعيد.',
    en: 'A medicine taken when needed has no times.',
  },
  STEP_ACCEPTED: {
    ar: 'وافق المريض على هذه الخطوة. ألغِ الباقي منها وأضف خطوة جديدة.',
    en: 'The patient accepted this step. Cancel what is left of it and add a new one.',
  },
  STEP_NOT_ACCEPTED: {
    ar: 'لم يوافق المريض على هذه الخطوة بعد.',
    en: 'The patient has not accepted this step yet.',
  },
  STEP_DONE: {
    ar: 'هذا أكثر من العدد الذي وافق عليه المريض.',
    en: 'This is more than the patient accepted.',
  },
  STEP_INVOICED: {
    ar: 'هذه الخطوة في فاتورة. ألغِ الفاتورة أو ردّ المبلغ أولًا.',
    en: 'This step is on an invoice. Void the invoice or refund it first.',
  },
  STEP_ALREADY_INVOICED: {
    ar: 'هذه الخطوة محسوبة بالفعل في فاتورة.',
    en: 'This step is already on an invoice.',
  },
  STEP_REQUIRED: {
    ar: 'هذه الخدمة من خطة علاج. اختر خطوتها.',
    en: 'This service is from a treatment plan. Choose its step.',
  },
  NOT_DENTAL: {
    ar: 'هذا لتخصصات الأسنان فقط.',
    en: 'This is for dental specializations only.',
  },
  TOOTH_REQUIRED: {
    ar: 'اختر السنة التي تتم عليها هذه الخدمة.',
    en: 'Choose the tooth for this service.',
  },
  TOOTH_INVALID: {
    ar: 'الأسنان أو الأسطح لا تناسب هذا النوع.',
    en: 'The teeth or the surfaces do not fit this kind.',
  },
  TOOTH_ABSENT: {
    ar: 'السنة {tooth} غير موجودة.',
    en: 'Tooth {tooth} is not there.',
  },
  TOOTH_PRESENT: {
    ar: 'السنة {tooth} موجودة. سجّل خلعها أو أنها ناقصة أولًا.',
    en: 'Tooth {tooth} is there. First record that it was extracted or is missing.',
  },
  TOOTH_UNERUPTED: {
    ar: 'السنة {tooth} لم تظهر بعد.',
    en: 'Tooth {tooth} has not come out yet.',
  },
  TOOTH_IS_IMPLANT: {
    ar: 'السنة {tooth} زرعة، وهذا لا ينطبق عليها.',
    en: 'Tooth {tooth} is an implant, so this cannot be true of it.',
  },
  TOOTH_IN_BRIDGE: {
    ar: 'السنة {tooth} جزء من كوبري. أغلق سجل الكوبري أولًا.',
    en: 'Tooth {tooth} is part of a bridge. Close the record of the bridge first.',
  },
  TOOTH_HAS_RECORDS: {
    ar: 'السنة {tooth} عليها سجلات أخرى. أغلقها أولًا.',
    en: 'Tooth {tooth} has other records. Close them first.',
  },
  TOOTH_BUSY: {
    ar: 'طبيب آخر يسجل الآن على السنة {tooth} في زيارة مفتوحة.',
    en: 'Another doctor is recording tooth {tooth} in an open visit.',
  },
  CHART_CHANGED: {
    ar: 'تغيرت خريطة الأسنان. حدّث الصفحة وأعد المحاولة.',
    en: 'The dental chart has changed. Refresh the page and try again.',
  },
  'notification.planUpdated.title': {
    ar: 'خطة علاجك',
    en: 'Your treatment plan',
  },
  'notification.planUpdated.body': {
    ar: 'حدّثت {clinic} خطة علاجك. افتح حسابك لقراءتها.',
    en: '{clinic} updated your treatment plan. Open your account to read it.',
  },
  'notification.medicationReminder.title': {
    ar: 'موعد الدواء',
    en: 'Time for your medicine',
  },
  'notification.medicationReminder.body': {
    ar: 'حان موعد دوائك من {clinic}.',
    en: 'It is time for your medicine from {clinic}.',
  },
  NOTIFICATION_CHANNEL_NOT_SUPPORTED: {
    ar: 'هذا الإشعار لا يُرسل عبر هذه القناة.',
    en: 'This notification is not sent through this channel.',
  },
  NOTIFICATION_CHANNEL_NOT_CONFIGURED: {
    ar: 'لا يمكن تشغيل هذه القناة قبل إضافة إعدادات مزود الخدمة على السيرفر.',
    en: 'This channel cannot be switched on until its provider is set up on the server.',
  },
  NOTIFICATION_REQUIRED: {
    ar: 'هذا الإشعار أساسي ولا يمكن إيقافه.',
    en: 'This notification is essential and cannot be switched off.',
  },
  NOTIFICATION_NOT_SENT: {
    ar: 'لم تُرسل الرسالة. تأكد من إعداد القناة، ومن وجود جهاز مسجل لإشعارات الهاتف والمتصفح.',
    en: 'The message was not sent. Check that the channel is set up and, for push, that you have a registered device.',
  },

  // Names of the roles a new clinic starts with.
  'role.owner': { ar: 'صاحب العيادة', en: 'Owner' },
  'role.manager': { ar: 'مدير الفرع', en: 'Branch manager' },
  'role.doctor': { ar: 'طبيب', en: 'Doctor' },

  'notification.emailVerification.title': {
    ar: 'تأكيد البريد الإلكتروني',
    en: 'Confirm your email address',
  },
  'notification.emailVerification.body': {
    ar: 'لتأكيد بريدك الإلكتروني افتح الرابط التالي. الرابط صالح لمدة 24 ساعة. إذا لم تنشئ حسابًا فتجاهل هذه الرسالة.',
    en: 'Open the link below to confirm your email address. It works for 24 hours. If you did not create an account, ignore this email.',
  },
  'notification.passwordReset.title': {
    ar: 'استعادة كلمة المرور',
    en: 'Reset your password',
  },
  'notification.passwordReset.body': {
    ar: 'لاختيار كلمة مرور جديدة افتح الرابط التالي. الرابط صالح لمدة ساعة واحدة. إذا لم تطلب ذلك فتجاهل هذه الرسالة.',
    en: 'Open the link below to choose a new password. It works for one hour. If you did not ask for this, ignore this email.',
  },
  'notification.clinicRegistered.title': {
    ar: 'عيادة جديدة تنتظر موافقتك',
    en: 'A new clinic waits for your approval',
  },
  'notification.clinicRegistered.body': {
    ar: 'سجلت {clinic} نفسها وأكد صاحبها بريده الإلكتروني. راجع بياناتها ثم وافق عليها لتظهر على الموقع.',
    en: '{clinic} registered and its owner confirmed the email address. Review it, then approve it to show it on the website.',
  },
  'notification.clinicApproved.title': {
    ar: 'تمت الموافقة على عيادتك',
    en: 'Your clinic is approved',
  },
  'notification.clinicApproved.body': {
    ar: 'تمت الموافقة على {clinic}، ويمكن للمرضى رؤية صفحتها على الموقع.',
    en: '{clinic} is approved, and patients can see its page on the website.',
  },
  'notification.appointmentBooked.title': {
    ar: 'تم حجز موعدك',
    en: 'Your appointment is booked',
  },
  'notification.appointmentBooked.body': {
    ar: 'موعدك في {clinic}: {when}.',
    en: 'Your appointment at {clinic}: {when}.',
  },
  'notification.appointmentReminder.title': {
    ar: 'تذكير بموعدك',
    en: 'Appointment reminder',
  },
  'notification.appointmentReminder.body': {
    ar: 'اقترب موعدك في {clinic}: {when}.',
    en: 'Your appointment at {clinic} is soon: {when}.',
  },
  'notification.appointmentChanged.title': {
    ar: 'تم تغيير موعدك',
    en: 'Your appointment has changed',
  },
  'notification.appointmentChanged.body': {
    ar: 'موعدك الجديد في {clinic}: {when}.',
    en: 'Your new appointment at {clinic}: {when}.',
  },
  'notification.appointmentCancelled.title': {
    ar: 'تم إلغاء موعدك',
    en: 'Your appointment is cancelled',
  },
  'notification.appointmentCancelled.body': {
    ar: 'ألغت {clinic} موعدك: {when}. اتصل بها لحجز موعد آخر.',
    en: '{clinic} cancelled your appointment: {when}. Call to book another one.',
  },
  'notification.onlineBooked.title': {
    ar: 'حجز جديد من الموقع',
    en: 'New booking on the website',
  },
  'notification.onlineBooked.body': {
    ar: '{clinic}: {when}.',
    en: '{clinic}: {when}.',
  },
  'notification.onlineChanged.title': {
    ar: 'تغيير موعد من الموقع',
    en: 'Appointment changed on the website',
  },
  'notification.onlineChanged.body': {
    ar: '{clinic}، الموعد الجديد: {when}.',
    en: '{clinic}, new time: {when}.',
  },
  'notification.onlineCancelled.title': {
    ar: 'إلغاء موعد من الموقع',
    en: 'Appointment cancelled on the website',
  },
  'notification.onlineCancelled.body': {
    ar: '{clinic}: {when}.',
    en: '{clinic}: {when}.',
  },
  'notification.test.title': {
    ar: 'رسالة تجريبية من نبضورا',
    en: 'Test message from Nabdora',
  },
  'notification.test.body': {
    ar: 'هذه رسالة تجريبية من نبضورا. وصولها يعني أن الإرسال يعمل.',
    en: 'This is a test message from Nabdora. If you got it, sending works.',
  },

  // Used for any rule that has no message below.
  'validation.invalid': {
    ar: 'القيمة غير صحيحة.',
    en: 'The value is not valid.',
  },
  'validation.whitelistValidation': {
    ar: 'هذا الحقل غير مسموح به.',
    en: 'This field is not allowed.',
  },
  'validation.isDefined': {
    ar: 'هذا الحقل مطلوب.',
    en: 'This field is required.',
  },
  'validation.isNotEmpty': {
    ar: 'هذا الحقل مطلوب.',
    en: 'This field is required.',
  },
  'validation.isString': {
    ar: 'يجب أن تكون القيمة نصًا.',
    en: 'The value must be text.',
  },
  'validation.isBoolean': {
    ar: 'يجب أن تكون القيمة true أو false.',
    en: 'The value must be true or false.',
  },
  'validation.isNumber': {
    ar: 'يجب أن تكون القيمة رقمًا.',
    en: 'The value must be a number.',
  },
  'validation.isInt': {
    ar: 'يجب أن تكون القيمة رقمًا صحيحًا بدون كسور.',
    en: 'The value must be a whole number.',
  },
  'validation.isPositive': {
    ar: 'يجب أن تكون القيمة أكبر من صفر.',
    en: 'The value must be greater than zero.',
  },
  'validation.min': {
    ar: 'أقل قيمة مسموحة هي {0}.',
    en: 'The lowest allowed value is {0}.',
  },
  'validation.max': {
    ar: 'أكبر قيمة مسموحة هي {0}.',
    en: 'The highest allowed value is {0}.',
  },
  'validation.minLength': {
    ar: 'الحد الأدنى لعدد الأحرف هو {0}.',
    en: 'The minimum number of characters is {0}.',
  },
  'validation.maxLength': {
    ar: 'الحد الأقصى لعدد الأحرف هو {0}.',
    en: 'The maximum number of characters is {0}.',
  },
  'validation.isLength': {
    ar: 'عدد الأحرف خارج الحد المسموح.',
    en: 'The number of characters is outside the allowed range.',
  },
  'validation.isIn': {
    ar: 'القيم المسموحة هي: {0}.',
    en: 'The allowed values are: {0}.',
  },
  'validation.isEnum': {
    ar: 'القيم المسموحة هي: {1}.',
    en: 'The allowed values are: {1}.',
  },
  'validation.isUuid': {
    ar: 'المعرّف غير صحيح.',
    en: 'The id is not valid.',
  },
  'validation.isEmail': {
    ar: 'البريد الإلكتروني غير صحيح.',
    en: 'The email address is not valid.',
  },
  'validation.isPhoneNumber': {
    ar: 'رقم الهاتف غير صحيح.',
    en: 'The phone number is not valid.',
  },
  'validation.isMobilePhone': {
    ar: 'رقم الهاتف غير صحيح.',
    en: 'The phone number is not valid.',
  },
  'validation.isUrl': {
    ar: 'الرابط غير صحيح.',
    en: 'The URL is not valid.',
  },
  'validation.isDate': {
    ar: 'التاريخ غير صحيح.',
    en: 'The date is not valid.',
  },
  'validation.isDateString': {
    ar: 'التاريخ غير صحيح.',
    en: 'The date is not valid.',
  },
  'validation.isIso8601': {
    ar: 'التاريخ غير صحيح.',
    en: 'The date is not valid.',
  },
  'validation.isMilitaryTime': {
    ar: 'اكتب الوقت بنظام 24 ساعة، مثل 17:30.',
    en: 'Write the time in 24-hour form, such as 17:30.',
  },
  'validation.isArray': {
    ar: 'يجب أن تكون القيمة قائمة.',
    en: 'The value must be a list.',
  },
  'validation.arrayNotEmpty': {
    ar: 'يجب إضافة عنصر واحد على الأقل.',
    en: 'Add at least one item.',
  },
  'validation.arrayMinSize': {
    ar: 'الحد الأدنى لعدد العناصر هو {0}.',
    en: 'The minimum number of items is {0}.',
  },
  'validation.arrayMaxSize': {
    ar: 'الحد الأقصى لعدد العناصر هو {0}.',
    en: 'The maximum number of items is {0}.',
  },
  'validation.arrayUnique': {
    ar: 'لا يمكن تكرار نفس العنصر.',
    en: 'The same item cannot be repeated.',
  },
  'validation.isObject': {
    ar: 'شكل البيانات غير صحيح.',
    en: 'The data has the wrong structure.',
  },
  'validation.nestedValidation': {
    ar: 'شكل البيانات غير صحيح.',
    en: 'The data has the wrong structure.',
  },
} satisfies Record<string, Record<Lang, string>>;

export type MessageKey = keyof typeof messages;
export type ErrorCode = Exclude<
  MessageKey,
  `${'validation' | 'role' | 'notification'}.${string}`
>;

export const isMessageKey = (key: string): key is MessageKey =>
  Object.hasOwn(messages, key);
