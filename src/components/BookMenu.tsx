import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import { api, errorMessage, STATUS_LABEL, type Book, type Status } from "@/lib/api";
import { useBackButton } from "@/lib/back";
import { burst } from "@/lib/burst";
import { fade, pressPoint, springs } from "@/lib/motion";
import { Dialog } from "./motion";
import { GhostButton, PrimaryButton } from "./ui";

export const STATUSES: Status[] = ["reading", "planned", "completed", "onHold", "dropped"];

const WIDTH = 184;
/** Room to leave for the menu; phones have taller rows */
const height = () => (innerWidth < 768 ? 330 : 300);

function EditForm({ book, seriesNames, onClose, onSaved }: { book: Book; seriesNames: string[]; onClose: () => void; onSaved: () => void }) {
    const [title, setTitle] = useState(book.title);
    const [author, setAuthor] = useState(book.author);
    const [series, setSeries] = useState(book.series ?? "");
    const [volume, setVolume] = useState(book.seriesIndex === null ? "" : String(book.seriesIndex));
    const suggestions = useId();
    const [error, setError] = useState<string | null>(null);

    const save = async () => {
        const number = volume.trim() ? Number(volume.trim().replace(",", ".")) : null;
        if (number !== null && !(number >= 0)) return setError("The number in the series has to be a number");
        try {
            await api.updateBookInfo(book.id, title, author, series, number);
            onSaved();
            onClose();
        } catch (e) {
            setError(errorMessage(e));
        }
    };

    const field = "h-(--h-control) w-full rounded-(--r-control) border border-hairline bg-card px-3 text-[13px] outline-none focus:border-edge";
    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                save();
            }}
        >
            <h2 className="text-lg font-bold">Edit details</h2>
            <label className="mt-4 block text-xs text-faint">
                Title
                <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus className={`${field} mt-1`} />
            </label>
            <label className="mt-3 block text-xs text-faint">
                Author
                <input value={author} onChange={(e) => setAuthor(e.target.value)} className={`${field} mt-1`} />
            </label>
            <div className="mt-3 flex gap-2">
                <label className="block min-w-0 flex-1 text-xs text-faint">
                    Series
                    <input value={series} onChange={(e) => setSeries(e.target.value)} list={suggestions} placeholder="None" className={`${field} mt-1`} />
                </label>
                <label className="block w-20 text-xs text-faint">
                    Number
                    <input value={volume} onChange={(e) => setVolume(e.target.value)} inputMode="decimal" className={`${field} mt-1`} />
                </label>
            </div>
            <datalist id={suggestions}>
                {seriesNames.map((name) => (
                    <option key={name} value={name} />
                ))}
            </datalist>
            {error ? <p className="mt-3 text-[13px] text-destructive">{error}</p> : null}
            <div className="mt-5 flex justify-end">
                <PrimaryButton onClick={save}>Save</PrimaryButton>
            </div>
        </form>
    );
}

