use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::archive::{open_zip, read_entry};
use crate::store::{now, Book, Bookmark, Highlight, Kind, LibraryData, Status, Store};
use crate::{comic, epub, series};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub source: String,
    /// "imported", "duplicate" or "error"
    pub status: &'static str,
    pub book: Option<Book>,
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubInfo {
    pub spine: Vec<String>,
    pub toc: Vec<epub::TocItem>,
}

/// What a book's file says about it, read when the shelf shows it
#[derive(Serialize, Default)]
pub struct BookDetails {
    pub description: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreSummary {
    pub matched: usize,
    pub unmatched: usize,
    pub bookmarks: usize,
    pub highlights: usize,
    pub settings: Option<Value>,
}

/// A readable title from whatever the file picker gave us (a path, or an
/// Android content link whose last part holds the name).
fn name_hint(raw: &str) -> String {
    let decoded = percent_encoding::percent_decode_str(raw).decode_utf8_lossy().into_owned();
    let last = decoded.rsplit(['/', '\\', ':']).next().unwrap_or("").to_string();
    match last.rsplit_once('.') {
        Some((stem, ext)) if ext.len() <= 5 && !stem.is_empty() => stem.to_string(),
        _ => last,
    }
}

/// What the book is part of: what the file says, or else what its title suggests.
/// An empty name means it is not part of a series.
fn series_for(said: (Option<String>, Option<f32>), title: &str) -> (String, Option<f32>) {
    let guess = series::from_title(title);
    match said {
        (Some(name), index) => (name, index.or_else(|| guess.and_then(|g| g.1))),
        _ => guess.unwrap_or_default(),
    }
}

/// Books added before series or lengths were read get theirs now, once
fn fill_in_details(store: &Store) {
    let missing: Vec<(String, String, Kind, String)> = store
        .lock()
        .books
        .iter()
        .filter(|b| b.series.is_none() || (b.kind == Kind::Epub && b.length.is_none()))
        .map(|b| (b.id.clone(), b.file.clone(), b.kind, b.title.clone()))
        .collect();
    if missing.is_empty() {
        return;
    }
    // Files are read without holding the lock
    let found: Vec<(String, (String, Option<f32>), u64)> = missing
        .into_iter()
        .map(|(id, file, kind, title)| {
            let path = store.books_dir().join(file);
            let mut length = 0;
            let said = match kind {
                Kind::Epub => open_zip(&path).and_then(|mut z| epub::parse(&mut z)).map(|p| {
                    length = p.length;
                    (p.series, p.series_index)
                }),
                Kind::Cbz => open_zip(&path).and_then(|mut z| comic::parse(&mut z)).map(|p| (p.series, p.series_index)),
                Kind::Pdf => Ok((None, None)),
            };
            (id, series_for(said.unwrap_or_default(), &title), length)
        })
        .collect();
    let mut data = store.lock();
    for (id, (name, index), length) in found {
        let Some(book) = data.books.iter_mut().find(|b| b.id == id) else { continue };
        if book.series.is_none() {
            book.series = Some(name);
            book.series_index = index;
        }
        // A book that can't be read counts as 0, so it isn't tried again every time
        if book.kind == Kind::Epub && book.length.is_none() {
            book.length = Some(length);
        }
    }
    let _ = store.save(&data);
}

/// Decides what a file is by looking inside it, not by trusting its name.
fn sniff(path: &Path) -> Result<Kind, String> {
    let mut head = [0u8; 8];
    let n = File::open(path)
        .and_then(|mut f| f.read(&mut head))
        .map_err(|e| format!("Couldn't read the file: {e}"))?;
    let head = &head[..n];
    if head.starts_with(b"%PDF") {
        return Ok(Kind::Pdf);
    }
    if head.starts_with(b"Rar!") {
        // A CBR becomes a CBZ in place, then is read like any other comic
        crate::rar::to_cbz(path)?;
        return sniff(path);
    }
    if head.starts_with(b"7z") {
        return Err("7z comics (CB7) aren't supported yet. Convert the file to CBZ first.".into());
    }
    if !head.starts_with(b"PK") {
        return Err("This isn't an EPUB, PDF or CBZ file".into());
    }
    let mut zip = open_zip(path)?;
    if zip.index_for_name("META-INF/container.xml").is_some() {
        return Ok(Kind::Epub);
    }
    if !comic::list_pages(&mut zip).is_empty() {
        return Ok(Kind::Cbz);
    }
    Err("This archive has no book text or comic pages".into())
}

/// `name` is the file's own name, where the path doesn't carry it (Android content links)
fn import_one(app: &AppHandle, store: &Store, raw: &str, name: Option<&str>) -> Result<(Book, bool), String> {
    let file_path: FilePath = raw.parse().map_err(|_| "That file path isn't valid".to_string())?;
    let mut options = OpenOptions::new();
    options.read(true);
    let mut source = app
        .fs()
        .open(file_path, options)
        .map_err(|e| format!("Couldn't open the file: {e}"))?;

    // Copy into the app's folder while hashing, so a duplicate is caught without a second read
    let tmp = store.books_dir().join(format!("tmp-{}", uuid::Uuid::new_v4()));
    let mut hasher = Sha256::new();
    {
        let mut out = File::create(&tmp).map_err(|e| format!("Couldn't copy the file: {e}"))?;
        let mut buf = vec![0u8; 256 * 1024];
        loop {
            let n = source.read(&mut buf).map_err(|e| format!("Couldn't read the file: {e}"))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
            out.write_all(&buf[..n]).map_err(|e| format!("Couldn't copy the file: {e}"))?;
        }
    }
    let hash = format!("{:x}", hasher.finalize());

    if let Some(existing) = store.lock().books.iter().find(|b| b.hash == hash) {
        let existing = existing.clone();
        let _ = fs::remove_file(&tmp);
        return Ok((existing, true));
    }

    let result = (|| -> Result<Book, String> {
        let kind = sniff(&tmp)?;
        let id = uuid::Uuid::new_v4().to_string();
        let fallback_title = name_hint(name.filter(|n| !n.is_empty()).unwrap_or(raw));

        let mut length = None;
        let (title, author, cover, pages, rtl, said) = if kind == Kind::Pdf {
            // The app reads a PDF's title, page count and cover itself, then calls finish_pdf
            (None, None, None, None, false, (None, None))
        } else {
            let mut zip = open_zip(&tmp)?;
            let (title, author, cover_entry, pages, rtl, said) = if kind == Kind::Epub {
                let p = epub::parse(&mut zip)?;
                length = Some(p.length);
                (p.title, p.author, p.cover, None, false, (p.series, p.series_index))
            } else {
                let p = comic::parse(&mut zip)?;
                let first = p.pages.first().cloned();
                (p.title, p.author, first, Some(p.pages.len() as u32), p.rtl, (p.series, p.series_index))
            };
            // A missing cover is not worth failing the import for
            let cover = cover_entry.and_then(|entry| {
                let bytes = read_entry(&mut zip, &entry).ok()?;
                let ext = entry.rsplit('.').next().unwrap_or("jpg").to_ascii_lowercase();
                let name = format!("{id}.{ext}");
                fs::write(store.covers_dir().join(&name), bytes).ok()?;
                Some(name)
            });
            (title, author, cover, pages, rtl, said)
        };
        let title = title.filter(|t| !t.is_empty()).unwrap_or(fallback_title);
        let (series, series_index) = series_for(said, &title);

        let file = format!("{id}.{}", kind.extension());
        fs::rename(&tmp, store.books_dir().join(&file))
            .map_err(|e| format!("Couldn't store the file: {e}"))?;

        Ok(Book {
            id,
            hash: hash.clone(),
            title,
            author: author.unwrap_or_default(),
            kind,
            file,
            cover,
            added: now(),
            last_read: None,
            status: Status::Planned,
            progress: 0.0,
            position: None,
            pages,
            rtl,
            series: Some(series),
            series_index,
            length,
        })
    })();

    match result {
        Ok(book) => {
            let mut data = store.lock();
            data.books.push(book.clone());
            store.save(&data)?;
            Ok((book, false))
        }
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            Err(e)
        }
    }
}

