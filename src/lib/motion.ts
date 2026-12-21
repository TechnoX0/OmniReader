// The one place the app's motion is tuned (the same settings OmniApp uses). Everything that moves takes
// its timing from here, so it all feels like one thing.
//
// Springs are described by how long they visibly take and how much they overshoot: `quick` is for small
// things under a finger, `base` for most content, `page` for whole screens, `roll` for counters.

import type { Transition } from "motion/react";
import { flushSync } from "react-dom";

export const springs = {
    quick: { type: "spring", visualDuration: 0.28, bounce: 0.08 },
    base: { type: "spring", visualDuration: 0.45, bounce: 0.18 },
    page: { type: "spring", visualDuration: 0.55, bounce: 0.12 },
    bouncy: { type: "spring", visualDuration: 0.7, bounce: 0.4 },
    roll: { type: "spring", visualDuration: 0.7, bounce: 0.12 },
} as const satisfies Record<string, Transition>;

/** Things that leave, or fade, do not bounce: a short ease that gets out of the way. */
export const fade = {
    out: { duration: 0.14, ease: [0.4, 0, 1, 1] },
    in: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
} as const satisfies Record<string, Transition>;

export const easeExit = [0.4, 0, 1, 1] as const;
export const easeMove = [0.65, 0, 0.35, 1] as const;

/** True when the person asked their device for less motion; code that starts animations itself checks this. */
export const reducedMotion = (): boolean => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Props for an item of a list or shelf: it rises in (a little later than the one before it), and when the
 * list changes it glides to its new place instead of jumping. Pass `glide = false` for long lists, since
 * gliding makes Motion measure every item each time the page draws.
 */
export const rowMotion = (index = 0, glide = true) => ({
    layout: glide ? ("position" as const) : undefined,
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, scale: 0.95, transition: fade.out },
    transition: {
        default: { ...springs.base, delay: Math.min(index, 8) * 0.03 },
        opacity: { ...fade.in, delay: Math.min(index, 8) * 0.03 },
        layout: springs.base,
    },
});

/**
 * Changes the theme with the new colours revealed through a circle that grows from where you pressed.
 * Falls back to a plain switch where the browser cannot do it.
 */
export function revealTheme(apply: () => void, from: { x: number; y: number }) {
    if (!document.startViewTransition || reducedMotion()) return apply();
    const transition = document.startViewTransition(() => flushSync(apply));
    transition.ready
        .then(() => {
            const reach = Math.hypot(Math.max(from.x, innerWidth - from.x), Math.max(from.y, innerHeight - from.y));
            document.documentElement.animate(
                { clipPath: [`circle(0px at ${from.x}px ${from.y}px)`, `circle(${reach}px at ${from.x}px ${from.y}px)`] },
                { duration: 450, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" },
            );
        })
        .catch(() => {});
}

/** Where a press happened; a keyboard press has no pointer, so use the middle of the button */
export function pressPoint(e: React.MouseEvent): { x: number; y: number } {
    if (e.clientX || e.clientY) return { x: e.clientX, y: e.clientY };
    const box = e.currentTarget.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}
