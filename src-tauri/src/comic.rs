//! Reads a comic archive (CBZ): the page list, and the optional ComicInfo.xml.

use roxmltree::Document;

use crate::archive::{natural_cmp, read_text, Zip};
use crate::epub::{plain_text, tags_from};

pub struct Parsed {
    /// Image entries in reading order
    pub pages: Vec<String>,
    pub title: Option<String>,
    pub author: Option<String>,
    pub series: Option<String>,
    pub series_index: Option<f32>,
    pub description: Option<String>,
    pub tags: Vec<String>,
    /// ComicInfo.xml marks the comic as manga (read right to left)
    pub rtl: bool,
}

pub fn is_image(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    ["jpg", "jpeg", "png", "webp", "gif", "avif", "bmp"]
        .iter()
        .any(|ext| lower.ends_with(&format!(".{ext}")))
}

pub fn list_pages(zip: &mut Zip) -> Vec<String> {
    let mut pages: Vec<String> = (0..zip.len())
        .filter_map(|i| zip.name_for_index(i).map(|s| s.to_string()))
        .filter(|name| {
            let normal = name.replace('\\', "/");
            !normal.ends_with('/')
                && is_image(&normal)
                && !normal.split('/').any(|seg| seg.starts_with('.') || seg == "__MACOSX")
        })
        .collect();
    pages.sort_by(|a, b| natural_cmp(a, b));
    pages
}

fn field(doc: &Document, name: &str) -> Option<String> {
    doc.descendants()
        .find(|n| n.is_element() && n.tag_name().name() == name)
        .and_then(|n| n.text())
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

pub fn parse(zip: &mut Zip) -> Result<Parsed, String> {
    let pages = list_pages(zip);
    if pages.is_empty() {
        return Err("This archive has no image pages".into());
    }
    let (mut title, mut author, mut rtl) = (None, None, false);
    let (mut series, mut series_index) = (None, None);
    let (mut description, mut tags) = (None, Vec::new());
    if let Ok(text) = read_text(zip, "ComicInfo.xml") {
        if let Ok(doc) = Document::parse(text.trim_start_matches('\u{feff}')) {
            title = field(&doc, "Title").or_else(|| {
                field(&doc, "Series").map(|series| match field(&doc, "Number") {
                    Some(n) => format!("{series} #{n}"),
                    None => series,
                })
            });
            author = field(&doc, "Writer");
            series = field(&doc, "Series");
            series_index = field(&doc, "Number").and_then(|n| n.parse().ok());
            description = field(&doc, "Summary").and_then(|s| plain_text(&s));
            tags = tags_from(field(&doc, "Genre"));
            rtl = field(&doc, "Manga").map(|m| m == "YesAndRightToLeft").unwrap_or(false);
        }
    }
    Ok(Parsed { pages, title, author, series, series_index, description, tags, rtl })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive::{open_zip, testutil::make_zip};

    #[test]
    fn lists_pages_in_natural_order_and_reads_comic_info() {
        let path = make_zip(
            "comic.cbz",
            &[
                ("p10.jpg", b"x"),
                ("p2.jpg", b"x"),
                ("p1.jpg", b"x"),
                ("__MACOSX/p1.jpg", b"x"),
                ("notes.txt", b"x"),
                (
                    "ComicInfo.xml",
                    b"<ComicInfo><Series>Red Comet</Series><Number>12</Number><Writer>Dara</Writer><Manga>YesAndRightToLeft</Manga></ComicInfo>",
                ),
            ],
        );
        let mut zip = open_zip(&path).unwrap();
        let parsed = parse(&mut zip).unwrap();
        assert_eq!(parsed.pages, vec!["p1.jpg", "p2.jpg", "p10.jpg"]);
        assert_eq!(parsed.title.as_deref(), Some("Red Comet #12"));
        assert_eq!(parsed.author.as_deref(), Some("Dara"));
        assert_eq!(parsed.series.as_deref(), Some("Red Comet"));
        assert_eq!(parsed.series_index, Some(12.0));
        assert!(parsed.rtl);
    }
}
