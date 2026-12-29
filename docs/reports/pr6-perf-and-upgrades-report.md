# HueKit Performance & Tool Upgrades — Before vs. After Report (PR #6)

Measured on the production `dist/` and `desktop-dist/` builds in headless Google Chrome using the identical benchmark suite before and after the changes on `feat/perf-and-tool-upgrades` (stacked on PR #5 → PR #4 → PR #3 → PR #2 → `main`).

> **Note:** This folder (`docs/reports/`) was committed as a standalone review commit so you can inspect the before/after visuals directly on GitHub and cleanly delete it afterward (`git rm -r docs/reports` or revert the docs commit).

---

**Scope:** The numbers and screenshots below describe the original PR head before code review. The reviewed implementation caps image workers at two, bounds PDF decoding memory, requires a verified owner credential for permission changes, and validates SEPA and print resolution. These historic timings were not rerun on the merged build.

## 1. Before vs. After Performance Comparison

| Benchmark | Before | After | Improvement | What Changed |
|---|---:|---:|---:|---|
| **Background Remover — Compare slider drag** *(avg / frame across 25 drags on 1800×1800)* | **61.07 ms** *(1,526.7 ms total)* | **0.05 ms** *(1.2 ms total)* | **1,221× faster** *(−99.9%)* | Cached composited cutout canvas instead of allocating/compositing a full-res canvas on every `pointermove`. |
| **Image Toolkit — 12× 1600×1200 → WebP batch** | **2,891 ms** *(blocks main thread)* | **877 ms** *(off main thread)* | **3.3× faster** *(−69.7%)* | New `OffscreenCanvas` worker pool (up to 4 concurrent workers) with main-thread fallback. |
| **Reduce PDF Size — Mixed 1.89 MB PDF** *(4 JPEGs + 2 lossless Flate PNGs + 1 unused image)* | **1,296 KB** *(31.3% saved · 1,361 ms)* | **254.6 KB** *(86.5% saved · 1,353 ms)* | **5.1× smaller output** *(+55.2 pts saved, same speed)* | 4-way concurrent image pass + lossless `FlateDecode` RGB/Grayscale bitmap compression + bundled QPDF `optimize()` unused-object stripping. |
| **Batch Workspace — Protect 5 PDFs (AES-256)** | **1,862 ms** | **848 ms** | **2.2× faster** *(−54.5%)* | Warm persistent QPDF worker session reused across all files in a batch (1 WASM compile instead of 5). |
| **Background Remover — 2nd AI Cutout** *(same session, 1800×1800)* | **4,523 ms** | **3,453 ms** | **1.31× faster** *(−1,070 ms / −23.7%)* | Persistent warm worker caches compiled ONNX Runtime WASM + `u2netp.onnx` `InferenceSession` across photos (also applies to Passport Photo Maker). |
| **PDF Editor — Annotation / Signature export** | Base64 `toDataURL()` + unreleased canvas | Binary `toBlob()` → `Uint8Array` + explicit `1×1` canvas release | Lower peak memory & no 33% base64 bloat | Avoids intermediate base64 strings during PDF export. |
| **Document Scanner — OCR model reload** | `cacheMethod: 'none'` (re-downloads 2.9 MB `eng.traineddata.gz` every run) | `cacheMethod: 'write'` (same-origin IndexedDB cache) | Instant warm OCR startup | Eliminates repeated gunzip & fetch of the English OCR model on repeat scans. |

> **Honest note on `pdf-lib` worker bundling (`dist/assets/`):** We enabled `worker: { format: 'es' }` in `vite.config.js`, and verified that Vite 8 / Rolldown still emits standalone worker bundles (`worker-*.js`, 3 `pdf-lib` chunks totaling `1,277 KB` vs `1,276 KB` before). Switching to an explicit shared Rollup/Rolldown manual chunk across workers would be a separate bundler-level follow-up.

---

## 2. Before & After Visual Comparison

### Background Remover — Refine Mask Brush + Copy PNG + 60 FPS Compare
- **Added:** **Refine mask** toolbar (`Off` / `Erase` / `Restore` + brush size + `Reset mask`), **Copy PNG** clipboard button, cached 60+ FPS Compare canvas, and warm ONNX worker reuse.

| Before | After |
|---|---|
| ![Before — Background Remover](./pr6-assets/before-bg-remover.png) | ![After — Background Remover](./pr6-assets/after-bg-remover.png) |

---

### Password Protect PDF — Strength Meter + Document Permissions
- **Added:** Live **password strength meter** (`Too short` / `Fair` / `Good` / `Strong`) and collapsible **Document permissions (optional)** (printing, copying text/images, comments & forms via QPDF `encrypt()`).

| Before | After |
|---|---|
| ![Before — Protect PDF](./pr6-assets/before-protect-pdf.png) | ![After — Protect PDF](./pr6-assets/after-protect-pdf.png) |

---

### Invoice & Receipt Generator — Draft JSON + Local Business Profile + SEPA / EPC QR
- **Added:** **Save draft** / **Load draft** (`.json`), opt-in **Save business profile** (auto-fills sender/logo and increments `INV-1001` → `INV-1002` locally, with one-click clear), and a **SEPA / EPC Bank Transfer (EUR)** QR preset (`BCD\n002\n1\nSCT\n...`) synced live with the grand total.

| Before | After |
|---|---|
| ![Before — Invoice Generator](./pr6-assets/before-invoice-generator.png) | ![After — Invoice Generator](./pr6-assets/after-invoice-generator.png) |

---

### Desktop Workbench — Capability Badges & Search Parity
- **Added:** Capability badge chips from `tools/catalog.js` on every Desktop card (`Edit text`, `Sign`, `Forms`, `Payment QR`, `On-device AI`, `Print sheet`, etc.) + badge search indexing in both Desktop dashboard and `Ctrl+K` switcher.

| Before | After |
|---|---|
| ![Before — Desktop Workbench](./pr6-assets/before-desktop-dashboard.png) | ![After — Desktop Workbench](./pr6-assets/after-desktop-dashboard.png) |

---

### Additional Upgrades (Verified in E2E Tests)
- **Passport & ID Photo Maker:** Warm persistent AI cutout worker, **Auto-frame head** from the `u2netp` mask, **300 DPI Kiosk JPG** 4×6 print-sheet export (`1800 × 1200 px`), and Singapore & Brazil presets.
- **Batch Workspace:** Warm QPDF/worker session reuse across the queue, `OffscreenCanvas` worker image encoding, and **Unlock PDF (remove password)** batch action.

---

## 3. Verification Matrix
- `npm test`, `npm run build`, `npm run desktop:frontend`
- New `tests/perf-and-upgrades.mjs` (Chrome)
- Full regression: `unlock-pdf.mjs`, `invoice-generator.mjs`, `passport-photo-maker.mjs`, `protect-pdf.mjs`, `reduce-pdf-size.mjs`, `background-remover.mjs`, `qr-pdf.mjs`, `hub.mjs`, and `tool-web-headers.mjs`
