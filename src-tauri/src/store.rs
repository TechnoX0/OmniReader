//! The library: books, progress and bookmarks, kept in one JSON file in the
//! app's data folder. Book files are copied into the app's own folder on
//! import, so they keep working whatever happens to the original.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Epub,
    Cbz,
    Pdf,
}

impl Kind {
    pub fn extension(self) -> &'static str {
        match self {
            Kind::Epub => "epub",
            Kind::Cbz => "cbz",
            Kind::Pdf => "pdf",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Reading,
    Planned,
    Completed,
    OnHold,
    Dropped,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    /// SHA-256 of the file: spots duplicates and matches books when restoring a backup
    pub hash: String,
    pub title: String,
    pub author: String,
    pub kind: Kind,
    /// File name inside the books folder
    pub file: String,
    /// File name inside the covers folder
    #[serde(default)]
    pub cover: Option<String>,
    pub added: u64,
    #[serde(default)]
    pub last_read: Option<u64>,
    pub status: Status,
    /// 0.0 to 1.0
    #[serde(default)]
    pub progress: f32,
    /// Where the reader stopped. Its shape belongs to the reader (EPUB or comic).
    #[serde(default)]
    pub position: Option<Value>,
    /// Number of pages (comics)
    #[serde(default)]
    pub pages: Option<u32>,
    /// Read right to left (comics)
    #[serde(default)]
    pub rtl: bool,
    /// The series it belongs to. Empty means none; missing means not worked out yet.
    #[serde(default)]
    pub series: Option<String>,
    /// Its number in the series
    #[serde(default)]
    pub series_index: Option<f32>,
    /// Unpacked size of an EPUB's chapters, which says how long it is. Missing means not worked out yet.
    #[serde(default)]
    pub length: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub book_id: String,
    pub label: String,
    pub progress: f32,
    pub position: Value,
    pub created: u64,
}

/// A passage the reader marked in an EPUB. `start` and `end` count characters of the chapter's text.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Highlight {
    pub id: String,
    pub book_id: String,
    pub spine: u32,
    pub start: u32,
    pub end: u32,
    /// The marked words, kept so the list reads without opening the book
    pub text: String,
    #[serde(default)]
    pub note: String,
    pub created: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct LibraryData {
    #[serde(default)]
    pub books: Vec<Book>,
    #[serde(default)]
    pub bookmarks: Vec<Bookmark>,
    #[serde(default)]
    pub highlights: Vec<Highlight>,
    /// Seconds spent reading on each day ("2026-12-21"), for the reading stats
    #[serde(default)]
    pub reading_days: BTreeMap<String, u64>,
    /// Files in the watched folder that were already looked at ("path|size|modified"), so a scan skips them
    #[serde(default)]
    pub scanned: BTreeSet<String>,
}

impl LibraryData {
    pub fn book_mut(&mut self, id: &str) -> Option<&mut Book> {
        self.books.iter_mut().find(|b| b.id == id)
    }
}

pub struct Store {
    pub dir: PathBuf,
    data: Mutex<LibraryData>,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

impl Store {
    pub fn new(dir: PathBuf) -> Store {
        let _ = fs::create_dir_all(dir.join("books"));
        let _ = fs::create_dir_all(dir.join("covers"));
        let file = dir.join("library.json");
        let data = match fs::read_to_string(&file) {
            Ok(text) => match serde_json::from_str::<LibraryData>(&text) {
                Ok(data) => data,
                Err(_) => {
                    // Keep the unreadable file instead of silently overwriting it
                    let _ = fs::copy(&file, dir.join(format!("library.broken-{}.json", now())));
                    LibraryData::default()
                }
            },
            Err(_) => LibraryData::default(),
        };
        Store { dir, data: Mutex::new(data) }
    }

    pub fn books_dir(&self) -> PathBuf {
        self.dir.join("books")
    }

    pub fn covers_dir(&self) -> PathBuf {
        self.dir.join("covers")
    }

    pub fn lock(&self) -> MutexGuard<'_, LibraryData> {
        self.data.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Writes the library to disk through a temporary file, so a crash
    /// halfway never leaves a half-written library behind.
    pub fn save(&self, data: &LibraryData) -> Result<(), String> {
        let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
        let tmp = self.dir.join("library.json.tmp");
        fs::write(&tmp, json).map_err(|e| format!("Couldn't save the library: {e}"))?;
        fs::rename(&tmp, self.dir.join("library.json"))
            .map_err(|e| format!("Couldn't save the library: {e}"))
    }

    pub fn book_file(&self, id: &str) -> Result<(PathBuf, Kind), String> {
        let data = self.lock();
        let book = data.books.iter().find(|b| b.id == id).ok_or("That book isn't in your library")?;
        Ok((self.books_dir().join(&book.file), book.kind))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_and_reloads() {
        let dir = std::env::temp_dir().join(format!("omnireader-store-{}", uuid::Uuid::new_v4()));
        let store = Store::new(dir.clone());
        {
            let mut data = store.lock();
            data.books.push(Book {
                id: "a".into(),
                hash: "h".into(),
                title: "T".into(),
                author: "A".into(),
                kind: Kind::Epub,
                file: "a.epub".into(),
                cover: None,
                added: 1,
                last_read: None,
                status: Status::OnHold,
                progress: 0.5,
                position: Some(serde_json::json!({"spine": 2})),
                pages: None,
                rtl: false,
                series: None,
                series_index: None,
                length: None,
            });
            store.save(&data).unwrap();
        }
        let again = Store::new(dir);
        let data = again.lock();
        assert_eq!(data.books.len(), 1);
        assert_eq!(data.books[0].status, Status::OnHold);
        assert_eq!(data.books[0].position.as_ref().unwrap()["spine"], 2);
    }
}
