// The library as books on shelves, spines out. Pressing one pulls it up and says what it is.

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { api, type Book, type BookDetails } from "@/lib/api";
import { useBackButton } from "@/lib/back";
import { fade, springs } from "@/lib/motion";
import { seriesKey } from "@/lib/series";
import { shortAuthor, spineHeight, spineWidth, useSpineColor } from "@/lib/spine";
import { BookMenu } from "./BookMenu";
import { clothFor, Cover } from "./Cover";
import { progressLabel, StatusChip } from "./LibraryItems";
import { useNarrow } from "./motion";
import type { Open } from "./Reading";
import { Badge, IconButton, PrimaryButton, ProgressBar } from "./ui";

/** Past this many, spines don't animate one by one (too many to move at once) */
const LIFT_LIMIT = 300;
/** The plank, and the space under it before the next shelf */
const PLANK = 6;
const GAP = 32;
/** Spines on a phone are a little shorter than on a wider window */
const PHONE_HEIGHT = 0.92;

function Spine({ book, small, picked, animated, onPick }: { book: Book; small: boolean; picked: boolean; animated: boolean; onPick: () => void }) {
    const { bg, fg } = useSpineColor(book.cover, clothFor(book.title));
    const width = Math.round(spineWidth(book) * (small ? 0.9 : 1));
    // Books of one series stand the same height
    const height = Math.round(spineHeight(seriesKey(book) ?? book.id) * (small ? PHONE_HEIGHT : 1));
    // A title too long for one line down the spine takes as many as the spine has room for, and no part of another
    const size = small ? 12 : 14;
    const line = size * 1.15;
    const columns = Math.max(1, Math.min(3, Math.floor((width - 4) / line)));
    const number = book.seriesIndex;
    return (
        <motion.button
            type="button"
            onClick={onPick}
            aria-pressed={picked}
            data-spine={book.id}
            aria-label={`${book.title}${number === null ? "" : `, number ${number}`}, by ${book.author || "an unknown author"}`}
            title={book.title}
            initial={false}
            animate={{ y: picked ? -10 : 0 }}
            whileHover={animated ? { y: picked ? -10 : -5 } : undefined}
            transition={springs.quick}
            className="relative flex flex-col items-center gap-[7px] rounded-t-[3px] pb-2 pt-2.5 shadow-[inset_-4px_0_0_rgba(0,0,0,0.18),inset_2px_0_0_rgba(255,255,255,0.1)]"
            style={{ width, height, background: bg, color: fg }}
        >
            {book.status === "reading" ? (
                <span aria-hidden className="absolute -top-2 right-[5px] h-7 w-2.5 bg-primary drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)] [clip-path:polygon(0_0,100%_0,100%_100%,50%_76%,0_100%)]" />
            ) : null}
            <span aria-hidden className="h-0.5 w-[70%] shrink-0 bg-current opacity-45" />
            {number !== null ? (
                <span aria-hidden className="shrink-0 font-mono text-[11px] font-bold leading-none">
                    {number}
                </span>
            ) : null}
            <span
                aria-hidden
                className={`min-h-0 flex-1 rotate-180 overflow-hidden text-ellipsis text-center font-serif font-semibold [writing-mode:vertical-rl] ${columns > 1 ? "whitespace-normal" : "whitespace-nowrap"}`}
                style={{ fontSize: size, lineHeight: `${line}px`, maxWidth: columns * line }}
            >
                {book.title}
            </span>
            <span aria-hidden className={`shrink-0 rotate-180 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[10px] uppercase leading-none [writing-mode:vertical-rl] ${small ? "max-h-[48px]" : "max-h-[62px]"}`}>
                {shortAuthor(book.author)}
            </span>
        </motion.button>
    );
}

const seen = new Map<string, BookDetails>();

/** What the book's file says about it, read the first time it's asked for */
function useDetails(id: string): BookDetails | undefined {
    const [details, setDetails] = useState(() => seen.get(id));
    useEffect(() => {
        let gone = false;
        api.bookDetails(id)
            .then((found) => {
                seen.set(id, found);
                if (!gone) setDetails(found);
            })
            // A file that can't be read just has nothing to say
            .catch(() => {});
        return () => {
            gone = true;
        };
    }, [id]);
    return details;
}

interface ItemProps {
    onOpen: Open;
    onChanged: () => void;
    seriesNames: string[];
    /** The key of the series this book is shown in, when there is one to look inside */
    series: string | null;
    onSeries: (key: string) => void;
}

