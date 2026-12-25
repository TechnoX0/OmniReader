import { useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { isUnread, seriesKey, upNext, volumeLabel, type Series } from "@/lib/series";
import { updateSettings, useSettings } from "@/lib/settings";
import { BookMenu } from "./BookMenu";
import { Cover } from "./Cover";
import { BookCard, readCount, StatusChip } from "./LibraryItems";
import { Dialog, Segmented } from "./motion";
import type { Open } from "./Reading";
import { CARD, GhostButton, PageTitle, PrimaryButton, ProgressBar } from "./ui";

/** Renames the series for all its books at once, or takes them apart */
function RenameForm({ series, onClose, onDone }: { series: Series; onClose: () => void; onDone: (key: string | null) => void }) {
    const [name, setName] = useState(series.name);
    const [error, setError] = useState<string | null>(null);

    const apply = async (to: string) => {
        try {
            await api.renameSeries(
                series.books.map((b) => b.id),
                to,
            );
            onDone(seriesKey({ ...series.books[0], series: to }));
            onClose();
        } catch (e) {
            setError(errorMessage(e));
        }
    };

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) apply(name);
            }}
        >
            <h2 className="text-lg font-bold">Edit series</h2>
            <label className="mt-4 block text-xs text-faint">
                Name
                <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoFocus
                    className="mt-1 w-full rounded-lg border border-border bg-transparent px-3 py-2 text-[13px] text-foreground outline-none focus:border-foreground/40"
                />
            </label>
            {error ? <p className="mt-3 text-[13px] text-destructive">{error}</p> : null}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={() => apply("")} className="press text-[13px] text-destructive hover:underline">
                    Ungroup these books
                </button>
                <div className="flex gap-2">
                    <GhostButton onClick={onClose}>Cancel</GhostButton>
                    <PrimaryButton onClick={() => name.trim() && apply(name)}>Save</PrimaryButton>
                </div>
            </div>
        </form>
    );
}

/** The inside of a series: its books in order */
export function SeriesView({
    series,
    seriesNames,
    onBack,
    onRenamed,
    onOpen,
    onChanged,
}: {
    series: Series;
    seriesNames: string[];
    onBack: () => void;
    onRenamed: (key: string | null) => void;
    onOpen: Open;
    onChanged: () => void;
}) {
    const [renaming, setRenaming] = useState(false);
    const { seriesView } = useSettings();
    const next = upNext(series);
    const read = readCount(series);
    const total = series.books.length;
    const verb = next.lastRead && next.status === "reading" ? "Continue" : isUnread(next) ? "Start" : "Open";
    const item = { onOpen, onChanged, seriesNames, numbered: true };

    return (
        <>
            <div className="mb-4 flex">
                <GhostButton onClick={onBack}>
                    <ArrowLeft size={15} />
                    Library
                </GhostButton>
            </div>
            <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 break-words">
                    <PageTitle title={series.name} sub={`${total} volumes · ${read} read`} />
                </div>
                <div className="flex gap-2">
                    <GhostButton onClick={() => setRenaming(true)}>
                        <Pencil size={14} />
                        Edit series
                    </GhostButton>
                    <PrimaryButton onClick={() => onOpen(next)}>
                        {verb} {volumeLabel(next) ?? ""}
                    </PrimaryButton>
                </div>
            </div>

            <Segmented
                label="Series view"
                className="mb-4 w-full max-w-[220px]"
                value={seriesView}
                onChange={(v) => updateSettings({ seriesView: v })}
                options={[
                    { id: "timeline", label: "Timeline" },
                    { id: "grid", label: "Covers" },
                ]}
            />

            {seriesView === "grid" ? (
                <ul className="grid grid-cols-3 gap-x-3.5 gap-y-5 md:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] md:gap-5">
                    {series.books.map((b) => (
                        <li key={b.id} className="min-w-0">
                            <BookCard book={b} {...item} />
                        </li>
                    ))}
                </ul>
            ) : (
                <ol>
                    {series.books.map((b, i) => (
                        // The line down the left, with a dot for each volume: filled when read, lit for the one to pick up
                        <li key={b.id} className="relative pb-3 pl-8">
                            <span
                                aria-hidden
                                className={`absolute left-[7px] w-px bg-border ${i === 0 ? "top-6" : "top-0"} ${i === total - 1 ? "h-6" : "bottom-0"}`}
                            />
                            <span
                                aria-hidden
                                className={`absolute left-0.5 top-[19px] size-[11px] rounded-full border-[1.5px] ${
                                    b.id === next.id
                                        ? "border-brand bg-primary ring-4 ring-tint"
                                        : b.status === "completed"
                                          ? "border-faint bg-faint"
                                          : "border-border bg-background"
                                }`}
                            />
                            <div className={`flex items-center pr-1.5 ${CARD} ${b.id === next.id ? "border-edge" : ""}`}>
                                <button type="button" onClick={() => onOpen(b)} className="flex min-w-0 flex-1 items-center gap-3.5 p-3 text-left hover:bg-secondary">
                                    <span className="w-12 shrink-0">
                                        <Cover book={b} />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="eyebrow block">{b.seriesIndex === null ? "No number" : `Volume ${b.seriesIndex}`}</span>
                                        <span className="line-clamp-2 text-[15px] font-bold leading-snug">{b.title}</span>
                                        <span className="block truncate font-mono text-xs text-faint">
                                            {b.status === "completed" ? "done" : b.lastRead ? `${Math.round(b.progress * 100)}%` : "new"}
                                        </span>
                                        {b.status === "reading" && b.lastRead ? <ProgressBar value={b.progress} className="mt-1.5 h-[3px] max-w-[260px]" /> : null}
                                    </span>
                                    <StatusChip status={b.status} className="hidden sm:block" />
                                </button>
                                <BookMenu book={b} onChanged={onChanged} seriesNames={seriesNames} className="shrink-0 text-faint hover:bg-secondary hover:text-foreground" />
                            </div>
                        </li>
                    ))}
                </ol>
            )}

            <Dialog open={renaming} onClose={() => setRenaming(false)} label="Edit series">
                <RenameForm series={series} onClose={() => setRenaming(false)} onDone={onRenamed} />
            </Dialog>
        </>
    );
}
