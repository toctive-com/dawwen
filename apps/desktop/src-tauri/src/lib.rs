// SPDX-License-Identifier: AGPL-3.0-only

pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the Dawwen desktop app");
}

#[cfg(test)]
mod tests {
    use tauri::test::mock_builder;

    #[test]
    fn builds_with_the_real_config_and_web_export() {
        let app = mock_builder()
            .build(tauri::generate_context!())
            .expect("the app should build");
        let windows = &app.config().app.windows;
        assert_eq!(windows.len(), 1);
        assert_eq!(windows[0].label, "main");
        assert!(app.asset_resolver().get("index.html".into()).is_some());
    }

    /// Tauri adds a nonce to each directive, and a browser then ignores 'unsafe-inline'. react-native-web writes its
    /// styles at run time, so the app would lose its layout. Scripts keep the protection.
    #[test]
    fn the_app_may_write_styles_but_not_scripts() {
        let app = mock_builder()
            .build(tauri::generate_context!())
            .expect("the app should build");
        let security = &app.config().app.security;
        let injection = &security.dangerous_disable_asset_csp_modification;
        assert!(!injection.can_modify("style-src"));
        assert!(injection.can_modify("script-src"));
        let csp = security.csp.as_ref().expect("a CSP").to_string();
        assert!(csp.contains("script-src 'self';"));
    }
}
