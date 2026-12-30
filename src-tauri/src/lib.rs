mod archive;
mod comic;
mod commands;
mod epub;
mod rar;
mod series;
mod store;

use std::borrow::Cow;

use percent_encoding::percent_decode_str;
use tauri::http::{Response, StatusCode};
use tauri::Manager;

use store::Store;

fn decode(part: &str) -> String {
    percent_decode_str(part).decode_utf8_lossy().into_owned()
}

/// Serves `book://<book id>/<path inside the file>` (a chapter, an image, a
/// font, a comic page) and `book://cover/<cover file>`. The reader's web view
/// then loads books like a tiny website, and relative links just work.
fn serve(app: &tauri::AppHandle, uri_path: &str) -> Result<(Vec<u8>, &'static str), (StatusCode, String)> {
    let not_found = |m: String| (StatusCode::NOT_FOUND, m);
    let path = uri_path.trim_start_matches('/');
    let (first, rest) = path.split_once('/').ok_or_else(|| not_found("Missing path".into()))?;
    let (first, rest) = (decode(first), decode(rest));
    let store = app.state::<Store>();

    if first == "cover" {
        let file = commands::cover_path(&store, &rest).ok_or_else(|| not_found("Bad cover name".into()))?;
        let bytes = std::fs::read(file).map_err(|e| not_found(e.to_string()))?;
        return Ok((bytes, archive::mime_for(&rest)));
    }

    let (file, kind) = store.book_file(&first).map_err(not_found)?;
    // A PDF is one file, handed over whole for the app to draw
    if kind == store::Kind::Pdf {
        let bytes = std::fs::read(file).map_err(|e| not_found(e.to_string()))?;
        return Ok((bytes, "application/pdf"));
    }
    let mut zip = archive::open_zip(&file).map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    let bytes = archive::read_entry(&mut zip, &rest).map_err(not_found)?;
    Ok((bytes, archive::mime_for(&rest)))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)] // only the desktop block below changes it
    let mut builder = tauri::Builder::default();

    // "Update available": see src/lib/update.ts. Phones update differently, so this is desktop only.
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(Store::new(dir));
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("book", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn_blocking(move || {
                let response = match serve(&app, &path) {
                    Ok((bytes, mime)) => Response::builder()
                        .status(StatusCode::OK)
                        .header("Content-Type", mime)
                        .header("Access-Control-Allow-Origin", "*")
                        .header("Cache-Control", "private, max-age=86400")
                        .body(Cow::Owned(bytes)),
                    Err((status, message)) => Response::builder()
                        .status(status)
                        .header("Content-Type", "text/plain")
                        .header("Access-Control-Allow-Origin", "*")
                        .body(Cow::Owned(message.into_bytes())),
                };
                responder.respond(response.unwrap_or_else(|_| {
                    Response::builder().status(500).body(Cow::Borrowed(&b""[..])).unwrap()
                }));
            });
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_library,
            commands::import_books,
            commands::finish_pdf,
            commands::remove_book,
            commands::set_status,
            commands::set_rtl,
            commands::save_progress,
            commands::epub_info,
            commands::book_details,
            commands::comic_pages,
            commands::add_bookmark,
            commands::remove_bookmark,
            commands::add_highlight,
            commands::set_highlight_note,
            commands::remove_highlight,
            commands::update_book_info,
            commands::rename_series,
            commands::add_reading_time,
            commands::scan_folder,
            commands::export_backup,
            commands::restore_backup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running OmniReader");
}
