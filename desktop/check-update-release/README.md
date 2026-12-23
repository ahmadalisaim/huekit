# Verify a HueKit Desktop release (no installation)

The verifier reads only public artifacts. It does not open private keys, launch an installer, or change an installed application. Requires Rust/Cargo and Windows curl.exe. A first Cargo run may download locked crates.

From the repository root, verify the published GitHub feed and Windows installer against the trusted public key in this checkout:

```powershell
.\desktop\check-update-release\verify.ps1 -FromVersion 0.1.1
```

To test before publication, put the actual staged `latest.json`, `HueKit_0.1.2_x64-setup.exe` and its matching `.exe.sig` together in one directory, then add `-ArtifactDirectory 'C:\path\to\staged-release'`. The chosen prior version is a test baseline, not a claim that older clients already have updater support. Running with an equal/newer baseline exits unsuccessfully with “No update”. The small verification-only tests can also run via `cargo test --locked --manifest-path desktop/check-update-release/Cargo.toml`.

The signature must verify both the bundle's bytes and its trusted Minisign comment under the configured embedded **public** key. Only then is the tab-delimited `version:` field compared to the release metadata. The configuration must enable updater artifacts and `requireSignedVersion`, disable downgrades and use the expected official HTTPS release endpoint. Tampered copies of the installer or signature, an inconsistent version and a non-upgrade are checked without writing or serving those samples. This is a package/update-feed check, not an Authenticode signature or an end-to-end installation.

Uses the same verifier crate and API as Tauri's updater plugin (2.14.1; Windows x86_64, static latest.json feed; see [Tauri updater documentation](https://v2.tauri.app/plugin/updater/)). The expected filename, release-tag convention and target must be deliberately adjusted if the project changes its publishing convention.
