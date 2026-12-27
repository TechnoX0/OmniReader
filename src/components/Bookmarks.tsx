import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bookmark as BookmarkIcon, Search, X } from "lucide-react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { api, errorMessage, type Book, type Bookmark, type EpubInfo, type EpubPosition, type Highlight } from "@/lib/api";
import { chapterLabel } from "@/lib/bookMeta";
import { rowMotion } from "@/lib/motion";
import { notesMarkdown, type NoteGroup } from "@/lib/notesMarkdown";
import { removeLater, useHidden } from "@/lib/undo";
import { Dialog, useCascade } from "./motion";
import { Outline } from "./Outline";
import type { Open } from "./Reading";
import { Badge, CARD, Chips, EmptyState, GhostButton, Ground, PageTitle, PrimaryButton, SectionHeader, Strip } from "./ui";

type Show = "all" | "highlights" | "noted" | "bookmarks";

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const tally = (groups: NoteGroup[]) =>
    `${count(groups.reduce((a, g) => a + g.highlights.length, 0), "highlight")} · ${count(groups.reduce((a, g) => a + g.bookmarks.length, 0), "bookmark")}`;
const kindName = (b: Book) => b.kind.toUpperCase();

/** The text with what was searched for marked in it */
function Found({ text, query }: { text: string; query: string }) {
    if (!query) return text;
    const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"));
    return parts.map((part, i) =>
        i % 2 ? (
            <mark key={i} className="border-b-[1.5px] border-edge bg-tint text-inherit">
                {part}
            </mark>
        ) : (
            part
        ),
    );
}

