// SPDX-License-Identifier: AGPL-3.0-only
//! Updates of the desktop app (F0.7, T0.7-10; 06-quality §6.3 and §7). The installers carry no signature of the operating
//! system (D-016), but every update carries one of the Tauri updater key: the public key is in `tauri.conf.json`, so it is
//! compiled into the app, and an update whose signature does not match it, or was made for another version, is refused
//! before anything is installed (F0.7 AC 5).
//!
//! Two channels, `stable` and `beta`. Each has one manifest at a fixed address, an asset of the GitHub release
//! `updater-<channel>` that `desktop.yml` overwrites. It never lives in the server image, so a server deploy or rollback
//! cannot change a desktop update. The channel of this computer is a small file in the data directory of the app.
//!
//! The web view decides *when* to install: never while commands wait for their upload (02-architecture §9.1, "Key survival
//! across updates"; apps/mobile/src/desktop-update/). So a download and the install are two commands, and the web view
//! looks at the queue before each.
use serde::Serialize;
use std::{
    fs,
    path::Path,
    sync::{Mutex, MutexGuard, PoisonError},
};
use tauri::{
    AppHandle, Manager as _, Runtime, State, Url,
    utils::{config::BundleType, platform::bundle_type},
};
use tauri_plugin_updater::{Error, Update, Updater, UpdaterExt as _};

const RELEASES: &str = "https://github.com/toctive-com/dawwen/releases";
const CHANNEL_FILE: &str = "update-channel";

/// Errors that the web view sees (apps/mobile/src/desktop-update/bridge.ts).
/// This build has no updater key, so it cannot check the signature of an update and never installs one.
const OFF: &str = "off";
/// The signature of the update is missing, wrong, or was made for another version.
const REFUSED: &str = "refused";
/// No answer, no manifest, or nothing for this system: the check can be repeated later.
const UNAVAILABLE: &str = "unavailable";
/// This copy of the app cannot replace itself (a `.deb`, an `.rpm`, or a build without an installer).
const MANUAL: &str = "manual";
/// Download or install without a check (and a download) before it, or after the channel changed.
const NOTHING: &str = "nothing to install";
const UNKNOWN_CHANNEL: &str = "unknown channel";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Channel {
    #[default]
    Stable,
    Beta,
}

impl Channel {
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "stable" => Some(Self::Stable),
            "beta" => Some(Self::Beta),
            _ => None,
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Stable => "stable",
            Self::Beta => "beta",
        }
    }

    /// `…/releases/download/updater-beta/beta.json`: GitHub answers with a redirect to the file, which the updater follows.
    pub fn manifest(self) -> Url {
        let name = self.as_str();
        format!("{RELEASES}/download/updater-{name}/{name}.json")
            .parse()
            .expect("a valid URL")
    }
}

/// What a check found, for the web view.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    pub version: String,
    pub notes: Option<String>,
    /// Whether this copy can install it itself. Otherwise the person downloads it from `release_page`.
    pub installs_in_place: bool,
    pub release_page: String,
}

/// The update that the last check found, the channel it came from and, once downloaded, its checked bytes.
struct Found {
    channel: Channel,
    update: Update,
    bytes: Option<Vec<u8>>,
}

/// One lock for the update and the channel file, so a check that ends after a switch cannot keep an update of the old
/// channel.
#[derive(Default)]
pub struct Pending(Mutex<Option<Found>>);

impl Pending {
    fn lock(&self) -> MutexGuard<'_, Option<Found>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The AppImage, the Windows installers and the macOS app replace themselves. The updater plugin could also run `dpkg`
/// and `rpm` through polkit, but 06-quality §6.3 keeps those packages to a notice until that is tested on real machines;
/// a build without an installer (`app:dev`, `app:build:e2e`) has nothing to replace.
pub fn installs_in_place(bundle: Option<&BundleType>) -> bool {
    matches!(
        bundle,
        Some(BundleType::AppImage | BundleType::Nsis | BundleType::Msi | BundleType::App)
    )
}

pub fn release_page(version: &str) -> String {
    format!("{RELEASES}/tag/desktop-v{version}")
}

/// The word for the web view. Every failure of the signature is a refusal; nothing of the error text leaves Rust.
pub fn reason(error: &Error) -> &'static str {
    match error {
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => REFUSED,
        _ => UNAVAILABLE,
    }
}

