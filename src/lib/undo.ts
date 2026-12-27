// Removing a highlight or a bookmark can be taken back for a few seconds. Until then it is only hidden:
// the delete itself happens when the time is up, so taking it back leaves what was saved untouched.

import { useSyncExternalStore } from "react";

const WAIT_MS = 6000;

interface Pending {
    id: string;
    /** "Highlight" or "Bookmark", for the notice */
    what: string;
    commit: () => Promise<unknown>;
}

let pending: Pending | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Everything removed since the app opened; lists and counts leave these out */
let hidden: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function show(id: string) {
    const next = new Set(hidden);
    next.delete(id);
    hidden = next;
}

/** Carries out the removal that is waiting, if there is one */
export async function commitRemoval(): Promise<void> {
    const now = pending;
    if (!now) return;
    clearTimeout(timer);
    pending = null;
    emit();
    try {
        await now.commit();
    } catch {
        // It is still there, so show it again
        show(now.id);
        emit();
    }
}

/** Hides something now and removes it shortly, unless `undoRemoval` is called first */
export function removeLater(id: string, what: string, commit: () => Promise<unknown>) {
    void commitRemoval();
    hidden = new Set(hidden).add(id);
    pending = { id, what, commit };
    timer = setTimeout(commitRemoval, WAIT_MS);
    emit();
}

export function undoRemoval() {
    if (!pending) return;
    clearTimeout(timer);
    show(pending.id);
    pending = null;
    emit();
}

const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
};

export const useHidden = () => useSyncExternalStore(subscribe, () => hidden);
export const usePendingRemoval = () => useSyncExternalStore(subscribe, () => pending);

// Don't leave one waiting when the app is put away
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void commitRemoval();
});
