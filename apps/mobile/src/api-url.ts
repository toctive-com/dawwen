// SPDX-License-Identifier: AGPL-3.0-only
// Checked by env.ts when the app is built. Expo writes the value in here, but only for this exact notation.
const value: unknown = process.env.EXPO_PUBLIC_API_URL;

export const API_URL = typeof value === 'string' && value !== '' ? value : 'http://localhost:8080';
