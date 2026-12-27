import { AnimatePresence, motion } from "motion/react";
import { fade, springs } from "@/lib/motion";
import { undoRemoval, usePendingRemoval } from "@/lib/undo";

/** Says what was just removed, with a few seconds to take it back */
export function UndoToast() {
    const pending = usePendingRemoval();
    return (
        <AnimatePresence>
            {pending ? (
                <motion.div
                    key={pending.id}
                    role="status"
                    className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 md:bottom-16"
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0, transition: { default: springs.base, opacity: fade.in } }}
                    exit={{ opacity: 0, y: 12, transition: fade.out }}
                >
                    <span className="pointer-events-auto flex items-center gap-3 rounded-(--r-control) bg-foreground py-1 pl-4 pr-1 font-mono text-xs text-background shadow-lg">
                        {pending.what} removed
                        <button type="button" onClick={undoRemoval} className="press min-h-(--h-control) rounded-(--r-control) px-3 font-bold underline">
                            Undo
                        </button>
                    </span>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}
