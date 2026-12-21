import { useSyncExternalStore } from "react";

export type AppTheme = "system" | "light" | "dark";
export type ReaderTheme = "light" | "sepia" | "dark" | "black";
/** "auto" follows the app theme: Paper when the app is light, Dark when it is dark */
export type ReaderThemeChoice = ReaderTheme | "auto";

export interface Settings {
    theme: AppTheme;
    reader: {
        mode: "scroll" | "paged";
        fontFamily: "serif" | "sans";
        /** px */
        fontSize: number;
        lineHeight: number;
        /** Side margin in px */
        margin: number;
        theme: ReaderThemeChoice;
        /** The notes column beside the page on wide windows; null until you choose */
        notes: boolean | null;
    };
    comic: {
        fit: "width" | "page";
        /** page: one at a time. spread: two side by side when the window is wide. scroll: all pages in one long strip. */
        mode: "page" | "spread" | "scroll";
    };
    /** The same choices for PDFs, which start as one long scroll */
    pdf: Settings["comic"];
    /** Phones: turn pages with the volume buttons while a book is open */
    volumeKeys: boolean;
    libraryView: "list" | "grid";
    /** Desktop: a folder that is looked through for new books each time the library opens */
    watchFolder: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
    theme: "system",
    reader: { mode: "paged", fontFamily: "serif", fontSize: 18, lineHeight: 1.7, margin: 28, theme: "auto", notes: null },
    comic: { fit: "width", mode: "page" },
    pdf: { fit: "width", mode: "scroll" },
    volumeKeys: true,
    libraryView: "grid",
    watchFolder: null,
};

export const READER_THEMES: Record<ReaderTheme, { bg: string; card: string; fg: string; muted: string; link: string; label: string }> = {
    light: { bg: "#faf8f4", card: "#f1ede4", fg: "#1a1917", muted: "#66615a", link: "#9a4a07", label: "Paper" },
    sepia: { bg: "#f2e8d0", card: "#e9ddc0", fg: "#40301f", muted: "#7a6648", link: "#8a4510", label: "Sepia" },
    dark: { bg: "#0f0f0e", card: "#191815", fg: "#ece7dc", muted: "#9d978c", link: "#f5a524", label: "Dark" },
    black: { bg: "#000000", card: "#131312", fg: "#cdcac2", muted: "#7d7a72", link: "#f5a524", label: "Black" },
};

const KEY = "omnireader.settings.v1";

function merge(base: Settings, saved: unknown): Settings {
    const s = (saved ?? {}) as Partial<Settings>;
    return {
        theme: s.theme ?? base.theme,
        reader: { ...base.reader, ...(s.reader ?? {}) },
        comic: { ...base.comic, ...(s.comic ?? {}) },
        pdf: { ...base.pdf, ...(s.pdf ?? {}) },
        volumeKeys: s.volumeKeys ?? base.volumeKeys,
        libraryView: s.libraryView ?? base.libraryView,
        watchFolder: s.watchFolder === undefined ? base.watchFolder : s.watchFolder,
    };
}

function load(): Settings {
    try {
        const raw = localStorage.getItem(KEY);
        return raw ? merge(DEFAULT_SETTINGS, JSON.parse(raw)) : DEFAULT_SETTINGS;
    } catch {
        return DEFAULT_SETTINGS;
    }
}

let current = load();
const listeners = new Set<() => void>();

function commit(next: Settings) {
    current = next;
    try {
        localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
        // Storage can be full or blocked; the settings still work for this session
    }
    listeners.forEach((l) => l());
}

export function getSettings(): Settings {
    return current;
}

/** Replaces the settings with ones from a backup, keeping anything the backup doesn't mention */
export function applySettings(saved: unknown) {
    commit(merge(DEFAULT_SETTINGS, saved));
}

export function updateSettings(patch: {
    theme?: AppTheme;
    reader?: Partial<Settings["reader"]>;
    comic?: Partial<Settings["comic"]>;
    pdf?: Partial<Settings["pdf"]>;
    volumeKeys?: boolean;
    libraryView?: Settings["libraryView"];
    watchFolder?: string | null;
}) {
    commit({
        theme: patch.theme ?? current.theme,
        reader: { ...current.reader, ...patch.reader },
        comic: { ...current.comic, ...patch.comic },
        pdf: { ...current.pdf, ...patch.pdf },
        volumeKeys: patch.volumeKeys ?? current.volumeKeys,
        libraryView: patch.libraryView ?? current.libraryView,
        watchFolder: patch.watchFolder === undefined ? current.watchFolder : patch.watchFolder,
    });
}

export function useSettings(): Settings {
    return useSyncExternalStore(
        (cb) => {
            listeners.add(cb);
            return () => listeners.delete(cb);
        },
        () => current,
    );
}

function subscribeDark(cb: () => void) {
    const observer = new MutationObserver(cb);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
}

/** Whether the app is showing its dark theme right now (follows the system when set to System) */
export function useAppDark(): boolean {
    return useSyncExternalStore(subscribeDark, () => document.documentElement.classList.contains("dark"));
}

/** The reader theme to draw with: the chosen one, or Paper/Dark when the choice is Auto */
export function resolveReaderTheme(choice: ReaderThemeChoice, appDark: boolean): ReaderTheme {
    return choice === "auto" ? (appDark ? "dark" : "light") : choice;
}

/** Puts the `dark` class on the page to match the chosen theme (and the system, when set to follow it) */
export function watchTheme(): () => void {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
        const dark = current.theme === "dark" || (current.theme === "system" && media.matches);
        document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    media.addEventListener("change", apply);
    listeners.add(apply);
    return () => {
        media.removeEventListener("change", apply);
        listeners.delete(apply);
    };
}
