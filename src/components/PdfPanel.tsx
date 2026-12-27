import { motion } from "motion/react";
import { Bookmark as BookmarkIcon, X } from "lucide-react";
import type { Bookmark, ComicPosition } from "@/lib/api";
import { easeExit, fade, springs } from "@/lib/motion";
import type { OutlineItem } from "@/lib/pdf";
import { GhostButton, IconButton } from "./ui";

/** A PDF's contents and your bookmarks in it, in a drawer from the left */
export function PdfPanel({
    outline,
    marks,
    page,
    onJump,
    onRemove,
    onAdd,
    onClose,
}: {
    outline: OutlineItem[];
    marks: Bookmark[];
    /** The page you are on, counting from 0 */
    page: number;
    onJump: (page: number) => void;
    onRemove: (id: string) => void;
    /** Bookmark the page you're on */
    onAdd: () => void;
    onClose: () => void;
}) {
    // The contents entry the current page falls under
    const current = outline.reduce((found, item, i) => (item.page <= page ? i : found), -1);
    const heading = "eyebrow px-4 pb-1 pt-4";

    return (
        <div className="dark absolute inset-0 z-20 text-foreground" role="dialog" aria-label="Contents and bookmarks">
            <motion.button
                type="button"
                aria-label="Close panel"
                className="absolute inset-0 bg-black/45"
                onClick={onClose}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: fade.in }}
                exit={{ opacity: 0, transition: fade.out }}
            />
            <motion.div
                className="relative flex h-full w-[min(360px,90vw)] flex-col border-r border-hairline bg-card"
                initial={{ x: "-100%" }}
                animate={{ x: 0, transition: springs.page }}
                exit={{ x: "-100%", transition: { duration: 0.2, ease: easeExit } }}
            >
                <div className="flex items-center justify-between py-2.5 pl-4 pr-3">
                    <h2 className="text-lg font-bold">Contents</h2>
                    <IconButton neutral label="Close" onClick={onClose}>
                        <X size={16} />
                    </IconButton>
                </div>
                <div className="scroll-on-dark min-h-0 flex-1 overflow-y-auto pb-4">
                    {marks.length ? <h3 className={heading}>Bookmarks</h3> : null}
                    {marks.map((m) => (
                        <div key={m.id} className="flex items-center gap-1 pr-2">
                            <button
                                type="button"
                                onClick={() => onJump((m.position as ComicPosition).page ?? 0)}
                                className="press flex min-h-11 min-w-0 flex-1 items-center gap-2 px-4 py-2 text-left text-[13px]"
                            >
                                <BookmarkIcon size={13} className="shrink-0 text-faint" />
                                <span className="truncate">{m.label}</span>
                            </button>
                            <IconButton neutral label="Remove bookmark" onClick={() => onRemove(m.id)} className="tap size-8">
                                <X size={13} className="text-faint" />
                            </IconButton>
                        </div>
                    ))}
                    {marks.length && outline.length ? <h3 className={heading}>Chapters</h3> : null}
                    {outline.map((item, i) => (
                        <button
                            key={i}
                            type="button"
                            onClick={() => onJump(item.page)}
                            className={`press flex min-h-11 w-full items-center gap-3 py-2 pr-4 text-left text-[13px] ${i === current ? "bg-tint font-semibold text-brand" : "hover:bg-secondary"}`}
                            style={{ paddingLeft: 16 + Math.min(item.level, 4) * 16 }}
                        >
                            <span className="min-w-0 flex-1 truncate">{item.label}</span>
                            <span className="font-mono text-xs text-faint">{item.page + 1}</span>
                        </button>
                    ))}
                    {!outline.length && !marks.length ? (
                        <div className="mx-4 rounded-(--r-card) border border-dashed border-border px-4 py-6 text-center">
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                This PDF has no table of contents. Pages you bookmark will show up here.
                            </p>
                            <div className="mt-4 flex justify-center">
                                <GhostButton onClick={onAdd}>Bookmark this page</GhostButton>
                            </div>
                        </div>
                    ) : null}
                </div>
            </motion.div>
        </div>
    );
}