#[tauri::command(async)]
pub fn list_library(store: State<'_, Store>) -> LibraryData {
    fill_in_details(&store);
    store.lock().clone()
}

#[tauri::command(async)]
pub fn import_books(
    app: AppHandle,
    store: State<'_, Store>,
    paths: Vec<String>,
    names: Option<Vec<Option<String>>>,
) -> Vec<ImportResult> {
    let names = names.unwrap_or_default();
    paths
        .into_iter()
        .enumerate()
        .map(|(i, source)| match import_one(&app, &store, &source, names.get(i).and_then(|n| n.as_deref())) {
            Ok((book, duplicate)) => ImportResult {
                source,
                status: if duplicate { "duplicate" } else { "imported" },
                book: Some(book),
                error: None,
            },
            Err(error) => ImportResult { source, status: "error", book: None, error: Some(error) },
        })
        .collect()
}

/// What the app worked out from a PDF after it was added: how long it is, what it is called and
/// what its first page looks like
#[tauri::command]
pub fn finish_pdf(
    store: State<'_, Store>,
    id: String,
    pages: u32,
    title: Option<String>,
    author: Option<String>,
    cover: Option<Vec<u8>>,
) -> Result<(), String> {
    let mut data = store.lock();
    let book = data.books.iter_mut().find(|b| b.id == id).ok_or("That book isn't in your library")?;
    if book.kind != Kind::Pdf {
        return Err("That book isn't a PDF".into());
    }
    book.pages = Some(pages);
    if let Some(title) = title.filter(|t| !t.trim().is_empty()) {
        book.title = title.trim().to_string();
        // The file's own title may say more about a series than its name did
        if let Some((name, index)) = series::from_title(&book.title) {
            book.series = Some(name);
            book.series_index = index;
        }
    }
    if let Some(author) = author.filter(|a| !a.trim().is_empty()) {
        book.author = author.trim().to_string();
    }
    // Only a small JPEG is taken as a cover
    if let Some(bytes) = cover.filter(|b| b.starts_with(&[0xFF, 0xD8]) && b.len() < 2_000_000) {
        let name = format!("{}.jpg", book.id);
        if fs::write(store.covers_dir().join(&name), bytes).is_ok() {
            book.cover = Some(name);
        }
    }
    store.save(&data)
}