/** The "…" button on a book: its status, its details, and removing it */
export function BookMenu({
    book,
    onChanged,
    seriesNames,
    className = "",
}: {
    book: Book;
    onChanged: () => void;
    seriesNames: string[];
    className?: string;
}) {
    const [at, setAt] = useState<{ left: number; top: number; up: boolean } | null>(null);
    const [editing, setEditing] = useState(false);
    const [removing, setRemoving] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const open = at !== null;
    useBackButton(open, () => setAt(null));

    useEffect(() => {
        if (!open) return;
        const close = () => setAt(null);
        const down = (e: PointerEvent) => {
            const t = e.target as Node;
            if (!menu.current?.contains(t) && !trigger.current?.contains(t)) close();
        };
        const key = (e: KeyboardEvent) => e.key === "Escape" && close();
        document.addEventListener("pointerdown", down);
        document.addEventListener("keydown", key);
        window.addEventListener("resize", close);
        document.addEventListener("wheel", close, { passive: true });
        return () => {
            document.removeEventListener("pointerdown", down);
            document.removeEventListener("keydown", key);
            window.removeEventListener("resize", close);
            document.removeEventListener("wheel", close);
        };
    }, [open]);

    // Placed against the window, so it never sticks out past an edge
    const toggle = () => {
        if (open) return setAt(null);
        const r = trigger.current!.getBoundingClientRect();
        const up = r.bottom + height() > innerHeight && r.top > height();
        setAt({ left: Math.max(8, Math.min(r.right - WIDTH, innerWidth - WIDTH - 8)), top: up ? r.top - 6 : r.bottom + 6, up });
    };

    const choose = async (status: Status, e: React.MouseEvent) => {
        const point = pressPoint(e);
        setAt(null);
        if (status === "completed" && book.status !== "completed") burst(point);
        await api.setStatus(book.id, status);
        onChanged();
    };

    const remove = async () => {
        setRemoving(false);
        await api.removeBook(book.id);
        onChanged();
    };

    return (
        <>
            <button
                ref={trigger}
                type="button"
                aria-label={`Options for ${book.title}`}
                aria-expanded={open}
                onClick={toggle}
                className={`press tap flex size-9 items-center justify-center rounded-(--r-control) ${className}`}
            >
                <MoreHorizontal size={16} />
            </button>
            {createPortal(
                <AnimatePresence>
                    {at ? (
                        <motion.div
                            ref={menu}
                            className="settle fixed z-50 rounded-(--r-dialog) border border-border bg-popover p-1 text-[13px] shadow-xl"
                            style={{
                                width: WIDTH,
                                left: at.left,
                                ...(at.up ? { bottom: innerHeight - at.top } : { top: at.top }),
                                transformOrigin: at.up ? "bottom right" : "top right",
                            }}
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1, transition: { default: springs.quick, opacity: fade.in } }}
                            exit={{ opacity: 0, scale: 0.95, transition: fade.out }}
                        >
                            {STATUSES.map((s) => (
                                <button
                                    key={s}
                                    type="button"
                                    onClick={(e) => choose(s, e)}
                                    className={`flex w-full items-center justify-between rounded-(--r-control) border px-3 py-1.5 text-left max-md:min-h-11 ${
                                        book.status === s ? "border-edge bg-tint font-semibold text-brand" : "border-transparent text-muted-foreground hover:bg-secondary"
                                    }`}
                                >
                                    {STATUS_LABEL[s]}
                                    {book.status === s ? <span className="size-1.5 rounded-full bg-current" /> : null}
                                </button>
                            ))}
                            <div className="my-1 border-t border-hairline" />
                            <button
                                type="button"
                                onClick={() => {
                                    setAt(null);
                                    setEditing(true);
                                }}
                                className="w-full rounded-(--r-control) px-3 py-2 text-left text-muted-foreground hover:bg-secondary max-md:min-h-11"
                            >
                                Edit details
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setAt(null);
                                    setRemoving(true);
                                }}
                                className="w-full rounded-(--r-control) px-3 py-2 text-left text-destructive hover:bg-secondary max-md:min-h-11"
                            >
                                Remove from library
                            </button>
                        </motion.div>
                    ) : null}
                </AnimatePresence>,
                document.body,
            )}
            <Dialog open={editing} onClose={() => setEditing(false)} label="Edit details">
                <EditForm book={book} seriesNames={seriesNames} onClose={() => setEditing(false)} onSaved={onChanged} />
            </Dialog>
            <Dialog open={removing} onClose={() => setRemoving(false)} label="Remove book" closeButton={false}>
                <h2 className="text-lg font-bold">Remove this book?</h2>
                <p className="mt-2 break-words text-[13px] leading-relaxed text-muted-foreground">
                    “{book.title}” leaves your library, along with its reading progress, bookmarks and highlights.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                    <GhostButton onClick={() => setRemoving(false)} autoFocus>
                        Cancel
                    </GhostButton>
                    <button type="button" onClick={remove} className="press min-h-(--h-control) rounded-(--r-control) bg-destructive px-4 text-[13px] font-bold text-background hover:opacity-90">
                        Remove book
                    </button>
                </div>
            </Dialog>
        </>
    );
}
