import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion } from "motion/react";
import { ArrowLeft, Bookmark as BookmarkIcon, Check, Highlighter, List, Minus, PanelRight, Plus, Search, Sun, Type, X } from "lucide-react";
import sansFont from "@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2?url";
import serifFont from "@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2?url";
import {
    api,
    bookPathFromUrl,
    bookUrl,
    errorMessage,
    type Book,
    type Bookmark,
    type EpubInfo,
    type Highlight,
    type EpubPosition,
} from "@/lib/api";
import { readerTheme, resolveReaderTheme, updateSettings, useAppDark, useSettings, type ReaderThemeChoice, type Settings } from "@/lib/settings";
import {
    chapterText,
    findAll,
    offsetsToRange,
    rangeToOffsets,
    type SearchHit,
} from "@/lib/epubText";
import { useBackButton } from "@/lib/back";
import { removeLater, useHidden } from "@/lib/undo";
import { chapterLabel, estimate, excerptOnScreen, PAD_Y, SPREAD_AT } from "@/lib/bookMeta";
import { easeExit, fade, pressPoint, reducedMotion, revealTheme, rowMotion, springs } from "@/lib/motion";
import { notePage, timeFor } from "@/lib/pace";
import { useReadingTime } from "@/lib/readingTime";
import { clearSystemSelectionMenu, useOwnSelectionMenu } from "@/lib/selectionMenu";
import { onAndroid } from "@/lib/update";
import { useVolumeKeys } from "@/lib/volume";
import { volumeLabel } from "@/lib/series";
import { GrabHandle, Segmented, SwapIcon, useNarrow, useSwipeDown } from "./motion";
import { NextVolume } from "./NextVolume";
import { Badge, CARD, GhostButton, IconButton, PrimaryButton, Strip } from "./ui";

interface Target {
    frac?: number;
    end?: boolean;
    fragment?: string;
    /** Characters of the chapter's text to bring into view (and flag, for a search result) */
    range?: { start: number; end: number; hit?: boolean };
}

/** The part of the frame's Custom Highlight API this file uses */
interface HighlightWindow {
    CSS: { highlights: Map<string, unknown> };
    Highlight: new (...ranges: Range[]) => unknown;
}

interface Pick {
    start: number;
    end: number;
    text: string;
    /** Where the toolbar goes, in the text area's own coordinates */
    x: number;
    y: number;
}

interface Pos {
    spine: number;
    frac: number;
    page: number;
    pages: number;
    ready: boolean;
}

const absolute = (u: string) => new URL(u, window.location.href).href;

// The chapter lives in its own frame, which can't see the page's fonts, so it gets its own copy
const FONT_FACES = () => `
@font-face{font-family:"Source Serif 4 Variable";src:url("${absolute(serifFont)}") format("woff2-variations");font-weight:200 900;font-display:swap}
@font-face{font-family:"DM Sans Variable";src:url("${absolute(sansFont)}") format("woff2-variations");font-weight:100 1000;font-display:swap}`;

function buildCss(r: Settings["reader"], t: ReturnType<typeof readerTheme>, w: number, h: number): string {
    const paged = r.mode === "paged";
    const family =
        r.fontFamily === "serif"
            ? `"Source Serif 4 Variable", Georgia, "Times New Roman", serif`
            : `"DM Sans Variable", system-ui, -apple-system, "Segoe UI", sans-serif`;
    const pad = r.margin;
    const column = w >= SPREAD_AT ? (w - 4 * pad) / 2 : w - 2 * pad;
    const layout = paged
        ? `height:${h}px;padding:${PAD_Y}px ${pad}px;column-width:${Math.max(120, column)}px;column-gap:${2 * pad}px;column-fill:auto;`
        : `padding:${PAD_Y}px ${pad}px 28px;`;
    return `${FONT_FACES()}
html{background:${t.bg};font-size:${r.fontSize}px;-webkit-text-size-adjust:100%;${paged ? "overflow:hidden;" : ""}}
body{margin:0;background:${t.bg};color:${t.fg};font-family:${family};line-height:${r.lineHeight};text-align:start;overflow-wrap:break-word;hyphens:auto;box-sizing:border-box;position:relative;${layout}}
.omnireader-end{position:absolute;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none}
body *{color:inherit!important;font-family:inherit!important;background-color:transparent!important}
p,li,dd,blockquote,td,th{font-size:1em!important;line-height:inherit!important}
a,a *{color:${t.link}!important}
img,svg,video{max-width:100%!important;height:auto!important;${paged ? `max-height:${h - 2 * PAD_Y}px!important;` : ""}object-fit:contain}
img{break-inside:avoid}
table{max-width:100%}
pre{white-space:pre-wrap}
h1,h2,h3,h4,h5,h6{line-height:1.25;break-after:avoid}
h1,h2{text-align:start!important}
h1::after,h2::after{content:"";display:block;width:32px;height:3px;background:${t.fill};margin-top:.4em}
blockquote{margin-inline:0;border-left:2px solid ${t.fill};padding-left:1em}
::selection{background:${t.fill}55}
::highlight(omnireader-hl){background-color:${t.fill}47;color:inherit;text-decoration:underline;text-decoration-color:${t.link}99}
::highlight(omnireader-hit){background-color:${t.fill}8c;color:inherit}
::-webkit-scrollbar{width:8px;height:8px}
::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:${t.muted}55;border-radius:9999px;border:2px solid transparent;background-clip:content-box}
::-webkit-scrollbar-thumb:hover{background:${t.muted}99;background-clip:content-box}
::-webkit-scrollbar-button{display:none}
.omnireader-nav{display:${paged ? "none" : "flex"};justify-content:space-between;gap:12px;margin:48px 0 8px}
.omnireader-nav button{font:inherit;font-size:.8em;color:${t.link}!important;background:none!important;border:1px solid ${t.muted}66;border-radius:2px;padding:.5em 1em;min-height:44px;cursor:pointer}
`;
}

function parseChapter(text: string): Document {
    const xml = new DOMParser().parseFromString(text, "application/xhtml+xml");
    if (xml.getElementsByTagName("parsererror").length === 0) return xml;
    // Books with HTML-only entities (like &nbsp;) aren't valid XML, so read them as HTML
    return new DOMParser().parseFromString(text, "text/html");
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function findFragment(doc: Document, id: string): Element | null {
    let name = id;
    try {
        name = decodeURIComponent(id);
    } catch {
        // keep the raw id
    }
    return doc.getElementById(name) ?? doc.querySelector(`[name="${CSS.escape(name)}"]`);
}

/** Waits (briefly) for styles, fonts and images, since they change how long the chapter is */
async function settle(doc: Document) {
    const pending: Promise<unknown>[] = [];
    doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]').forEach((l) => {
        if (!l.sheet) pending.push(new Promise((res) => (l.addEventListener("load", res), l.addEventListener("error", res))));
    });
    Array.from(doc.images)
        .filter((i) => !i.complete)
        .forEach((i) => pending.push(new Promise((res) => (i.addEventListener("load", res), i.addEventListener("error", res)))));
    if (doc.fonts?.ready) pending.push(doc.fonts.ready);
    await Promise.race([Promise.all(pending), new Promise((res) => setTimeout(res, 2500))]);
}

/** Windows this wide can keep the contents open beside the page */
const DOCKS = "(min-width: 900px)";

