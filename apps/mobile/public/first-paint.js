// SPDX-License-Identifier: AGPL-3.0-only
// Runs before the first paint, so that nothing flashes or jumps to the other side. The app writes both values
// (src/device-theme.ts, src/device-locale.ts).
/* global document */
(() => {
  const page = document.documentElement;
  const read = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // some browsers refuse storage, and then the device decides
    }
  };

  const theme = read('dawwen.theme');
  if (theme === 'light' || theme === 'dark') page.dataset.theme = theme;

  // The same rule as localeOfDevice() of packages/i18n.
  const ofDevice = /^ar\b/i.test(navigator.languages[0] ?? 'ar') ? 'ar' : 'en';
  const chosen = read('dawwen.locale');
  page.lang = chosen === 'ar' || chosen === 'en' ? chosen : ofDevice;
  page.dir = page.lang === 'ar' ? 'rtl' : 'ltr';
})();