#[tauri::command]
pub fn remove_book(store: State<'_, Store>, id: String) -> Result<(), String> {
    let mut data = store.lock();
    if let Some(pos) = data.books.iter().position(|b| b.id == id) {
        let book = data.books.remove(pos);
        let _ = fs::remove_file(store.books_dir().join(&book.file));
        if let Some(cover) = &book.cover {
            let _ = fs::remove_file(store.covers_dir().join(cover));
        }
    }
    data.bookmarks.retain(|b| b.book_id != id);
    data.highlights.retain(|h| h.book_id != id);
    store.save(&data)
}

/// Fixes what the file got wrong. An empty series takes the book out of its series.
#[tauri::command]
pub fn update_book_info(
    store: State<'_, Store>,
    id: String,
    title: String,
    author: String,
    series: String,
    series_index: Option<f32>,
) -> Result<Book, String> {
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("The title can't be empty".into());
    }
    let mut data = store.lock();
    let book = data.books.iter_mut().find(|b| b.id == id).ok_or("That book isn't in your library")?;
    book.title = title;
    book.author = author.trim().to_string();
    book.series = Some(series.trim().to_string());
    book.series_index = series_index.filter(|n| n.is_finite() && *n >= 0.0 && !series.trim().is_empty());
    let updated = book.clone();
    store.save(&data)?;
    Ok(updated)
}

/// Renames a series for all of its books at once, or with an empty name, splits it up
#[tauri::command]
pub fn rename_series(store: State<'_, Store>, ids: Vec<String>, name: String) -> Result<(), String> {
    let mut data = store.lock();
    for book in data.books.iter_mut().filter(|b| ids.contains(&b.id)) {
        book.series = Some(name.trim().to_string());
    }
    store.save(&data)
}

#[tauri::command]
pub fn set_status(store: State<'_, Store>, id: String, status: Status) -> Result<(), String> {
    let mut data = store.lock();
    if let Some(book) = data.books.iter_mut().find(|b| b.id == id) {
        book.status = status;
    }
    store.save(&data)
}

