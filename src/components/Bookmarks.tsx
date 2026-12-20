import { X } from "lucide-react";
import { api, type Book, type Bookmark, type EpubPosition, type Highlight } from "@/lib/api";
import { PageTitle } from "./ui";

export function Bookmarks({
    books,
    bookmarks,
    highlights,
    onOpen,
    onChanged,
}: {
    books: Book[];
    bookmarks: Bookmark[];
    highlights: Highlight[];
    onOpen: (book: Book, position: unknown) => void;
    onChanged: () => void;
}) {
    const groups = books
        .map((book) => ({
            book,
            marks: bookmarks.filter((m) => m.bookId === book.id).sort((a, b) => b.created - a.created),
            notes: highlights
                .filter((h) => h.bookId === book.id)
                .sort((a, b) => a.spine - b.spine || a.start - b.start),
        }))
        .filter((g) => g.marks.length > 0 || g.notes.length > 0);
    const count = bookmarks.length + highlights.length;

    return (
        <div className="page-in mx-auto max-w-3xl px-5 py-6 md:px-8 md:py-8">
            <PageTitle title="Saved" sub={`${bookmarks.length} ${bookmarks.length === 1 ? "bookmark" : "bookmarks"} · ${highlights.length} ${highlights.length === 1 ? "highlight" : "highlights"}`} />

            {count === 0 ? (
                <div className="mt-10 border-t border-hairline pt-10 text-center">
                    <h2 className="font-serif text-2xl">Nothing saved yet</h2>
                    <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                        While reading, use the bookmark button to save your place, or select text in a book to highlight it. They will show up here.
                    </p>
                </div>
            ) : (
                <div className="mt-6 space-y-7">
                    {groups.map(({ book, marks, notes }) => (
                        <section key={book.id}>
                            <h2 className="font-serif text-xl">{book.title}</h2>
                            <ul className="mt-1 border-t border-hairline">
                                {marks.map((m) => (
                                    <li key={m.id} className="flex items-center gap-2 border-b border-hairline">
                                        <button
                                            type="button"
                                            onClick={() => onOpen(book, m.position)}
                                            className="flex min-w-0 flex-1 items-baseline justify-between gap-4 py-2.5 text-left"
                                        >
                                            <span className="min-w-0 truncate text-sm">{m.label}</span>
                                            <span className="shrink-0 font-mono text-xs text-faint">
                                                {new Date(m.created * 1000).toLocaleDateString()}
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Remove bookmark"
                                            onClick={async () => {
                                                await api.removeBookmark(m.id);
                                                onChanged();
                                            }}
                                            className="flex size-8 items-center justify-center rounded-lg text-faint hover:bg-accent hover:text-foreground"
                                        >
                                            <X size={14} />
                                        </button>
                                    </li>
                                ))}
                                {notes.map((h) => (
                                    <li key={h.id} className="flex items-start gap-2 border-b border-hairline">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                onOpen(book, { spine: h.spine, frac: 0, range: { start: h.start, end: h.end } } satisfies EpubPosition)
                                            }
                                            className="min-w-0 flex-1 py-2.5 text-left"
                                        >
                                            <span className="line-clamp-2 text-sm">{h.text}</span>
                                            {h.note ? <span className="mt-1 block text-xs italic text-muted-foreground">{h.note}</span> : null}
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Remove highlight"
                                            onClick={async () => {
                                                await api.removeHighlight(h.id);
                                                onChanged();
                                            }}
                                            className="mt-1.5 flex size-8 items-center justify-center rounded-lg text-faint hover:bg-accent hover:text-foreground"
                                        >
                                            <X size={14} />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
