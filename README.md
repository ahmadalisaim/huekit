# HueKit

HueKit is a multi-tool web app. The home page at `/` lists and filters tools; HuePDF lives at `/tools/hue-pdf/` as its own top-level page. The initial HuePDF editor is based on the verified standalone source revision `ab5e3b7` from [Hue-PDF](https://github.com/ahmadalisaim/Hue-PDF). The original project and live site are separate.

HuePDF runs PDF operations in the browser. The hub does not add a PDF upload service, an iframe, remote analytics, or a backend. The existing editor supports file selection and drag and drop, page-scoped color replacement, a text-only option, preview/fullscreen, export, and print.

## Work across tools

Find tools by category (PDF, Images or Utilities), pin favorites, or return to recent tools. Only tool identifiers are saved locally; recent tools are not a file history.

After scanning, **Download PDF** remains available. Under **Open in another tool**, pass the finished PDF (including chosen quality and optional searchable text) to PDF Editor, Merge PDF & Images, Reduce PDF Size or Password Protect PDF without downloading and reopening. The receiving tool still enforces its file limits. Files stay in memory; no upload or automatic download. Apply password protection last.

**Batch Workspace** accepts up to 20 files / 100 MiB total. Queue PDFs and supported JPG, PNG or WebP images, choose actions by type, and run once. Save ready results individually or as a ZIP (32 MiB limit). Failed files do not discard other results; reductions with no savings leave the original unchanged. Use PDF Converter directly when English OCR is needed.

## Run locally

Requires Node.js 22.12+ (or a newer supported release).

```sh
npm ci
npm run dev
```

Open the URL Vite prints. To build and serve the production bundle:

```sh
npm run build
npm run preview
```

The build produces `dist/`. Serve it with an HTTP static host that serves directory index files. Relative paths also support hosting under a subdirectory. Do not double-click the HTML files; browsers require HTTP for their JavaScript modules and PDF worker.

## Tests

`npm test` runs the PDF transformation unit tests. Run `npm run test:browser` with the dev server on `127.0.0.1:5173`, or set `HUEKIT_TEST_URL` to the root of a running preview. Browser tests use Microsoft Edge unless `BROWSER_CHANNEL` names a different installed Playwright channel.

## Reduce PDF Size

Open **Reduce PDF Size** from the catalog or `/tools/reduce-pdf-size/`. Your file stays in a browser worker. Keep image quality repacks PDF objects and suitable uncompressed page content; Balanced and Smallest file can also resize and recompress ordinary supported JPEG photos. Text and vector page contents are never rasterized. Images with special masks, color spaces or unusual metadata are left as they are. Size reduction depends on the source, and only a smaller output is offered. Password-protected and signature-bearing files are not processed. Input limit: 60 MB and 1,500 pages.

## More local tools

- **Split PDF**: extract selected page ranges or separate a document into PDFs.
- **Image Toolkit**: crop, resize, compress and convert batches of images without uploading.
- **Remove Background**: use the bundled U²-Netp model to create a transparent PNG. The model and runtime load only when needed. Fine details or low-contrast subjects can need another pass.
- **QR Code Generator**: generate printable, downloadable codes offline; no third-party redirect or hosted tracking link.
- **Password Protect PDF**: protect a copy with a document-open password using QPDF's standard AES-256 encryption. Keep that password somewhere safe; HueKit cannot recover it.

## Add a tool

Give each tool its own directory in `tools/` with an `index.html`. Register the route in `tools/catalog.js` and add it to the build inputs in `vite.config.js`. Keep tool-specific file handling and styles inside the tool's own page; verify local and production navigation and check the new tool at a mobile width before publishing.

## PDF Editor

Open **PDF Editor** from the HueKit catalog or visit `/tools/pdf-editor/`. Open a local PDF (up to 100 MB), choose a markup tool, then click or tap the page to place it. Add Text opens an inline editor at that spot. Enter or leaving the field saves; Escape cancels. Double-click added text, or select it and choose Edit selected text, to revise it. Drag its lower-right handle to resize, or focus the page and use the arrow keys to nudge. Move between pages, zoom, insert blank pages, delete, reorder, rotate, undo/redo, and download an edited copy. Typed/drawn signatures and PNG/JPEG images are supported.

Everything runs locally in the browser. New text is selectable when representable by the standard PDF font, with an image fallback for unsupported characters. Drag a region with Highlight, Underline, or Strike out to export native text-markup annotations. Page notes also export as native annotations. Visual shapes, covers, and signatures are embedded as transparent images. HTTP(S) and internal links (# followed by page number), and fillable single-line and multiline fields, checkboxes, dropdowns, and two-option radio groups are written as native PDF objects. Cover Area only hides content visually; it is not redaction. Choose **Edit original text** and click an outlined text run to change the underlying PDF text rather than covering it. Enter or tap outside to apply, Escape to cancel; Undo and Redo also work for these changes. Only independently matched horizontal native text with supported fonts/encodings on unrotated pages can be changed. Unsupported runs, image-only scans and signatures are not rewritten. Character coverage and available space depend on the original font and line. This is not a redaction tool or a certificate signer. Password-protected files are unsupported. Saving can invalidate existing digital signatures. Unsaved marks are discarded when the tab closes.

With the dev server running, run `node tests/pdf-editor.mjs http://127.0.0.1:5175/` (adjust the port as needed) to test on desktop and mobile layouts.
## Document Scanner

Open Document Scanner from the hub or visit /tools/document-scanner/. Use the camera over HTTPS or localhost, or import JPG, PNG and WebP files. Drag the four corners to straighten a photographed page, rotate it, and optionally choose grayscale or high contrast. Reorder pages and download one image-based PDF in A4, US Letter, or image proportions. Camera and photos stay on the device; images stay on this device. Optional searchable PDF export recognizes printed English using a same-origin, on-demand OCR engine and language model. By default, export is image-only. Check important recognized text for errors. Auto-detect edges is on by default for new photos: when a clear sheet is found, the scanner proposes four corners; otherwise it keeps the full photo. You can turn detection off, manually drag the corners, or try Find edges again. The camera centers the whole view and keeps Capture visible. After the first capture or import, the intro disappears. Review offers Scan next page, Finish & export, Retake page (cancel keeps the original), and Add images. Auto-detect edges moves to the crop settings and keeps your choice; deleting the last page restores the intro. The scanner preserves up to 3,000 pixels on the longest side and supports 24 pages, 30 MB per input, and 80 MB of normalized source images per session. A denied or unavailable camera does not block image import. At download, choose High (default, up to 3,000 px longest edge, JPEG quality 0.94), Medium (2,200 px / 0.80), or Low (1,400 px / 0.55). All three compress the embedded page images without uploading them, changing the page order or shrinking the physical paper. Smart Enhance reduces uneven paper brightness and gently sharpens text while retaining color. Black & White produces a two-tone scan and removes color; keep Original color or Smart Enhance for signatures, stamps, or faint pencil. Both are reversible per-page filters. Quick scan in the camera keeps it open for consecutive shutter presses; Done stops it and returns to review. A live paper outline and local low-light/softness hints are suggestions, not capture requirements. The approximate size uses encoded page images for the selected quality; an optional OCR text layer is additional. No input is enlarged. File size depends on the scan; use High for fine print.

## Windows desktop

[HueKit Desktop](desktop/README.md) bundles the same eleven tools, PDF workers, and English OCR model locally in a Tauri 2 / Rust Windows application. Use **Ctrl+K** to switch tools. Download the Windows x64 setup executable and checksum from [GitHub Releases](https://github.com/ahmadalisaim/huekit/releases).