pub fn offer_of(update: &Update, bundle: Option<&BundleType>) -> Offer {
    Offer {
        version: update.version.clone(),
        notes: update.body.clone(),
        installs_in_place: installs_in_place(bundle),
        release_page: release_page(&update.version),
    }
}

/// A file with one word. Anything else in it, or no file, is `stable`: a damaged file never moves a computer to `beta`.
pub fn read_channel(directory: &Path) -> Channel {
    fs::read_to_string(directory.join(CHANNEL_FILE))
        .ok()
        .and_then(|text| Channel::parse(text.trim()))
        .unwrap_or_default()
}

pub fn write_channel(directory: &Path, channel: Channel) -> std::io::Result<()> {
    fs::create_dir_all(directory)?;
    fs::write(directory.join(CHANNEL_FILE), channel.as_str())
}

/// The public key from `plugins.updater.pubkey`. Empty until the owner made the key pair (docs/desktop.md, "Updates").
fn has_public_key<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get("pubkey"))
        .and_then(|key| key.as_str())
        .is_some_and(|key| !key.trim().is_empty())
}

/// The updater for one channel. `requireSignedVersion` in the config binds each signature to its version, so an old,
/// validly signed installer cannot be offered as a new one.
pub fn updater_for<R: Runtime>(
    app: &AppHandle<R>,
    channel: Channel,
) -> tauri_plugin_updater::Result<Updater> {
    app.updater_builder()
        .endpoints(vec![channel.manifest()])?
        .build()
}

fn data_directory<R: Runtime>(app: &AppHandle<R>) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|_| UNAVAILABLE.to_string())
}

#[tauri::command]
pub fn updater_channel<R: Runtime>(app: AppHandle<R>) -> Result<&'static str, String> {
    Ok(read_channel(&data_directory(&app)?).as_str())
}

#[tauri::command]
pub fn updater_set_channel<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, Pending>,
    channel: &str,
) -> Result<(), String> {
    let channel = Channel::parse(channel).ok_or(UNKNOWN_CHANNEL)?;
    let directory = data_directory(&app)?;
    let mut found = pending.lock();
    write_channel(&directory, channel).map_err(|_| UNAVAILABLE)?;
    // An update of the other channel is not installed after a switch.
    *found = None;
    Ok(())
}

#[tauri::command]
pub async fn updater_check<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, Pending>,
) -> Result<Option<Offer>, String> {
    if !has_public_key(&app) {
        return Err(OFF.into());
    }
    let directory = data_directory(&app)?;
    let channel = read_channel(&directory);
    let update = updater_for(&app, channel)
        .map_err(|error| reason(&error))?
        .check()
        .await
        .map_err(|error| reason(&error))?;
    let mut found = pending.lock();
    // The channel changed while the check ran: this answer belongs to the old one.
    if read_channel(&directory) != channel {
        return Err(UNAVAILABLE.into());
    }
    let offer = update
        .as_ref()
        .map(|update| offer_of(update, bundle_type().as_ref()));
    *found = update.map(|update| Found {
        channel,
        update,
        bytes: None,
    });
    Ok(offer)
}

/// Downloads the update of the last check and checks its signature. Nothing is installed yet: the web view first looks
/// again at the upload queue, which may have grown during the download (02-architecture §9.1).
#[tauri::command]
pub async fn updater_download<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, Pending>,
) -> Result<(), String> {
    if !installs_in_place(bundle_type().as_ref()) {
        return Err(MANUAL.into());
    }
    let directory = data_directory(&app)?;
    let (channel, update) = {
        let found = pending.lock();
        let found = found
            .as_ref()
            .filter(|found| found.channel == read_channel(&directory))
            .ok_or(NOTHING)?;
        (found.channel, found.update.clone())
    };
    let result = update.download(|_, _| {}, || {}).await;
    let mut found = pending.lock();
    let same = |found: &Found| found.channel == channel && found.update.version == update.version;
    match result {
        Ok(bytes) => {
            let found = found.as_mut().filter(|found| same(found)).ok_or(NOTHING)?;
            found.bytes = Some(bytes);
            Ok(())
        }
        Err(error) => {
            let reason = reason(&error);
            // A network error may pass; a refused update is never tried again without a new check.
            if reason == REFUSED && found.as_ref().is_some_and(same) {
                *found = None;
            }
            Err(reason.into())
        }
    }
}