#[tauri::command]
pub fn set_rtl(store: State<'_, Store>, id: String, rtl: bool) -> Result<(), String> {
    let mut data = store.lock();
    if let Some(book) = data.books.iter_mut().find(|b| b.id == id) {
        book.rtl = rtl;
    }
    store.save(&data)
}

#[tauri::command]
pub fn save_progress(store: State<'_, Store>, id: String, progress: f32, position: Value) -> Result<(), String> {
    let mut data = store.lock();
    if let Some(book) = data.books.iter_mut().find(|b| b.id == id) {
        book.progress = progress.clamp(0.0, 1.0);
        book.position = Some(position);
        book.last_read = Some(now());
        if book.progress >= 0.99 {
            book.status = Status::Completed;
        } else if book.status == Status::Planned || book.status == Status::Completed {
            // Reading a finished book again, or starting a planned one, puts it back in progress
            book.status = Status::Reading;
        }
    }
    store.save(&data)
}

#[tauri::command(async)]
pub fn epub_info(store: State<'_, Store>, id: String) -> Result<EpubInfo, String> {
    let (path, kind) = store.book_file(&id)?;
    if kind != Kind::Epub {
        return Err("That book isn't an EPUB".into());
    }
    let mut zip = open_zip(&path)?;
    let parsed = epub::parse(&mut zip)?;
    Ok(EpubInfo { spine: parsed.spine, toc: parsed.toc })
}

#[tauri::command(async)]
pub fn book_details(store: State<'_, Store>, id: String) -> Result<BookDetails, String> {
    let (path, kind) = store.book_file(&id)?;
    Ok(match kind {
        Kind::Epub => {
            let p = epub::parse(&mut open_zip(&path)?)?;
            BookDetails { description: p.description, tags: p.tags }
        }
        Kind::Cbz => {
            let p = comic::parse(&mut open_zip(&path)?)?;
            BookDetails { description: p.description, tags: p.tags }
        }
        Kind::Pdf => BookDetails::default(),
    })
}

#[tauri::command(async)]
pub fn comic_pages(store: State<'_, Store>, id: String) -> Result<Vec<String>, String> {
    let (path, kind) = store.book_file(&id)?;
    if kind != Kind::Cbz {
        return Err("That book isn't a comic".into());
    }
    let mut zip = open_zip(&path)?;
    Ok(comic::list_pages(&mut zip))
}

#[tauri::command]
pub fn add_bookmark(
    store: State<'_, Store>,
    book_id: String,
    label: String,
    progress: f32,
    position: Value,
) -> Result<Bookmark, String> {
    let mark = Bookmark {
        id: uuid::Uuid::new_v4().to_string(),
        book_id,
        label,
        progress,
        position,
        created: now(),
    };
    let mut data = store.lock();
    data.bookmarks.push(mark.clone());
    store.save(&data)?;
    Ok(mark)
}

#[tauri::command]
pub fn remove_bookmark(store: State<'_, Store>, id: String) -> Result<(), String> {
    let mut data = store.lock();
    data.bookmarks.retain(|b| b.id != id);
    store.save(&data)
}

#[tauri::command]
pub fn add_highlight(
    store: State<'_, Store>,
    book_id: String,
    spine: u32,
    start: u32,
    end: u32,
    text: String,
    note: String,
) -> Result<Highlight, String> {
    if end <= start {
        return Err("Nothing is selected".into());
    }
    let mut data = store.lock();
    if !data.books.iter().any(|b| b.id == book_id) {
        return Err("That book isn't in your library".into());
    }
    let mark = Highlight {
        id: uuid::Uuid::new_v4().to_string(),
        book_id,
        spine,
        start,
        end,
        text: text.chars().take(600).collect(),
        note,
        created: now(),
    };
    data.highlights.push(mark.clone());
    store.save(&data)?;
    Ok(mark)
}

#[tauri::command]
pub fn set_highlight_note(store: State<'_, Store>, id: String, note: String) -> Result<(), String> {
    let mut data = store.lock();
    if let Some(h) = data.highlights.iter_mut().find(|h| h.id == id) {
        h.note = note;
    }
    store.save(&data)
}

