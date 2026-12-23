// SPDX-License-Identifier: AGPL-3.0-only
// Generated from catalogs/ by `pnpm i18n`. Do not edit.

/** The values that each message needs. */
export interface Messages {
  "app.close": undefined;
  "app.language_later": undefined;
  "app.name": undefined;
  "auth.burst_body": undefined;
  "auth.burst_subject": undefined;
  "auth.change_body": undefined;
  "auth.change_subject": undefined;
  "auth.link_action": undefined;
  "auth.link_code": { "code": string };
  "auth.link_how": undefined;
  "auth.link_ignore": undefined;
  "auth.link_subject": undefined;
  "auth.locked_body": undefined;
  "auth.locked_subject": undefined;
  "auth.other_device_body": undefined;
  "auth.other_device_subject": undefined;
  "auth.reuse_body": undefined;
  "auth.reuse_subject": undefined;
  "auth.step_up_code": { "code": string };
  "auth.step_up_how": undefined;
  "auth.step_up_ignore": undefined;
  "auth.step_up_subject": undefined;
  "errors.already_exists": undefined;
  "errors.client_too_old": undefined;
  "errors.conflict_natural_key": undefined;
  "errors.dependency_rejected": undefined;
  "errors.device_restricted": undefined;
  "errors.forbidden": undefined;
  "errors.internal": undefined;
  "errors.invalid_args": undefined;
  "errors.invalid_request": undefined;
  "errors.not_client_callable": undefined;
  "errors.not_found": undefined;
  "errors.rate_limited": undefined;
  "errors.server_owned": undefined;
  "errors.session_revoked": undefined;
  "errors.step_up_required": undefined;
  "errors.tenant_mismatch": undefined;
  "errors.too_large": undefined;
  "errors.unauthenticated": undefined;
  "errors.unavailable": undefined;
  "errors.unknown": undefined;
  "errors.unknown_command": undefined;
  "format.after_tomorrow": undefined;
  "format.am": undefined;
  "format.before_yesterday": undefined;
  "format.day_and_time": { "day": string; "time": string };
  "format.hours": { "count": number };
  "format.hours_and_minutes": { "hours": string; "minutes": string };
  "format.hours_and_part": { "hours": string; "part": "half" | "other" | "quarter" | "third" };
  "format.minutes": { "count": number };
  "format.part_of_hour": { "part": "half" | "other" | "quarter" | "third" | "three_quarters" };
  "format.pm": undefined;
  "format.pounds": { "amount": string };
  "format.today": undefined;
  "format.tomorrow": undefined;
  "format.yesterday": undefined;
}

