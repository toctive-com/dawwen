// SPDX-License-Identifier: AGPL-3.0-only
//! The app lock of the desktop (F0.4 "App lock", D-045) asks the operating system to confirm its owner: Touch ID or the
//! account password on macOS, Windows Hello or the account password on Windows, and polkit (the password of the user)
//! on Linux. The app keeps no passcode of its own. The web view gets only the answer, never a secret.
use robius_authentication::{
    AndroidText, BiometricStrength, Context, Error, PolicyBuilder, Text, WindowsText,
};
use std::sync::mpsc;

/// The polkit action of `linux/com.toctive.dawwen.policy`, which the `.deb` and `.rpm` install. An AppImage cannot
/// install it, so there the lock is not available.
pub const POLKIT_ACTION: &str = "com.toctive.dawwen.unlock";
#[cfg(target_os = "linux")]
const POLKIT_POLICY: &str = "/usr/share/polkit-1/actions/com.toctive.dawwen.policy";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Success,
    Cancelled,
    Failed,
    Unavailable,
}

impl Outcome {
    /// The word the web view reads (apps/mobile/src/lock/platform.ts).
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Success => "success",
            Self::Cancelled => "cancelled",
            Self::Failed => "failed",
            Self::Unavailable => "unavailable",
        }
    }
}

/// `Unavailable` covers more than a computer without a password: polkit reports a killed agent, a D-Bus timeout or a
/// failure the same way. The web view therefore opens only when `app_lock_available` also says no
/// (apps/mobile/src/lock/controller.ts); otherwise the app stays locked.
pub fn outcome_of(result: Result<(), Error>) -> Outcome {
    match result {
        Ok(()) => Outcome::Success,
        Err(
            Error::UserCanceled | Error::AppCanceled | Error::SystemCanceled | Error::UserFallback,
        ) => Outcome::Cancelled,
        Err(
            Error::Unavailable
            | Error::NotEnrolled
            | Error::PasscodeNotSet
            | Error::NotConfigured
            | Error::DisabledByPolicy
            | Error::InvalidActionId
            | Error::NotInteractive,
        ) => Outcome::Unavailable,
        Err(_) => Outcome::Failed,
    }
}

/// Windows limits the title and the message of its prompt; a longer reason is cut, never refused.
const MAX_REASON: usize = 200;

fn reason_of(reason: &str) -> &str {
    if reason.len() <= MAX_REASON {
        return reason;
    }
    let mut end = MAX_REASON;
    while !reason.is_char_boundary(end) {
        end -= 1;
    }
    &reason[..end]
}

/// Whether this computer can show the prompt at all. macOS and Windows always have an account password: without
/// Windows Hello, robius-authentication asks for it in the credential dialog of Windows and checks it with `LogonUserW`.
/// Linux needs the polkit action installed.
#[tauri::command]
pub fn app_lock_available() -> bool {
    #[cfg(target_os = "linux")]
    return std::path::Path::new(POLKIT_POLICY).exists();
    #[cfg(not(target_os = "linux"))]
    return true;
}

/// Shows the prompt of the system and waits for the owner, off the main thread.
#[tauri::command]
pub async fn app_lock_authenticate(reason: String) -> &'static str {
    tauri::async_runtime::spawn_blocking(move || authenticate(reason_of(&reason)))
        .await
        .unwrap_or(Outcome::Failed)
        .as_str()
}

fn authenticate(reason: &str) -> Outcome {
    if reason.is_empty() || !app_lock_available() {
        return Outcome::Unavailable;
    }
    let Some(policy) = PolicyBuilder::new()
        .action_ids([POLKIT_ACTION])
        .biometrics(Some(BiometricStrength::Strong))
        // The account password stays the fallback for a finger or face that is not recognised.
        .password(true)
        .build()
    else {
        return Outcome::Unavailable;
    };
    let text = Text {
        android: AndroidText {
            title: reason,
            subtitle: None,
            description: None,
        },
        apple: reason,
        windows: WindowsText::new_truncated("Dawwen", reason),
    };
    let (sender, receiver) = mpsc::channel();
    let started = Context::new(()).authenticate(text, &policy, move |result| {
        let _ = sender.send(outcome_of(result));
    });
    if let Err(error) = started {
        return outcome_of(Err(error));
    }
    receiver.recv().unwrap_or(Outcome::Failed)
}

#[cfg(test)]
mod tests {
    use super::{Outcome, outcome_of, reason_of};
    use robius_authentication::Error;

    #[test]
    fn maps_every_answer_of_the_system() {
        assert_eq!(outcome_of(Ok(())), Outcome::Success);
        assert_eq!(outcome_of(Err(Error::UserCanceled)), Outcome::Cancelled);
        assert_eq!(outcome_of(Err(Error::SystemCanceled)), Outcome::Cancelled);
        assert_eq!(outcome_of(Err(Error::Unavailable)), Outcome::Unavailable);
        assert_eq!(outcome_of(Err(Error::PasscodeNotSet)), Outcome::Unavailable);
        assert_eq!(outcome_of(Err(Error::Authentication)), Outcome::Failed);
        assert_eq!(outcome_of(Err(Error::Exhausted)), Outcome::Failed);
    }

    #[test]
    fn the_web_view_reads_the_answer_as_a_word() {
        assert_eq!(Outcome::Success.as_str(), "success");
        assert_eq!(Outcome::Cancelled.as_str(), "cancelled");
        assert_eq!(Outcome::Failed.as_str(), "failed");
        assert_eq!(Outcome::Unavailable.as_str(), "unavailable");
    }

    #[test]
    fn cuts_a_long_reason_between_letters() {
        let arabic = "افتح".repeat(100);
        let cut = reason_of(&arabic);
        assert!(cut.len() <= 200);
        assert!(arabic.starts_with(cut));
        assert_eq!(reason_of("Unlock"), "Unlock");
    }
}