export function EpubReader({
    book,
    start,
    onClose,
    next,
    onNext,
}: {
    book: Book;
    start: unknown | null;
    onClose: () => void;
    /** The volume after this one, when there is one */
    next?: Book;
    onNext?: () => void;
}) {
    const settings = useSettings();
    const r = settings.reader;
    const appDark = useAppDark();
    const themeId = resolveReaderTheme(r.theme, appDark);
    const theme = readerTheme(themeId, settings.accent);
    const paged = r.mode === "paged";

    const initial = (start ?? book.position) as Partial<EpubPosition> | null;

    const [info, setInfo] = useState<EpubInfo | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [spine, setSpine] = useState(Math.max(0, initial?.spine ?? 0));
    const [frame, setFrame] = useState<{ html: string; key: number } | null>(null);
    const [frac, setFrac] = useState(initial?.frac ?? 0);
    const [pages, setPages] = useState(1);
    const narrow = useNarrow();
    /** Phones: whether the controls are showing. Wider windows always show them. */
    const [chrome, setChrome] = useState(false);
    const [panel, setPanel] = useState<null | "toc" | "type" | "theme">(null);
    const swipe = useSwipeDown(() => setPanel(null), narrow);
    const notesOpen = !narrow && (r.notes ?? false);
    /** The contents, beside the page on a wide window */
    const [contentsOpen, setContentsOpen] = useState(false);
    const [docks, setDocks] = useState(() => window.matchMedia(DOCKS).matches);
    /** Turned past the end of a book that has a volume after it */
    const [ended, setEnded] = useState(false);
    const endedRef = useRef(ended);
    endedRef.current = ended;
    const nextRef = useRef(next);
    nextRef.current = next;
    const [spread, setSpread] = useState(false);
    /** Characters in each chapter, once they have all been counted */
    const [lengths, setLengths] = useState<number[] | null>(null);
    const lengthsRef = useRef(lengths);
    lengthsRef.current = lengths;
    const meta = useRef<Partial<EpubPosition>>({});
    const lastTurn = useRef(0);
    /** Which way the next chapter arrives from: 1 forward, -1 back, 0 a jump */
    const arrive = useRef(0);
    const [tab, setTab] = useState<"contents" | "search" | "saved">("contents");
    const [allMarks, setMarks] = useState<Bookmark[]>([]);
    const [note, setNote] = useState<string | null>(null);
    const [allHighlights, setHighlights] = useState<Highlight[]>([]);
    // What has just been removed is left out, on the page and in the lists
    const hidden = useHidden();
    const marks = useMemo(() => allMarks.filter((m) => !hidden.has(m.id)), [allMarks, hidden]);
    const highlights = useMemo(() => allHighlights.filter((h) => !hidden.has(h.id)), [allHighlights, hidden]);
    const [pick, setPick] = useState<Pick | null>(null);
    const [editing, setEditing] = useState<{ id: string; x: number; y: number } | null>(null);
    const [draft, setDraft] = useState("");
    const [query, setQuery] = useState("");
    const [hits, setHits] = useState<SearchHit[]>([]);
    const [searched, setSearched] = useState<string | null>(null);
    const [searching, setSearching] = useState<{ done: number; total: number } | null>(null);
    const searchToken = useRef(0);
    const hlRanges = useRef<{ id: string; range: Range }[]>([]);
    const highlightsRef = useRef<Highlight[]>([]);
    highlightsRef.current = highlights;
    const touchActivity = useReadingTime();

    const frameRef = useRef<HTMLIFrameElement>(null);
    const hostRef = useRef<HTMLDivElement>(null);
    const xmlRef = useRef<Document | null>(null);
    const chapterUrl = useRef("");
    const loadToken = useRef(0);
    const pending = useRef<Target>({ frac: initial?.frac ?? 0, range: initial?.range });
    const pos = useRef<Pos>({ spine, frac, page: 0, pages: 1, ready: false });
    const settingsRef = useRef(r);
    settingsRef.current = r;
    const themeRef = useRef(theme);
    themeRef.current = theme;
    const infoRef = useRef<EpubInfo | null>(null);
    infoRef.current = info;
    const saveTimer = useRef<number | undefined>(undefined);
    const dirty = useRef(false);
    const layoutTimer = useRef<number | undefined>(undefined);

    // ---- marks painted on the text ---------------------------------------------------
    /** Paints this chapter's highlights using the frame's own highlight registry (the text itself isn't touched) */
    const paintHighlights = useCallback(() => {
        const win = frameRef.current?.contentWindow as unknown as HighlightWindow | null | undefined;
        const body = frameRef.current?.contentDocument?.body;
        if (!win?.CSS?.highlights || !win.Highlight || !body) return;
        const ranges: { id: string; range: Range }[] = [];
        for (const h of highlightsRef.current) {
            if (h.spine !== pos.current.spine) continue;
            const range = offsetsToRange(body, h.start, h.end);
            if (range) ranges.push({ id: h.id, range });
        }
        hlRanges.current = ranges;
        if (ranges.length) win.CSS.highlights.set("omnireader-hl", new win.Highlight(...ranges.map((r) => r.range)));
        else win.CSS.highlights.delete("omnireader-hl");
    }, []);

    const paintHit = useCallback((range: Range) => {
        const win = frameRef.current?.contentWindow as unknown as HighlightWindow | null | undefined;
        if (win?.CSS?.highlights && win.Highlight) win.CSS.highlights.set("omnireader-hit", new win.Highlight(range));
    }, []);

    const clearHit = useCallback(() => {
        const win = frameRef.current?.contentWindow as unknown as HighlightWindow | null | undefined;
        win?.CSS?.highlights?.delete("omnireader-hit");
    }, []);

    // ---- loading the book ----------------------------------------------------------
    useEffect(() => {
        let dead = false;
        api.epubInfo(book.id)
            .then((i) => {
                if (dead) return;
                setInfo(i);
                setSpine((s) => Math.min(Math.max(0, s), i.spine.length - 1));
            })
            .catch((e) => !dead && setError(errorMessage(e)));
        api.library()
            .then((l) => {
                if (dead) return;
                setMarks(l.bookmarks.filter((m) => m.bookId === book.id));
                setHighlights(l.highlights.filter((h) => h.bookId === book.id));
            })
            .catch(() => {});
        return () => {
            dead = true;
        };
    }, [book.id]);

    // Fetch the chapter, and give the frame an empty page to fill in once it has loaded
    useEffect(() => {
        if (!info) return;
        let dead = false;
        const url = bookUrl(book.id, info.spine[spine]);
        (async () => {
            try {
                const res = await fetch(url);
                if (!res.ok) throw new Error(`Couldn't load this chapter (${res.status})`);
                const doc = parseChapter(await res.text());
                if (dead) return;
                xmlRef.current = doc;
                chapterUrl.current = url;
                pos.current = { ...pos.current, spine, ready: false };
                setFrame({
                    key: spine,
                    html: `<!doctype html><html><head><meta charset="utf-8"><base href="${escapeAttr(url)}"></head><body></body></html>`,
                });
            } catch (e) {
                if (!dead) setError(errorMessage(e));
            }
        })();
        return () => {
            dead = true;
        };
    }, [info, spine, book.id]);

    // ---- saving progress -----------------------------------------------------------
    const save = useCallback(async () => {
        const p = pos.current;
        const total = infoRef.current?.spine.length ?? 1;
        if (!p.ready) return;
        const within = settingsRef.current.mode === "paged" ? (p.page + 1) / p.pages : p.frac;
        const progress = Math.min(1, (p.spine + within) / total);
        dirty.current = false;
        const i = infoRef.current;
        const el = frameRef.current;
        const doc = el?.contentDocument;
        // While closing, the frame can already be gone: what was worked out last still holds
        if (i && el && doc?.body && el.clientWidth) {
            const size = { w: el.clientWidth, h: el.clientHeight };
            const found = lengthsRef.current && estimate(lengthsRef.current, p, size, settingsRef.current);
            meta.current = {
                chapter: chapterLabel(i, p.spine),
                excerpt: excerptOnScreen(doc, size.w, size.h),
                ...(found ? { page: found.page, pages: found.pages, left: found.left } : {}),
            };
        }
        await api
            .saveProgress(book.id, progress, { spine: p.spine, frac: p.frac, ...meta.current } satisfies EpubPosition)
            .catch(() => {});
    }, [book.id]);

    const scheduleSave = useCallback(() => {
        dirty.current = true;
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(save, 700);
    }, [save]);

    useEffect(() => {
        const onHide = () => document.visibilityState === "hidden" && dirty.current && save();
        document.addEventListener("visibilitychange", onHide);
        return () => {
            document.removeEventListener("visibilitychange", onHide);
            window.clearTimeout(saveTimer.current);
            if (dirty.current) save();
        };
    }, [save]);

    // Count every chapter in the background, for page numbers and time left
    useEffect(() => {
        if (!info) return;
        let dead = false;
        const timer = setTimeout(async () => {
            const counted: number[] = [];
            for (const path of info.spine) {
                counted.push(await chapterText(book.id, path, parseChapter).then((t) => t.length, () => 0));
                if (dead) return;
            }
            setLengths(counted);
        }, 600);
        return () => {
            dead = true;
            clearTimeout(timer);
        };
    }, [info, book.id]);

    useEffect(() => {
        if (lengths && pos.current.ready) scheduleSave();
    }, [lengths, scheduleSave]);

    const close = useCallback(async () => {
        window.clearTimeout(saveTimer.current);
        if (dirty.current) await save();
        onClose();
    }, [save, onClose]);

    // ---- laying the chapter out ----------------------------------------------------
    const layout = useCallback(
        (target?: Target) => {
            const el = frameRef.current;
            const doc = el?.contentDocument;
            const win = el?.contentWindow;
            const style = doc?.getElementById("omnireader-style");
            if (!el || !doc || !win || !doc.body || !style) return;
            const w = el.clientWidth;
            const h = el.clientHeight;
            if (w === 0 || h === 0) return;
            const s = settingsRef.current;
            const p = pos.current;
            const want = target?.frac ?? p.frac;
            style.textContent = buildCss(s, themeRef.current, w, h);
            const root = doc.documentElement;
            const marked = target?.range ? offsetsToRange(doc.body, target.range.start, target.range.end) : null;
            const anchor: { getBoundingClientRect(): DOMRect } | null = target?.fragment
                ? findFragment(doc, target.fragment)
                : marked;

            if (s.mode === "paged") {
                // The last page's right-hand margin isn't part of the text, so without help the browser
                // can't scroll that far and the final page sits a little off. A marker stretches the page.
                const end = doc.querySelector<HTMLElement>(".omnireader-end");
                if (end) end.style.left = "0px";
                const per = w >= SPREAD_AT ? 2 : 1;
                const columns = Math.max(1, Math.round((root.scrollWidth + s.margin) / (w / per)));
                p.pages = Math.ceil(columns / per);
                if (end) end.style.left = `${p.pages * w - 1}px`;
                let page = Math.floor(want * p.pages + 1e-6);
                if (target?.end) page = p.pages - 1;
                if (anchor) page = Math.floor((anchor.getBoundingClientRect().left + root.scrollLeft) / w);
                p.page = Math.min(p.pages - 1, Math.max(0, page));
                win.scrollTo(p.page * w, 0);
                p.frac = p.page / p.pages;
            } else {
                p.pages = 1;
                // Leave nothing behind from paged mode: the page marker and the sideways offset
                const end = doc.querySelector<HTMLElement>(".omnireader-end");
                if (end) end.style.left = "0px";
                root.scrollLeft = 0;
                const max = Math.max(0, root.scrollHeight - root.clientHeight);
                let top = want * max;
                if (target?.end) top = max;
                if (anchor) top = anchor.getBoundingClientRect().top + root.scrollTop - 8;
                root.scrollTop = top;
                p.frac = max > 0 ? Math.min(1, root.scrollTop / max) : 0;
            }
            p.ready = true;
            paintHighlights();
            if (marked && target?.range?.hit) paintHit(marked);
            setFrac(p.frac);
            setPages(p.pages);
            doc.body.style.visibility = "visible";
        },
        [],
    );

    const scheduleLayout = useCallback(() => {
        window.clearTimeout(layoutTimer.current);
        layoutTimer.current = window.setTimeout(() => pos.current.ready && layout(), 150);
    }, [layout]);

    // ---- moving around -------------------------------------------------------------
    const goChapter = useCallback(
        (index: number, target: Target = { frac: 0 }) => {
            const total = infoRef.current?.spine.length ?? 0;
            if (index < 0 || index >= total) return;
            setEnded(false);
            if (index === pos.current.spine && pos.current.ready) {
                layout(target);
                scheduleSave();
                return;
            }
            pending.current = target;
            pos.current = { ...pos.current, ready: false, frac: target.frac ?? 0 };
            setSpine(index);
        },
        [layout, scheduleSave],
    );

    /** The new page slides in from the side you are heading to */
    const slide = useCallback((dir: number) => {
        const el = frameRef.current;
        if (!el || reducedMotion()) return;
        animate(el, { x: [28 * dir, 0], opacity: [0.2, 1] }, { x: springs.quick, opacity: fade.in });
    }, []);

    const turn = useCallback(
        (dir: 1 | -1) => {
            const el = frameRef.current;
            const win = el?.contentWindow;
            const doc = el?.contentDocument;
            if (!el || !win || !doc || !pos.current.ready) return;
            const p = pos.current;
            // From the end page, back is the last page again and forward goes nowhere
            if (endedRef.current) {
                if (dir < 0) setEnded(false);
                return;
            }
            const lastChapter = p.spine === (infoRef.current?.spine.length ?? 0) - 1;
            clearHit();
            setPick(null);
            setEditing(null);
            if (settingsRef.current.mode === "paged") {
                const next = p.page + dir;
                // Reading speed is learned from how long a page stays up before the next one
                const now = Date.now();
                const length = lengthsRef.current?.[p.spine];
                if (dir > 0 && lastTurn.current && length) notePage(length / p.pages, (now - lastTurn.current) / 1000);
                lastTurn.current = now;
                if (next >= 0 && next < p.pages) {
                    p.page = next;
                    p.frac = next / p.pages;
                    win.scrollTo(next * el.clientWidth, 0);
                    setFrac(p.frac);
                    slide(dir);
                    scheduleSave();
                } else if (dir > 0 && lastChapter && nextRef.current) {
                    setEnded(true);
                } else {
                    arrive.current = dir;
                    goChapter(p.spine + dir, dir > 0 ? { frac: 0 } : { end: true });
                }
            } else {
                const root = doc.documentElement;
                const max = root.scrollHeight - root.clientHeight;
                if (dir > 0 && root.scrollTop >= max - 2 && lastChapter && nextRef.current) setEnded(true);
                else if (dir > 0 && root.scrollTop >= max - 2) goChapter(p.spine + 1, { frac: 0 });
                else if (dir < 0 && root.scrollTop <= 2) goChapter(p.spine - 1, { end: true });
                else root.scrollBy({ top: dir * root.clientHeight * 0.9, behavior: "smooth" });
            }
        },
        [goChapter, scheduleSave, clearHit, slide],
    );

    const openLink = useCallback(
        (href: string) => {
            const i = infoRef.current;
            if (!href || !i) return;
            if (href.startsWith("#")) {
                layout({ fragment: href.slice(1) });
                scheduleSave();
                return;
            }
            let url: URL;
            try {
                url = new URL(href, chapterUrl.current);
            } catch {
                return;
            }
            const path = bookPathFromUrl(book.id, url.href);
            if (path === null) return; // links to the web aren't followed
            const index = i.spine.findIndex((s) => s === path || s.toLowerCase() === path.toLowerCase());
            if (index >= 0) goChapter(index, url.hash ? { fragment: url.hash.slice(1) } : { frac: 0 });
        },
        [book.id, goChapter, layout, scheduleSave],
    );

    const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
    keyHandler.current = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        // Typing in the note box or the search box must not turn pages
        const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true']");
        if (typing) {
            if (e.key === "Escape") {
                (typing as HTMLElement).blur();
                if (panel) setPanel(null);
                else setEditing(null);
            }
            return;
        }
        switch (e.key) {
            case "ArrowRight":
            case "ArrowDown":
                if (e.key === "ArrowDown" && !paged) return;
                e.preventDefault();
                turn(1);
                break;
            case "ArrowLeft":
            case "ArrowUp":
                if (e.key === "ArrowUp" && !paged) return;
                e.preventDefault();
                turn(-1);
                break;
            case " ":
                e.preventDefault();
                turn(e.shiftKey ? -1 : 1);
                break;
            case "Escape":
                if (panel) setPanel(null);
                else if (ended) setEnded(false);
                else if (narrow && chrome) setChrome(false);
                else close();
                break;
        }
    };

    useEffect(() => {
        const handler = (e: KeyboardEvent) => keyHandler.current(e);
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, []);

    // ---- filling the frame once it has loaded ---------------------------------------
    /** The highlight under a click, if any */
    const hitHighlight = (x: number, y: number): { id: string; rect: DOMRect } | null => {
        for (const { id, range } of hlRanges.current) {
            for (const r of Array.from(range.getClientRects())) {
                if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { id, rect: range.getBoundingClientRect() };
            }
        }
        return null;
    };

    /** Reads the current selection into the toolbar that offers to highlight it */
    const readSelection = () => {
        const el = frameRef.current;
        const doc = el?.contentDocument;
        const sel = el?.contentWindow?.getSelection();
        if (!el || !doc || !sel || sel.isCollapsed || sel.rangeCount === 0) {
            setPick(null);
            return;
        }
        const range = sel.getRangeAt(0);
        const text = sel.toString().trim();
        if (!text) {
            setPick(null);
            return;
        }
        clearSystemSelectionMenu();
        const { start, end } = rangeToOffsets(doc.body, range);
        const rect = range.getBoundingClientRect();
        setEditing(null);
        setPick({ start, end, text, x: rect.left + rect.width / 2, y: rect.top < 64 ? rect.bottom + 10 : rect.top - 52 });
    };

    const handlersRef = useRef({ turn, goChapter, openLink, scheduleSave, scheduleLayout, hitHighlight, readSelection });
    handlersRef.current = { turn, goChapter, openLink, scheduleSave, scheduleLayout, hitHighlight, readSelection };

    const onFrameLoad = useCallback(async () => {
        const el = frameRef.current;
        const doc = el?.contentDocument;
        const win = el?.contentWindow;
        const xml = xmlRef.current;
        if (!el || !doc || !win || !xml || doc.getElementById("omnireader-style")) return;
        const token = ++loadToken.current;
        doc.body.style.visibility = "hidden";

        // The book's own styles first, then ours, so ours can win
        const head = xml.getElementsByTagName("head")[0];
        Array.from(head?.children ?? []).forEach((n) => {
            const tag = n.localName.toLowerCase();
            const isSheet = tag === "link" && (n.getAttribute("rel") ?? "").toLowerCase().includes("stylesheet");
            if (isSheet || tag === "style") doc.head.appendChild(doc.importNode(n, true));
        });
        const body = xml.getElementsByTagName("body")[0];
        Array.from(body?.childNodes ?? []).forEach((n) => doc.body.appendChild(doc.importNode(n, true)));
        doc.querySelectorAll("script,iframe,object,embed").forEach((n) => n.remove());

        const total = infoRef.current?.spine.length ?? 1;
        const nav = doc.createElement("div");
        nav.className = "omnireader-nav";
        const makeBtn = (label: string, dir: string) => {
            const b = doc.createElement("button");
            b.textContent = label;
            b.dataset.nav = dir;
            nav.appendChild(b);
        };
        if (pos.current.spine > 0) makeBtn("Previous chapter", "prev");
        else nav.appendChild(doc.createElement("span"));
        if (pos.current.spine < total - 1) makeBtn("Next chapter", "next");
        else if (nextRef.current) makeBtn("Finish the book", "end");
        doc.body.appendChild(nav);
        const endMarker = doc.createElement("div");
        endMarker.className = "omnireader-end";
        doc.body.appendChild(endMarker);

        const style = doc.createElement("style");
        style.id = "omnireader-style";
        doc.head.appendChild(style);

        // Input inside the frame
        doc.addEventListener("keydown", (e) => {
            touchActivity();
            keyHandler.current(e);
        });
        let selectionTimer: number | undefined;
        doc.addEventListener("selectionchange", () => {
            window.clearTimeout(selectionTimer);
            selectionTimer = window.setTimeout(() => handlersRef.current.readSelection(), 250);
        });
        doc.addEventListener("click", (e) => {
            const target = e.target as Element;
            const navBtn = target.closest?.("[data-nav]") as HTMLElement | null;
            if (navBtn) {
                if (navBtn.dataset.nav === "end") return setEnded(true);
                const dir = navBtn.dataset.nav === "next" ? 1 : -1;
                handlersRef.current.goChapter(pos.current.spine + dir, dir > 0 ? { frac: 0 } : { end: true });
                return;
            }
            const link = target.closest?.("a");
            if (link) {
                e.preventDefault();
                handlersRef.current.openLink(link.getAttribute("href") ?? link.getAttribute("xlink:href") ?? "");
                return;
            }
            touchActivity();
            if (win.getSelection()?.toString()) return;
            const hit = handlersRef.current.hitHighlight(e.clientX, e.clientY);
            if (hit) {
                const saved = highlightsRef.current.find((h) => h.id === hit.id);
                setPick(null);
                setDraft(saved?.note ?? "");
                setEditing({ id: hit.id, x: hit.rect.left + hit.rect.width / 2, y: hit.rect.top < 64 ? hit.rect.bottom + 10 : hit.rect.top - 52 });
                return;
            }
            setEditing(null);
            const x = e.clientX / win.innerWidth;
            if (settingsRef.current.mode === "paged" && x < 0.28) handlersRef.current.turn(-1);
            else if (settingsRef.current.mode === "paged" && x > 0.72) handlersRef.current.turn(1);
            else setChrome((c) => !c);
        });
        let touchStart: { x: number; y: number } | null = null;
        doc.addEventListener("touchstart", (e) => {
            touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        });
        doc.addEventListener("touchend", (e) => {
            if (!touchStart || settingsRef.current.mode !== "paged") return;
            if (win.getSelection()?.toString()) return;
            const dx = e.changedTouches[0].clientX - touchStart.x;
            const dy = e.changedTouches[0].clientY - touchStart.y;
            touchStart = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) handlersRef.current.turn(dx < 0 ? 1 : -1);
        });
        let lastWheel = 0;
        doc.addEventListener(
            "wheel",
            (e) => {
                touchActivity();
                if (settingsRef.current.mode !== "paged") return;
                e.preventDefault();
                const now = Date.now();
                if (now - lastWheel < 350 || Math.abs(e.deltaY) < 4) return;
                lastWheel = now;
                handlersRef.current.turn(e.deltaY > 0 ? 1 : -1);
            },
            { passive: false },
        );
        let ticking = false;
        win.addEventListener("scroll", () => {
            if (settingsRef.current.mode !== "scroll" || !pos.current.ready || ticking) return;
            ticking = true;
            requestAnimationFrame(() => {
                ticking = false;
                const root = doc.documentElement;
                const max = Math.max(1, root.scrollHeight - root.clientHeight);
                pos.current.frac = Math.min(1, root.scrollTop / max);
                setFrac(pos.current.frac);
                handlersRef.current.scheduleSave();
            });
        });
        // Late-loading images change the chapter's length
        doc.addEventListener("load", () => handlersRef.current.scheduleLayout(), true);

        await settle(doc);
        if (token !== loadToken.current) return;
        layout(pending.current);
        pending.current = { frac: pos.current.frac };
        el.style.visibility = "visible";
        slide(arrive.current);
        arrive.current = 0;
        win.focus();
        scheduleSave();
    }, [layout, scheduleSave, touchActivity, slide]);

    // Highlights added, changed or removed
    useEffect(() => {
        if (pos.current.ready) paintHighlights();
    }, [highlights, paintHighlights]);

    // Re-flow when the settings change or the window is resized
    useEffect(() => {
        if (pos.current.ready) layout();
    }, [r.mode, r.fontFamily, r.fontSize, r.lineHeight, r.margin, themeId, settings.accent, layout]);

    useEffect(() => {
        const media = window.matchMedia(DOCKS);
        const update = () => setDocks(media.matches);
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);

    const startNext = async () => {
        window.clearTimeout(saveTimer.current);
        if (dirty.current) await save();
        onNext?.();
    };

    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        const observer = new ResizeObserver(() => {
            setSpread(host.clientWidth >= SPREAD_AT);
            scheduleLayout();
        });
        observer.observe(host);
        return () => observer.disconnect();
    }, [scheduleLayout]);

    useVolumeKeys((direction) => turn(direction === "down" ? 1 : -1));

    // The note box and the search box keep Android's menu, for pasting
    useOwnSelectionMenu(panel === null && editing === null);

    // Android: Back closes what is on top, then the book
    useBackButton(true, close);
    useBackButton(narrow && chrome, () => setChrome(false));
    useBackButton(panel !== null, () => setPanel(null));
    useBackButton(ended, () => setEnded(false));
    // The phone's controls would sit over the end card and dim it
    useEffect(() => {
        if (ended) setChrome(false);
    }, [ended]);
    useBackButton(editing !== null, () => setEditing(null));

    // ---- what the toolbars show ------------------------------------------------------
    const tocSpine = useMemo(
        () => (info ? info.toc.map((t) => info.spine.indexOf(t.href.split("#")[0])) : []),
        [info],
    );
    const activeToc = useMemo(() => {
        let found = -1;
        tocSpine.forEach((s, i) => {
            if (s >= 0 && s <= spine) found = i;
        });
        return found;
    }, [tocSpine, spine]);
    const chapterTitle = info && activeToc >= 0 ? info.toc[activeToc].label : `Section ${spine + 1}`;
    const total = info?.spine.length ?? 1;
    const overall = Math.min(1, (spine + frac + (paged ? 1 / pages : 0)) / total);
    const percent = Math.round(overall * 100);

    const [scrub, setScrub] = useState<number | null>(null);
    useEffect(() => {
        if (scrub === null) return;
        const t = setTimeout(() => {
            const value = Math.min(total - 1e-6, scrub * total);
            goChapter(Math.floor(value), { frac: value - Math.floor(value) });
            setScrub(null);
        }, 300);
        return () => clearTimeout(t);
    }, [scrub, total, goChapter]);

    const flash = (text: string) => {
        setNote(text);
        setTimeout(() => setNote(null), 1800);
    };

    const addMark = async () => {
        const p = pos.current;
        try {
            const m = await api.addBookmark(book.id, `${chapterTitle} · ${percent}%`, overall, {
                spine: p.spine,
                frac: p.frac,
            } satisfies EpubPosition);
            setMarks((x) => [...x, m]);
            flash("Bookmark added");
        } catch (e) {
            flash(errorMessage(e));
        }
    };

    const jumpToc = (href: string) => {
        const [path, fragment] = href.split("#");
        const index = info?.spine.indexOf(path) ?? -1;
        if (index < 0) return;
        setPanel(null);
        goChapter(index, fragment ? { fragment } : { frac: 0 });
    };

    const jumpMark = (m: Bookmark) => {
        const p = m.position as Partial<EpubPosition>;
        setPanel(null);
        goChapter(p.spine ?? 0, { frac: p.frac ?? 0 });
    };

    /** The contents entry a chapter falls under, for naming a result */
    const labelFor = (index: number) => {
        let found = -1;
        tocSpine.forEach((sp, i) => {
            if (sp >= 0 && sp <= index) found = i;
        });
        return info && found >= 0 ? info.toc[found].label : `Section ${index + 1}`;
    };

    const runSearch = async (raw: string) => {
        const q = raw.trim();
        if (q.length < 2 || !info) return;
        const token = ++searchToken.current;
        setHits([]);
        setSearched(q);
        let all: SearchHit[] = [];
        for (let i = 0; i < info.spine.length; i++) {
            if (token !== searchToken.current) return;
            setSearching({ done: i, total: info.spine.length });
            try {
                const text = await chapterText(book.id, info.spine[i], parseChapter);
                all = all.concat(findAll(text, q, i));
            } catch {
                // A chapter that won't load just has no results
            }
            if (i % 3 === 2) setHits(all);
            if (all.length >= 300) break;
        }
        if (token !== searchToken.current) return;
        setHits(all);
        setSearching(null);
    };

    const jumpHit = (h: SearchHit) => {
        setPanel(null);
        goChapter(h.spine, { range: { start: h.start, end: h.end, hit: true } });
    };

    const addHighlight = async (p: Pick, withNote: boolean) => {
        try {
            const h = await api.addHighlight(book.id, pos.current.spine, p.start, p.end, p.text, "");
            setHighlights((x) => [...x, h]);
            frameRef.current?.contentWindow?.getSelection()?.removeAllRanges();
            setPick(null);
            if (withNote) {
                setDraft("");
                setEditing({ id: h.id, x: p.x, y: p.y });
            }
        } catch (e) {
            flash(errorMessage(e));
        }
    };

    const copyPick = async (p: Pick) => {
        try {
            await navigator.clipboard.writeText(p.text);
            flash("Copied");
        } catch {
            flash("Couldn't copy that");
        }
        frameRef.current?.contentWindow?.getSelection()?.removeAllRanges();
        setPick(null);
    };

    const saveNote = async () => {
        if (!editing) return;
        const id = editing.id;
        const note = draft.trim();
        await api.setHighlightNote(id, note).catch(() => {});
        setHighlights((x) => x.map((h) => (h.id === id ? { ...h, note } : h)));
        setEditing(null);
    };

    const removeHighlight = (id: string) => {
        removeLater(id, "Highlight", () => api.removeHighlight(id));
        setEditing(null);
    };

    const jumpHighlight = (h: Highlight) => {
        setPanel(null);
        goChapter(h.spine, { range: { start: h.start, end: h.end } });
    };

    const fg = { color: theme.fg };
    const muted = { color: theme.muted };
    const line = `1px solid ${theme.line}`;
    // The app's own parts (cards, badges, the sliding choice) drawn in the reader's theme
    const palette = {
        "--background": theme.bg,
        "--panel": theme.panel,
        "--card": theme.card,
        "--popover": theme.card,
        "--secondary": `color-mix(in srgb, ${theme.fg} 6%, ${theme.bg})`,
        "--hairline": theme.line,
        "--border": theme.line2,
        "--foreground": theme.fg,
        "--muted-foreground": theme.muted,
        "--faint": theme.faint,
        "--brand": theme.link,
        "--primary": theme.fill,
        "--tint": `${theme.fill}21`,
        "--edge": `${theme.link}8c`,
    } as React.CSSProperties;
    const docked = docks && contentsOpen;
    const lastPage = next && spine === total - 1 && (paged ? frac + 1 / pages >= 0.999 : frac >= 0.98);

    const host = frameRef.current;
    const found =
        lengths && host?.clientWidth
            ? estimate(lengths, { spine, frac, pages }, { w: host.clientWidth, h: host.clientHeight }, r)
            : null;
    const pageText = found
        ? `Page ${found.page} of ${found.pages}`
        : paged
          ? `Page ${Math.min(pages, Math.floor(frac * pages) + 1)} of ${pages} in this chapter`
          : "";
    const chapterTime = found ? `${timeFor(found.chapterLeft)} left` : "";

    const scrubber = (style?: React.CSSProperties) => (
        <input
            type="range"
            min={0}
            max={1000}
            value={Math.round((scrub ?? overall) * 1000)}
            onChange={(e) => setScrub(Number(e.target.value) / 1000)}
            aria-label="Position in the book"
            className="scrub block w-full"
            style={{ "--fill": `${(scrub ?? overall) * 100}%`, "--rail": `${theme.muted}40`, ...style } as React.CSSProperties}
        />
    );

    const sortedHighlights = [...highlights].sort((a, b) => a.spine - b.spine || a.start - b.start);

    /** Highlights, notes and bookmarks of this book, as cards */
    const removeClass = "press tap flex size-7 shrink-0 items-center justify-center rounded-(--r-control) text-faint hover:bg-secondary hover:text-foreground";
    const saved =
        marks.length === 0 && highlights.length === 0 ? (
            <div className="rounded-(--r-card) border border-dashed border-border px-4 py-6 text-center">
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                    Nothing saved in this book yet. Bookmark this place, or select some text to highlight it.
                </p>
                <div className="mt-4 flex justify-center">
                    <GhostButton onClick={addMark}>Bookmark this page</GhostButton>
                </div>
            </div>
        ) : (
            <ul className="relative flex flex-col gap-2.5">
                <AnimatePresence mode="popLayout">
                    {sortedHighlights.map((h, i) => (
                        <motion.li key={h.id} {...rowMotion(i)} className={`w-full ${CARD}`}>
                            <Strip label={labelFor(h.spine)}>
                                <button type="button" aria-label="Remove highlight" onClick={() => removeHighlight(h.id)} className={`-my-1 -mr-2 ${removeClass}`}>
                                    <X size={13} />
                                </button>
                            </Strip>
                            <button type="button" onClick={() => jumpHighlight(h)} className="w-full p-3 text-left hover:bg-secondary focus-visible:-outline-offset-2">
                                <span className="line-clamp-4 border-l-2 border-primary pl-3 font-serif text-sm leading-normal">{h.text}</span>
                                {h.note ? <span className="mt-2 block pl-3.5 text-xs text-muted-foreground">{h.note}</span> : null}
                            </button>
                        </motion.li>
                    ))}
                    {marks.map((m, i) => (
                        <motion.li key={m.id} {...rowMotion(highlights.length + i)} className={`flex w-full items-center pr-1.5 ${CARD}`}>
                            <button type="button" onClick={() => jumpMark(m)} className="flex min-w-0 flex-1 items-center gap-2 p-3 text-left text-[13px] hover:bg-secondary focus-visible:-outline-offset-2">
                                <BookmarkIcon size={13} className="shrink-0 text-faint" />
                                <span className="truncate font-semibold">{m.label}</span>
                            </button>
                            <button
                                type="button"
                                aria-label="Remove bookmark"
                                className={removeClass}
                                onClick={() => removeLater(m.id, "Bookmark", () => api.removeBookmark(m.id))}
                            >
                                <X size={13} />
                            </button>
                        </motion.li>
                    ))}
                </AnimatePresence>
            </ul>
        );

    /** The contents, with a rail marking the chapter you're in */
    const contents = (
        <div className="ml-3.5">
            {info && !info.toc.length ? (
                <p className="pr-3 text-[13px] leading-relaxed text-muted-foreground">This book has no table of contents. Use search to find your place.</p>
            ) : null}
            {info?.toc.map((t, i) => (
                <button
                    key={i}
                    type="button"
                    onClick={() => jumpToc(t.href)}
                    aria-current={i === activeToc ? "location" : undefined}
                    className={`press block min-h-9 w-full border-l-2 py-1.5 pr-3 text-left text-[13px] leading-snug max-md:min-h-11 ${
                        i === activeToc ? "border-brand font-semibold text-brand" : "border-hairline text-muted-foreground hover:text-foreground"
                    }`}
                    style={{ paddingLeft: 12 + t.level * 14 }}
                >
                    {t.label}
                </button>
            ))}
        </div>
    );

    const openSearch = () => {
        setTab("search");
        setPanel("toc");
    };
    const openContents = () => {
        if (docks) return setContentsOpen((open) => !open);
        setTab("contents");
        setPanel(panel === "toc" ? null : "toc");
    };
    const openSaved = () => {
        setTab("saved");
        setPanel("toc");
    };
    const bookmarkButton = (
        <IconButton neutral label="Add bookmark" onClick={addMark} className="size-11">
            <SwapIcon
                showSecond={note === "Bookmark added"}
                first={<BookmarkIcon size={19} style={fg} />}
                second={<Check size={19} style={{ color: theme.link }} />}
            />
        </IconButton>
    );

    /** How a small pop-up over the text comes and goes */
    const popup = {
        initial: { opacity: 0, scale: 0.9, y: 6 },
        animate: { opacity: 1, scale: 1, y: 0, transition: { default: springs.quick, opacity: fade.in } },
        exit: { opacity: 0, scale: 0.95, transition: fade.out },
    };
    /** How a sheet (phones) or a card under its button (wider) comes and goes */
    const sheet = narrow
        ? { initial: { y: "100%" }, animate: { y: 0, transition: springs.page }, exit: { y: "100%", transition: { duration: 0.2, ease: easeExit } } }
        : {
              initial: { opacity: 0, scale: 0.9 },
              animate: { opacity: 1, scale: 1, transition: { default: springs.base, opacity: fade.in } },
              exit: { opacity: 0, scale: 0.96, transition: fade.out },
          };

    const controls = [
        { label: "Contents", icon: List, run: openContents },
        { label: "Text", icon: Type, run: () => setPanel("type") },
        { label: "Notes", icon: Highlighter, run: openSaved },
        { label: "Theme", icon: Sun, run: () => setPanel("theme") },
    ];

    return (
        <div
            className="fixed inset-0 flex flex-col overflow-hidden"
            style={{ ...palette, background: theme.bg, color: theme.fg, paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
        >
            {/* Top: on a phone just the chapter's name, until you tap */}
            <header className="flex h-14 shrink-0 items-center gap-1 px-2 md:px-4" style={narrow && !chrome ? undefined : { borderBottom: line }}>
                {narrow && !chrome ? (
                    <div key="name" className="eyebrow w-full animate-swap truncate px-5 text-center">
                        {chapterTitle}
                    </div>
                ) : (
                    <div key="tools" className="flex w-full animate-swap items-center gap-1">
                        <IconButton neutral label="Back to the shelf" onClick={close} className="size-11">
                            <ArrowLeft size={20} style={muted} />
                        </IconButton>
                        <div className="min-w-0 flex-1 truncate px-2 text-sm font-bold">{narrow ? "" : book.title}</div>
                        {narrow ? (
                            <>
                                <IconButton neutral label="Search in book" onClick={openSearch} className="size-11">
                                    <Search size={19} style={fg} />
                                </IconButton>
                                {bookmarkButton}
                            </>
                        ) : (
                            <>
                                <IconButton neutral label="Contents" onClick={openContents} active={docks ? contentsOpen : panel === "toc"} className="size-10">
                                    <List size={19} />
                                </IconButton>
                                <IconButton neutral label="Search in book" onClick={openSearch} className="size-10">
                                    <Search size={19} />
                                </IconButton>
                                <IconButton
                                    neutral
                                    label="Text settings"
                                    onClick={() => setPanel(panel === "type" ? null : "type")}
                                    active={panel === "type"}
                                    className="size-10"
                                >
                                    <Type size={19} />
                                </IconButton>
                                {bookmarkButton}
                                <IconButton
                                    neutral
                                    label={notesOpen ? "Hide notes" : "Show notes"}
                                    onClick={() => updateSettings({ reader: { notes: !notesOpen } })}
                                    active={notesOpen}
                                    className="size-10"
                                >
                                    <PanelRight size={19} />
                                </IconButton>
                            </>
                        )}
                    </div>
                )}
            </header>

            <div className="flex min-h-0 flex-1">
                {docked && !narrow ? (
                    <motion.nav
                        aria-label="Contents"
                        className="flex w-[220px] shrink-0 flex-col border-r border-hairline bg-panel"
                        initial={{ opacity: 0, x: -28 }}
                        animate={{ opacity: 1, x: 0, transition: { default: springs.page, opacity: fade.in } }}
                    >
                        <Strip label="Contents">
                            <Badge>{info?.toc.length ?? 0}</Badge>
                        </Strip>
                        <div className="min-h-0 flex-1 overflow-y-auto py-3">{contents}</div>
                    </motion.nav>
                ) : null}
                <div className="relative min-w-0 flex-1">
                    <div ref={hostRef} className={`relative mx-auto h-full w-full overflow-hidden ${paged ? "max-w-[1120px]" : "max-w-[780px]"}`}>
                        {error ? (
                            <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
                                <p className="text-xl font-bold">This book couldn't be opened</p>
                                <p className="max-w-sm text-[13px]" style={muted}>
                                    {error}
                                </p>
                                <button type="button" onClick={close} className="press min-h-(--h-control) rounded-(--r-control) border px-4 text-[13px]" style={{ borderColor: `${theme.muted}66` }}>
                                    Back to the shelf
                                </button>
                            </div>
                        ) : frame ? (
                            // Each chapter gets a new frame, which would show white (or the book's own page colour)
                            // before the theme is in it, so it stays hidden until onFrameLoad has laid it out
                            <iframe
                                key={frame.key}
                                ref={frameRef}
                                title={book.title}
                                sandbox="allow-same-origin"
                                srcDoc={frame.html}
                                onLoad={onFrameLoad}
                                className="absolute inset-0 size-full border-0"
                                style={{ background: theme.bg, visibility: "hidden" }}
                            />
                        ) : (
                            <p role="status" className="eyebrow flex h-full items-center justify-center">
                                Opening…
                            </p>
                        )}
                        {paged && spread && !error ? (
                            <div aria-hidden className="pointer-events-none absolute inset-y-5 left-1/2 w-px" style={{ background: `${theme.muted}33` }} />
                        ) : null}
                        <AnimatePresence>
                            {pick ? (
                                <motion.div
                                    key="pick"
                                    {...popup}
                                    className="absolute z-10 flex gap-1 rounded-(--r-dialog) p-1 shadow-lg max-md:[&>button]:min-h-11"
                                    style={{
                                        left: Math.max(8, Math.min(pick.x - (onAndroid() ? 112 : 80), (hostRef.current?.clientWidth ?? 600) - (onAndroid() ? 240 : 176))),
                                        top: Math.max(4, pick.y),
                                        background: theme.fg,
                                        color: theme.bg,
                                    }}
                                >
                                    <button type="button" onClick={() => addHighlight(pick, false)} className="press flex items-center gap-1.5 rounded-(--r-control) px-3 py-1.5 text-[13px]">
                                        <Highlighter size={14} />
                                        Highlight
                                    </button>
                                    <button type="button" onClick={() => addHighlight(pick, true)} className="press rounded-(--r-control) px-3 py-1.5 text-[13px]">
                                        Note
                                    </button>
                                    {onAndroid() ? (
                                        <button type="button" onClick={() => copyPick(pick)} className="press rounded-(--r-control) px-3 py-1.5 text-[13px]">
                                            Copy
                                        </button>
                                    ) : null}
                                </motion.div>
                            ) : null}
                            {editing ? (
                                <motion.div
                                    key="edit"
                                    {...popup}
                                    className="absolute z-10 w-64 rounded-(--r-dialog) p-3 shadow-lg"
                                    style={{
                                        left: Math.max(8, Math.min(editing.x - 128, (hostRef.current?.clientWidth ?? 600) - 264)),
                                        top: Math.max(4, Math.min(editing.y, (hostRef.current?.clientHeight ?? 500) - 170)),
                                        background: theme.card,
                                        border: `1px solid ${theme.muted}44`,
                                    }}
                                >
                                    <div className="mb-2 flex items-center justify-between">
                                        <span className="eyebrow">Note</span>
                                        <IconButton neutral label="Close" onClick={() => setEditing(null)} className="tap -mr-1 size-7">
                                            <X size={14} />
                                        </IconButton>
                                    </div>
                                    <textarea
                                        value={draft}
                                        onChange={(e) => setDraft(e.target.value)}
                                        rows={3}
                                        placeholder="Add a note"
                                        aria-label="Note for this highlight"
                                        className="w-full resize-none rounded-(--r-control) bg-transparent p-2 text-[13px]"
                                        style={{ border: `1px solid ${theme.muted}55`, color: theme.fg }}
                                    />
                                    <div className="mt-2 flex items-center justify-between text-[13px]">
                                        <button type="button" onClick={() => removeHighlight(editing.id)} className="press min-h-(--h-control)" style={muted}>
                                            Remove highlight
                                        </button>
                                        <PrimaryButton onClick={saveNote}>Save</PrimaryButton>
                                    </div>
                                </motion.div>
                            ) : null}
                            {note ? (
                                <motion.div key="toast" {...popup} role="status" className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
                                    <span className="rounded-(--r-control) px-4 py-2 font-mono text-xs" style={{ background: theme.fg, color: theme.bg }}>
                                        {note}
                                    </span>
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </div>
                    <AnimatePresence>
                        {ended && next ? (
                            <motion.div
                                key="end"
                                className="absolute inset-0 flex items-center justify-center overflow-y-auto p-5"
                                style={{ background: theme.bg }}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1, transition: fade.in }}
                                exit={{ opacity: 0, transition: fade.out }}
                            >
                                <NextVolume book={book} next={next} onStart={startNext} onBack={() => setEnded(false)} onShelf={close} />
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    {/* Phones: the page dims behind the controls, and a tap on it puts them away */}
                    <AnimatePresence>
                        {narrow && chrome ? (
                            <motion.button
                                type="button"
                                aria-label="Hide reading controls"
                                onClick={() => setChrome(false)}
                                className="absolute inset-0 z-10"
                                style={{ background: theme.bg }}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 0.6, transition: fade.in }}
                                exit={{ opacity: 0, transition: fade.out }}
                            />
                        ) : null}
                    </AnimatePresence>
                </div>

                {notesOpen ? (
                    <motion.aside
                        aria-label="Notes"
                        className="flex w-[280px] shrink-0 flex-col"
                        style={{ borderLeft: line }}
                        initial={{ opacity: 0, x: 28 }}
                        animate={{ opacity: 1, x: 0, transition: { default: springs.page, opacity: fade.in } }}
                    >
                        <Strip label="Notes">
                            <Badge accent>{highlights.length + marks.length}</Badge>
                        </Strip>
                        <div className="min-h-0 flex-1 overflow-y-auto p-3">{saved}</div>
                    </motion.aside>
                ) : null}
            </div>

            {/* Bottom: where you are */}
            {narrow ? (
                <footer className="flex h-12 shrink-0 items-center justify-between px-7 font-mono text-xs" style={muted}>
                    <span>{percent}%</span>
                    {lastPage ? (
                        <button type="button" onClick={() => setEnded(true)} className="press truncate pl-3 text-brand">
                            Up next: {volumeLabel(next) ?? next.title} →
                        </button>
                    ) : (
                        <span>{chapterTime}</span>
                    )}
                </footer>
            ) : (
                <footer className="shrink-0 px-8 pb-3.5 pt-2" style={{ borderTop: line }}>
                    {scrubber()}
                    <div className="flex justify-between gap-4 font-mono text-xs" style={muted}>
                        <span>
                            {[pageText, `${percent}%`].filter(Boolean).join(" · ")}
                        </span>
                        {lastPage ? (
                            <button type="button" onClick={() => setEnded(true)} className="press truncate text-brand">
                                Up next: {volumeLabel(next) ?? next.title} →
                            </button>
                        ) : (
                            <span>{chapterTime ? `${chapterTime} in chapter` : ""}</span>
                        )}
                    </div>
                </footer>
            )}

            {/* Phones: the controls, as a sheet */}
            <AnimatePresence>
                {narrow && chrome && !panel ? (
                    <motion.section
                        aria-label="Reading controls"
                        className="absolute inset-x-0 bottom-0 z-10 rounded-t-(--r-dialog) border-t border-border px-5 pt-5 shadow-[0_-10px_30px_rgba(0,0,0,0.25)]"
                        style={{ background: theme.card, paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
                        {...sheet}
                    >
                        <div className="truncate text-base font-bold">{chapterTitle}</div>
                        <div className="mb-3 mt-1.5 font-mono text-xs" style={muted}>
                            {[pageText, chapterTime].filter(Boolean).join(" · ")}
                        </div>
                        {scrubber({ "--knob": "20px", "--track": "5px" } as React.CSSProperties)}
                        <div className="mt-3 flex">
                            {controls.map(({ label, icon: Icon, run }) => (
                                <button key={label} type="button" onClick={run} className="press flex min-h-[60px] flex-1 flex-col items-center justify-center gap-1.5 text-xs">
                                    <Icon size={21} strokeWidth={1.6} />
                                    {label}
                                </button>
                            ))}
                        </div>
                    </motion.section>
                ) : null}
            </AnimatePresence>

            {/* Contents, search and saved: a drawer from the left */}
            <AnimatePresence>
                {panel === "toc" ? (
                    <div key="drawer" className="absolute inset-0 z-20" role="dialog" aria-label="Contents, search and saved">
                        <motion.button
                            type="button"
                            aria-label="Close panel"
                            className="absolute inset-0 bg-black/45"
                            onClick={() => setPanel(null)}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1, transition: fade.in }}
                            exit={{ opacity: 0, transition: fade.out }}
                        />
                        <motion.div
                            className="relative flex h-full w-[min(360px,90vw)] flex-col"
                            style={{ background: theme.bg, borderRight: `1px solid ${theme.muted}44` }}
                            initial={{ x: "-100%" }}
                            animate={{ x: 0, transition: springs.page }}
                            exit={{ x: "-100%", transition: { duration: 0.2, ease: easeExit } }}
                        >
                            <div className="flex items-center gap-2 px-3 py-2.5" style={{ borderBottom: line }}>
                                <Segmented
                                    className="flex-1"
                                    value={tab}
                                    onChange={(t) => setTab(t)}
                                    options={[
                                        { id: "contents", label: "Contents" },
                                        { id: "search", label: "Search" },
                                        { id: "saved", label: "Saved" },
                                    ]}
                                />
                                <IconButton neutral label="Close" onClick={() => setPanel(null)}>
                                    <X size={16} style={fg} />
                                </IconButton>
                            </div>
                            <div key={tab} className="min-h-0 flex-1 animate-swap overflow-y-auto py-1">
                                {tab === "contents" ? (
                                    contents
                                ) : tab === "search" ? (
                                    <div>
                                        <form
                                            onSubmit={(e) => {
                                                e.preventDefault();
                                                runSearch(query);
                                            }}
                                            className="flex gap-2 p-3"
                                        >
                                            <input
                                                value={query}
                                                onChange={(e) => setQuery(e.target.value)}
                                                placeholder="Search this book"
                                                aria-label="Search this book"
                                                autoFocus
                                                className="h-(--h-control) min-w-0 flex-1 rounded-(--r-control) bg-transparent px-3 text-[13px]"
                                                style={{ border: `1px solid ${theme.muted}55`, color: theme.fg }}
                                            />
                                            <button type="submit" className="press h-(--h-control) rounded-(--r-control) px-3 text-[13px]" style={{ border: `1px solid ${theme.muted}55` }}>
                                                Search
                                            </button>
                                        </form>
                                        {searching ? (
                                            <p className="px-4 pb-2 text-xs" style={muted}>
                                                Searching… {searching.done} of {searching.total} chapters
                                            </p>
                                        ) : searched !== null ? (
                                            <p className="px-4 pb-2 text-xs" style={muted}>
                                                {hits.length === 0
                                                    ? `Nothing found for “${searched}”. Try another word.`
                                                    : `${hits.length}${hits.length >= 300 ? "+" : ""} ${hits.length === 1 ? "result" : "results"} for “${searched}”`}
                                            </p>
                                        ) : null}
                                        {hits.map((h, i) => (
                                            <button key={`${h.spine}-${h.start}-${i}`} type="button" onClick={() => jumpHit(h)} className="block w-full px-4 py-2 text-left text-[13px]">
                                                <span className="block truncate text-xs" style={muted}>
                                                    {labelFor(h.spine)}
                                                </span>
                                                <span className="line-clamp-2">
                                                    {h.before}
                                                    <mark className="rounded-(--r-badge) px-0.5" style={{ background: `${theme.link}55`, color: "inherit" }}>
                                                        {h.match}
                                                    </mark>
                                                    {h.after}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="px-3 py-2">{saved}</div>
                                )}
                            </div>
                        </motion.div>
                    </div>
                ) : null}
            </AnimatePresence>

            {/* Text settings, or just the theme */}
            <AnimatePresence>
                {panel === "type" || panel === "theme" ? (
                    <div key="type" className="absolute inset-0 z-20 flex items-end justify-center md:items-start md:justify-end">
                        <button type="button" aria-label="Close panel" className="absolute inset-0" onClick={() => setPanel(null)} />
                        <motion.div
                            {...swipe}
                            className="relative w-full rounded-t-(--r-dialog) border border-border p-5 shadow-2xl max-md:touch-none md:mr-3 md:mt-14 md:w-80 md:rounded-(--r-dialog)"
                            style={{ background: theme.card, transformOrigin: "top right", paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
                            role="dialog"
                            aria-label={panel === "theme" ? "Theme" : "Text settings"}
                            {...sheet}
                        >
                            <GrabHandle />
                            <div className="-mt-1 mb-2 flex items-center justify-between">
                                <h2 className="text-lg font-bold">{panel === "theme" ? "Theme" : "Text settings"}</h2>
                                <IconButton neutral label="Close" onClick={() => setPanel(null)} className="tap -mr-2 size-9">
                                    <X size={16} />
                                </IconButton>
                            </div>
                            <div className="settle">
                                <TypeSettings r={r} themeOnly={panel === "theme"} />
                            </div>
                        </motion.div>
                    </div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="mb-4 last:mb-0">
            <div className="eyebrow mb-1.5">{label}</div>
            {children}
        </div>
    );
}

function TypeSettings({ r, themeOnly }: { r: Settings["reader"]; themeOnly: boolean }) {
    const set = (patch: Partial<Settings["reader"]>) => updateSettings({ reader: patch });
    const appDark = useAppDark();
    const { accent: preset } = useSettings();
    /** How far along a slider is, for the part it colours in */
    const fill = (value: number, min: number, max: number) => ({ "--fill": `${((value - min) / (max - min)) * 100}%` }) as React.CSSProperties;
    const choices: ReaderThemeChoice[] = ["auto", "light", "sepia", "dark", "black"];
    const themes = (
        <Row label="Theme">
            <div className="flex gap-2">
                {choices.map((id) => {
                    const t = readerTheme(resolveReaderTheme(id, appDark), preset);
                    const label = id === "auto" ? "Auto" : t.label;
                    return (
                        <button
                            key={id}
                            type="button"
                            onClick={(e) => revealTheme(() => set({ theme: id }), pressPoint(e))}
                            aria-label={label}
                            aria-pressed={r.theme === id}
                            className="press flex h-12 flex-1 items-center justify-center rounded-(--r-control) text-xs"
                            style={{ background: t.bg, color: t.fg, border: `2px solid ${r.theme === id ? t.link : "#7f7f7f55"}` }}
                        >
                            {id === "auto" ? "Auto" : "Aa"}
                        </button>
                    );
                })}
            </div>
        </Row>
    );
    if (themeOnly) return themes;
    return (
        <>
            <Row label="Layout">
                <Segmented
                    value={r.mode}
                    onChange={(mode) => set({ mode })}
                    options={[
                        { id: "paged", label: "Pages" },
                        { id: "scroll", label: "Scroll" },
                    ]}
                />
            </Row>
            <Row label="Font">
                <Segmented
                    value={r.fontFamily}
                    onChange={(fontFamily) => set({ fontFamily })}
                    options={[
                        { id: "serif", label: "Serif" },
                        { id: "sans", label: "Sans" },
                    ]}
                />
            </Row>
            <Row label={`Size · ${r.fontSize}`}>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        aria-label="Smaller text"
                        onClick={() => set({ fontSize: Math.max(12, r.fontSize - 1) })}
                        className="press flex size-(--h-control) shrink-0 items-center justify-center rounded-(--r-control)"
                        style={{ background: "#7f7f7f22" }}
                    >
                        <Minus size={16} />
                    </button>
                    <input
                        type="range"
                        min={12}
                        max={32}
                        value={r.fontSize}
                        onChange={(e) => set({ fontSize: Number(e.target.value) })}
                        aria-label="Text size"
                        className="scrub min-w-0 flex-1"
                        style={fill(r.fontSize, 12, 32)}
                    />
                    <button
                        type="button"
                        aria-label="Larger text"
                        onClick={() => set({ fontSize: Math.min(32, r.fontSize + 1) })}
                        className="press flex size-(--h-control) shrink-0 items-center justify-center rounded-(--r-control)"
                        style={{ background: "#7f7f7f22" }}
                    >
                        <Plus size={16} />
                    </button>
                </div>
            </Row>
            <Row label={`Line spacing · ${r.lineHeight.toFixed(1)}`}>
                <input
                    type="range"
                    min={1.2}
                    max={2.4}
                    step={0.1}
                    value={r.lineHeight}
                    onChange={(e) => set({ lineHeight: Number(e.target.value) })}
                    aria-label="Line spacing"
                    className="scrub block w-full"
                    style={fill(r.lineHeight, 1.2, 2.4)}
                />
            </Row>
            <Row label={`Margins · ${r.margin}`}>
                <input
                    type="range"
                    min={8}
                    max={96}
                    step={4}
                    value={r.margin}
                    onChange={(e) => set({ margin: Number(e.target.value) })}
                    aria-label="Margins"
                    className="scrub block w-full"
                    style={fill(r.margin, 8, 96)}
                />
            </Row>
            {themes}
        </>
    );
}
