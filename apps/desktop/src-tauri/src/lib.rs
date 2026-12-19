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
}
