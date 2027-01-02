import { useCallback, useEffect, useRef } from "react";

/**
 * Saves a reader's place a moment after it last changed, and at once when the app is put away or the
 * reader closes. `schedule` says there is something new; `flush` writes it now, before leaving.
 */
export function useSaver(save: () => Promise<void>, wait: number) {
    const timer = useRef<number | undefined>(undefined);
    const dirty = useRef(false);

    const flush = useCallback(async () => {
        window.clearTimeout(timer.current);
        if (!dirty.current) return;
        dirty.current = false;
        await save();
    }, [save]);

    const schedule = useCallback(() => {
        dirty.current = true;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, wait);
    }, [flush, wait]);

    useEffect(() => {
        const onHide = () => document.visibilityState === "hidden" && flush();
        document.addEventListener("visibilitychange", onHide);
        return () => {
            document.removeEventListener("visibilitychange", onHide);
            void flush();
        };
    }, [flush]);

    return { schedule, flush };
}
