import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { api, type Book, type Bookmark, type EpubPosition, type Highlight } from "@/lib/api";
import { rowMotion } from "@/lib/motion";
import { useCascade } from "./motion";
import type { Open } from "./Reading";
import { PageTitle } from "./ui";

/** Every highlight, note and bookmark, grouped by book */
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
    onOpen: Open;
    onChanged: () => void;
}) {
    const cascade = useCascade();
    const groups = books
        .map((book) => ({
            book,
            marks: bookmarks.filter((m) => m.bookId === book.id).sort((a, b) => b.created - a.created),
            notes: highlights.filter((h) => h.bookId === book.id).sort((a, b) => a.spine - b.spine || a.start - b.start),
        }))
        .filter((g) => g.marks.length > 0 || g.notes.length > 0);
    const count = bookmarks.length + highlights.length;

    const remove = async (what: () => Promise<void>) => {
        await what();
        onChanged();
    };
    const removeClass = "press absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-lg text-faint hover:bg-accent hover:text-foreground";

    return (
        <div ref={cascade} className="mx-auto max-w-3xl px-5 py-4 md:px-10 md:py-7">
            <PageTitle
                title="Notes"
                sub={`${highlights.length} ${highlights.length === 1 ? "highlight" : "highlights"} · ${bookmarks.length} ${bookmarks.length === 1 ? "bookmark" : "bookmarks"}`}
            />

            {count === 0 ? (
                <div className="mt-8 rounded-2xl bg-card px-6 py-12 text-center">
                    <h2 className="font-serif text-2xl">Nothing saved yet</h2>
                    <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                        While reading, use the bookmark button to save your place, or select text in a book to highlight it. They will
                        show up here.
                    </p>
                </div>
            ) : null}

            {groups.map(({ book, marks, notes }) => (
                <section key={book.id} className="mt-7">
                    <h2 className="mb-3 font-serif text-[22px]">{book.title}</h2>
                    <ul className="relative flex flex-col gap-2.5">
                        <AnimatePresence mode="popLayout">
                            {notes.map((h, i) => (
                                <motion.li key={h.id} {...rowMotion(i)} className="relative w-full rounded-[10px] bg-card">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onOpen(book, { spine: h.spine, frac: 0, range: { start: h.start, end: h.end } } satisfies EpubPosition)
                                        }
                                        className="w-full p-3.5 pr-11 text-left"
                                    >
                                        <span className="line-clamp-3 font-serif text-[15px] leading-snug">{h.text}</span>
                                        {h.note ? <span className="mt-2 block text-[13px] text-muted-foreground">{h.note}</span> : null}
                                    </button>
                                    <button type="button" aria-label="Remove highlight" onClick={() => remove(() => api.removeHighlight(h.id))} className={removeClass}>
                                        <X size={14} />
                                    </button>
                                </motion.li>
                            ))}
                            {marks.map((m, i) => (
                                <motion.li key={m.id} {...rowMotion(notes.length + i)} className="relative w-full rounded-[10px] bg-card">
                                    <button
                                        type="button"
                                        onClick={() => onOpen(book, m.position)}
                                        className="flex w-full items-baseline justify-between gap-4 p-3.5 pr-11 text-left"
                                    >
                                        <span className="min-w-0 truncate text-sm">{m.label}</span>
                                        <span className="shrink-0 font-mono text-xs text-faint">{new Date(m.created * 1000).toLocaleDateString()}</span>
                                    </button>
                                    <button type="button" aria-label="Remove bookmark" onClick={() => remove(() => api.removeBookmark(m.id))} className={removeClass}>
                                        <X size={14} />
                                    </button>
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                </section>
            ))}
        </div>
    );
}
