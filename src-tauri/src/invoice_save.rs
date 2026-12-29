//! Windows invoice export: one native picker, never a renderer-supplied path.
use std::{
    io::Write,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{
    ipc::{InvokeBody, Request},
    WebviewWindow,
};

const MAX_PDF: usize = 32 * 1024 * 1024;
static SAVING: AtomicBool = AtomicBool::new(false);
struct SaveGuard;
impl Drop for SaveGuard {
    fn drop(&mut self) {
        SAVING.store(false, Ordering::Release);
    }
}

fn valid_pdf(bytes: &[u8]) -> bool {
    if bytes.len() < 32 || bytes.len() > MAX_PDF || !bytes.starts_with(b"%PDF-") {
        return false;
    }
    let end = bytes
        .iter()
        .rposition(|b| !b.is_ascii_whitespace())
        .map_or(0, |i| i + 1);
    bytes[..end].ends_with(b"%%EOF")
}
fn valid_suggestion(name: &str) -> bool {
    (name.starts_with("invoice-") || name.starts_with("receipt-"))
        && name.len() <= 96
        && name.ends_with(".pdf")
        && name[..name.len() - 4]
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}
fn allowed_view(label: &str, url: &tauri::Url) -> bool {
    label == "main"
        && url.scheme() == "https"
        && url.host_str() == Some("tauri.localhost")
        && url.port().is_none()
        && matches!(url.path(), "/" | "/index.html")
        && url.fragment() == Some("/tools/invoice-generator")
}
fn save_to_choice(path: &Path, pdf: &[u8]) -> Result<(), String> {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Choose a PDF filename.")?;
    if !path.is_absolute()
        || name.contains(':')
        || !path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|s| s.eq_ignore_ascii_case("pdf"))
    {
        return Err("Choose a file with the .pdf extension.".into());
    }
    let replacing = match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() && !meta.file_type().is_symlink() => true,
        Ok(_) => return Err("Choose a regular PDF file.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(_) => return Err("Could not check the chosen destination.".into()),
    };
    let parent = path.parent().ok_or("Choose a destination folder.")?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent)
        .map_err(|_| "Could not create a file in that folder.")?;
    tmp.write_all(pdf)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| "Could not write the complete PDF. Your existing file was not changed.")?;
    let result = if replacing {
        tmp.persist(path)
    } else {
        tmp.persist_noclobber(path)
    };
    result
        .map(|_| ())
        .map_err(|_| "Could not finish saving the PDF. Choose another filename or folder.".into())
}
#[cfg(windows)]
fn pick(owner: isize, name: &str) -> Result<Option<PathBuf>, String> {
    use std::{ffi::OsString, os::windows::ffi::OsStringExt};
    use windows_sys::Win32::{
        System::Com::{
            CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
        },
        UI::Controls::Dialogs::*,
    };
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
    let title = wide("Save invoice or receipt PDF");
    let ext = wide("pdf");
    let filter = wide("PDF document (*.pdf)\0*.pdf\0");
    let mut buf = vec![0u16; 32768];
    let suggested = wide(name);
    buf[..suggested.len()].copy_from_slice(&suggested);
    // SAFETY: all buffers and the known main-window HWND remain valid for the modal call.
    let initialized = unsafe {
        CoInitializeEx(
            std::ptr::null(),
            (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as u32,
        )
    };
    if initialized < 0 {
        return Err("Could not initialize the Windows save dialog.".into());
    }
    let mut dlg = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: owner as _,
        lpstrFilter: filter.as_ptr(),
        nFilterIndex: 1,
        lpstrFile: buf.as_mut_ptr(),
        nMaxFile: buf.len() as u32,
        lpstrTitle: title.as_ptr(),
        lpstrDefExt: ext.as_ptr(),
        Flags: OFN_EXPLORER | OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST | OFN_OVERWRITEPROMPT,
        ..Default::default()
    };
    let selected = unsafe { GetSaveFileNameW(&mut dlg) };
    let code = if selected == 0 {
        unsafe { CommDlgExtendedError() }
    } else {
        0
    };
    unsafe { CoUninitialize() };
    if selected == 0 {
        return if code == 0 {
            Ok(None)
        } else {
            Err("Windows could not open the save dialog.".into())
        };
    }
    let n = buf
        .iter()
        .position(|v| *v == 0)
        .ok_or("Invalid save destination.")?;
    Ok(Some(PathBuf::from(OsString::from_wide(&buf[..n]))))
}
#[tauri::command]
pub async fn save_invoice_pdf(window: WebviewWindow, request: Request<'_>) -> Result<bool, String> {
    if !allowed_view(
        window.label(),
        &window
            .url()
            .map_err(|_| "The invoice workspace is not available.")?,
    ) {
        return Err("Open the invoice tool to save a PDF.".into());
    }
    let bytes = match request.body() {
        InvokeBody::Raw(pdf) if valid_pdf(pdf) => pdf.clone(),
        _ => return Err("Expected a complete PDF of 32 MiB or less.".into()),
    };
    let requested = request
        .headers()
        .get("x-huekit-invoice-name")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let name = if valid_suggestion(requested) {
        requested
    } else {
        "invoice-document.pdf"
    }
    .to_owned();
    SAVING
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "A save dialog is already open.")?;
    let guard = SaveGuard;
    #[cfg(windows)]
    {
        let hwnd = window
            .hwnd()
            .map_err(|_| "Could not open the Windows save dialog.")?
            .0 as isize;
        return tauri::async_runtime::spawn_blocking(move || {
            let _guard = guard;
            match pick(hwnd, &name)? {
                Some(path) => {
                    save_to_choice(&path, &bytes)?;
                    Ok(true)
                }
                None => Ok(false),
            }
        })
        .await
        .map_err(|_| "The Windows save dialog stopped unexpectedly.".to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = (name, bytes, guard);
        Err("Native invoice saving requires Windows.".into())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limits_and_scope() {
        assert!(!valid_pdf(b"not a PDF"));
        let mut b = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n".to_vec();
        assert!(valid_pdf(&b));
        b.push(b'x');
        assert!(!valid_pdf(&b));
        b.resize(MAX_PDF + 1, b' ');
        assert!(!valid_pdf(&b));
        for n in [
            "../../invoice-a.pdf",
            "C:\\a.pdf",
            "invoice-a.pdf.exe",
            "invoice-a:ads.pdf",
            "invoice-con/hello.pdf",
        ] {
            assert!(!valid_suggestion(n));
        }
        assert!(valid_suggestion("receipt-a1.pdf"));
        for u in [
            "https://example.com/#/tools/invoice-generator",
            "https://tauri.localhost/#/tools/pdf-editor",
            "https://tauri.localhost/tools/invoice-generator/",
        ] {
            assert!(!allowed_view("main", &u.parse().unwrap()));
        }
        assert!(allowed_view(
            "main",
            &"https://tauri.localhost/index.html#/tools/invoice-generator"
                .parse()
                .unwrap()
        ));
        assert!(!allowed_view(
            "other",
            &"https://tauri.localhost/#/tools/invoice-generator"
                .parse()
                .unwrap()
        ));
    }
    #[test]
    fn save_only_chosen_pdf() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("chosen.pdf");
        let old = b"original";
        std::fs::write(&p, old).unwrap();
        assert!(save_to_choice(&d.path().join("x.txt"), b"data").is_err());
        assert_eq!(std::fs::read(&p).unwrap(), old);
        save_to_choice(&p, b"replacement").unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), b"replacement");
    }
}
