// Working out where you are in an EPUB in terms a person understands: the chapter, the page, how much is
// left, and the words you stopped at.

import type { EpubInfo } from "./api";
import type { Settings } from "./settings";

/** Paged text this wide is laid out as two pages side by side */
export const SPREAD_AT = 880;
/** Space above and below the text, in px */
export const PAD_Y = 20;

/** Which chapter each contents entry points at (-1 for none), worked out once for each book */
const tocSpines = new WeakMap<EpubInfo, number[]>();

/** The contents entry a chapter falls under, or -1 */
export function tocIndex(info: EpubInfo, spine: number): number {
    let at = tocSpines.get(info);
    if (!at) {
        const order = new Map<string, number>();
        info.spine.forEach((path, i) => order.has(path) || order.set(path, i));
        at = info.toc.map((t) => order.get(t.href.split("#")[0]) ?? -1);
        tocSpines.set(info, at);
    }
    for (let i = at.length - 1; i >= 0; i--) if (at[i] >= 0 && at[i] <= spine) return i;
    return -1;
}

export function chapterLabel(info: EpubInfo, spine: number): string {
    const i = tocIndex(info, spine);
    return i >= 0 ? info.toc[i].label : `Section ${spine + 1}`;
}

/** About how many characters fit on one screen */
function charsPerScreen(w: number, h: number, r: Settings["reader"]): number {
    const per = r.mode === "paged" && w >= SPREAD_AT ? 2 : 1;
    const column = per === 2 ? (w - 4 * r.margin) / 2 : w - 2 * r.margin;
    const perLine = column / (r.fontSize * 0.45);
    const lines = (h - 2 * PAD_Y) / (r.fontSize * r.lineHeight);
    return Math.max(120, perLine * lines * per * 0.85);
}

interface Estimate {
    page: number;
    pages: number;
    /** Characters still to read in the book, and in this chapter */
    left: number;
    chapterLeft: number;
}

/** `lengths` is the number of characters in every chapter; `at` is where you are in the current one */
export function estimate(
    lengths: number[],
    at: { spine: number; frac: number; pages: number },
    size: { w: number; h: number },
    r: Settings["reader"],
): Estimate {
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    const length = lengths[at.spine] ?? 0;
    const after = sum(lengths.slice(at.spine + 1));
    const per = charsPerScreen(size.w, size.h, r);
    const before = Math.round(sum(lengths.slice(0, at.spine)) / per);
    const paged = r.mode === "paged";
    const inChapter = paged ? at.pages : Math.max(1, Math.round(length / per));
    const here = Math.min(inChapter - 1, Math.max(0, Math.round(at.frac * inChapter)));
    const chapterLeft = length * (1 - Math.min(1, at.frac));
    return {
        page: before + here + 1,
        pages: before + inChapter + Math.round(after / per),
        left: Math.round(chapterLeft + after),
        chapterLeft: Math.round(chapterLeft),
    };
}

/** The first sentence or so of the first paragraph on screen */
export function excerptOnScreen(doc: Document, w: number, h: number): string | undefined {
    let spilled: string | undefined;
    for (const el of Array.from(doc.querySelectorAll("p, li, blockquote"))) {
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text.length < 40) continue;
        const rects = Array.from(el.getClientRects());
        const visible = (r: DOMRect) => r.right > 0 && r.left < w && r.bottom > 0 && r.top < h;
        if (!rects.some(visible)) continue;
        // A paragraph that began on an earlier page is only used when none begins on this one
        if (visible(rects[0])) return shorten(text);
        spilled ??= shorten(text);
    }
    return spilled;
}

function shorten(text: string): string {
    if (text.length <= 160) return text;
    const cut = text.slice(0, 160);
    const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    return stop > 50 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}