function Details({ book, onOpen, onChanged, seriesNames, series, onSeries, onClose }: ItemProps & { book: Book; onClose: () => void }) {
    const details = useDetails(book.id);
    const [more, setMore] = useState(false);
    const cover = useRef<HTMLDivElement>(null);
    const summary = details?.description ?? "";
    const long = summary.length > 180 || summary.includes("\n");
    const action = book.status === "completed" ? "Read again" : book.lastRead ? "Continue reading" : "Start reading";
    const kind = book.kind === "cbz" ? "CBZ" : book.kind.toUpperCase();

    return (
        <div className="flex gap-3.5 md:gap-5">
            <div ref={cover} className="w-16 shrink-0 md:w-24">
                <Cover book={book} />
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex items-start gap-1">
                    <div className="min-w-0 flex-1">
                        <h2 className="line-clamp-2 font-serif text-lg font-semibold leading-tight md:text-[22px]">{book.title}</h2>
                        <p className="mt-1 font-mono text-xs text-faint">
                            {book.author || "Unknown author"} · {kind}
                            {book.seriesIndex === null ? "" : ` · Book ${book.seriesIndex}`}
                        </p>
                        {series ? (
                            <button type="button" onClick={() => onSeries(series)} className="press tap mt-1 text-left text-xs font-medium text-brand hover:underline">
                                Open the {book.series} series
                            </button>
                        ) : null}
                    </div>
                    <BookMenu book={book} onChanged={onChanged} seriesNames={seriesNames} className="shrink-0 text-faint hover:bg-secondary hover:text-foreground" />
                    <IconButton label="Close" onClick={onClose} className="size-9">
                        <X size={16} />
                    </IconButton>
                </div>

                {summary ? (
                    <p className={`mt-2 max-w-[68ch] whitespace-pre-line text-[13px] leading-relaxed text-muted-foreground ${more ? "max-h-[30vh] overflow-y-auto" : "line-clamp-3"}`}>
                        {summary}
                    </p>
                ) : details ? (
                    <p className="mt-2 text-[13px] text-faint">This file doesn't include a summary.</p>
                ) : null}
                {long ? (
                    <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="press tap mt-0.5 text-xs font-medium text-brand hover:underline">
                        {more ? "Show less" : "Show more"}
                    </button>
                ) : null}
                {details?.tags.length ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {details.tags.map((tag) => (
                            <Badge key={tag}>{tag}</Badge>
                        ))}
                    </div>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-3">
                    <StatusChip status={book.status} />
                    {book.lastRead ? <ProgressBar value={book.progress} className="h-[3px] w-24 md:w-40" /> : null}
                    <span className="font-mono text-xs text-faint">{progressLabel(book)}</span>
                    <span className="ml-auto">
                        <PrimaryButton onClick={() => onOpen(book, null, cover.current?.querySelector("[data-morph]"))}>{action}</PrimaryButton>
                    </span>
                </div>
            </div>
        </div>
    );
}

export function Shelf({
    groups,
    seriesKeys,
    ...item
}: Omit<ItemProps, "series"> & {
    /** Books in the order they stand; those of one series come together as one group */
    groups: Book[][];
    /** Series there are to look inside */
    seriesKeys: { has: (key: string) => boolean };
}) {
    const small = useNarrow();
    const [pickedId, setPicked] = useState<string | null>(null);
    const books = groups.flat();
    // Filtered out or removed, the book's details go with it
    const picked = books.find((b) => b.id === pickedId);
    const close = () => setPicked(null);
    useBackButton(!!picked, close);
    useEffect(() => {
        if (!picked) return;
        // Escape closes a dialog first, if one is open over the card
        const key = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("[role=dialog]") && setPicked(null);
        document.addEventListener("keydown", key);
        return () => document.removeEventListener("keydown", key);
    }, [picked]);

    // If the card with the details has landed on top of the book, scrolls the book up out from under it
    const shelf = useRef<HTMLUListElement>(null);
    const card = useRef<HTMLElement>(null);
    useEffect(() => {
        if (!pickedId) return;
        // Once the card has its summary and so its full height
        const wait = setTimeout(() => {
            const spine = shelf.current?.querySelector(`[data-spine="${CSS.escape(pickedId)}"]`);
            const page = spine?.closest("[data-scroll]");
            if (!spine || !page || !card.current) return;
            const under = spine.getBoundingClientRect().bottom - (page.getBoundingClientRect().bottom - 12 - card.current.offsetHeight);
            const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            if (under > 0) page.scrollBy({ top: under + 12, behavior: still ? "auto" : "smooth" });
        }, 250);
        return () => clearTimeout(wait);
    }, [pickedId]);

    const row = Math.round(232 * (small ? PHONE_HEIGHT : 1));
    const planks = `repeating-linear-gradient(to bottom, transparent 0 ${row}px, var(--plank) ${row}px ${row + PLANK}px, transparent ${row + PLANK}px ${row + GAP}px)`;
    const key = picked ? seriesKey(picked) : null;

    return (
        <>
            <div className="pt-2.5">
                <ul ref={shelf} aria-label="Bookshelf" className="flex flex-wrap items-end gap-x-[3px] px-1.5 pb-2" style={{ rowGap: GAP, backgroundImage: planks }}>
                    {groups.map((group) =>
                        group.map((book, i) => (
                            <li
                                key={book.id}
                                className="flex items-end"
                                style={{ height: row, marginLeft: group.length > 1 && i === 0 ? 6 : 0, marginRight: group.length > 1 && i === group.length - 1 ? 6 : 0 }}
                            >
                                <Spine book={book} small={small} picked={book.id === pickedId} animated={books.length <= LIFT_LIMIT} onPick={() => setPicked(book.id === pickedId ? null : book.id)} />
                            </li>
                        )),
                    )}
                </ul>
            </div>

            {/* Stays in view at the foot of the page, however far up the shelf the book is */}
            <AnimatePresence>
                {picked ? (
                    <motion.section
                        ref={card}
                        aria-label={`About ${picked.title}`}
                        className="sticky bottom-3 z-10 mt-5 rounded-(--r-card) border border-border bg-popover p-3.5 shadow-xl md:p-4"
                        initial={{ opacity: 0, y: 24 }}
                        animate={{ opacity: 1, y: 0, transition: { default: springs.base, opacity: fade.in } }}
                        exit={{ opacity: 0, y: 12, transition: fade.out }}
                    >
                        <Details key={picked.id} book={picked} {...item} series={key && seriesKeys.has(key) ? key : null} onClose={close} />
                    </motion.section>
                ) : null}
            </AnimatePresence>
        </>
    );
}
