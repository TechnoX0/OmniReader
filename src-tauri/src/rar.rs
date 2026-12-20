//! CBR comics are RAR archives. Pages are served straight out of a ZIP, so a CBR is converted to a
//! CBZ the moment it is added: the images are copied across untouched, and nothing else in the app
//! has to know RAR exists.

use std::path::Path;

#[cfg(not(target_os = "android"))]
pub fn to_cbz(path: &Path) -> Result<(), String> {
    use std::fs::{self, File};
    use std::io::Write;

    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    let fail = |e: unrar::error::UnrarError| -> String {
        let text = e.to_string();
        if text.to_lowercase().contains("password") {
            "This comic is password protected".to_string()
        } else {
            format!("Couldn't read this RAR comic: {text}")
        }
    };

    let out_path = path.with_extension("converting");
    let result = (|| -> Result<(), String> {
        let mut archive = unrar::Archive::new(path).open_for_processing().map_err(fail)?;
        let mut zip = ZipWriter::new(File::create(&out_path).map_err(|e| format!("Couldn't convert the comic: {e}"))?);
        // Pages are already compressed images, so storing them keeps this quick
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        let mut kept = 0usize;
        while let Some(header) = archive.read_header().map_err(fail)? {
            let name = header.entry().filename.to_string_lossy().replace('\\', "/");
            let wanted = header.entry().is_file()
                && (crate::comic::is_image(&name) || name.rsplit('/').next().is_some_and(|f| f.eq_ignore_ascii_case("ComicInfo.xml")));
            if wanted {
                let (data, next) = header.read().map_err(fail)?;
                zip.start_file(name, options).map_err(|e| format!("Couldn't convert the comic: {e}"))?;
                zip.write_all(&data).map_err(|e| format!("Couldn't convert the comic: {e}"))?;
                kept += 1;
                archive = next;
            } else {
                archive = header.skip().map_err(fail)?;
            }
        }
        if kept == 0 {
            return Err("This archive has no comic pages".into());
        }
        zip.finish().map_err(|e| format!("Couldn't convert the comic: {e}"))?;
        fs::rename(&out_path, path).map_err(|e| format!("Couldn't convert the comic: {e}"))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&out_path);
    }
    result
}

#[cfg(target_os = "android")]
pub fn to_cbz(_path: &Path) -> Result<(), String> {
    Err("RAR comics (CBR) can't be opened on phones yet. Convert the file to CBZ first.".into())
}
