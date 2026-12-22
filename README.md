# HueKit

HueKit is a multi-tool web app. The home page at `/` lists and filters tools; HuePDF lives at `/tools/hue-pdf/` as its own top-level page. The initial HuePDF editor is based on the verified standalone source revision `ab5e3b7` from [Hue-PDF](https://github.com/ahmadalisaim/Hue-PDF). The original project and live site are separate.

HuePDF runs PDF operations in the browser. The hub does not add a PDF upload service, an iframe, remote analytics, or a backend. The existing editor supports file selection and drag and drop, page-scoped color replacement, a text-only option, preview/fullscreen, export, and print.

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

## Add a tool

Give each tool its own directory in `tools/` with an `index.html`. Register the route in `tools/catalog.js` and add it to the build inputs in `vite.config.js`. Keep tool-specific file handling and styles inside the tool's own page; verify local and production navigation and check the new tool at a mobile width before publishing.

## PDF Editor

Open **PDF Editor** from the HueKit catalog or visit `/tools/pdf-editor/`. Open a local PDF (up to 100 MB), choose a markup tool, then drag the new mark into position. Drag its lower-right handle to resize, or focus the page and use the arrow keys to nudge. Move between pages, zoom, undo/redo, and download an edited copy. Typed/drawn signatures and PNG/JPEG images are supported.

Everything runs locally in the browser. The original page content is retained; new marks are embedded as transparent images. This is not a native text rewriter, secure redaction tool, certificate signer, or interactive form designer. Password-protected files are unsupported. Saving can invalidate existing digital signatures. Unsaved marks are discarded when the tab closes.

With the dev server running, run `node tests/pdf-editor.mjs http://127.0.0.1:5175/` (adjust the port as needed) to test on desktop and mobile layouts.