export const catalogs: Record<'ar' | 'en', Record<keyof Messages, string>> = {
  ar: {
    "app.close": "اقفل",
    "app.language_later": "هيتطبّق بعد ما التسجيل يخلص",
    "app.name": "دوّن",
    "auth.burst_body": "طُلب رابط دخول لهذا الحساب 5 مرات خلال ساعة. إذا لم تكن الطلبات معروفة، يمكن تجاهل رسائلها: لا يمكن الدخول بدون الرابط أو الكود.",
    "auth.burst_subject": "طلبات دخول كثيرة لهذا الحساب",
    "auth.change_body": "تم تغيير إعداد أمان في هذا الحساب الآن، بعد تأكيد على أحد أجهزته. إذا لم يكن ذلك معروفًا، يمكن تسجيل الخروج من كل الأجهزة من الإعدادات ومراجعة الأجهزة.",
    "auth.change_subject": "تم تغيير إعداد أمان",
    "auth.link_action": "تسجيل الدخول",
    "auth.link_code": "كود الدخول: {code}",
    "auth.link_how": "يمكن كتابة الكود في التطبيق، أو الضغط على الزر. الكود والرابط صالحان مرة واحدة لمدة 15 دقيقة.",
    "auth.link_ignore": "إذا لم يكن الطلب معروفًا، يمكن تجاهل هذه الرسالة.",
    "auth.link_subject": "تسجيل الدخول إلى دوّن",
    "auth.locked_body": "حد بيحاول يدخل الحساب بكود — الكود اتقفل 24 ساعة. رابط آخر رسالة دخول ما زال يعمل.",
    "auth.locked_subject": "الدخول بالكود مقفل 24 ساعة",
    "auth.other_device_body": "استُخدم رابط الدخول على جهاز غير الذي طلبه. إذا لم يكن ذلك معروفًا، يمكن إلغاء هذا الجهاز من الإعدادات.",
    "auth.other_device_subject": "تسجيل دخول من جهاز آخر",
    "auth.reuse_body": "استُخدم رمز دخول قديم لأحد الأجهزة، فأُلغي تسجيل الدخول عليه احتياطًا. البيانات على الجهاز محفوظة، ويلزم تسجيل الدخول عليه مرة أخرى. إذا لم يكن ذلك متوقعًا، يمكن مراجعة الأجهزة من الإعدادات.",
    "auth.reuse_subject": "أُلغي تسجيل الدخول على أحد الأجهزة",
    "auth.step_up_code": "كود التأكيد: {code}",
    "auth.step_up_how": "يُكتب الكود في التطبيق الذي طلبه. صالح مرة واحدة لمدة 15 دقيقة.",
    "auth.step_up_ignore": "إذا لم يكن الطلب معروفًا، فقد يكون أحد الأجهزة المسجلة مستخدمًا من شخص آخر: يمكن مراجعة الأجهزة من الإعدادات.",
    "auth.step_up_subject": "تأكيد تغيير في دوّن",
    "errors.already_exists": "هذا العنصر موجود بالفعل.",
    "errors.client_too_old": "هذا الإصدار قديم. يلزم تحديث التطبيق للمتابعة، والتعديلات محفوظة على الجهاز.",
    "errors.conflict_natural_key": "يوجد عنصر مطابق بالفعل. يلزم تغيير البيانات ثم المحاولة مرة أخرى.",
    "errors.dependency_rejected": "لم يُحفظ هذا التعديل لأنه يعتمد على تعديل آخر لم يُقبل.",
    "errors.device_restricted": "هذا الإجراء مقفل مؤقتًا على هذا الجهاز الجديد. يمكن تأكيده من جهاز آخر أو بمفتاح المرور.",
    "errors.forbidden": "هذا الإجراء غير مسموح لهذا الحساب.",
    "errors.internal": "حدث خطأ من جهتنا. يمكن المحاولة مرة أخرى بعد قليل.",
    "errors.invalid_args": "تعذّر حفظ التعديل: بعض البيانات غير صحيحة. يلزم مراجعتها.",
    "errors.invalid_request": "تعذّر تنفيذ الطلب: بعض البيانات غير صحيحة. يلزم مراجعتها.",
    "errors.not_client_callable": "هذا الإجراء غير متاح من التطبيق.",
    "errors.not_found": "هذا العنصر لم يعد موجودًا.",
    "errors.rate_limited": "محاولات كثيرة في وقت قصير. يمكن المحاولة مرة أخرى بعد قليل.",
    "errors.server_owned": "هذه البيانات لا تتغير من التطبيق.",
    "errors.session_revoked": "انتهى تسجيل الدخول على هذا الجهاز. يلزم تسجيل الدخول مرة أخرى.",
    "errors.step_up_required": "يلزم تأكيد الهوية قبل هذا الإجراء.",
    "errors.tenant_mismatch": "هذا العنصر لا يخص هذا الحساب.",
    "errors.too_large": "الحجم أكبر من الحد المسموح. يلزم تقليله ثم المحاولة مرة أخرى.",
    "errors.unauthenticated": "يلزم تسجيل الدخول للمتابعة.",
    "errors.unavailable": "الخدمة غير متاحة الآن. يمكن المحاولة مرة أخرى بعد قليل.",
    "errors.unknown": "حدث خطأ غير متوقع.",
    "errors.unknown_command": "هذا التعديل غير معروف للخادم. يلزم تحديث التطبيق.",
    "format.after_tomorrow": "بعد بكرة",
    "format.am": "ص",
    "format.before_yesterday": "أول امبارح",
    "format.day_and_time": "{day} {time}",
    "format.hours": "{count, plural, zero {# ساعة} one {ساعة} two {ساعتين} few {# ساعات} many {# ساعة} other {# ساعة}}",
    "format.hours_and_minutes": "{hours} و{minutes}",
    "format.hours_and_part": "{part, select, quarter {{hours} وربع} third {{hours} وتلت} half {{hours} ونص} other {{hours}}}",
    "format.minutes": "{count, plural, zero {# دقيقة} one {دقيقة} two {دقيقتين} few {# دقايق} many {# دقيقة} other {# دقيقة}}",
    "format.part_of_hour": "{part, select, quarter {ربع ساعة} third {تلت ساعة} half {نص ساعة} three_quarters {ساعة إلا ربع} other {}}",
    "format.pm": "م",
    "format.pounds": "{amount} ج.م",
    "format.today": "النهارده",
    "format.tomorrow": "بكرة",
    "format.yesterday": "امبارح",
  },
  en: {
    "app.close": "Close",
    "app.language_later": "It will change when the recording ends",
    "app.name": "Dawwen",
    "auth.burst_body": "A sign-in link for this account was requested 5 times within an hour. If you do not know these requests, ignore their emails: nobody can sign in without the link or the code.",
    "auth.burst_subject": "Many sign-in requests for this account",
    "auth.change_body": "A security setting of this account was just changed, after a confirmation on one of its devices. If this was not you, sign out everywhere in Settings and check the devices.",
    "auth.change_subject": "A security setting was changed",
    "auth.link_action": "Sign in",
    "auth.link_code": "Sign-in code: {code}",
    "auth.link_how": "Type the code in the app, or press the button. The code and the link work once, for 15 minutes.",
    "auth.link_ignore": "If you did not ask for this, you can ignore this email.",
    "auth.link_subject": "Sign in to Dawwen",
    "auth.locked_body": "Someone is trying to sign in to this account with a code, so codes are locked for 24 hours. The link of the latest sign-in email still works.",
    "auth.locked_subject": "Sign-in codes locked for 24 hours",
    "auth.other_device_body": "A sign-in link was used on another device than the one that asked for it. If this was not you, revoke that device in Settings.",
    "auth.other_device_subject": "Sign-in on another device",
    "auth.reuse_body": "An old sign-in token of one of your devices was used, so that device was signed out to be safe. Its data is kept, and it needs to sign in again. If you did not expect this, check your devices in Settings.",
    "auth.reuse_subject": "Sign-in ended on one of your devices",
    "auth.step_up_code": "Confirmation code: {code}",
    "auth.step_up_how": "Type it in the app that asked for it. It works once, for 15 minutes.",
    "auth.step_up_ignore": "If you did not ask for it, someone may be using a signed-in device: check your devices in Settings.",
    "auth.step_up_subject": "Confirm a change in Dawwen",
    "errors.already_exists": "This item already exists.",
    "errors.client_too_old": "This version is too old. Please update the app to continue. Your changes are safe on this device.",
    "errors.conflict_natural_key": "A matching item already exists. Please change the details and try again.",
    "errors.dependency_rejected": "This change was not saved because it depends on another change that was refused.",
    "errors.device_restricted": "This action is locked on this new device for now. Approve it from another device or use a passkey.",
    "errors.forbidden": "This account is not allowed to do this.",
    "errors.internal": "Something went wrong on our side. Please try again in a little while.",
    "errors.invalid_args": "The change could not be saved: some of the details are not valid. Please check them.",
    "errors.invalid_request": "The request could not be completed: some of the details are not valid. Please check them.",
    "errors.not_client_callable": "This action is not available in the app.",
    "errors.not_found": "This item no longer exists.",
    "errors.rate_limited": "Too many attempts in a short time. Please try again in a little while.",
    "errors.server_owned": "The app cannot change this information.",
    "errors.session_revoked": "This device has been signed out. Please sign in again.",
    "errors.step_up_required": "Please confirm that it is you before this action.",
    "errors.tenant_mismatch": "This item does not belong to this account.",
    "errors.too_large": "This is larger than the limit. Please make it smaller and try again.",
    "errors.unauthenticated": "Please sign in to continue.",
    "errors.unavailable": "The service is not available right now. Please try again in a little while.",
    "errors.unknown": "Something unexpected went wrong.",
    "errors.unknown_command": "The server does not know this change. Please update the app.",
    "format.after_tomorrow": "In 2 days",
    "format.am": "AM",
    "format.before_yesterday": "2 days ago",
    "format.day_and_time": "{day}, {time}",
    "format.hours": "{count, plural, one {# hour} other {# hours}}",
    "format.hours_and_minutes": "{hours} {minutes}",
    "format.hours_and_part": "{part, select, quarter {{hours} 15 minutes} third {{hours} 20 minutes} half {{hours} 30 minutes} other {{hours}}}",
    "format.minutes": "{count, plural, one {# minute} other {# minutes}}",
    "format.part_of_hour": "{part, select, quarter {15 minutes} third {20 minutes} half {30 minutes} three_quarters {45 minutes} other {}}",
    "format.pm": "PM",
    "format.pounds": "EGP {amount}",
    "format.today": "Today",
    "format.tomorrow": "Tomorrow",
    "format.yesterday": "Yesterday",
  },
};
