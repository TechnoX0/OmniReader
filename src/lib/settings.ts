import { useSyncExternalStore } from "react";

export type AppTheme = "system" | "light" | "dark";
export type ReaderTheme = "light" | "sepia" | "dark" | "black";
/** "auto" follows the app theme: Paper when the app is light, Dark when it is dark */
export type ReaderThemeChoice = ReaderTheme | "auto";

export type Accent = "amber" | "sage" | "slate" | "rose" | "terracotta" | "lavender";
/** `fill` is for buttons and bars, and for text on dark; `ink` is the same colour dark enough for text on light */
export const ACCENTS: Record<Accent, { label: string; fill: string; ink: string }> = {
    amber: { label: "Amber", fill: "#f5c451", ink: "#855d00" },
    sage: { label: "Sage", fill: "#74c69d", ink: "#1f6b45" },
    slate: { label: "Ice", fill: "#8cb4e8", ink: "#2c5c99" },
    rose: { label: "Rose", fill: "#e09cb8", ink: "#933a61" },
    terracotta: { label: "Terracotta", fill: "#e39b6d", ink: "#8a4217" },
    lavender: { label: "Lavender", fill: "#b9a4e8", ink: "#57419b" },
};

export interface Settings {
    theme: AppTheme;
    accent: Accent;
    /** How the inside of a series is laid out */
    seriesView: "timeline" | "grid";
    reader: {
        mode: "scroll" | "paged";
        fontFamily: "serif" | "sans";
        /** px */
        fontSize: number;
        lineHeight: number;
        /** Side margin in px */
        margin: number;
        theme: ReaderThemeChoice;
        /** The notes column beside the page on wide windows; closed until you open it */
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
    libraryView: "list" | "grid" | "shelf";
    /** Desktop: a folder that is looked through for new books each time the library opens */
    watchFolder: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
    theme: "system",
    accent: "terracotta",
    seriesView: "timeline",
    reader: { mode: "paged", fontFamily: "serif", fontSize: 18, lineHeight: 1.7, margin: 28, theme: "auto", notes: null },
    comic: { fit: "width", mode: "page" },
    pdf: { fit: "width", mode: "scroll" },
    volumeKeys: true,
    libraryView: "grid",
    watchFolder: null,
};

export interface ReaderPalette {
    label: string;
    dark: boolean;
    bg: string;
    panel: string;
    card: string;
    line: string;
    line2: string;
    fg: string;
    muted: string;
    faint: string;
}

export const READER_THEMES: Record<ReaderTheme, ReaderPalette> = {
    light: { label: "Paper", dark: false, bg: "#fbfbfa", panel: "#f4f4f2", card: "#ffffff", line: "#e3e2de", line2: "#cfcdc7", fg: "#1b1a18", muted: "#585650", faint: "#6b6861" },
    sepia: { label: "Sepia", dark: false, bg: "#f4ecd8", panel: "#ede3cb", card: "#f8f1e0", line: "#dccfae", line2: "#c7b791", fg: "#3b2c1c", muted: "#65533a", faint: "#776447" },
    dark: { label: "Dark", dark: true, bg: "#0d0d0d", panel: "#111111", card: "#141413", line: "#262523", line2: "#393734", fg: "#e9e7e2", muted: "#a19e96", faint: "#86837b" },
    black: { label: "Black", dark: true, bg: "#000000", panel: "#000000", card: "#0c0c0c", line: "#1f1f1e", line2: "#333333", fg: "#cdcac3", muted: "#8d8a82", faint: "#7b786f" },
};

/** A reader theme in the chosen accent: its colours, and `link`, the accent as it reads on that page */
export function readerTheme(id: ReaderTheme, accent: Accent) {
    const t = READER_THEMES[id];
    const { fill, ink } = ACCENTS[accent] ?? ACCENTS.terracotta;
    return { ...t, fill, link: t.dark ? fill : ink };
}

const KEY = "omnireader.settings.v1";

function merge(base: Settings, saved: unknown): Settings {
    const s = (saved ?? {}) as Partial<Settings>;
    return {
        theme: s.theme ?? base.theme,
        accent: s.accent && s.accent in ACCENTS ? s.accent : base.accent,
        seriesView: s.seriesView ?? base.seriesView,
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
    accent?: Accent;
    seriesView?: Settings["seriesView"];
    reader?: Partial<Settings["reader"]>;
    comic?: Partial<Settings["comic"]>;
    pdf?: Partial<Settings["pdf"]>;
    volumeKeys?: boolean;
    libraryView?: Settings["libraryView"];
    watchFolder?: string | null;
}) {
    commit({
        theme: patch.theme ?? current.theme,
        accent: patch.accent ?? current.accent,
        seriesView: patch.seriesView ?? current.seriesView,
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

/** Puts the `dark` class and the accent on the page to match the settings (and the system, when set to follow it) */
export function watchTheme(): () => void {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
        const dark = current.theme === "dark" || (current.theme === "system" && media.matches);
        document.documentElement.classList.toggle("dark", dark);
        const { fill, ink } = ACCENTS[current.accent];
        document.documentElement.style.setProperty("--accent-fill", fill);
        document.documentElement.style.setProperty("--accent-ink", ink);
    };
    apply();
    media.addEventListener("change", apply);
    listeners.add(apply);
    return () => {
        media.removeEventListener("change", apply);
        listeners.delete(apply);
    };
}
