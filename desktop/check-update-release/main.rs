//! Read-only verification of HueKit's Tauri Windows updater artifacts.
//! No custom signing/verification primitive and no access to signing keys.
use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use semver::Version;
use serde_json::Value;
use std::{env, error::Error, fs, path::Path};
type Res<T> = Result<T, Box<dyn Error>>;
fn field<'a>(v: &'a Value, key: &str) -> Res<&'a str> {
    v.get(key)
        .and_then(|x| x.as_str())
        .ok_or_else(|| format!("Missing {key}").into())
}
fn unpack(s: &str) -> Res<String> {
    Ok(String::from_utf8(STANDARD.decode(s.trim())?)?)
}
fn newer(current: &Version, remote: &Version) -> bool {
    remote.cmp_precedence(current).is_gt()
}
fn verify(key: &PublicKey, encoded_sig: &str, exe: &[u8], announced: &Version) -> Res<()> {
    // Match tauri-plugin-updater's verify_signature: only inspect the signed comment
    // AFTER Minisign verifies both the file and signature comment.
    let sig = Signature::decode(&unpack(encoded_sig)?)?;
    key.verify(exe, &sig, true)?;
    let mut fields = sig
        .trusted_comment()
        .split('\t')
        .filter_map(|s| s.strip_prefix("version:"));
    let v = fields.next().ok_or("Missing signed version")?;
    if fields.next().is_some() || Version::parse(v.trim_start_matches('v'))? != *announced {
        return Err("Signed version does not match manifest".into());
    }
    Ok(())
}
fn run() -> Res<()> {
    let a: Vec<_> = env::args().skip(1).collect();
    if a.len() != 5 {
        return Err("Usage: check-update-release <tauri.conf.json> <latest.json> <installer.exe> <installer.exe.sig> <installed-version>".into());
    }
    let cfg: Value = serde_json::from_slice(&fs::read(&a[0])?)?;
    let manifest: Value = serde_json::from_slice(&fs::read(&a[1])?)?;
    let settings = &cfg["plugins"]["updater"];
    if settings["requireSignedVersion"] != true
        || settings["allowDowngrades"] != false
        || cfg["bundle"]["createUpdaterArtifacts"] != true
    {
        return Err("Updater signing or no-downgrade configuration is not enabled".into());
    }
    let official = "https://github.com/ahmadalisaim/huekit/releases/latest/download/latest.json";
    if settings["endpoints"].as_array().map(|a| a.len()) != Some(1)
        || settings["endpoints"][0].as_str() != Some(official)
    {
        return Err("Unexpected configured feed".into());
    }
    let key = PublicKey::decode(&unpack(field(settings, "pubkey")?)?)?;
    let release = Version::parse(field(&manifest, "version")?.trim_start_matches('v'))?;
    let current = Version::parse(&a[4])?;
    if !newer(&current, &release) {
        return Err("No update: offered release is not newer".into());
    }
    let platform = &manifest["platforms"]["windows-x86_64"];
    let artifact = Path::new(&a[2]);
    let filename = artifact
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid installer filename")?;
    let expected_filename = format!("HueKit_{release}_x64-setup.exe");
    if filename != expected_filename {
        return Err("Installer filename does not match release version".into());
    }
    let expected_url = format!(
        "https://github.com/ahmadalisaim/huekit/releases/download/desktop-v{release}/{filename}"
    );
    if field(platform, "url")? != expected_url {
        return Err("Unexpected or non-versioned updater artifact URL".into());
    }
    let signature = field(platform, "signature")?;
    if fs::read_to_string(&a[3])?.trim() != signature.trim() {
        return Err("Published .sig differs from signature in latest.json".into());
    }
    let exe = fs::read(artifact)?;
    verify(&key, signature, &exe, &release)?;
    // Benign negative acceptance tests: use disposable in-memory inputs; do not
    // run the installer, change the feed, or write modified artifacts.
    let mut damaged = exe.clone();
    let last = damaged.last_mut().ok_or("Empty installer")?;
    *last ^= 1;
    if verify(&key, signature, &damaged, &release).is_ok() {
        return Err("Damaged fixture was accepted".into());
    }
    let mut lines: Vec<String> = unpack(signature)?.lines().map(str::to_owned).collect();
    let line = lines.get_mut(1).ok_or("Invalid signature file")?;
    let mut signature_bytes = STANDARD.decode(&*line)?;
    *signature_bytes.last_mut().ok_or("Empty signature")? ^= 1;
    *line = STANDARD.encode(signature_bytes);
    if verify(&key, &STANDARD.encode(lines.join("\n")), &exe, &release).is_ok() {
        return Err("Damaged test signature was accepted".into());
    }
    if verify(&key, signature, &exe, &current).is_ok() {
        return Err("Wrong announced version was accepted".into());
    }
    if newer(&release, &release) || newer(&release, &current) {
        return Err("Equal or older release was offered".into());
    }
    println!("Verified {filename}: signature and signed version match; update {current} -> {release}. Damaged installer/signature and mismatched version rejected; equal/older versions not offered. No installation performed.");
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        eprintln!("Not verified: {e}");
        std::process::exit(1)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_strictly_newer() {
        let v = |s| Version::parse(s).unwrap();
        assert!(newer(&v("0.1.1"), &v("0.1.2")));
        assert!(!newer(&v("0.1.2"), &v("0.1.2")));
        assert!(!newer(&v("0.1.2"), &v("0.1.1")));
        assert!(!newer(&v("0.1.2"), &v("0.1.2-beta.1")));
    }
}
