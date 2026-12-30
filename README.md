# OmniReader

An offline reader for EPUB and PDF books and CBZ comics, built with Tauri 2 (Rust) and React. Desktop and Android from one codebase.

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

The Android project is generated in `src-tauri/gen/android`. The scripts set up Android Studio's JDK, the SDK and the NDK for one run (nothing global changes):

```powershell
npm run android:dev        # run on a connected phone or emulator
npm run android:build      # debug APK for 64-bit phones
npm run android:keystore   # once: creates the key that signs releases
npm run android:release    # signed, smaller APK for installing
```

## Releases and updates

`npm run release -- patch` publishes a version; the desktop app and the phone app then offer it as "Update available". Setup and details: [docs/releasing.md](docs/releasing.md) and [cloudflare/README.md](cloudflare/README.md).

## Toolchain notes

- Rust 1.89 is installed, and the newest Tauri crates need 1.92 or later. `src-tauri/.cargo/config.toml` makes Cargo choose versions that work with the installed Rust, and `Cargo.lock` is committed. The `@tauri-apps/*` npm packages are pinned to match the Rust crates (the Tauri CLI rejects mismatches). If you upgrade Rust, update both together.

## How it works

- `src-tauri/src/epub.rs`, `comic.rs`: read an EPUB (metadata, cover, reading order, contents) or a CBZ (pages, `ComicInfo.xml`).
- `src-tauri/src/series.rs`: works out a book's series and number from its title, when the file doesn't say (EPUB and `ComicInfo.xml` details come first). Two or more books of one series are shown together (`src/lib/series.ts`).
- `src/components/Shelf.tsx`: the library as books on shelves. A spine takes its colour from the cover and its thickness from the book's length (`src/lib/spine.ts`); pressing one shows the summary and genres from the file.
- `src-tauri/src/store.rs`: the library, progress and bookmarks, saved as `library.json` in the app data folder. Imported files are copied into the app's own folder and identified by a SHA-256 hash (used for duplicate detection and for matching books when a backup is restored).
- `src-tauri/src/lib.rs`: a `book://` protocol serves chapters, images and comic pages straight from the archive, so the web view loads a book like a small website.
- `src/components/EpubReader.tsx`: renders each chapter in a sandboxed frame, with pages (CSS columns) or scroll layout and the reader's own typography and themes.
- `src/components/ComicReader.tsx`: the reader for anything made of pages (comics and PDFs): one page, two side by side or a long scroll, with zoom. `PdfPage.tsx` draws a PDF page and `lib/pdf.ts` opens the file.

## Not done yet

- PDFs are drawn page by page with [pdf.js](https://mozilla.github.io/pdf.js/); text in them can't be searched or highlighted yet, and password-locked ones are turned away.
- CB7 comics are rejected with a message. CBR works on desktop only (it is converted to CBZ when imported); phones show a message.
- Collections, sync, text-to-speech.
- Nothing has been tried on a real phone yet.
