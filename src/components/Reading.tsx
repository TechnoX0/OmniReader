import { useMemo } from "react";
import { motion } from "motion/react";
import { FileUp, Plus, Search } from "lucide-react";
import type { Book, ComicPosition, EpubPosition } from "@/lib/api";
import { rowMotion } from "@/lib/motion";
import { timeFor } from "@/lib/pace";
import { isUnread, seriesIn, seriesKey, upNext, volumeLabel } from "@/lib/series";
import { Cover } from "./Cover";
import { Odometer, useCascade, useNarrow } from "./motion";
import { Badge, CARD, GhostButton, IconButton, PageTitle, PrimaryButton, ProgressBar, SectionHeader, Strip } from "./ui";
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
                        <ProgressBar value={book.progress} className="mt-2 h-[3px]" />
                    </>
                ) : null}
                <span className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug">{book.title}</span>
                {started ? (
                    <span className="block truncate font-mono text-xs text-faint">
                        {book.kind === "epub" ? `${percent(book)}%${left ? ` · ${left}` : ""}` : pageOf(book)}
                    </span>
                ) : (
                    <span className="block truncate font-mono text-xs text-faint">{book.author || "Unknown author"}</span>
                )}
            </motion.button>
        </motion.li>
    );
}

const SHELF = "grid grid-cols-3 gap-x-3.5 gap-y-5 md:grid-cols-[repeat(auto-fill,minmax(118px,1fr))] md:gap-5";

function Shelf({ title, note, books, onOpen }: { title: string; note?: React.ReactNode; books: Book[]; onOpen: Open }) {
    if (books.length === 0) return null;
    return (
        <section>
            <div className="mt-7">
                <SectionHeader title={title} note={note} />
            </div>
            <ul className={SHELF}>
                {books.map((b, i) => (
                    <ShelfItem key={b.id} book={b} index={i} onOpen={onOpen} />
                ))}
            </ul>
        </section>
    );
}

