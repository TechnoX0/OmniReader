import { getVersion } from "@tauri-apps/api/app";

/** The update feed: a small Cloudflare Worker that reads this app's GitHub releases (cloudflare/README.md). */
const FEED = "https://omnireader-updates.meroypaul.workers.dev/v1/app";

export interface AvailableUpdate {
    version: string;
    notes: string;
    /** Windows installs it and restarts. A phone downloads it and opens the system installer, where you tap Update. */
    install: () => Promise<void>;
    /** True when installing hands over to the phone's installer instead of restarting the app */
    handsOff: boolean;
}

export const onAndroid = (): boolean => /android/i.test(navigator.userAgent);

/** The comic files this device can open: CBR can't be unpacked on a phone yet */
export const comicFormats = (): string => (onAndroid() ? "CBZ" : "CBZ or CBR");

export const currentVersion = (): Promise<string> => getVersion();

/** True when `a` is a newer version than `b` ("1.10.0" > "1.9.0"). */
function isNewer(a: string, b: string): boolean {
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

/** Android has not yet let the app install other apps. Its settings page is open; try again after allowing it. */
class NeedsInstallPermission extends Error {}

/** What to tell the person when installing failed. */
export const installFailureText = (error?: unknown): string =>
    error instanceof NeedsInstallPermission
        ? "Allow OmniReader to install updates in the settings that just opened, then press Update again."
        : "The update didn't install. Try again in a moment.";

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

interface PhoneInstaller {
    install(url: string): void;
}

/** Hands the download to the phone's installer (AppInstaller.kt) and waits until the system installer is open. */
function installOnPhone(url: string): Promise<void> {
    const w = window as unknown as { OmniInstaller?: PhoneInstaller; __omniApk?: (state: string) => void };
    const bridge = w.OmniInstaller;
    if (!bridge) return Promise.reject(new Error("This build can't install updates by itself."));

    return new Promise<void>((resolve, reject) => {
        const finish = (done: () => void) => {
            clearTimeout(timer);
            delete w.__omniApk;
            done();
        };
        const timer = setTimeout(() => finish(() => reject(new Error("The update took too long to download."))), 5 * 60_000);
        w.__omniApk = (state) => {
            if (state === "opening") finish(resolve);
            else if (state === "permission") finish(() => reject(new NeedsInstallPermission()));
            else if (state.startsWith("error:")) finish(() => reject(new Error(state.slice(6).trim())));
        };
        bridge.install(url);
    });
}

/**
 * Asks the feed whether a newer version exists. Null means you are up to date, or nothing has been
 * released yet. Throws when the feed can't be reached, which callers treat as "try again later".
 */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
    if (onAndroid()) {
        const res = await fetch(`${FEED}/android.json`, { cache: "no-store" });
        if (res.status === 404 || res.status === 204) return null;
        if (!res.ok) throw new Error(`The update feed answered ${res.status}.`);
        const latest = (await res.json()) as { version: string; notes: string; url: string };
        if (!isNewer(latest.version, await currentVersion())) return null;
        return { version: latest.version, notes: latest.notes, handsOff: true, install: () => installOnPhone(latest.url) };
    }

    // Loaded only on desktop: these plugins don't exist in the phone build
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return null;
    return {
        version: update.version,
        notes: update.body ?? "",
        handsOff: false,
        install: async () => {
            await update.downloadAndInstall();
            const { relaunch } = await import("@tauri-apps/plugin-process");
            await relaunch();
        },
    };
}
