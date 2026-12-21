import { useMemo } from "react";
import { motion } from "motion/react";
import { FileUp, Plus, Search, Settings as SettingsIcon } from "lucide-react";
import type { Book, ComicPosition, EpubPosition } from "@/lib/api";
import { rowMotion } from "@/lib/motion";
import { timeFor } from "@/lib/pace";
import { Cover } from "./Cover";
import { Odometer, useCascade, useNarrow } from "./motion";
import { IconButton, PrimaryButton, ProgressBar } from "./ui";
import { onAndroid } from "@/lib/update";

export type Open = (book: Book, start?: unknown, from?: Element | null) => void;

const percent = (b: Book) => Math.round(b.progress * 100);

/** "page 84 of 221", when the reader has worked it out */
function pageOf(b: Book): string | null {
    if (b.kind !== "epub") {
        const page = (b.position as ComicPosition | null)?.page;
        return b.pages ? `page ${(page ?? 0) + 1} of ${b.pages}` : null;
    }
    const p = b.position as EpubPosition | null;
    return p?.page && p.pages ? `page ${p.page} of ${p.pages}` : null;
}

function timeLeft(b: Book): string | null {
    const left = (b.position as EpubPosition | null)?.left;
    return b.kind === "epub" && left ? timeFor(left) : null;
}

function ShelfItem({ book, index, onOpen }: { book: Book; index: number; onOpen: Open }) {
    const started = !!book.lastRead;
    const left = timeLeft(book);
    return (
        <motion.li {...rowMotion(index)} className="min-w-0">
            <motion.button
                type="button"
                whileHover={{ y: -5 }}
                whileTap={{ scale: 0.96 }}
                onClick={(e) => onOpen(book, null, e.currentTarget.querySelector("[data-morph]"))}
                aria-label={`Open ${book.title}`}
                title={book.title}
                className="block w-full text-left"
            >
                <Cover book={book} />
                {started ? (
                    <>
                        <ProgressBar value={book.progress} className="mt-2.5 h-[3px]" />
                        <span className="mt-1.5 block truncate font-mono text-xs text-muted-foreground">
                            {book.kind === "epub" ? `${percent(book)}%${left ? ` · ${left} left` : ""}` : pageOf(book)}
                        </span>
                    </>
                ) : null}
            </motion.button>
        </motion.li>
    );
}

const SHELF = "grid grid-cols-3 gap-x-3.5 gap-y-5 md:grid-cols-[repeat(auto-fill,minmax(118px,1fr))] md:gap-5";

function Shelf({ title, note, books, onOpen }: { title: string; note?: React.ReactNode; books: Book[]; onOpen: Open }) {
    if (books.length === 0) return null;
    return (
        <section>
            <div className="mb-3.5 mt-7 flex items-center justify-between gap-4">
                <h2 className="font-serif text-xl md:text-[22px]">{title}</h2>
                {note ? <div className="text-[13px] text-muted-foreground">{note}</div> : null}
            </div>
            <ul className={SHELF}>
                {books.map((b, i) => (
                    <ShelfItem key={b.id} book={b} index={i} onOpen={onOpen} />
                ))}
            </ul>
        </section>
    );
}

