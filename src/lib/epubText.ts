// Finding and marking text inside an EPUB chapter.
//
// A place in a chapter is a pair of character counts over the chapter's text (every text node, in order,
// the same string `body.textContent` gives). The count doesn't depend on fonts or window size, so a
// highlight made on a phone lands on the same words on a desktop.

import { bookUrl } from "./api";

/** The text nodes under a node, in reading order */
export function textNodes(root: Node): Text[] {
    const out: Text[] = [];
    const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
    return out;
}

/** How many characters of text come before a point in the document */
function offsetOf(body: HTMLElement, node: Node, offset: number): number {
    const range = body.ownerDocument.createRange();
    range.setStart(body, 0);
    range.setEnd(node, offset);
    return range.toString().length;
}

export function rangeToOffsets(body: HTMLElement, range: Range): { start: number; end: number } {
    return {
        start: offsetOf(body, range.startContainer, range.startOffset),
        end: offsetOf(body, range.endContainer, range.endOffset),
    };
}

/** The range covering characters start to end, or null if the chapter is shorter than that */
export function offsetsToRange(body: HTMLElement, start: number, end: number): Range | null {
    const doc = body.ownerDocument;
    const range = doc.createRange();
    let seen = 0;
    let startSet = false;
    for (const node of textNodes(body)) {
        const len = node.data.length;
        if (!startSet && start <= seen + len) {
            range.setStart(node, Math.max(0, start - seen));
            startSet = true;
        }
        if (startSet && end <= seen + len) {
            range.setEnd(node, Math.max(0, end - seen));
            return range;
        }
        seen += len;
    }
    return null;
}

export interface SearchHit {
    spine: number;
    start: number;
    end: number;
    /** A little text either side, with the match in the middle */
    before: string;
    match: string;
    after: string;
}

const squash = (s: string) => s.replace(/\s+/g, " ");

/** Every place `query` appears in `text`, ignoring capital letters */
export function findAll(text: string, query: string, spine: number, limit = 60): SearchHit[] {
    const hits: SearchHit[] = [];
    const needle = query.toLowerCase();
    if (!needle) return hits;
    const hay = text.toLowerCase();
    for (let i = hay.indexOf(needle); i >= 0 && hits.length < limit; i = hay.indexOf(needle, i + needle.length)) {
        hits.push({
            spine,
            start: i,
            end: i + needle.length,
            before: squash(text.slice(Math.max(0, i - 36), i)).trimStart(),
            match: text.slice(i, i + needle.length),
            after: squash(text.slice(i + needle.length, i + needle.length + 60)).trimEnd(),
        });
    }
    return hits;
}

/** Plain text of a chapter, loaded once and kept so searching again is instant */
const cache = new Map<string, string>();

export async function chapterText(bookId: string, path: string, parse: (html: string) => Document): Promise<string> {
    const key = `${bookId}/${path}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const res = await fetch(bookUrl(bookId, path));
    if (!res.ok) return "";
    const doc = parse(await res.text());
    // Scripts are removed from the page the reader shows, so they must not count here either
    doc.querySelectorAll("script,iframe,object,embed").forEach((n) => n.remove());
    const text = doc.getElementsByTagName("body")[0]?.textContent ?? "";
    cache.set(key, text);
    return text;
}

export function forgetBook(bookId: string) {
    for (const key of cache.keys()) if (key.startsWith(`${bookId}/`)) cache.delete(key);
}
