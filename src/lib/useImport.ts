import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api, errorMessage, type ImportResult } from "./api";
import { pdfError, preparePdf } from "./pdf";
import { useSettings } from "./settings";
import { onAndroid } from "./update";

function summarize(results: ImportResult[]): string {
    const added = results.filter((r) => r.status === "imported").length;
    const dupes = results.filter((r) => r.status === "duplicate").length;
    const failed = results.filter((r) => r.status === "error");
    const parts: string[] = [];
    if (added) parts.push(`${added} added`);
    if (dupes) parts.push(`${dupes} already in your library`);
    if (failed.length) {
        parts.push(`${failed.length} couldn't be added${failed.length === 1 ? `: ${failed[0].error}` : ""}`);
    }
    return parts.join(" · ");
}

declare global {
    interface Window {
        /** Android: the name of a picked file, which its content link doesn't say (MainActivity.kt) */
        OmniFiles?: { name(uri: string): string | null };
    }
}

/** A new PDF still needs its page count, cover and title. One that can never be opened is taken out again. */
async function finishImports(results: ImportResult[]) {
    for (const r of results) {
        if (r.status !== "imported" || r.book?.kind !== "pdf") continue;
        try {
            await preparePdf(r.book.id, true);
        } catch (e) {
            const hopeless = e instanceof Error && (e.name === "InvalidPDFException" || e.name === "PasswordException");
            if (!hopeless) continue;
            await api.removeBook(r.book.id).catch(() => {});
            r.status = "error";
            r.error = pdfError(e);
            r.book = null;
        }
    }
}

/** Every way books get in: the file picker, dropping files on the window, and the watched folder */
export function useImport(onChanged: () => void) {
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [dragging, setDragging] = useState(false);
    const { watchFolder } = useSettings();
    const changed = useRef(onChanged);
    changed.current = onChanged;

    const importPaths = useCallback(async (paths: string[]) => {
        if (!paths.length) return;
        setBusy(true);
        setNotice(null);
        try {
            const results = await api.importBooks(paths, window.OmniFiles && paths.map((p) => window.OmniFiles!.name(p)));
            await finishImports(results);
            setNotice(summarize(results));
            changed.current();
        } catch (e) {
            setNotice(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }, []);

    const pick = useCallback(async () => {
        const picked = await openDialog({
            multiple: true,
            filters: [{ name: "Books and comics", extensions: ["epub", "pdf", "cbz", "cbr"] }],
        });
        if (picked) await importPaths(Array.isArray(picked) ? picked : [picked]);
    }, [importPaths]);

    // Dropping files onto the window adds them (desktop)
    useEffect(() => {
        let cancelled = false;
        let unlisten: (() => void) | undefined;
        getCurrentWebview()
            .onDragDropEvent((event) => {
                const p = event.payload;
                if (p.type === "enter" || p.type === "over") setDragging(true);
                else if (p.type === "drop") {
                    setDragging(false);
                    importPaths(p.paths);
                } else setDragging(false);
            })
            .then((fn) => (cancelled ? fn() : (unlisten = fn)))
            .catch(() => {});
        return () => {
            cancelled = true;
            unlisten?.();
        };
    }, [importPaths]);

    // Desktop: look through the chosen folder for new books on opening and when you come back to the window
    const lastScan = useRef(0);
    useEffect(() => {
        if (!watchFolder || onAndroid()) return;
        let stopped = false;
        const scan = async () => {
            if (Date.now() - lastScan.current < 15_000) return;
            lastScan.current = Date.now();
            try {
                const results = await api.scanFolder(watchFolder);
                await finishImports(results);
                if (stopped || results.length === 0) return;
                setNotice(`From your folder: ${summarize(results)}`);
                changed.current();
            } catch {
                // The folder may be on a drive that isn't connected: try again next time
            }
        };
        scan();
        window.addEventListener("focus", scan);
        return () => {
            stopped = true;
            window.removeEventListener("focus", scan);
        };
    }, [watchFolder]);

    useEffect(() => {
        if (!notice) return;
        const t = setTimeout(() => setNotice(null), 6000);
        return () => clearTimeout(t);
    }, [notice]);

    return { pick, busy, notice, dragging };
}