#[tauri::command]
pub fn remove_highlight(store: State<'_, Store>, id: String) -> Result<(), String> {
    let mut data = store.lock();
    data.highlights.retain(|h| h.id != id);
    store.save(&data)
}

/// Adds time spent reading to a day. The page names the day, so it is the reader's own local date.
#[tauri::command]
pub fn add_reading_time(store: State<'_, Store>, day: String, seconds: u64) -> Result<(), String> {
    let valid = day.len() == 10 && day.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() });
    if !valid || seconds == 0 || seconds > 6 * 3600 {
        return Ok(());
    }
    let mut data = store.lock();
    *data.reading_days.entry(day).or_insert(0) += seconds;
    store.save(&data)
}

/// Looks through a folder (and the folders inside it) for books that haven't been added yet.
/// Only new or changed files are read, so scanning a big folder again is quick.
#[tauri::command(async)]
pub fn scan_folder(app: AppHandle, store: State<'_, Store>, path: String) -> Result<Vec<ImportResult>, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err("That folder can't be found".into());
    }
    let mut found: Vec<(PathBuf, String)> = Vec::new();
    let mut stack = vec![(root, 0u8)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let p = entry.path();
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_dir() {
                if depth < 6 && !entry.file_name().to_string_lossy().starts_with('.') {
                    stack.push((p, depth + 1));
                }
            } else if p
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| matches!(e.to_ascii_lowercase().as_str(), "epub" | "cbz" | "cbr" | "pdf"))
                .unwrap_or(false)
            {
                let modified = meta.modified().ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
                found.push((p.clone(), format!("{}|{}|{}", p.display(), meta.len(), modified)));
            }
            if found.len() >= 5000 {
                break;
            }
        }
    }

    let mut results = Vec::new();
    for (file, key) in found {
        if store.lock().scanned.contains(&key) {
            continue;
        }
        let source = file.to_string_lossy().into_owned();
        let result = match import_one(&app, &store, &source, None) {
            Ok((book, true)) => ImportResult { source, status: "duplicate", book: Some(book), error: None },
            Ok((book, false)) => ImportResult { source, status: "imported", book: Some(book), error: None },
            Err(error) => ImportResult { source, status: "error", book: None, error: Some(error) },
        };
        {
            let mut data = store.lock();
            data.scanned.insert(key);
            store.save(&data)?;
        }
        if result.status != "duplicate" {
            results.push(result);
        }
    }
    Ok(results)
}

