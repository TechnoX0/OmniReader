//! Reads what the app needs from an EPUB: title, author, cover, reading order
//! and table of contents. The text itself is served as-is to the web view.

use std::collections::HashMap;

use percent_encoding::percent_decode_str;
use roxmltree::{Document, Node, ParsingOptions};
use serde::Serialize;

use crate::archive::{read_text, Zip};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct TocItem {
    pub label: String,
    /// Path inside the archive, with an optional `#fragment`
    pub href: String,
    pub level: u32,
}

#[derive(Debug, Default)]
pub struct Parsed {
    pub title: Option<String>,
    pub author: Option<String>,
    /// The series the book says it is part of, and its number there
    pub series: Option<String>,
    pub series_index: Option<f32>,
    /// Path of the cover image inside the archive
    pub cover: Option<String>,
    /// Paths of the chapters, in reading order
    pub spine: Vec<String>,
    pub toc: Vec<TocItem>,
}

struct Item {
    href: String,
    media: String,
    props: String,
}

fn parse_xml(text: &str) -> Result<Document<'_>, String> {
    let options = ParsingOptions { allow_dtd: true, ..Default::default() };
    Document::parse_with_options(text.trim_start_matches('\u{feff}'), options)
        .map_err(|e| format!("The book has invalid markup: {e}"))
}

fn dir_of(path: &str) -> &str {
    match path.rfind('/') {
        Some(i) => &path[..i],
        None => "",
    }
}

/// Resolves `href` against a folder inside the archive, handling `..`,
/// percent-encoding and a trailing `#fragment`.
pub fn resolve(dir: &str, href: &str) -> String {
    let (path, fragment) = match href.split_once('#') {
        Some((p, f)) => (p, Some(f)),
        None => (href, None),
    };
    let decoded = percent_decode_str(path).decode_utf8_lossy().into_owned();
    let mut parts: Vec<&str> = if decoded.starts_with('/') {
        Vec::new()
    } else {
        dir.split('/').filter(|s| !s.is_empty()).collect()
    };
    for seg in decoded.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    let mut out = parts.join("/");
    if let Some(f) = fragment {
        out.push('#');
        out.push_str(f);
    }
    out
}

fn is_el(n: &Node, name: &str) -> bool {
    n.is_element() && n.tag_name().name() == name
}

