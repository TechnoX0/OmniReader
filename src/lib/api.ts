import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export type Kind = "epub" | "cbz" | "pdf";
export type Status = "reading" | "planned" | "completed" | "onHold" | "dropped";

export interface Book {
    id: string;
    hash: string;
    title: string;
    author: string;
    kind: Kind;
    file: string;
    cover: string | null;
    added: number;
    lastRead: number | null;
    status: Status;
    progress: number;
    position: unknown | null;
    pages: number | null;
    rtl: boolean;
    /** Empty when it belongs to none */
    series: string | null;
    seriesIndex: number | null;
    /** Unpacked size of an EPUB's chapters, which says how long it is */
    length: number | null;
}

/** What a book's file says about it */
export interface BookDetails {
    description: string | null;
    tags: string[];
}

export interface Bookmark {
    id: string;
    bookId: string;
    label: string;
    progress: number;
    position: unknown;
    created: number;
}

/** A marked passage in an EPUB. start and end count characters of the chapter's text. */
export interface Highlight {
    id: string;
    bookId: string;
    spine: number;
    start: number;
    end: number;
    text: string;
    note: string;
    created: number;
}

export interface Library {
    books: Book[];
    bookmarks: Bookmark[];
    highlights: Highlight[];
    /** Seconds read on each day, keyed "2026-12-21" */
    readingDays: Record<string, number>;
}

export interface TocItem {
    label: string;
    href: string;
    level: number;
}

export interface EpubInfo {
    spine: string[];
    toc: TocItem[];
}

export interface ImportResult {
    source: string;
    status: "imported" | "duplicate" | "error";
    book: Book | null;
    error: string | null;
}

export interface RestoreSummary {
    matched: number;
    unmatched: number;
    bookmarks: number;
    highlights: number;
    settings: unknown | null;
}

/** Where the reader stopped in an EPUB: a chapter, and how far through it (0 to 1) */
export interface EpubPosition {
    spine: number;
    frac: number;
    /** Only when opening at a highlight: the characters of the chapter to bring into view */
    range?: { start: number; end: number };
    // What the home screen shows about where you stopped
    chapter?: string;
    /** The first words of the page */
    excerpt?: string;
    /** Screen page and how many there are, estimated for the window it was read in */
    page?: number;
    pages?: number;
    /** Characters of the book still to read */
    left?: number;
}

/** Where the reader stopped in a comic or a PDF, counting pages from 0 */
export interface ComicPosition {
    page: number;
}

export const STATUS_LABEL: Record<Status, string> = {
    reading: "Reading",
    planned: "Plan to read",
    completed: "Completed",
    onHold: "On hold",
    dropped: "Dropped",
};

// `book://` is served by the Rust side. On Windows and Android the web view
// turns it into http://book.localhost/, so ask Tauri for the right prefix.
const BOOK_ORIGIN = convertFileSrc("x", "book").slice(0, -1);

/** URL of a file inside a book (a chapter, an image, a comic page) */
export function bookUrl(id: string, path: string): string {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    return `${BOOK_ORIGIN}${encodeURIComponent(id)}/${encoded}`;
}

export function coverUrl(file: string): string {
    return `${BOOK_ORIGIN}cover/${encodeURIComponent(file)}`;
}

/** The path inside a book for a URL made by bookUrl, or null if it belongs to something else */
export function bookPathFromUrl(id: string, url: string): string | null {
    const prefix = `${BOOK_ORIGIN}${encodeURIComponent(id)}/`;
    if (!url.startsWith(prefix)) return null;
    const rest = url.slice(prefix.length).split("#")[0].split("?")[0];
    return rest
        .split("/")
        .map((s) => decodeURIComponent(s))
        .join("/");
}

export const api = {
    library: () => invoke<Library>("list_library"),
    bookDetails: (id: string) => invoke<BookDetails>("book_details", { id }),
    /** `names` are the files' own names, for paths that don't carry them */
    importBooks: (paths: string[], names?: (string | null)[]) => invoke<ImportResult[]>("import_books", { paths, names }),
    finishPdf: (id: string, pages: number, title: string | null, author: string | null, cover: number[] | null) =>
        invoke<void>("finish_pdf", { id, pages, title, author, cover }),
    removeBook: (id: string) => invoke<void>("remove_book", { id }),
    setStatus: (id: string, status: Status) => invoke<void>("set_status", { id, status }),
    setRtl: (id: string, rtl: boolean) => invoke<void>("set_rtl", { id, rtl }),
    saveProgress: (id: string, progress: number, position: unknown) =>
        invoke<void>("save_progress", { id, progress, position }),
    epubInfo: (id: string) => invoke<EpubInfo>("epub_info", { id }),
    comicPages: (id: string) => invoke<string[]>("comic_pages", { id }),
    addBookmark: (bookId: string, label: string, progress: number, position: unknown) =>
        invoke<Bookmark>("add_bookmark", { bookId, label, progress, position }),
    removeBookmark: (id: string) => invoke<void>("remove_bookmark", { id }),
    addHighlight: (bookId: string, spine: number, start: number, end: number, text: string, note: string) =>
        invoke<Highlight>("add_highlight", { bookId, spine, start, end, text, note }),
    setHighlightNote: (id: string, note: string) => invoke<void>("set_highlight_note", { id, note }),
    removeHighlight: (id: string) => invoke<void>("remove_highlight", { id }),
    updateBookInfo: (id: string, title: string, author: string, series: string, seriesIndex: number | null) =>
        invoke<Book>("update_book_info", { id, title, author, series, seriesIndex }),
    /** An empty name takes the books out of their series */
    renameSeries: (ids: string[], name: string) => invoke<void>("rename_series", { ids, name }),
    addReadingTime: (day: string, seconds: number) => invoke<void>("add_reading_time", { day, seconds }),
    scanFolder: (path: string) => invoke<ImportResult[]>("scan_folder", { path }),
    exportBackup: (settings: unknown) => invoke<string>("export_backup", { settings }),
    restoreBackup: (json: string) => invoke<RestoreSummary>("restore_backup", { json }),
};

export function errorMessage(e: unknown): string {
    return typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong";
}
