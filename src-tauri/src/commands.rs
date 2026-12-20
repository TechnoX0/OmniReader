use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::archive::{open_zip, read_entry};
use crate::store::{now, Book, Bookmark, Kind, LibraryData, Status, Store};
use crate::{comic, epub};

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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreSummary {
    pub matched: usize,
    pub unmatched: usize,
    pub bookmarks: usize,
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

/// Decides what a file is by looking inside it, not by trusting its name.
fn sniff(path: &Path) -> Result<Kind, String> {
    let mut head = [0u8; 8];
    let n = File::open(path)
        .and_then(|mut f| f.read(&mut head))
        .map_err(|e| format!("Couldn't read the file: {e}"))?;
    let head = &head[..n];
    if head.starts_with(b"Rar!") {
        return Err("RAR comics (CBR) aren't supported yet. Convert the file to CBZ first.".into());
    }
    if head.starts_with(b"7z") {
        return Err("7z comics (CB7) aren't supported yet. Convert the file to CBZ first.".into());
    }
    if !head.starts_with(b"PK") {
        return Err("This isn't an EPUB or CBZ file".into());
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

fn import_one(app: &AppHandle, store: &Store, raw: &str) -> Result<(Book, bool), String> {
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
        let mut zip = open_zip(&tmp)?;
        let id = uuid::Uuid::new_v4().to_string();
        let fallback_title = name_hint(raw);

        let (title, author, cover_entry, pages, rtl) = match kind {
            Kind::Epub => {
                let p = epub::parse(&mut zip)?;
                (p.title, p.author, p.cover, None, false)
            }
            Kind::Cbz => {
                let p = comic::parse(&mut zip)?;
                let first = p.pages.first().cloned();
                (p.title, p.author, first, Some(p.pages.len() as u32), p.rtl)
            }
        };

        // A missing cover is not worth failing the import for
        let cover = cover_entry.and_then(|entry| {
            let bytes = read_entry(&mut zip, &entry).ok()?;
            let ext = entry.rsplit('.').next().unwrap_or("jpg").to_ascii_lowercase();
            let name = format!("{id}.{ext}");
            fs::write(store.covers_dir().join(&name), bytes).ok()?;
            Some(name)
        });
        drop(zip);

        let file = format!("{id}.{}", kind.extension());
        fs::rename(&tmp, store.books_dir().join(&file))
            .map_err(|e| format!("Couldn't store the file: {e}"))?;

        Ok(Book {
            id,
            hash: hash.clone(),
            title: title.filter(|t| !t.is_empty()).unwrap_or(fallback_title),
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

#[tauri::command]
pub fn list_library(store: State<'_, Store>) -> LibraryData {
    store.lock().clone()
}

#[tauri::command(async)]
pub fn import_books(app: AppHandle, store: State<'_, Store>, paths: Vec<String>) -> Vec<ImportResult> {
    paths
        .into_iter()
        .map(|source| match import_one(&app, &store, &source) {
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
    serde_json::to_string_pretty(&json!({
        "app": "omnireader", "version": 1, "exportedAt": now(),
        "books": books, "bookmarks": marks, "settings": settings,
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
struct Backup {
    app: String,
    #[serde(default)]
    books: Vec<BackupBook>,
    #[serde(default)]
    bookmarks: Vec<BackupMark>,
    #[serde(default)]
    settings: Option<Value>,
}

#[tauri::command]
pub fn restore_backup(store: State<'_, Store>, json: String) -> Result<RestoreSummary, String> {
    let backup: Backup = serde_json::from_str(&json).map_err(|_| "That isn't a OmniReader backup file".to_string())?;
    if backup.app != "omnireader" {
        return Err("That isn't a OmniReader backup file".into());
    }
    let mut data = store.lock();
    let (mut matched, mut unmatched, mut added_marks) = (0, 0, 0);

    for saved in backup.books {
        match data.books.iter_mut().find(|b| b.hash == saved.hash) {
            Some(book) => {
                matched += 1;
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
    store.save(&data)?;
    Ok(RestoreSummary { matched, unmatched, bookmarks: added_marks, settings: backup.settings })
}

/// Safe file name for a cover: no folders, no tricks.
pub fn cover_path(store: &Store, name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.contains(['/', '\\']) || name.contains("..") {
        return None;
    }
    Some(store.covers_dir().join(name))
}