/** The book you are in. With `series`, it is instead the next volume, waiting to be started. */
function NowReading({ book, series, onOpen }: { book: Book; series?: string; onOpen: Open }) {
    const narrow = useNarrow();
    const position = book.position as EpubPosition | null;
    const left = timeLeft(book);
    const page = pageOf(book);
    const open = (e: React.MouseEvent) =>
        onOpen(book, null, e.currentTarget.closest("section")?.querySelector("[data-morph]") ?? null);

    const volume = volumeLabel(book);
    const where = series ? `Next in ${series}` : ["Now reading", book.series && !narrow ? book.series : null, book.series ? volume : null].filter(Boolean).join(" · ");

    return (
        <section aria-label={series ? "Next in your series" : "Now reading"} className={CARD}>
            <Strip label={where}>
                <Badge accent>{book.kind}</Badge>
            </Strip>
            <div className="flex gap-4 p-3.5 md:gap-6 md:p-5">
                <motion.button
                    type="button"
                    whileHover={{ y: -4, rotate: -1 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={open}
                    aria-label={`Open ${book.title}`}
                    className="w-[92px] shrink-0 self-start md:w-[132px]"
                >
                    <Cover book={book} />
                </motion.button>
                <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 md:gap-2.5">
                    <div className="line-clamp-2 text-[19px] font-bold leading-tight tracking-tight md:text-[26px]">{book.title}</div>
                    <div className="truncate text-[13px] text-muted-foreground md:text-sm">{position?.chapter ?? (book.author || "Unknown author")}</div>
                    {series ? null : (
                        <>
                            <ProgressBar value={book.progress} className="mt-1 h-[3px] max-w-[520px]" />
                            <div className="font-mono text-xs text-faint">
                                <Odometer text={`${percent(book)}%`} />
                                {!narrow && page ? ` · ${page}` : ""}
                                {left ? (narrow ? ` · ${left} left` : ` · about ${left} left`) : ""}
                            </div>
                        </>
                    )}
                    <div className="mt-1 flex">
                        <PrimaryButton onClick={open}>
                            {series ? "Start" : "Continue"}
                        </PrimaryButton>
                    </div>
                </div>
                {position?.excerpt ? (
                    <div className="hidden w-[260px] shrink-0 self-center xl:block">
                        <div className="eyebrow mb-2">Where you stopped</div>
                        <blockquote className="border-l-2 border-primary pl-3.5 font-serif text-base leading-normal">
                            <p className="line-clamp-5">“{position.excerpt}”</p>
                        </blockquote>
                    </div>
                ) : null}
            </div>
        </section>
    );
}

/** The home screen: the book you are in, and the shelf around it */
export function Reading({
    books,
    loaded,
    onOpen,
    onAdd,
    onSearch,
    onLibrary,
}: {
    books: Book[];
    loaded: boolean;
    onOpen: Open;
    onAdd: () => void;
    onSearch: () => void;
    onLibrary: () => void;
}) {
    const cascade = useCascade();
    const narrow = useNarrow();

    const { current, also, next, following } = useMemo(() => {
        const reading = books
            .filter((b) => b.lastRead && b.status === "reading")
            .sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0));

        // Of a series only the volume you're due is offered, and those you've started come first
        const series = seriesIn(books);
        const of = (b: Book) => series.get(seriesKey(b) ?? "");
        const due = (b: Book) => {
            const s = of(b);
            return !s || upNext(s).id === b.id;
        };
        const reached = (b: Book) => Math.max(0, ...(of(b)?.books.map((v) => v.lastRead ?? 0) ?? []));
        const next = books
            .filter((b) => isUnread(b) && (b.status === "reading" || b.status === "planned") && due(b))
            .sort((a, b) => reached(b) - reached(a) || b.added - a.added);

        // With nothing open, a series whose volume you just finished offers the one after
        const last = books.filter((b) => b.lastRead).sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0))[0];
        const after = !reading[0] && last?.status === "completed" ? next.find((b) => of(b) && of(b) === of(last)) : undefined;
        return {
            current: reading[0] ?? null,
            also: reading.slice(1),
            next: next.filter((b) => b !== after),
            following: after ? { book: after, series: of(after)!.name } : null,
        };
    }, [books]);

    // Phones only: a wider window has the Library in its sidebar
    const seeAll = (
        <button type="button" onClick={onLibrary} className="press tap uppercase hover:text-foreground">
            See all
        </button>
    );
    const shelf = [...also, ...next];

    const open = (current ? 1 : 0) + also.length;
    const sub = !loaded || books.length === 0 ? null : `${open} ${open === 1 ? "book" : "books"} open`;

    return (
        <div ref={cascade} className="mx-auto max-w-[1180px] px-4 py-4 md:px-9 md:py-7">
            <div className="mb-5 flex items-start justify-between gap-3">
                <PageTitle title="Reading" sub={sub} />
                {/* Wider windows have these across the top */}
                {narrow && books.length ? (
                    <div className="flex items-center gap-0.5">
                        <IconButton label="Search your books" onClick={onSearch}>
                            <Search size={19} />
                        </IconButton>
                        <IconButton label="Add books" onClick={onAdd}>
                            <Plus size={19} />
                        </IconButton>
                    </div>
                ) : null}
            </div>

            {!loaded ? null : books.length === 0 ? (
                <div className="mt-6 rounded-(--r-card) border border-dashed border-border px-6 py-12 text-center">
                    <FileUp size={28} className="mx-auto text-faint" />
                    <h2 className="mt-4 text-xl font-bold">Add your first book</h2>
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
                    ) : following ? (
                        <NowReading key={following.book.id} book={following.book} series={following.series} onOpen={onOpen} />
                    ) : (
                        <div className={`${CARD} flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-[13px] text-muted-foreground`}>
                            {shelf.length ? (
                                <p>Nothing open right now. Pick a book below and it will be waiting here next time.</p>
                            ) : (
                                <>
                                    <p>Nothing open right now. Pick your next book and it will be waiting here.</p>
                                    <GhostButton onClick={onLibrary}>Open your library</GhostButton>
                                </>
                            )}
                        </div>
                    )}
                    {narrow ? (
                        <Shelf title="On the shelf" note={seeAll} books={shelf.slice(0, 12)} onOpen={onOpen} />
                    ) : (
                        <>
                            <Shelf title="Also reading" books={also} onOpen={onOpen} />
                            <Shelf title="Up next" books={next.slice(0, 14)} onOpen={onOpen} />
                        </>
                    )}
                </>
            )}
        </div>
    );
}
