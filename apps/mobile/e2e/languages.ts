// SPDX-License-Identifier: AGPL-3.0-only
// The languages the suite runs in: each is a project of playwright.config.ts for every browser engine. The words are
// written out here, not taken from packages/i18n, so a wrong entry in a catalog fails a test.
export const LANGUAGES = {
  ar: {
    locale: 'ar-EG',
    dir: 'rtl',
    title: 'تسجيل الدخول',
    email: 'البريد الإلكتروني',
    send: 'إرسال الرابط',
    code: 'الكود (6 أرقام)',
    submit: 'تسجيل الدخول',
    home: 'دوّن',
    signOut: 'تسجيل الخروج',
    wrongCode: 'الكود ده غلط أو انتهى',
    linkUsed: 'الرابط ده اتستخدم قبل كده أو انتهى',
    passkeys: 'مفاتيح المرور',
    noPasskey: 'مفيش مفتاح مرور لسه.',
    addPasskey: 'إضافة مفتاح مرور',
    confirmTitle: 'تأكيد الهوية',
    sendStepUpCode: 'إرسال كود على البريد',
    stepUpCode: 'الكود اللي في البريد',
    confirm: 'تأكيد',
    passkeyAdded: 'اتضاف مفتاح المرور ✓',
    passkey: 'مفتاح مرور',
    signInWithPasskey: 'الدخول بمفتاح المرور',
  },
  en: {
    locale: 'en-US',
    dir: 'ltr',
    title: 'Sign in',
    email: 'Email',
    send: 'Send link',
    code: '6-digit code',
    submit: 'Sign in',
    home: 'Dawwen',
    signOut: 'Sign out',
    wrongCode: 'This code is wrong or no longer works',
    linkUsed: 'This link was used already or has expired',
    passkeys: 'Passkeys',
    noPasskey: 'No passkey yet.',
    addPasskey: 'Add a passkey',
    confirmTitle: 'Confirm it is you',
    sendStepUpCode: 'Send a code by email',
    stepUpCode: 'Code from the email',
    confirm: 'Confirm',
    passkeyAdded: 'Passkey added ✓',
    passkey: 'Passkey',
    signInWithPasskey: 'Sign in with a passkey',
  },
} as const;

export type Language = keyof typeof LANGUAGES;
export type Words = (typeof LANGUAGES)[Language];