/// Everything about the reader's own state that's worth keeping, without the
/// book files themselves. Books are matched again by their hash on restore.
#[tauri::command]
pub fn export_backup(store: State<'_, Store>, settings: Value) -> String {
    let data = store.lock();
    let books: Vec<Value> = data
        .books
        .iter()
        .map(|b| {
            json!({
                "hash": b.hash, "title": b.title, "author": b.author, "status": b.status,
                "progress": b.progress, "position": b.position, "lastRead": b.last_read, "rtl": b.rtl,
                "series": b.series, "seriesIndex": b.series_index,
            })
        })
        .collect();
    let marks: Vec<Value> = data
        .bookmarks
        .iter()
        .filter_map(|m| {
            let hash = data.books.iter().find(|b| b.id == m.book_id)?.hash.clone();
            Some(json!({
                "bookHash": hash, "label": m.label, "progress": m.progress,
                "position": m.position, "created": m.created,
            }))
        })
        .collect();
    let highlights: Vec<Value> = data
        .highlights
        .iter()
        .filter_map(|h| {
            let hash = data.books.iter().find(|b| b.id == h.book_id)?.hash.clone();
            Some(json!({
                "bookHash": hash, "spine": h.spine, "start": h.start, "end": h.end,
                "text": h.text, "note": h.note, "created": h.created,
            }))
        })
        .collect();
    serde_json::to_string_pretty(&json!({
        "app": "omnireader", "version": 1, "exportedAt": now(),
        "books": books, "bookmarks": marks, "highlights": highlights,
        "readingDays": data.reading_days, "settings": settings,
    }))
    .unwrap_or_default()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupBook {
    hash: String,
    status: Status,
    #[serde(default)]
    progress: f32,
    #[serde(default)]
    position: Option<Value>,
    #[serde(default)]
    last_read: Option<u64>,
    #[serde(default)]
    rtl: bool,
    #[serde(default)]
    series: Option<String>,
    #[serde(default)]
    series_index: Option<f32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupMark {
    book_hash: String,
    label: String,
    progress: f32,
    position: Value,
    created: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupHighlight {
    book_hash: String,
    spine: u32,
    start: u32,
    end: u32,
    #[serde(default)]
    text: String,
    #[serde(default)]
    note: String,
    created: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Backup {
    app: String,
    #[serde(default)]
    highlights: Vec<BackupHighlight>,
    #[serde(default)]
    reading_days: std::collections::BTreeMap<String, u64>,
    #[serde(default)]
    books: Vec<BackupBook>,
    #[serde(default)]
    bookmarks: Vec<BackupMark>,
    #[serde(default)]
    settings: Option<Value>,
}

#[tauri::command]
pub fn restore_backup(store: State<'_, Store>, json: String) -> Result<RestoreSummary, String> {
    let backup: Backup = serde_json::from_str(&json).map_err(|_| "That isn't an OmniReader backup file".to_string())?;
    if backup.app != "omnireader" {
        return Err("That isn't an OmniReader backup file".into());
    }
    let mut data = store.lock();
    let (mut matched, mut unmatched, mut added_marks, mut added_highlights) = (0, 0, 0, 0);

    for saved in backup.books {
        match data.books.iter_mut().find(|b| b.hash == saved.hash) {
            Some(book) => {
                matched += 1;
                // Older backups don't carry series, and leave them as they are
                if saved.series.is_some() {
                    book.series = saved.series;
                    book.series_index = saved.series_index;
                }
                // The more recently read copy wins
                if saved.last_read.unwrap_or(0) >= book.last_read.unwrap_or(0) {
                    book.status = saved.status;
                    book.progress = saved.progress;
                    book.position = saved.position;
                    book.last_read = saved.last_read;
                    book.rtl = saved.rtl;
                }
            }
            None => unmatched += 1,
        }
    }
    for mark in backup.bookmarks {
        let Some(book_id) = data.books.iter().find(|b| b.hash == mark.book_hash).map(|b| b.id.clone()) else {
            continue;
        };
        let exists = data
            .bookmarks
            .iter()
            .any(|m| m.book_id == book_id && m.created == mark.created && m.label == mark.label);
        if !exists {
            data.bookmarks.push(Bookmark {
                id: uuid::Uuid::new_v4().to_string(),
                book_id,
                label: mark.label,
                progress: mark.progress,
                position: mark.position,
                created: mark.created,
            });
            added_marks += 1;
        }
    }
    for h in backup.highlights {
        let Some(book_id) = data.books.iter().find(|b| b.hash == h.book_hash).map(|b| b.id.clone()) else {
            continue;
        };
        let exists = data
            .highlights
            .iter()
            .any(|x| x.book_id == book_id && x.spine == h.spine && x.start == h.start && x.end == h.end);
        if !exists {
            data.highlights.push(Highlight {
                id: uuid::Uuid::new_v4().to_string(),
                book_id,
                spine: h.spine,
                start: h.start,
                end: h.end,
                text: h.text,
                note: h.note,
                created: h.created,
            });
            added_highlights += 1;
        }
    }
    // Days can't be told apart from a second device's, so keep whichever total is larger
    for (day, secs) in backup.reading_days {
        let entry = data.reading_days.entry(day).or_insert(0);
        *entry = (*entry).max(secs);
    }
    store.save(&data)?;
    Ok(RestoreSummary {
        matched,
        unmatched,
        bookmarks: added_marks,
        highlights: added_highlights,
        settings: backup.settings,
    })
}

/// Safe file name for a cover: no folders, no tricks.
pub fn cover_path(store: &Store, name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.contains(['/', '\\']) || name.contains("..") {
        return None;
    }
    Some(store.covers_dir().join(name))
}
