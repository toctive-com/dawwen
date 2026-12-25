// SPDX-License-Identifier: AGPL-3.0-only
// The entry of the app on every platform (package.json `main`). What must hold before any module of the app runs comes
// first, then Expo Router, which loads the routes.
import './src/zod-config';
import './src/web-crypto';
import 'expo-router/entry';
