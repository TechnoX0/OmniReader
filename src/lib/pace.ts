// How fast you read, in characters a second, learned from the pages you turn. It is what "time left" is
// worked out from, so it is a guess at first and gets better.

const KEY = "omnireader.pace.v1";
/** About 220 words a minute */
const DEFAULT = 20;

export function getPace(): number {
    const saved = Number(localStorage.getItem(KEY));
    return saved >= 6 && saved <= 60 ? saved : DEFAULT;
}

/** Notes that a page of `chars` was read in `seconds`. Skims and long pauses don't count. */
export function notePage(chars: number, seconds: number) {
    if (chars < 200 || seconds < 8 || seconds > 240) return;
    const rate = Math.min(60, Math.max(6, chars / seconds));
    try {
        localStorage.setItem(KEY, String(getPace() * 0.85 + rate * 0.15));
    } catch {
        // Storage can be full or blocked; the estimate just stays as it was
    }
}

/** "3 h 40 min", "12 min", or "under a minute" for this many characters of text */
export function timeFor(chars: number): string {
    const minutes = Math.round(chars / getPace() / 60);
    if (minutes < 1) return "under a minute";
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    // Past a few hours the minutes are noise
    const m = h >= 4 ? 0 : Math.round((minutes % 60) / 5) * 5;
    if (m === 60) return `${h + 1} h`;
    return m ? `${h} h ${m} min` : `${h} h`;
}
