import { getVersion } from "@tauri-apps/api/app";

/** The update feed: a small Cloudflare Worker that reads this app's GitHub releases (cloudflare/README.md). */
export const FEED = "https://omnireader-updates.meroypaul.workers.dev/v1/app";

export interface AvailableUpdate {
    version: string;
    notes: string;
    /** Downloads the signed installer, installs it and restarts the app. */
    install: () => Promise<void>;
}

export const onAndroid = (): boolean => /android/i.test(navigator.userAgent);

export const currentVersion = (): Promise<string> => getVersion();

/** True when `a` is a newer version than `b` ("1.10.0" > "1.9.0"). */
export function isNewer(a: string, b: string): boolean {
    const parts = (v: string) =>
        v
            .replace(/^v/i, "")
            .split("-")[0]
            .split(".")
            .map((n) => parseInt(n, 10) || 0);
    const x = parts(a);
    const y = parts(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d !== 0) return d > 0;
    }
    return false;
}

/** Whether this build can update itself. Phones can't yet: they need a hand-installed APK for now. */
export const canSelfUpdate = (): boolean => !onAndroid();

/** What to tell the person when installing failed. */
export const installFailureText = (): string => "The update didn't install. Try again in a moment.";

/**
 * What to tell the person when checking failed. The cause matters: "no connection" means check the
 * network, while "nothing ready yet" (a release still being built) just means try again in a few minutes.
 */
export function checkFailureText(error: unknown, online = navigator.onLine): string {
    if (!online) return "You're offline. Connect to the internet and try again.";
    const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    if (/error sending request|dns|connect|timed? ?out|network|unreachable|failed to fetch|load failed/i.test(text)) {
        return "Couldn't reach the update server. Check your connection and try again.";
    }
    const status = /answered (\d{3})/.exec(text)?.[1];
    if (status?.startsWith("5")) return "The update server is having trouble right now. Try again in a few minutes.";
    if (status === "404" || /valid release json|status code|not found|404/i.test(text)) {
        return "No update is ready yet. If a new version was just released, it is still being built. Try again in a few minutes.";
    }
    return "Couldn't check for updates. Try again in a moment.";
}

/**
 * Asks the feed whether a newer version exists. Null means you are up to date, or nothing has been
 * released yet. Throws when the feed can't be reached, which callers treat as "try again later".
 */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
    if (!canSelfUpdate()) return null;
    // Loaded only on desktop: these plugins don't exist in the phone build
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return null;
    return {
        version: update.version,
        notes: update.body ?? "",
        install: async () => {
            await update.downloadAndInstall();
            const { relaunch } = await import("@tauri-apps/plugin-process");
            await relaunch();
        },
    };
}
