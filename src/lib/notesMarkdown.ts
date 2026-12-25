// Highlights, notes and bookmarks as plain Markdown, grouped by book and then by chapter

import type { Book, Bookmark, Highlight } from "./api";

export interface NoteGroup {
    book: Book;
    highlights: Highlight[];
    bookmarks: Bookmark[];
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** `chapter` names the chapter a highlight is in */
export function notesMarkdown(groups: NoteGroup[], chapter: (h: Highlight) => string): string {
    const out = ["# Reading notes"];
    for (const { book, highlights, bookmarks } of groups) {
        out.push("", `## ${oneLine(book.title)}`);
        if (book.author) out.push(`*${oneLine(book.author)}*`);
        for (const name of new Set(highlights.map(chapter))) {
            out.push("", `### ${oneLine(name)}`);
            for (const h of highlights.filter((x) => chapter(x) === name)) {
                out.push("", `> ${oneLine(h.text)}`);
                if (h.note) out.push("", h.note.trim());
            }
        }
        if (bookmarks.length) {
            out.push("", "### Bookmarks", "");
            for (const m of bookmarks) out.push(`- ${oneLine(m.label)} (${new Date(m.created * 1000).toLocaleDateString()})`);
        }
    }
    return out.join("\n") + "\n";
}
