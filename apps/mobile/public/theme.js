// SPDX-License-Identifier: AGPL-3.0-only
// Runs before the first paint, so that a chosen theme does not flash. The app writes this value (src/device-theme.ts).
/* global document */
try {
  const theme = localStorage.getItem('dawwen.theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  // Some browsers refuse storage. The system then decides.
}