function NowReading({ book, onOpen }: { book: Book; onOpen: Open }) {
    const narrow = useNarrow();
    const position = book.position as EpubPosition | null;
    const left = timeLeft(book);
    const page = pageOf(book);
    const open = (e: React.MouseEvent) =>
        onOpen(book, null, e.currentTarget.closest("section")?.querySelector("[data-morph]") ?? null);

    return (
        <section aria-label="Now reading" className="flex gap-4 rounded-2xl bg-card p-4 md:gap-8 md:p-[26px]">
            <motion.button
                type="button"
                whileHover={{ y: -4, rotate: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={open}
                aria-label={`Open ${book.title}`}
                className="w-[104px] shrink-0 self-start md:w-[148px]"
            >
                <Cover book={book} className="shadow-lg" />
            </motion.button>
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 md:gap-2.5">
                <div className="hidden font-mono text-xs text-brand md:block">Now reading</div>
                <div className="line-clamp-2 font-serif text-[22px] leading-[1.15] md:text-[38px] md:leading-[1.1]">{book.title}</div>
                <div className="truncate text-[13px] text-muted-foreground md:text-sm">
                    {position?.chapter ?? (book.author || "Unknown author")}
                </div>
                <ProgressBar value={book.progress} className="mt-1 h-1 max-w-[560px] md:h-[5px]" />
                <div className="font-mono text-xs text-muted-foreground">
                    <Odometer text={`${percent(book)}%`} />
                    {!narrow && page ? ` · ${page}` : ""}
                    {left ? (narrow ? ` · ${left} left` : ` · about ${left} left`) : ""}
                </div>
                <div className="mt-1 md:mt-2">
                    <button
                        type="button"
                        onClick={open}
                        className="press min-h-11 rounded-[10px] bg-primary px-7 font-medium text-primary-foreground hover:opacity-90"
                    >
                        Continue
                    </button>
                </div>
            </div>
            {position?.excerpt ? (
                <div className="hidden w-[280px] shrink-0 self-center font-serif text-lg leading-normal xl:block">
                    <div className="mb-2 font-sans text-xs text-muted-foreground">Where you stopped</div>
                    <p className="line-clamp-5">“{position.excerpt}”</p>
                </div>
            ) : null}
        </section>
    );
}

/** The home screen: the book you are in, and the shelf around it */
export function Reading({
    books,
    loaded,
    busy,
    onOpen,
    onAdd,
    onSearch,
    onLibrary,
    onSettings,
}: {
    books: Book[];
    loaded: boolean;
    busy: boolean;
    onOpen: Open;
    onAdd: () => void;
    onSearch: () => void;
    onLibrary: () => void;
    onSettings: () => void;
}) {
    const cascade = useCascade();
    const narrow = useNarrow();

    const { current, also, next } = useMemo(() => {
        const reading = books
            .filter((b) => b.lastRead && b.status === "reading")
            .sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0));
        const next = books
            .filter((b) => !b.lastRead && (b.status === "reading" || b.status === "planned"))
            .sort((a, b) => b.added - a.added);
        return { current: reading[0] ?? null, also: reading.slice(1), next };
    }, [books]);

    const seeAll = (
        <button type="button" onClick={onLibrary} className="press hover:text-foreground">
            See the whole library
        </button>
    );

    return (
        <div ref={cascade} className="mx-auto max-w-[1180px] px-5 py-4 md:px-10 md:py-7">
            <div className="mb-3 flex items-center justify-between gap-4 md:mb-[18px]">
                <h1 className="font-serif text-[28px] md:text-[30px]">Reading</h1>
                <div className="flex items-center gap-1">
                    <IconButton label="Search your books" onClick={onSearch} className="size-11">
                        <Search size={20} />
                    </IconButton>
                    {narrow ? (
                        <>
                            <IconButton label="Add books" onClick={onAdd} className="size-11">
                                <Plus size={20} />
                            </IconButton>
                            <IconButton label="Settings" onClick={onSettings} className="size-11">
                                <SettingsIcon size={20} />
                            </IconButton>
                        </>
                    ) : (
                        <button
                            type="button"
                            onClick={onAdd}
                            disabled={busy}
                            className="press flex min-h-11 items-center gap-2 rounded-[10px] border border-border px-4 hover:bg-secondary disabled:opacity-50"
                        >
                            <Plus size={18} />
                            {busy ? "Adding…" : "Add books"}
                        </button>
                    )}
                </div>
            </div>

            {!loaded ? null : books.length === 0 ? (
                <div className="mt-10 rounded-2xl bg-card px-6 py-12 text-center">
                    <FileUp size={28} className="mx-auto text-faint" />
                    <h2 className="mt-4 font-serif text-2xl">Add your first book</h2>
                    <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                        Pick EPUB or PDF books and CBZ comics{onAndroid() ? "" : ", or drop them onto this window"}. They're copied into the
                        app, so they keep working even if you move the originals.
                    </p>
                    <div className="mt-5 flex justify-center">
                        <PrimaryButton onClick={onAdd}>
                            <Plus size={15} />
                            Add books
                        </PrimaryButton>
                    </div>
                </div>
            ) : (
                <>
                    {current ? (
                        <NowReading key={current.id} book={current} onOpen={onOpen} />
                    ) : (
                        <p className="rounded-2xl bg-card px-6 py-5 text-[13px] text-muted-foreground">
                            Nothing open right now. Pick a book below and it will be waiting here next time.
                        </p>
                    )}
                    {narrow ? (
                        <Shelf title="On the shelf" note={seeAll} books={[...also, ...next].slice(0, 12)} onOpen={onOpen} />
                    ) : (
                        <>
                            <Shelf title="Also reading" books={also} onOpen={onOpen} />
                            <Shelf title="Up next" note="Sorted by date added" books={next.slice(0, 14)} onOpen={onOpen} />
                            <div className="mt-7 text-[13px] text-muted-foreground">{seeAll}</div>
                        </>
                    )}
                </>
            )}
        </div>
    );
}