/** The Markdown to be taken away: copied, or saved as a file */
function Export({ markdown, summary }: { markdown: string; summary: string }) {
    const [status, setStatus] = useState<string | null>(null);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(markdown);
            setStatus("Copied.");
        } catch {
            setStatus("Couldn't copy. Select the text above and copy it yourself.");
        }
    };
    const save = async () => {
        try {
            const path = await saveDialog({ defaultPath: "reading-notes.md", filters: [{ name: "Markdown", extensions: ["md"] }] });
            if (!path) return;
            await writeTextFile(path, markdown);
            setStatus("Saved.");
        } catch (e) {
            setStatus(errorMessage(e));
        }
    };

    return (
        <div>
            <h2 className="text-lg font-bold">Export to Markdown</h2>
            <p className="mt-1 font-mono text-xs text-faint">{summary}</p>
            <pre
                tabIndex={0}
                className="mt-3 max-h-[45vh] select-text overflow-auto whitespace-pre-wrap break-words rounded-(--r-control) border border-hairline bg-panel p-3 font-mono text-xs leading-relaxed"
            >
                {markdown}
            </pre>
            {status ? (
                <p role="status" className="mt-2 text-[13px]">
                    {status}
                </p>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
                <GhostButton onClick={save}>Save file</GhostButton>
                <PrimaryButton onClick={copy}>Copy text</PrimaryButton>
            </div>
        </div>
    );
}

/** Every highlight, note and bookmark, grouped by book, with a search and filters over them */
export function Bookmarks({
    books,
    bookmarks: allBookmarks,
    highlights: allHighlights,
    loaded,
    onOpen,
    onChanged,
    onLibrary,
}: {
    books: Book[];
    bookmarks: Bookmark[];
    highlights: Highlight[];
    loaded: boolean;
    onOpen: Open;
    onChanged: () => void;
    onLibrary: () => void;
}) {
    const hidden = useHidden();
    const bookmarks = allBookmarks.filter((m) => !hidden.has(m.id));
    const highlights = allHighlights.filter((h) => !hidden.has(h.id));
    const cascade = useCascade();
    const [query, setQuery] = useState("");
    const [show, setShow] = useState<Show>("all");
    const [only, setOnly] = useState("all");
    const [exporting, setExporting] = useState(false);
    /** The contents of each book with highlights, for naming their chapters */
    const [infos, setInfos] = useState<Record<string, EpubInfo>>({});

    const marked = [...new Set(highlights.map((h) => h.bookId))].sort().join("|");
    useEffect(() => {
        let dead = false;
        for (const id of marked ? marked.split("|") : []) {
            api.epubInfo(id)
                .then((info) => !dead && setInfos((x) => ({ ...x, [id]: info })))
                .catch(() => {});
        }
        return () => {
            dead = true;
        };
    }, [marked]);
    const chapter = (h: Highlight) => (infos[h.bookId] ? chapterLabel(infos[h.bookId], h.spine) : `Section ${h.spine + 1}`);

    const q = query.trim();
    const has = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q.toLowerCase()));
    const saved = books.filter((b) => bookmarks.some((m) => m.bookId === b.id) || highlights.some((h) => h.bookId === b.id));
    // A book that has lost its last note can't stay chosen
    const chosen = saved.some((b) => b.id === only) ? only : "all";
    const groups: NoteGroup[] = saved
        .filter((book) => chosen === "all" || book.id === chosen)
        .map((book) => ({
            book,
            highlights:
                show === "bookmarks"
                    ? []
                    : highlights
                          .filter((h) => h.bookId === book.id && (show !== "noted" || h.note) && has(h.text, h.note, chapter(h), book.title))
                          .sort((a, b) => a.spine - b.spine || a.start - b.start),
            bookmarks:
                show === "all" || show === "bookmarks"
                    ? bookmarks.filter((m) => m.bookId === book.id && has(m.label, book.title)).sort((a, b) => b.created - a.created)
                    : [],
        }))
        .filter((g) => g.highlights.length > 0 || g.bookmarks.length > 0);
    const total = bookmarks.length + highlights.length;
    const filtering = q !== "" || show !== "all" || chosen !== "all";

    const remove = (id: string, what: "Highlight" | "Bookmark") =>
        removeLater(id, what, async () => {
            await (what === "Highlight" ? api.removeHighlight(id) : api.removeBookmark(id));
            onChanged();
        });
    const removeClass = "press tap -my-1 -mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-(--r-control) text-faint hover:bg-secondary hover:text-foreground";
    const clear = () => {
        setQuery("");
        setShow("all");
        setOnly("all");
    };

    return (
        <div className="flex min-h-full">
            <div className="flex min-w-0 flex-1 flex-col">
                <div ref={cascade} className="mx-auto w-full max-w-3xl px-4 py-4 md:px-9 md:py-7">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <PageTitle title="Notes" sub={total ? `${count(highlights.length, "highlight")} · ${count(bookmarks.length, "bookmark")}` : null} />
                        {total ? <GhostButton onClick={() => setExporting(true)} disabled={!groups.length}>Export Markdown</GhostButton> : null}
                    </div>

                    {total ? (
                        <div className="mt-5 flex flex-wrap items-center gap-2">
                            <label className="flex h-(--h-control) min-w-[200px] flex-1 items-center gap-2 rounded-(--r-control) border border-hairline bg-card px-3 text-[13px] focus-within:border-edge">
                                <Search size={14} className="text-faint" />
                                <input
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder="Search your notes"
                                    aria-label="Search your notes"
                                    className="w-full bg-transparent outline-none placeholder:text-faint"
                                />
                            </label>
                            <Chips
                                label="Show"
                                value={show}
                                onChange={setShow}
                                options={[
                                    { id: "all", label: "All" },
                                    { id: "highlights", label: "Highlights" },
                                    { id: "noted", label: "With notes" },
                                    { id: "bookmarks", label: "Bookmarks" },
                                ]}
                            />
                            <select
                                value={chosen}
                                onChange={(e) => setOnly(e.target.value)}
                                aria-label="Filter by book"
                                className="h-(--h-control) max-w-full rounded-(--r-control) border border-hairline bg-card px-2.5 text-[13px]"
                            >
                                <option value="all">All books</option>
                                {saved.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.title}
                                    </option>
                                ))}
                            </select>
                        </div>
                    ) : null}

                    {!loaded ? null : total === 0 ? (
                        <EmptyState
                            title="Nothing saved yet"
                            className="mt-6"
                            action={<GhostButton onClick={onLibrary}>Pick a book to read</GhostButton>}
                        >
                            While reading, use the bookmark button to save your place, or select text in a book to highlight it. They will show
                            up here.
                        </EmptyState>
                    ) : groups.length === 0 ? (
                        <EmptyState
                            title="Nothing matches that"
                            className="mt-6"
                            action={<GhostButton onClick={clear}>Clear search and filters</GhostButton>}
                        />
                    ) : null}
                    {filtering && groups.length ? (
                        <p role="status" className="mt-3 font-mono text-xs text-faint">
                            Showing {tally(groups)}
                        </p>
                    ) : null}

                    <div>
                        {groups.map(({ book, highlights: notes, bookmarks: marks }) => (
                            <section key={book.id} data-part={book.id} className="mt-7">
                                <SectionHeader title={book.title} note={kindName(book)} />
                                <ul className="relative flex flex-col gap-2.5">
                                    <AnimatePresence mode="popLayout">
                                        {notes.map((h, i) => (
                                            <motion.li key={h.id} {...rowMotion(i)} className={`w-full ${CARD}`}>
                                                <Strip label={chapter(h)}>
                                                    <span className="flex shrink-0 items-center gap-2">
                                                        <Badge accent={!!h.note}>{h.note ? "Note" : "Highlight"}</Badge>
                                                        <button type="button" aria-label="Remove highlight" onClick={() => remove(h.id, "Highlight")} className={removeClass}>
                                                            <X size={14} />
                                                        </button>
                                                    </span>
                                                </Strip>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        onOpen(book, { spine: h.spine, frac: 0, range: { start: h.start, end: h.end } } satisfies EpubPosition)
                                                    }
                                                    className="w-full p-3.5 text-left hover:bg-secondary focus-visible:-outline-offset-2"
                                                >
                                                    <span className="line-clamp-4 border-l-2 border-primary pl-3.5 font-serif text-base leading-normal">
                                                        <Found text={h.text} query={q} />
                                                    </span>
                                                    {h.note ? (
                                                        <span className="mt-2.5 block pl-4 text-[13px] text-muted-foreground">
                                                            <Found text={h.note} query={q} />
                                                        </span>
                                                    ) : null}
                                                </button>
                                            </motion.li>
                                        ))}
                                        {marks.map((m, i) => (
                                            <motion.li key={m.id} {...rowMotion(notes.length + i)} className={`flex w-full items-center pr-3 ${CARD}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => onOpen(book, m.position)}
                                                    className="flex min-w-0 flex-1 items-center gap-2.5 p-3.5 text-left hover:bg-secondary focus-visible:-outline-offset-2"
                                                >
                                                    <BookmarkIcon size={15} className="shrink-0 text-faint" />
                                                    <span className="min-w-0 flex-1 truncate text-sm">
                                                        <Found text={m.label} query={q} />
                                                    </span>
                                                    <span className="shrink-0 font-mono text-xs text-faint">{new Date(m.created * 1000).toLocaleDateString()}</span>
                                                </button>
                                                <button type="button" aria-label="Remove bookmark" onClick={() => remove(m.id, "Bookmark")} className={`${removeClass} ml-2`}>
                                                    <X size={14} />
                                                </button>
                                            </motion.li>
                                        ))}
                                    </AnimatePresence>
                                </ul>
                            </section>
                        ))}
                    </div>
                </div>
                <Ground />
            </div>
            {groups.length ? <Outline parts={groups.map((g) => ({ id: g.book.id, label: g.book.title }))} /> : null}

            <Dialog open={exporting} onClose={() => setExporting(false)} label="Export to Markdown" wide>
                <Export
                    markdown={notesMarkdown(groups, chapter)}
                    summary={`${filtering ? "Only what the filters show: " : "Everything: "}${tally(groups)}`}
                />
            </Dialog>
        </div>
    );
}
