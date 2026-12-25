// SPDX-License-Identifier: AGPL-3.0-only
// `@powersync/react-native` and `@op-engineering/op-sqlite` in Jest: both need the native SQLite of a phone, and PowerSync
// ships ES modules only. Tests that open a database say what these return; the emulator and the simulator of the
// mobile build open the real ones (scripts/opens-on-*.sh).
export const PowerSyncDatabase = jest.fn();
export const open = jest.fn();
