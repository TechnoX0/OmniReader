//! Helpers shared by EPUB and comic (CBZ) files: both are zip archives.

use std::cmp::Ordering;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

use zip::ZipArchive;

pub type Zip = ZipArchive<BufReader<File>>;

pub fn open_zip(path: &Path) -> Result<Zip, String> {
    let file = File::open(path).map_err(|e| format!("Couldn't open the file: {e}"))?;
    // Listing an archive takes many small reads, so they are buffered: a long book has thousands of files
    ZipArchive::new(BufReader::new(file)).map_err(|e| format!("This file isn't a valid archive: {e}"))
}

/// Finds an entry by name. Falls back to a case-insensitive match, because
/// books written on case-insensitive systems sometimes disagree with themselves.
fn find_index(zip: &mut Zip, name: &str) -> Option<usize> {
    if let Some(i) = zip.index_for_name(name) {
        return Some(i);
    }
    let wanted = name.to_lowercase();
    (0..zip.len()).find(|&i| {
        zip.name_for_index(i)
            .map(|n| n.replace('\\', "/").to_lowercase() == wanted)
            .unwrap_or(false)
    })
}

pub fn read_entry(zip: &mut Zip, name: &str) -> Result<Vec<u8>, String> {
    let index = find_index(zip, name).ok_or_else(|| format!("'{name}' isn't in this file"))?;
    let mut entry = zip.by_index(index).map_err(|e| format!("Couldn't read '{name}': {e}"))?;
    let mut buf = Vec::with_capacity(entry.size().min(64 * 1024 * 1024) as usize);
    entry
        .read_to_end(&mut buf)
        .map_err(|e| format!("Couldn't read '{name}': {e}"))?;
    Ok(buf)
}

/// How big a file in the archive is once unpacked, or 0 if it isn't there
pub fn entry_size(zip: &mut Zip, name: &str) -> u64 {
    let Some(index) = find_index(zip, name) else { return 0 };
    zip.by_index_raw(index).map(|entry| entry.size()).unwrap_or(0)
}

pub fn read_text(zip: &mut Zip, name: &str) -> Result<String, String> {
    let bytes = read_entry(zip, name)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

pub fn mime_for(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "xhtml" | "html" | "htm" => "application/xhtml+xml",
        "css" => "text/css",
        "js" => "text/javascript",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        "ncx" | "opf" | "xml" => "application/xml",
        _ => "application/octet-stream",
    }
}

/// Orders "page2" before "page10", ignoring case.
pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let (a, b) = (a.to_lowercase(), b.to_lowercase());
    let (mut ai, mut bi) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (ai.peek().copied(), bi.peek().copied()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(x), Some(y)) if x.is_ascii_digit() && y.is_ascii_digit() => {
                let mut na = String::new();
                let mut nb = String::new();
                while let Some(c) = ai.peek().copied().filter(|c| c.is_ascii_digit()) {
                    na.push(c);
                    ai.next();
                }
                while let Some(c) = bi.peek().copied().filter(|c| c.is_ascii_digit()) {
                    nb.push(c);
                    bi.next();
                }
                let (ta, tb) = (na.trim_start_matches('0'), nb.trim_start_matches('0'));
                let ord = ta.len().cmp(&tb.len()).then_with(|| ta.cmp(tb));
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            (Some(x), Some(y)) => {
                if x != y {
                    return x.cmp(&y);
                }
                ai.next();
                bi.next();
            }
        }
    }
}

#[cfg(test)]
pub mod testutil {
    use std::io::Write;
    use std::path::PathBuf;

    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    /// Writes a zip with the given (name, bytes) entries into the temp folder.
    pub fn make_zip(file_name: &str, entries: &[(&str, &[u8])]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("omnireader-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(file_name);
        let mut zip = ZipWriter::new(std::fs::File::create(&path).unwrap());
        for (name, bytes) in entries {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
        path
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn natural_order_handles_numbers() {
        let mut v = vec!["p10.jpg", "p2.jpg", "P1.jpg", "p02a.jpg"];
        v.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(v, vec!["P1.jpg", "p2.jpg", "p02a.jpg", "p10.jpg"]);
    }
}
