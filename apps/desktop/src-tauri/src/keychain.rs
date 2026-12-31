// SPDX-License-Identifier: AGPL-3.0-only
//! The session of the desktop app lives in the keychain of the system (02-architecture §4.2): Keychain on macOS,
//! Credential Manager on Windows and the Secret Service (GNOME Keyring, KWallet) on Linux. The web view may read and
//! write only the entries named here, never another secret of the computer.
use keyring::{Entry, Error};

const SERVICE: &str = "com.toctive.dawwen";
/// The session with its refresh token, the id of this device, which outlives a sign-out, and the record of the app lock
/// (when the window last left the screen, whether it was locked, the timeout of this computer; app_lock.rs).
const ENTRIES: [&str; 3] = ["session", "device", "lock"];
/// Windows keeps at most 2560 bytes in one credential; a session needs a few hundred.
const MAX_BYTES: usize = 2048;

/// Errors that the web view sees. They never contain a secret.
const UNKNOWN: &str = "unknown entry";
const TOO_LARGE: &str = "too large";
/// No keychain answered, for example Linux without a Secret Service: the session lasts until the window closes.
const UNAVAILABLE: &str = "unavailable";

fn entry(name: &str) -> Result<Entry, String> {
    if !ENTRIES.contains(&name) {
        return Err(UNKNOWN.into());
    }
    Entry::new(SERVICE, name).map_err(|_| UNAVAILABLE.into())
}

#[tauri::command]
pub fn keychain_read(name: &str) -> Result<Option<String>, String> {
    match entry(name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(Error::NoEntry) => Ok(None),
        Err(_) => Err(UNAVAILABLE.into()),
    }
}

#[tauri::command]
pub fn keychain_write(name: &str, value: &str) -> Result<(), String> {
    if value.len() > MAX_BYTES {
        return Err(TOO_LARGE.into());
    }
    entry(name)?
        .set_password(value)
        .map_err(|_| UNAVAILABLE.into())
}

#[tauri::command]
pub fn keychain_delete(name: &str) -> Result<(), String> {
    match entry(name)?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(_) => Err(UNAVAILABLE.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::{keychain_delete, keychain_read, keychain_write};
    use std::sync::Once;

    /// A keychain in memory: CI has no unlocked keychain, and tests must not touch the developer's.
    fn in_memory() {
        static MOCK: Once = Once::new();
        MOCK.call_once(|| {
            keyring::set_default_credential_builder(keyring::mock::default_credential_builder())
        });
    }

    #[test]
    fn only_the_entries_of_the_app_can_be_used() {
        in_memory();
        for name in ["", "other", "session ", "../session", "com.toctive.dawwen"] {
            assert_eq!(keychain_read(name), Err("unknown entry".into()), "{name}");
            assert_eq!(
                keychain_write(name, "x"),
                Err("unknown entry".into()),
                "{name}"
            );
            assert_eq!(keychain_delete(name), Err("unknown entry".into()), "{name}");
        }
    }

    #[test]
    fn a_missing_entry_is_none_and_deleting_it_is_fine() {
        in_memory();
        assert_eq!(keychain_read("device"), Ok(None));
        assert_eq!(keychain_delete("device"), Ok(()));
    }

    #[test]
    fn a_large_value_is_refused_before_the_keychain() {
        in_memory();
        assert_eq!(
            keychain_write("session", &"x".repeat(2049)),
            Err("too large".into())
        );
    }

    #[test]
    fn a_write_and_a_delete_reach_the_keychain() {
        in_memory();
        // The mock keeps nothing between entries, so a round trip needs the real keychain (app:e2e checks it).
        assert_eq!(keychain_write("session", "{}"), Ok(()));
        assert_eq!(keychain_delete("session"), Ok(()));
    }
}
