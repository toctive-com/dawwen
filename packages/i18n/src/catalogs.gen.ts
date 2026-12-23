// SPDX-License-Identifier: AGPL-3.0-only
// Generated from catalogs/ by `pnpm i18n`. Do not edit.

/** The values that each message needs. */
export interface Messages {
  "app.close": undefined;
  "app.language_later": undefined;
  "app.name": undefined;
  "auth.reuse_body": undefined;
  "auth.reuse_subject": undefined;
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
    "auth.reuse_body": "استُخدم رمز دخول قديم لأحد الأجهزة، فأُلغي تسجيل الدخول عليه احتياطًا. البيانات على الجهاز محفوظة، ويلزم تسجيل الدخول عليه مرة أخرى. إذا لم يكن ذلك متوقعًا، يمكن مراجعة الأجهزة من الإعدادات.",
    "auth.reuse_subject": "أُلغي تسجيل الدخول على أحد الأجهزة",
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
    "auth.reuse_body": "An old sign-in token of one of your devices was used, so that device was signed out to be safe. Its data is kept, and it needs to sign in again. If you did not expect this, check your devices in Settings.",
    "auth.reuse_subject": "Sign-in ended on one of your devices",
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
