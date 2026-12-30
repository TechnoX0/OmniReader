// A book or a series as it sits in the library, as a cover or as a line of the list

import { motion } from "motion/react";
import { Layers } from "lucide-react";
import { STATUS_LABEL, type Book, type ComicPosition, type Status } from "@/lib/api";
import { upNext, volumeLabel, type Series } from "@/lib/series";
import { BookMenu } from "./BookMenu";
import { Cover } from "./Cover";
import type { Open } from "./Reading";
import { Badge, ProgressBar } from "./ui";

export function progressLabel(b: Book): string {
    if (b.status === "completed") return "done";
    if (!b.lastRead) return "new";
    if (b.kind !== "epub" && b.pages) {
        const pos = b.position as ComicPosition | null;
        return `${(pos?.page ?? 0) + 1}/${b.pages}`;
    }
    return `${Math.round(b.progress * 100)}%`;
}

const kindName = (b: Book) => (b.kind === "cbz" ? "comic" : b.kind === "pdf" ? "PDF" : "book");
const menuLook = "text-faint hover:bg-secondary hover:text-foreground";

const CHIP: Record<Status, string> = {
    reading: "var(--brand)",
    completed: "var(--ok)",
    planned: "var(--info)",
    onHold: "var(--lav)",
    dropped: "var(--rose)",
};

/** A status as a small tinted tag */
export function StatusChip({ status, className = "" }: { status: Status; className?: string }) {
    return (
        <span
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-(--r-badge) border border-[color-mix(in_srgb,var(--chip)_38%,transparent)] bg-[color-mix(in_srgb,var(--chip)_10%,transparent)] px-1.5 py-1 font-mono text-xs font-medium leading-none text-[var(--chip)] ${className}`}
            style={{ "--chip": CHIP[status] } as React.CSSProperties}
        >
            <span aria-hidden className="size-1.5 rounded-full bg-current" />
            {STATUS_LABEL[status]}
        </span>
    );
}

interface ItemProps {
    book: Book;
    onOpen: Open;
    onChanged: () => void;
    seriesNames: string[];
    /** Show the number in the series, for the books inside one */
    numbered?: boolean;
}

export function BookCard({ book, onOpen, onChanged, seriesNames, numbered }: ItemProps) {
    const volume = numbered ? volumeLabel(book) : null;
    return (
        <>
            <motion.button
                type="button"
                whileHover={{ y: -5 }}
                whileTap={{ scale: 0.96 }}
                onClick={(e) => onOpen(book, null, e.currentTarget.querySelector("[data-morph]"))}
                aria-label={`Open ${book.title}`}
                className="block w-full"
            >
                <Cover book={book} />
            </motion.button>
            {book.lastRead ? <ProgressBar value={book.progress} className="mt-2 h-[3px]" /> : null}
            <div className="mt-2 flex items-start gap-1">
                <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-[13px] font-semibold leading-snug">{book.title}</div>
                    <div className="mt-0.5 truncate font-mono text-xs text-faint">{book.author || "Unknown author"}</div>
                    <div className="truncate font-mono text-xs text-faint">
                        {volume ? `${volume} · ` : ""}
                        {progressLabel(book)}
                    </div>
                </div>
                <BookMenu book={book} onChanged={onChanged} seriesNames={seriesNames} className={`-mr-2 -mt-1.5 shrink-0 ${menuLook}`} />
            </div>
        </>
    );
}

export function BookRow({ book, onOpen, onChanged, seriesNames, numbered }: ItemProps) {
    const volume = numbered ? volumeLabel(book) : null;
    return (
        <div className="flex items-center gap-2 pr-1.5 hover:bg-secondary">
            <button type="button" onClick={() => onOpen(book)} className="flex min-w-0 flex-1 items-center gap-3.5 py-2.5 pl-3.5 text-left focus-visible:-outline-offset-2">
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{book.title}</span>
                    <span className="block truncate font-mono text-xs text-faint">
                        {volume ? `${volume} · ` : ""}
                        {book.author || "Unknown author"} · {kindName(book)}
                    </span>
                </span>
                <StatusChip status={book.status} className="max-sm:hidden" />
                <span className="w-14 shrink-0 text-right font-mono text-xs text-muted-foreground">{progressLabel(book)}</span>
            </button>
            <BookMenu book={book} onChanged={onChanged} seriesNames={seriesNames} className={menuLook} />
        </div>
    );
}

export const readCount = (s: Series) => s.books.filter((b) => b.status === "completed").length;

/** A series as one cover with the others stacked behind it */
export function SeriesCard({ series, onOpen }: { series: Series; onOpen: () => void }) {
    const front = upNext(series);
    const read = readCount(series);
    const total = series.books.length;
    return (
        <button type="button" onClick={onOpen} aria-label={`Series ${series.name}, ${total} volumes`} className="press block w-full text-left">
            <div className="relative">
                <div className="absolute inset-x-[10%] -top-[8px] h-4 rounded-t-(--r-badge) border border-border bg-secondary" />
                <div className="absolute inset-x-[5%] -top-[4px] h-4 rounded-t-(--r-badge) border border-border bg-secondary" />
                <Cover book={front} className="relative" />
                <span className="absolute right-1.5 top-1.5">
                    <Badge>
                        <Layers size={11} />
                        {total}
                    </Badge>
                </span>
            </div>
            {read ? <ProgressBar value={read / total} className="mt-2 h-[3px]" /> : null}
            <div className="mt-2">
                <div className="line-clamp-2 text-[13px] font-semibold leading-snug">{series.name}</div>
                <div className="mt-0.5 truncate font-mono text-xs text-faint">{total} volumes</div>
                <div className="font-mono text-xs text-faint">{read === total ? "done" : `${read}/${total} read`}</div>
            </div>
        </button>
    );
}

export function SeriesRow({ series, onOpen }: { series: Series; onOpen: () => void }) {
    const read = readCount(series);
    const total = series.books.length;
    return (
        <button
            type="button"
            onClick={onOpen}
            aria-label={`Series ${series.name}, ${total} volumes`}
            className="flex w-full items-center gap-3.5 py-2.5 pl-3.5 pr-[50px] text-left hover:bg-secondary focus-visible:-outline-offset-2"
        >
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-semibold">
                    <Layers size={13} className="shrink-0 text-faint" />
                    <span className="truncate">{series.name}</span>
                </span>
                <span className="block truncate font-mono text-xs text-faint">{total} volumes</span>
            </span>
            <span className="hidden sm:block">
                <Badge>Series</Badge>
            </span>
            <span className="w-14 shrink-0 text-right font-mono text-xs text-muted-foreground">
                {read}/{total}
            </span>
        </button>
    );
}
