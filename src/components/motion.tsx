// The moving pieces, ported from OmniApp: a highlight that slides between items, icons that trade
// places, numbers that roll like a counter, and dialogs, sheets and drawers on the app's springs.

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBackButton } from "@/lib/back";
import { easeExit, fade, reducedMotion, springs } from "@/lib/motion";

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * One highlight shared by a group that slides to whichever item is active. Give the container the returned
 * `ref` and `relative`, mark the active item `data-active`, put <SlideIndicator /> first inside, and make
 * the items `relative` so they sit above it.
 */
export function useSlideIndicator<T extends HTMLElement = HTMLDivElement>(activeKey: unknown) {
    const ref = useRef<T>(null);
    const [box, setBox] = useState<Box | null>(null);
    const [placed, setPlaced] = useState(false);

    useLayoutEffect(() => {
        const root = ref.current;
        if (!root) return;
        const measure = () => {
            const el = root.querySelector<HTMLElement>("[data-active='true']");
            // Not drawn right now (e.g. the side rail on a phone): nothing to slide to
            if (!el || el.offsetWidth === 0) return setBox(null);
            const next = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
            setBox((prev) =>
                prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next,
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(root);
        return () => observer.disconnect();
    }, [activeKey]);

    // The first position is simply where it starts; only later moves are animated
    const hasBox = box !== null;
    useEffect(() => {
        if (!hasBox) return setPlaced(false);
        const id = requestAnimationFrame(() => setPlaced(true));
        return () => cancelAnimationFrame(id);
    }, [hasBox]);

    return { ref, box, animate: placed };
}

/**
 * The sliding highlight. Its edges are springs of their own, and the edge in front of the move is quicker
 * than the one behind, so it stretches towards the new place and the back catches up.
 */
export function SlideIndicator({ box, animate: shouldAnimate, className = "", style }: { box: Box | null; animate: boolean; className?: string; style?: React.CSSProperties }) {
    const left = useMotionValue(0);
    const right = useMotionValue(0);
    const top = useMotionValue(0);
    const bottom = useMotionValue(0);
    const width = useTransform([left, right], ([a, b]: number[]) => b - a);
    const height = useTransform([top, bottom], ([a, b]: number[]) => b - a);
    const placed = useRef(false);

    useLayoutEffect(() => {
        if (!box) {
            placed.current = false;
            return;
        }
        const to = { left: box.x, right: box.x + box.w, top: box.y, bottom: box.y + box.h };
        if (!placed.current || !shouldAnimate || reducedMotion()) {
            left.set(to.left);
            right.set(to.right);
            top.set(to.top);
            bottom.set(to.bottom);
            placed.current = true;
            return;
        }
        const forward = to.left > left.get() || to.right > right.get();
        const down = to.top > top.get() || to.bottom > bottom.get();
        const controls = [
            animate(right, to.right, forward ? springs.quick : springs.base),
            animate(left, to.left, forward ? springs.base : springs.quick),
            animate(bottom, to.bottom, down ? springs.quick : springs.base),
            animate(top, to.top, down ? springs.base : springs.quick),
        ];
        return () => controls.forEach((c) => c.stop());
    }, [box?.x, box?.y, box?.w, box?.h, shouldAnimate]); // eslint-disable-line react-hooks/exhaustive-deps

    return box ? (
        <motion.span
            aria-hidden
            className={`pointer-events-none absolute left-0 top-0 ${className}`}
            style={{ x: left, y: top, width, height, ...style }}
        />
    ) : null;
}

/** A row of choices with one highlight that slides to the chosen one */
export function Segmented<T extends string>({
    value,
    options,
    onChange,
    label,
    className = "",
}: {
    value: T;
    options: { id: T; label: ReactNode }[];
    onChange: (v: T, e: React.MouseEvent) => void;
    label?: string;
    className?: string;
}) {
    const slide = useSlideIndicator(value);
    return (
        <div ref={slide.ref} role="group" aria-label={label} className={`relative flex gap-0.5 rounded-lg border border-hairline bg-card p-0.5 ${className}`}>
            <SlideIndicator box={slide.box} animate={slide.animate} className="rounded-md border border-edge bg-tint" />
            {options.map((o) => (
                <button
                    key={o.id}
                    type="button"
                    onClick={(e) => onChange(o.id, e)}
                    aria-pressed={value === o.id}
                    data-active={value === o.id}
                    className={`press relative min-h-8 flex-1 whitespace-nowrap rounded-md px-2 text-[13px] md:px-3 ${value === o.id ? "font-semibold text-brand" : "text-muted-foreground"}`}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

/** Two icons that trade places by crossfading, with a little scale and blur */
export function SwapIcon({ showSecond, first, second }: { showSecond: boolean; first: ReactNode; second: ReactNode }) {
    const layer = (on: boolean) =>
        `col-start-1 row-start-1 flex items-center justify-center transition-[opacity,scale,filter] duration-200 ease-out-soft ${
            on ? "scale-100 opacity-100 blur-none" : "scale-75 opacity-0 blur-[3px]"
        }`;
    return (
        <span className="inline-grid" aria-hidden>
            <span className={layer(!showSecond)}>{first}</span>
            <span className={layer(showSecond)}>{second}</span>
        </span>
    );
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** One digit wheel: the real digit is in the text but see-through, over a column of 0 to 9 that rolls */
function Wheel({ digit, order }: { digit: number; order: number }) {
    return (
        <span className="relative inline-block">
            <span className="text-transparent">{digit}</span>
            <span aria-hidden className="absolute inset-0" style={{ overflowY: "clip" }}>
                <motion.span
                    className="grid"
                    style={{ height: "1000%", gridTemplateRows: "repeat(10, 1fr)" }}
                    initial={{ y: "0%" }}
                    animate={{ y: `${-digit * 10}%` }}
                    transition={{ ...springs.roll, delay: order * 0.045 }}
                >
                    {DIGITS.map((d) => (
                        <span key={d} className="flex items-center justify-center">
                            {d}
                        </span>
                    ))}
                </motion.span>
            </span>
        </span>
    );
}

/** A figure drawn as a counter: every digit is a wheel that rolls to its value, the right ones first */
export function Odometer({ text }: { text: string }) {
    const chars = [...text];
    return (
        <span style={{ fontVariantNumeric: "tabular-nums" }}>
            <span className="sr-only">{text}</span>
            <span aria-hidden>
                {chars.map((ch, i) => {
                    const order = chars.length - 1 - i;
                    return /^\d$/.test(ch) ? (
                        <Wheel key={order} digit={Number(ch)} order={order} />
                    ) : (
                        <span key={order} className="whitespace-pre">
                            {ch}
                        </span>
                    );
                })}
            </span>
        </span>
    );
}

/** The blocks of a page rise one after another: put the returned ref on the element with the `cascade` children */
export function useCascade<T extends HTMLElement = HTMLDivElement>() {
    const ref = useRef<T>(null);
    useLayoutEffect(() => {
        if (!ref.current || reducedMotion()) return;
        const controls = Array.from(ref.current.children).map((el, i) => {
            const delay = Math.min(i, 5) * 0.04;
            return animate(
                el,
                { opacity: [0, 1], y: [22, 0], scale: [0.985, 1] },
                { default: { ...springs.base, delay }, opacity: { ...fade.in, delay } },
            );
        });
        return () => controls.forEach((c) => c.complete());
    }, []);
    return ref;
}

const PHONE = "(max-width: 767px)";

/** True on a phone-sized window */
export function useNarrow(): boolean {
    const [narrow, setNarrow] = useState(() => window.matchMedia(PHONE).matches);
    useEffect(() => {
        const media = window.matchMedia(PHONE);
        const update = () => setNarrow(media.matches);
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);
    return narrow;
}

/**
 * A dialog: phones get a sheet that slides up, wider screens one that grows out of the middle.
 * What is inside arrives in order, 30ms apart.
 */
export function Dialog({ open, onClose, label, wide, children }: { open: boolean; onClose: () => void; label: string; wide?: boolean; children: ReactNode }) {
    const narrow = useNarrow();
    const inside = useCallback((el: HTMLDivElement | null) => {
        if (!el || reducedMotion()) return;
        Array.from(el.children).forEach((child, i) => {
            animate(child, { opacity: [0, 1], y: [-5, 0] }, { duration: 0.2, ease: [0.22, 1, 0.36, 1], delay: 0.05 + i * 0.03 });
        });
    }, []);

    useBackButton(open, onClose);
    useEffect(() => {
        if (!open) return;
        const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        document.addEventListener("keydown", key);
        return () => document.removeEventListener("keydown", key);
    }, [open, onClose]);

    return createPortal(
        <AnimatePresence>
            {open ? (
                <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
                    <motion.button
                        type="button"
                        aria-label="Close"
                        tabIndex={-1}
                        onClick={onClose}
                        className="absolute inset-0 bg-black/45"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: fade.in }}
                        exit={{ opacity: 0, transition: fade.out }}
                    />
                    <motion.div
                        role="dialog"
                        aria-label={label}
                        className={`relative w-full rounded-t-[18px] border border-border bg-card p-5 shadow-2xl md:rounded-xl ${wide ? "md:max-w-xl" : "md:max-w-sm"}`}
                        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
                        initial={narrow ? { y: "100%" } : { opacity: 0, scale: 0.9 }}
                        animate={
                            narrow
                                ? { y: 0, transition: springs.page }
                                : { opacity: 1, scale: 1, transition: { default: springs.base, opacity: fade.in } }
                        }
                        exit={
                            narrow
                                ? { y: "100%", transition: { duration: 0.2, ease: easeExit } }
                                : { opacity: 0, scale: 0.96, transition: { duration: 0.16, ease: easeExit } }
                        }
                    >
                        <div ref={inside}>{children}</div>
                    </motion.div>
                </div>
            ) : null}
        </AnimatePresence>,
        document.body,
    );
}
