# OmniReader

An offline reader for EPUB books and CBZ comics, built with Tauri 2 (Rust) and React. Desktop and Android from one codebase.

## Run it

```powershell
npm install
npm run tauri dev
```

Rust tests (EPUB, comic and library logic):

```powershell
cd src-tauri
cargo test
```

## Android

The Android project is generated in `src-tauri/gen/android`. On this machine the SDK and NDK are under `%LOCALAPPDATA%\Android\Sdk`; set them for the shell before building:

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = (Get-ChildItem "$env:ANDROID_HOME\ndk" -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
npm run tauri android dev
```

Gradle 8 can't run on JDK 25. If the build complains, point `JAVA_HOME` at Android Studio's bundled JDK (`C:\Program Files\Android\Android Studio\jbr`) for that shell. The OmniApp project's `scripts/android.ps1` does the same.

## Releases and updates

`npm run release -- patch` publishes a version; the desktop app then offers it as "Update available". Setup and details: [docs/releasing.md](docs/releasing.md) and [cloudflare/README.md](cloudflare/README.md).

## Toolchain notes

- Rust 1.89 is installed, and the newest Tauri crates need 1.92 or later. `src-tauri/.cargo/config.toml` makes Cargo choose versions that work with the installed Rust, and `Cargo.lock` is committed. The `@tauri-apps/*` npm packages are pinned to match the Rust crates (the Tauri CLI rejects mismatches). If you upgrade Rust, update both together.

## How it works

- `src-tauri/src/epub.rs`, `comic.rs`: read an EPUB (metadata, cover, reading order, contents) or a CBZ (pages, `ComicInfo.xml`).
- `src-tauri/src/store.rs`: the library, progress and bookmarks, saved as `library.json` in the app data folder. Imported files are copied into the app's own folder and identified by a SHA-256 hash (used for duplicate detection and for matching books when a backup is restored).
- `src-tauri/src/lib.rs`: a `book://` protocol serves chapters, images and comic pages straight from the archive, so the web view loads a book like a small website.
- `src/components/EpubReader.tsx`: renders each chapter in a sandboxed frame, with pages (CSS columns) or scroll layout and the reader's own typography and themes.
- `src/components/ComicReader.tsx`: single-page viewer with fit modes, zoom, right-to-left, and preloading.

## Not done yet

- CBR (RAR) and CB7 comics are rejected with a message. RAR needs a native library, which has to be checked for Android first.
- Two-page spreads, vertical comic scroll, highlights, in-book search, collections, folder watching, sync, text-to-speech.
- The Android build has not been run yet, and phones don't self-update yet (that needs the Android release flow).
