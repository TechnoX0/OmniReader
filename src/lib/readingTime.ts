import { useEffect, useRef } from "react";
import { api } from "./api";

const TICK_MS = 5_000;
const IDLE_AFTER_MS = 120_000;
const FLUSH_EVERY = 6; // ticks, so about every 30 seconds

const localDay = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Counts the time spent reading for the stats: only while the window is in front and there has been some
 * input in the last two minutes, so a book left open overnight adds nothing. Returns a function the reader
 * calls for input it can see but this page can't (a tap inside the book's frame, say).
 */
export function useReadingTime(): () => void {
    const last = useRef(Date.now());
    const touch = useRef(() => {
        last.current = Date.now();
    });

    useEffect(() => {
        let pending = 0;
        let day = localDay();
        let ticks = 0;

        const flush = () => {
            if (pending > 0) {
                const seconds = Math.round(pending);
                pending = 0;
                api.addReadingTime(day, seconds).catch(() => {});
            }
            day = localDay();
        };

        const timer = setInterval(() => {
            const active =
                document.visibilityState === "visible" && document.hasFocus() && Date.now() - last.current < IDLE_AFTER_MS;
            if (active) {
                // A day boundary passed while reading: bank the old day first
                if (localDay() !== day) flush();
                pending += TICK_MS / 1000;
            }
            if (++ticks % FLUSH_EVERY === 0) flush();
        }, TICK_MS);

        const mark = () => touch.current();
        const events = ["keydown", "pointerdown", "wheel", "touchstart"] as const;
        events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
        const onHide = () => document.visibilityState === "hidden" && flush();
        document.addEventListener("visibilitychange", onHide);

        return () => {
            clearInterval(timer);
            events.forEach((e) => window.removeEventListener(e, mark));
            document.removeEventListener("visibilitychange", onHide);
            flush();
        };
    }, []);

    return touch.current;
}
