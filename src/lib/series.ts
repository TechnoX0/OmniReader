// Books that share a series name are shown together, in order. One book alone is just a book.

import type { Book } from "./api";

export interface Series {
    key: string;
    name: string;
    /** In reading order */
    books: Book[];
}

export type ShelfEntry = { type: "book"; book: Book } | { type: "series"; series: Series };

/** Capitals and punctuation don't make it a different series. A comic and a novel of one name stay apart. */
export function seriesKey(b: Book): string | null {
    const name = b.series
        ?.toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    return name ? `${b.kind === "cbz" ? "comic" : "book"}:${name}` : null;
}

const inOrder = (a: Book, b: Book) =>
    (a.seriesIndex ?? Infinity) - (b.seriesIndex ?? Infinity) || a.title.localeCompare(b.title, undefined, { numeric: true });

/** Every series with two or more books */
export function seriesIn(books: Book[]): Map<string, Series> {
    const all = new Map<string, Series>();
    for (const book of books) {
        const key = seriesKey(book);
        if (!key) continue;
        const series = all.get(key);
        if (series) series.books.push(book);
        else all.set(key, { key, name: book.series!, books: [book] });
    }
    for (const [key, series] of all) {
        if (series.books.length < 2) all.delete(key);
        else series.books.sort(inOrder);
    }
    return all;
}

/** A list with each series folded into one entry, where its first book was. A lone match stays a book. */
export function shelve(list: Book[], all: Map<string, Series>): ShelfEntry[] {
    const matches = new Map<string, number>();
    for (const book of list) {
        const key = seriesKey(book);
        if (key) matches.set(key, (matches.get(key) ?? 0) + 1);
    }
    const placed = new Set<string>();
    const out: ShelfEntry[] = [];
    for (const book of list) {
        const key = seriesKey(book);
        const series = key && (matches.get(key) ?? 0) > 1 ? all.get(key) : undefined;
        if (!series) out.push({ type: "book", book });
        else if (!placed.has(series.key)) {
            placed.add(series.key);
            out.push({ type: "series", series });
        }
    }
    return out;
}

export const isUnread = (b: Book) => !b.lastRead && b.status !== "completed" && b.status !== "dropped";

/** The volume to pick up: the one being read, or the first unread one after the furthest you got */
export function upNext({ books }: Series): Book {
    const reading = books.filter((b) => b.lastRead && b.status === "reading").sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0))[0];
    if (reading) return reading;
    const reached = books.reduce((found, b, i) => (b.lastRead || b.status === "completed" ? i : found), -1);
    return books.slice(reached + 1).find(isUnread) ?? books.find(isUnread) ?? books[0];
}

/** The volume after this one, if it belongs to a series that has one */
export function volumeAfter(book: Book, books: Book[]): Book | undefined {
    const key = seriesKey(book);
    const series = key ? seriesIn(books).get(key) : undefined;
    const at = series?.books.findIndex((b) => b.id === book.id) ?? -1;
    return at >= 0 ? series!.books[at + 1] : undefined;
}

export const volumeLabel = (b: Book) => (b.seriesIndex === null ? null : `Vol. ${b.seriesIndex}`);
