fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["save_invoice_pdf"])),
    )
    .expect("could not configure HueKit Desktop");
}
