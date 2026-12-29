# HueKit Desktop (Windows x64)

HueKit Desktop is a Rust/Tauri 2 application with a bundled WebView2 frontend, not a shortcut to GitHub Pages. It includes HuePDF, PDF Editor, Document Scanner, Reduce PDF Size, Merge PDF & Images, PDF Converter, Split PDF, Image Toolkit, Remove Background, QR Code Generator, and Password Protect PDF. The existing document-processing engines stay shared with the web edition rather than being rewritten in Rust. Fonts, PDF workers, the English OCR model, and the conversion resources ship with the application.

## Install

Download the x64 setup EXE from **Releases**. The NSIS installer installs for the current Windows user. Microsoft Edge WebView2 Runtime is required; the installer can download it if it is missing. Once installed, processing works locally. The setup EXE does not have a Windows Authenticode certificate, so Windows may show a SmartScreen warning. Check the SHA-256 against the separate checksum before a manual installation. The app updater separately verifies its own Tauri signatures. Follow your organization’s policy on unsigned applications. A camera is optional; Windows camera permission is required for capture. Importing photos works without a camera.

## Use

Use the desktop workbench, not a web landing page: its permanent left rail groups the tools by task, the dashboard has a searchable tool library, and the compact top bar shows the current tool and workspace theme. Use the sidebar button at the left of the top bar to collapse it to icons on wider displays. Your choice is remembered across tools and restarts. Narrow windows automatically use the icon rail. Press **Ctrl+K** anywhere to switch tools. The rail, dashboard, theme, and command palette remain mounted while the selected tool opens in its own local pane. Export before switching; an imported file triggers a leave warning. Closing the pane releases its camera tracks, document and workers. Use the normal file chooser or drag supported files into the app. Download is always user-initiated. PDF data is handled locally with the same editing and format limitations as the web tools. Windows print dialogs, camera selection, and download behavior depend on the installed WebView2 Runtime and OS settings.

**Invoices on Windows:** Download PDF opens a native Save As dialog for the current invoice or receipt (up to 32 MiB). Cancel keeps your work. Windows asks before replacing an existing PDF; HueKit only writes to the selected file. The website continues to use browser downloads.

## Workbench shortcuts and file drops

Drop PDFs or images from Windows Explorer on the workbench to choose a compatible tool. In an open tool, a compatible drop goes to the same importer as its file chooser. Dropping incompatible files offers other matching tools, and switching away from existing work requires confirmation. QR Code Generator uses typed content, not document imports. No general filesystem access is granted for file drops.

**Ctrl+O** opens the current tool's file chooser (or lets you select files then a tool on the workbench); **Ctrl+K** switches tools; **F6** moves focus between navigation and the tool. A slim top-bar indicator reflects running local operations, with step counts when reported by the tool. Use the workbench categories, pin button, Favorites or Recent to find tools.

## Build and check

Prerequisites: Windows x64, Rust stable (MSVC), Visual Studio C++ Build Tools, a Windows SDK, Node.js compatible with this repo's Vite version, npm, and WebView2.

    npm ci
    npm test
    .\desktop\signing.ps1 -Action Build
    node desktop/smoke.mjs src-tauri/target/release/huekit-desktop.exe

Installer output: `src-tauri/target/release/bundle/nsis/`. The frontend build writes to `desktop-dist/`, separate from the website’s `dist/`. The normal build does not enable remote debugging. The optional smoke test launches an isolated, temporary WebView2 profile for synthetic documents; it does not read your browser profile. No global Tauri CLI install is necessary. For packaging, use the committed npm and Cargo locks.

## Software updates

Starting in desktop 0.1.2, use **Check for updates** in the top bar. The app contacts its GitHub Releases feed only when asked. Save or export any open documents before choosing **Download and install**: on Windows, installation closes the app and can restart it. Versions 0.1.0 and 0.1.1 need one manual upgrade to 0.1.2 or newer. A network connection is required to check or download updates, not to use the document tools.

Maintainers: see [Signing and recovery](./SIGNING.md) to create a signed distributable. Never store release credentials in this repository.
