#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // All processing and tools are bundled locally. No native filesystem, shell,
    // or network commands are exposed to the document renderer.
    tauri::Builder::default().plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("workspace-origin")
                .on_navigation(|_, url| {
                    url.origin().ascii_serialization() == "https://tauri.localhost"
                        || url.as_str() == "about:blank"
                })
                .build(),
        )
        .run(tauri::generate_context!())
        .expect("could not launch HueKit Desktop");
}
