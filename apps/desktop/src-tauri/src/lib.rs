// SPDX-License-Identifier: AGPL-3.0-only
use tauri::{Builder, Runtime, Url, WebviewWindowBuilder, webview::NewWindowResponse};

mod app_lock;
mod keychain;
mod updater;

pub fn run() {
    // First, as the plugin asks: a second start ends before it opens anything.
    #[cfg(not(feature = "e2e"))]
    let builder = tauri::Builder::default().plugin(tauri_plugin_single_instance::init(
        |app, _arguments, _directory| show_the_window(app),
    ));
    // A test build runs beside an installed app and beside other tests, each with a data directory of its own.
    #[cfg(feature = "e2e")]
    let builder = tauri::Builder::default().plugin(tauri_plugin_wdio_webdriver::init());
    let builder = configure(builder);
    builder
        .run(tauri::generate_context!())
        .expect("error while running the Dawwen desktop app");
}

/// The window of the app that already runs, brought to the front when someone starts the app again. Two instances would
/// open the same database, each with a worker of its own and no lock between them (docs/desktop.md, "Sync").
#[cfg(not(feature = "e2e"))]
fn show_the_window<R: Runtime>(app: &tauri::AppHandle<R>) {
    use tauri::Manager as _;
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The window holds all notes and may start commands on this computer, so it never shows another site (02-architecture
/// §9.7). Tauri can only refuse that for a window made here, not for one made from the config.
fn configure<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::Pending::default())
        .invoke_handler(tauri::generate_handler![
            keychain::keychain_read,
            keychain::keychain_write,
            keychain::keychain_delete,
            app_lock::app_lock_available,
            app_lock::app_lock_authenticate,
            updater::updater_channel,
            updater::updater_set_channel,
            updater::updater_check,
            updater::updater_download,
            updater::updater_install
        ])
        .setup(|app| {
            for window in &app.config().app.windows {
                let window = WebviewWindowBuilder::from_config(app, window)?
                    .on_navigation(is_the_app)
                    .on_new_window(|_, _| NewWindowResponse::Deny);
                #[cfg(feature = "e2e")]
                let window = with_csp_reports(in_the_language_of_the_test(window));
                window.build()?;
            }
            Ok(())
        })
}

/// Windows gives a web view its own display language, and changing that needs a new sign-in. So a test names the language.
#[cfg(feature = "e2e")]
fn in_the_language_of_the_test<'a, R: Runtime, M: tauri::Manager<R>>(
    window: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    match std::env::var("DAWWEN_E2E_LANGUAGE") {
        Ok(language) => window.initialization_script(format!(
            "Object.defineProperty(navigator, 'languages', {{ get: () => [{language:?}] }})"
        )),
        Err(_) => window,
    }
}

/// Keeps every violation of the security policy for `app:e2e`, from the first script of each page on, also across a
/// reload (F0.7 AC 13). The list is in the session storage under `dawwen.e2e.csp`.
#[cfg(feature = "e2e")]
fn with_csp_reports<'a, R: Runtime, M: tauri::Manager<R>>(
    window: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    window.initialization_script(
        "document.addEventListener('securitypolicyviolation', (event) => {
            const key = 'dawwen.e2e.csp';
            const reports = JSON.parse(sessionStorage.getItem(key) ?? '[]');
            reports.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
            sessionStorage.setItem(key, JSON.stringify(reports));
        });",
    )
}

fn is_the_app(url: &Url) -> bool {
    match (url.scheme(), url.host_str(), url.port()) {
        // macOS and Linux, then Windows.
        ("tauri", Some("localhost"), None) | ("http" | "https", Some("tauri.localhost"), None) => {
            true
        }
        // The Metro server of `app:dev`.
        ("http", Some("localhost"), Some(8081)) => cfg!(dev),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::{configure, is_the_app};
    use tauri::{App, test::MockRuntime, test::mock_builder};

    fn app() -> App<MockRuntime> {
        configure(mock_builder())
            .build(tauri::generate_context!())
            .expect("the app should build")
    }

    #[test]
    fn builds_with_the_real_config_and_web_export() {
        let app = app();
        assert!(app.asset_resolver().get("index.html".into()).is_some());
        // Otherwise Tauri makes the window itself, without the rules for navigation.
        let windows = &app.config().app.windows;
        assert!(windows.iter().all(|window| !window.create));
        assert_eq!(windows.len(), 1);
        assert_eq!(windows[0].label, "main");
    }

    #[test]
    fn the_window_stays_in_the_app() {
        let allowed = |url: &str| is_the_app(&url.parse().expect("a URL"));
        assert!(allowed("tauri://localhost/inbox"));
        assert!(allowed("http://tauri.localhost/inbox?day=1"));
        for url in [
            "https://example.com/",
            "http://localhost:3000/",
            "https://tauri.localhost.example.com/",
            "http://tauri.localhost:8080/",
            "file:///etc/passwd",
            "data:text/html,hello",
            "javascript:alert(1)",
        ] {
            assert!(!allowed(url), "{url}");
        }
    }

    /// Tauri adds a nonce to each directive, and a browser then ignores 'unsafe-inline'. react-native-web writes its
    /// styles at run time, so the app would lose its layout. Scripts keep the protection.
    #[test]
    fn the_app_may_write_styles_but_not_scripts() {
        let app = app();
        let security = &app.config().app.security;
        let injection = &security.dangerous_disable_asset_csp_modification;
        assert!(!injection.can_modify("style-src"));
        assert!(injection.can_modify("script-src"));
        let csp = security.csp.as_ref().expect("a CSP").to_string();
        assert!(!csp.contains("'unsafe-eval'"));
    }
}
