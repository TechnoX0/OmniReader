//! Reads what the app needs from an EPUB: title, author, cover, summary, reading
//! order and table of contents. The text itself is served as-is to the web view.

use std::collections::HashMap;

use percent_encoding::percent_decode_str;
use roxmltree::{Document, Node, ParsingOptions};
use serde::Serialize;

use crate::archive::{entry_size, read_text, Zip};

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
    /// The publisher's summary, as plain text
    pub description: Option<String>,
    /// Genres and subjects the book lists
    pub tags: Vec<String>,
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

fn decode_entity(name: &str) -> Option<char> {
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        "ndash" => '\u{2013}',
        "mdash" => '\u{2014}',
        "lsquo" => '\u{2018}',
        "rsquo" => '\u{2019}',
        "ldquo" => '\u{201c}',
        "rdquo" => '\u{201d}',
        "hellip" => '\u{2026}',
        _ => {
            let number = name.strip_prefix('#')?;
            let code = match number.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => number.parse().ok()?,
            };
            char::from_u32(code)?
        }
    })
}

/// A summary as plain paragraphs, one a line. Files often hold it as HTML.
pub fn plain_text(raw: &str) -> Option<String> {
    let mut text = String::new();
    let mut rest = raw;
    let mut html = false;
    let mut breaks = Vec::new();
    while let Some(start) = rest.find('<') {
        let after = &rest[start + 1..];
        let is_tag = after.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/' || c == '!');
        match after.find('>').filter(|_| is_tag) {
            Some(end) => {
                html = true;
                text.push_str(&rest[..start]);
                let tag = after[..end]
                    .trim_start_matches('/')
                    .split(|c: char| !c.is_ascii_alphanumeric())
                    .next()
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if matches!(tag.as_str(), "p" | "br" | "div" | "li" | "h1" | "h2" | "h3" | "h4") {
                    breaks.push(text.len());
                }
                rest = &after[end + 1..];
            }
            None => {
                text.push_str(&rest[..=start]);
                rest = after;
            }
        }
    }
    text.push_str(rest);
    // In HTML the source's own line breaks mean nothing; only the tags make paragraphs
    if html {
        let mut bytes = text.into_bytes();
        for b in bytes.iter_mut().filter(|b| matches!(**b, b'\n' | b'\r')) {
            *b = b' ';
        }
        text = String::from_utf8_lossy(&bytes).into_owned();
        for at in breaks.into_iter().rev() {
            text.insert(at, '\n');
        }
    }

    let mut decoded = String::with_capacity(text.len());
    let mut rest = text.as_str();
    while let Some(start) = rest.find('&') {
        decoded.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find(';').filter(|end| *end <= 8).and_then(|end| Some((end, decode_entity(&after[..end])?))) {
            Some((end, c)) => {
                decoded.push(c);
                rest = &after[end + 1..];
            }
            None => {
                decoded.push('&');
                rest = after;
            }
        }
    }
    decoded.push_str(rest);

    let lines: Vec<String> = decoded
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect();
    let out: String = lines.join("\n").chars().take(4000).collect();
    (!out.is_empty()).then_some(out)
}

/// Short, distinct genre names out of lists that may be packed into one field
pub fn tags_from<I: IntoIterator<Item = String>>(fields: I) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for field in fields {
        for tag in field.split([',', ';']).map(str::trim) {
            let fits = !tag.is_empty() && tag.chars().count() <= 40;
            if fits && !out.iter().any(|t| t.to_lowercase() == tag.to_lowercase()) {
                out.push(tag.to_string());
            }
        }
    }
    out.truncate(8);
    out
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

/// Unpacked size of the chapters: how long the book is, roughly. Every chapter is looked at, so it
/// is only asked for when the book is added.
pub fn length(zip: &mut Zip, spine: &[String]) -> u64 {
    spine.iter().map(|href| entry_size(zip, href)).sum()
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
    let description = opf
        .descendants()
        .find(|n| is_el(n, "description"))
        .map(|n| n.descendants().filter_map(|d| d.is_text().then(|| d.text()).flatten()).collect::<String>())
        .and_then(|raw| plain_text(&raw));
    let tags = tags_from(opf.descendants().filter(|n| is_el(n, "subject")).map(text_of));
    Ok(Parsed {
        title: first_text(&opf, "title"),
        author: first_text(&opf, "creator"),
        series,
        series_index,
        description,
        tags,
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
    <dc:description>&lt;p&gt;Salt &amp;amp; water.&lt;/p&gt;
&lt;p&gt;A &lt;i&gt;long&lt;/i&gt; wait.&lt;/p&gt;</dc:description>
    <dc:subject>Fantasy, Sea stories</dc:subject>
    <dc:subject>fantasy</dc:subject>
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
        assert_eq!(parsed.description.as_deref(), Some("Salt & water.\nA long wait."));
        assert_eq!(parsed.tags, vec!["Fantasy", "Sea stories"]);
        assert_eq!(length(&mut zip, &parsed.spine), 20);
    }

    #[test]
    fn keeps_plain_summaries_as_they_are() {
        assert_eq!(plain_text("One < two.\n\nThree&#8230;").as_deref(), Some("One < two.\nThree\u{2026}"));
        assert_eq!(plain_text("  <p> </p> "), None);
    }

    #[test]
    fn resolves_parent_folders() {
        assert_eq!(resolve("OEBPS/text", "../img/a%20b.png"), "OEBPS/img/a b.png");
        assert_eq!(resolve("", "a.xhtml#x"), "a.xhtml#x");
    }
}