fn text_of(n: Node) -> String {
    let raw: String = n.descendants().filter(|d| d.is_text()).filter_map(|d| d.text()).collect();
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn first_text(doc: &Document, name: &str) -> Option<String> {
    doc.descendants()
        .find(|n| is_el(n, name))
        .map(text_of)
        .filter(|s| !s.is_empty())
}

/// The series named in the package file: the EPUB 3 way, or the tags Calibre writes
fn series_of(opf: &Document) -> (Option<String>, Option<f32>) {
    let metas: Vec<Node> = opf.descendants().filter(|n| is_el(n, "meta")).collect();
    let named = |name: &str| {
        metas
            .iter()
            .find(|n| n.attribute("name") == Some(name))
            .and_then(|n| n.attribute("content"))
            .map(str::trim)
            .filter(|s| !s.is_empty())
    };
    if let Some(series) = named("calibre:series") {
        return (Some(series.to_string()), named("calibre:series_index").and_then(|n| n.parse().ok()));
    }
    for n in metas.iter().filter(|n| n.attribute("property") == Some("belongs-to-collection")) {
        let about = |property: &str| {
            let id = n.attribute("id")?;
            metas
                .iter()
                .find(|m| {
                    m.attribute("property") == Some(property)
                        && m.attribute("refines").and_then(|r| r.strip_prefix('#')) == Some(id)
                })
                .map(|m| text_of(*m))
        };
        // A "set" is a box of separate works, not a series
        if about("collection-type").as_deref() == Some("set") {
            continue;
        }
        let name = text_of(*n);
        if !name.is_empty() {
            return (Some(name), about("group-position").and_then(|p| p.parse().ok()));
        }
    }
    (None, None)
}

fn walk_list(list: Node, level: u32, dir: &str, out: &mut Vec<TocItem>) {
    for li in list.children().filter(|c| is_el(c, "li")) {
        let head = li.children().find(|c| is_el(c, "a") || is_el(c, "span"));
        if let Some(h) = head {
            let label = text_of(h);
            let href = h.attribute("href").map(|r| resolve(dir, r));
            if let (false, Some(href)) = (label.is_empty(), href) {
                out.push(TocItem { label, href, level });
            }
        }
        for sub in li.children().filter(|c| is_el(c, "ol")) {
            walk_list(sub, level + 1, dir, out);
        }
    }
}

fn parse_nav(text: &str, nav_path: &str) -> Result<Vec<TocItem>, String> {
    let doc = parse_xml(text)?;
    let dir = dir_of(nav_path);
    let navs: Vec<Node> = doc.descendants().filter(|n| is_el(n, "nav")).collect();
    let nav = navs
        .iter()
        .find(|n| {
            n.attributes()
                .any(|a| a.name() == "type" && a.value().split_whitespace().any(|v| v == "toc"))
        })
        .or(navs.first())
        .ok_or("The contents page has no navigation")?;
    let list = nav
        .descendants()
        .find(|c| is_el(c, "ol"))
        .ok_or("The contents page has no list")?;
    let mut out = Vec::new();
    walk_list(list, 0, dir, &mut out);
    Ok(out)
}

fn walk_points(parent: Node, level: u32, dir: &str, out: &mut Vec<TocItem>) {
    for p in parent.children().filter(|c| is_el(c, "navPoint")) {
        let label = p
            .children()
            .find(|c| is_el(c, "navLabel"))
            .map(text_of)
            .unwrap_or_default();
        let src = p
            .children()
            .find(|c| is_el(c, "content"))
            .and_then(|c| c.attribute("src"));
        if let (false, Some(src)) = (label.is_empty(), src) {
            out.push(TocItem { label, href: resolve(dir, src), level });
        }
        walk_points(p, level + 1, dir, out);
    }
}

fn parse_ncx(text: &str, ncx_path: &str) -> Result<Vec<TocItem>, String> {
    let doc = parse_xml(text)?;
    let map = doc
        .descendants()
        .find(|n| is_el(n, "navMap"))
        .ok_or("The contents file has no map")?;
    let mut out = Vec::new();
    walk_points(map, 0, dir_of(ncx_path), &mut out);
    Ok(out)
}

pub fn parse(zip: &mut Zip) -> Result<Parsed, String> {
    let container = read_text(zip, "META-INF/container.xml")?;
    let opf_path = {
        let doc = parse_xml(&container)?;
        doc.descendants()
            .find(|n| is_el(n, "rootfile"))
            .and_then(|n| n.attribute("full-path"))
            .map(|s| s.to_string())
            .ok_or("The book has no package file")?
    };
    let opf_text = read_text(zip, &opf_path)?;
    let opf = parse_xml(&opf_text)?;
    let dir = dir_of(&opf_path).to_string();

    let mut items: HashMap<String, Item> = HashMap::new();
    for n in opf.descendants().filter(|n| is_el(n, "item")) {
        if let (Some(id), Some(href)) = (n.attribute("id"), n.attribute("href")) {
            items.insert(
                id.to_string(),
                Item {
                    href: resolve(&dir, href),
                    media: n.attribute("media-type").unwrap_or("").to_string(),
                    props: n.attribute("properties").unwrap_or("").to_string(),
                },
            );
        }
    }

    let spine_node = opf.descendants().find(|n| is_el(n, "spine"));
    let mut spine = Vec::new();
    if let Some(sp) = spine_node {
        for r in sp.children().filter(|c| is_el(c, "itemref")) {
            if let Some(item) = r.attribute("idref").and_then(|id| items.get(id)) {
                spine.push(item.href.clone());
            }
        }
    }
    if spine.is_empty() {
        return Err("The book has no readable chapters".into());
    }

    let cover = items
        .values()
        .find(|i| i.props.split_whitespace().any(|p| p == "cover-image"))
        .or_else(|| {
            opf.descendants()
                .find(|n| is_el(n, "meta") && n.attribute("name") == Some("cover"))
                .and_then(|n| n.attribute("content"))
                .and_then(|id| items.get(id))
                .filter(|i| i.media.starts_with("image/"))
        })
        .map(|i| i.href.clone());

    let mut toc: Vec<TocItem> = Vec::new();
    if let Some(nav) = items.values().find(|i| i.props.split_whitespace().any(|p| p == "nav")) {
        if let Ok(text) = read_text(zip, &nav.href) {
            if let Ok(found) = parse_nav(&text, &nav.href) {
                toc = found;
            }
        }
    }
    if toc.is_empty() {
        let ncx_id = spine_node.and_then(|s| s.attribute("toc"));
        let ncx = ncx_id
            .and_then(|id| items.get(id))
            .or_else(|| items.values().find(|i| i.media == "application/x-dtbncx+xml"));
        if let Some(ncx) = ncx {
            if let Ok(text) = read_text(zip, &ncx.href) {
                if let Ok(found) = parse_ncx(&text, &ncx.href) {
                    toc = found;
                }
            }
        }
    }
    if toc.is_empty() {
        toc = spine
            .iter()
            .enumerate()
            .map(|(i, href)| TocItem { label: format!("Section {}", i + 1), href: href.clone(), level: 0 })
            .collect();
    }

    let (series, series_index) = series_of(&opf);
    Ok(Parsed {
        title: first_text(&opf, "title"),
        author: first_text(&opf, "creator"),
        series,
        series_index,
        cover,
        spine,
        toc,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive::{open_zip, testutil::make_zip};

    const CONTAINER: &str = r#"<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>"#;

    const OPF: &str = r#"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>The Long Tide</dc:title>
    <dc:creator>Ines Varga</dc:creator>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="text/ch%201.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="cover" href="img/cover.jpg" media-type="image/jpeg" properties="cover-image"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>"#;

    const NAV: &str = r##"<?xml version="1.0"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
<nav epub:type="toc"><ol>
  <li><a href="text/ch%201.xhtml">Low water</a>
    <ol><li><a href="text/ch%201.xhtml#part">A part</a></li></ol>
  </li>
  <li><a href="text/ch2.xhtml">Salt road</a></li>
</ol></nav></body></html>"##;

    #[test]
    fn parses_metadata_spine_cover_and_toc() {
        let path = make_zip(
            "book.epub",
            &[
                ("META-INF/container.xml", CONTAINER.as_bytes()),
                ("OEBPS/content.opf", OPF.as_bytes()),
                ("OEBPS/nav.xhtml", NAV.as_bytes()),
                ("OEBPS/text/ch 1.xhtml", b"<p>one</p>"),
                ("OEBPS/text/ch2.xhtml", b"<p>two</p>"),
                ("OEBPS/img/cover.jpg", b"jpg"),
            ],
        );
        let mut zip = open_zip(&path).unwrap();
        let parsed = parse(&mut zip).unwrap();
        assert_eq!(parsed.title.as_deref(), Some("The Long Tide"));
        assert_eq!(parsed.author.as_deref(), Some("Ines Varga"));
        assert_eq!(parsed.cover.as_deref(), Some("OEBPS/img/cover.jpg"));
        assert_eq!(parsed.spine, vec!["OEBPS/text/ch 1.xhtml", "OEBPS/text/ch2.xhtml"]);
        assert_eq!(parsed.toc.len(), 3);
        assert_eq!(parsed.toc[0].label, "Low water");
        assert_eq!(parsed.toc[1].level, 1);
        assert_eq!(parsed.toc[1].href, "OEBPS/text/ch 1.xhtml#part");
        assert_eq!(parsed.toc[2].href, "OEBPS/text/ch2.xhtml");
    }

    #[test]
    fn resolves_parent_folders() {
        assert_eq!(resolve("OEBPS/text", "../img/a%20b.png"), "OEBPS/img/a b.png");
        assert_eq!(resolve("", "a.xhtml#x"), "a.xhtml#x");
    }
}