/// Installs the downloaded update, checking its signature once more, and starts the new version. The Windows installers
/// end the app themselves.
#[tauri::command]
pub async fn updater_install<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, Pending>,
) -> Result<(), String> {
    if !installs_in_place(bundle_type().as_ref()) {
        return Err(MANUAL.into());
    }
    let channel = read_channel(&data_directory(&app)?);
    let Some(Found {
        update,
        bytes: Some(bytes),
        ..
    }) = pending
        .lock()
        .take_if(|found| found.bytes.is_some() && found.channel == channel)
    else {
        return Err(NOTHING.into());
    };
    update.install(bytes).map_err(|error| reason(&error))?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use minisign::KeyPair;
    use serde_json::json;
    use std::{
        io::{BufRead as _, BufReader, Write as _},
        net::TcpListener,
    };
    use tauri::test::mock_builder;

    /// A key pair made for this test only and never written anywhere: the real private key exists only in the GitHub
    /// environment `desktop-release`.
    struct TestKey(KeyPair);

    impl TestKey {
        fn new() -> Self {
            Self(KeyPair::generate_unencrypted_keypair().expect("a key pair"))
        }

        /// The form of `plugins.updater.pubkey`: the minisign public key file, in base64.
        fn public(&self) -> String {
            STANDARD.encode(self.0.pk.to_box().expect("a key box").to_string())
        }

        /// The form of the `.sig` files of `tauri signer sign --app-version`: the minisign signature file, in base64.
        fn sign(&self, bytes: &[u8], version: Option<&str>) -> String {
            let mut comment = "timestamp:1767225600\tfile:Dawwen.AppImage".to_string();
            if let Some(version) = version {
                comment.push_str(&format!("\tversion:{version}"));
            }
            let signature =
                minisign::sign(Some(&self.0.pk), &self.0.sk, bytes, Some(&comment), None)
                    .expect("a signature");
            STANDARD.encode(signature.to_string())
        }
    }

    const INSTALLER: &[u8] = b"\x7fELF the new version of Dawwen";

    /// Answers each path with its bytes over plain HTTP on this computer, like the release server of GitHub would.
    fn serve(routes: Vec<(&'static str, Vec<u8>)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
        let address = format!("http://{}", listener.local_addr().expect("an address"));
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut reader = BufReader::new(stream.try_clone().expect("a stream"));
                let mut request = String::new();
                let _ = reader.read_line(&mut request);
                let mut header = String::new();
                while reader.read_line(&mut header).is_ok_and(|read| read > 2) {
                    header.clear();
                }
                let path = request.split_whitespace().nth(1).unwrap_or_default();
                let (status, body) = routes
                    .iter()
                    .find(|(route, _)| *route == path)
                    .map_or(("404 Not Found", &[][..]), |(_, body)| {
                        ("200 OK", &body[..])
                    });
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(body);
            }
        });
        address
    }

    /// Serves a release the way desktop.yml publishes it, then checks and downloads it with the app as `lib.rs` builds
    /// it: the real `plugins.updater` config, with only the test key and plain HTTP on this computer added.
    fn download(
        key: &TestKey,
        version: &str,
        signature: String,
        served: &[u8],
    ) -> Result<Vec<u8>, &'static str> {
        let target = tauri_plugin_updater::target().expect("a supported system");
        let address = serve(vec![("/Dawwen.AppImage", served.to_vec())]);
        let manifest = json!({
            "version": version,
            "pub_date": "2027-01-01T00:00:00Z",
            "platforms": { target: { "url": format!("{address}/Dawwen.AppImage"), "signature": signature } },
        });
        let address = serve(vec![("/beta.json", manifest.to_string().into_bytes())]);
        let mut context = tauri::generate_context!();
        context
            .config_mut()
            .plugins
            .0
            .get_mut("updater")
            .expect("the updater config")["dangerousInsecureTransportProtocol"] = json!(true);
        let app = crate::configure(mock_builder())
            .plugin(
                tauri_plugin_updater::Builder::new()
                    .pubkey(key.public())
                    .build(),
            )
            .build(context)
            .expect("the app should build");
        tauri::async_runtime::block_on(async {
            let update = app
                .updater_builder()
                .endpoints(vec![format!("{address}/beta.json").parse().expect("a URL")])
                .expect("an endpoint")
                .build()
                .expect("an updater")
                .check()
                .await
                .expect("a manifest")
                .expect("a newer version");
            update
                .download(|_, _| {}, || {})
                .await
                .map_err(|error| reason(&error))
        })
    }

    /// [F0.7-AC5] An update signed with the updater key for its version is accepted.
    #[test]
    fn an_update_with_a_valid_signature_is_accepted() {
        let key = TestKey::new();
        let signature = key.sign(INSTALLER, Some("1.0.0"));
        assert_eq!(
            download(&key, "1.0.0", signature, INSTALLER),
            Ok(INSTALLER.to_vec())
        );
    }

    /// [F0.7-AC5] A changed file, another key, another version or no version in the signature: each is refused.
    #[test]
    fn an_update_with_an_invalid_signature_is_refused() {
        let key = TestKey::new();
        let signed = key.sign(INSTALLER, Some("1.0.0"));
        let changed = b"\x7fELF something else";
        assert_eq!(
            download(&key, "1.0.0", signed.clone(), changed),
            Err(REFUSED)
        );
        let other_key = TestKey::new().sign(INSTALLER, Some("1.0.0"));
        assert_eq!(download(&key, "1.0.0", other_key, INSTALLER), Err(REFUSED));
        // An old installer, validly signed, offered under a newer number.
        assert_eq!(download(&key, "2.0.0", signed, INSTALLER), Err(REFUSED));
        // Refused only because the config sets `requireSignedVersion`.
        let without_version = key.sign(INSTALLER, None);
        assert_eq!(
            download(&key, "1.0.0", without_version, INSTALLER),
            Err(REFUSED)
        );
        let garbage = "not a signature".to_string();
        assert_eq!(download(&key, "1.0.0", garbage, INSTALLER), Err(REFUSED));
    }

    #[test]
    fn the_config_binds_signatures_to_versions_and_uses_https_only() {
        let app = crate::configure(mock_builder())
            .build(tauri::generate_context!())
            .expect("the app should build");
        let config = &app.config().plugins.0["updater"];
        assert_eq!(config["requireSignedVersion"], json!(true));
        assert_eq!(config.get("dangerousInsecureTransportProtocol"), None);
        assert_eq!(config.get("allowDowngrades"), None);
        assert_eq!(config.get("endpoints"), None, "the channel decides");
    }

    #[test]
    fn each_channel_has_its_fixed_manifest() {
        assert_eq!(
            Channel::Stable.manifest().as_str(),
            "https://github.com/toctive-com/dawwen/releases/download/updater-stable/stable.json"
        );
        assert_eq!(
            Channel::Beta.manifest().as_str(),
            "https://github.com/toctive-com/dawwen/releases/download/updater-beta/beta.json"
        );
        assert_eq!(
            release_page("1.2.0"),
            "https://github.com/toctive-com/dawwen/releases/tag/desktop-v1.2.0"
        );
    }

    #[test]
    fn the_channel_is_kept_and_a_damaged_file_means_stable() {
        let directory = std::env::temp_dir().join(format!("dawwen-updater-{}", std::process::id()));
        let _ = fs::remove_dir_all(&directory);
        assert_eq!(read_channel(&directory), Channel::Stable);
        write_channel(&directory, Channel::Beta).expect("written");
        assert_eq!(read_channel(&directory), Channel::Beta);
        for damaged in ["", "Beta", "nightly", "beta\0", "stable beta"] {
            fs::write(directory.join(CHANNEL_FILE), damaged).expect("written");
            assert_eq!(read_channel(&directory), Channel::Stable, "{damaged:?}");
        }
        fs::remove_dir_all(&directory).expect("removed");
        assert_eq!(Channel::parse("beta"), Some(Channel::Beta));
        assert_eq!(Channel::parse("BETA"), None);
    }

    #[test]
    fn only_installers_that_can_replace_themselves_install_in_place() {
        for bundle in [
            BundleType::AppImage,
            BundleType::Nsis,
            BundleType::Msi,
            BundleType::App,
        ] {
            assert!(installs_in_place(Some(&bundle)), "{bundle:?}");
        }
        for bundle in [
            Some(BundleType::Deb),
            Some(BundleType::Rpm),
            Some(BundleType::Pacman),
            None,
        ] {
            assert!(!installs_in_place(bundle.as_ref()), "{bundle:?}");
        }
    }

    #[test]
    fn errors_of_the_network_may_be_retried() {
        assert_eq!(reason(&Error::ReleaseNotFound), UNAVAILABLE);
        assert_eq!(reason(&Error::Network("offline".into())), UNAVAILABLE);
        assert_eq!(reason(&Error::MissingSignedVersion), REFUSED);
    }
}
