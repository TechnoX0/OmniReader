// PDFs are drawn with Mozilla's pdf.js. It is large, so it is only loaded when a PDF is first needed.

import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { api, bookUrl } from "./api";

export interface OutlineItem {
    label: string;
    page: number;
    level: number;
}

let engine: Promise<typeof import("pdfjs-dist")> | null = null;

function load() {
    return (engine ??= (async () => {
        // The legacy build also runs on the older web views some phones have
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")).default;
        return pdfjs;
    })());
}

/** Fonts, character maps and image decoders, copied next to the app by the build (see vite.config.ts) */
const asset = (dir: string) => new URL(`/pdfjs/${dir}/`, window.location.href).href;

/** Opens a PDF from the library. Call `destroy()` on the result when done with it. */
export async function openPdf(id: string): Promise<PDFDocumentLoadingTask> {
    const pdfjs = await load();
    const res = await fetch(bookUrl(id, "book.pdf"));
    if (!res.ok) throw new Error(`Couldn't load this PDF (${res.status})`);
    return pdfjs.getDocument({
        data: new Uint8Array(await res.arrayBuffer()),
        cMapUrl: asset("cmaps"),
        cMapPacked: true,
        standardFontDataUrl: asset("standard_fonts"),
        wasmUrl: asset("wasm"),
        iccUrl: asset("iccs"),
    });
}

export function pdfError(e: unknown): string {
    if (e instanceof Error && e.name === "PasswordException") return "This PDF is locked with a password, which isn't supported yet.";
    if (e instanceof Error && e.name === "InvalidPDFException") return "This PDF is damaged and can't be read.";
    return e instanceof Error ? e.message : "Something went wrong";
}

/** The PDF's own table of contents, if it has one, as page numbers */
export async function readOutline(doc: PDFDocumentProxy): Promise<OutlineItem[]> {
    type Entry = NonNullable<Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>>[number];
    const out: OutlineItem[] = [];
    const walk = async (entries: Entry[], level: number) => {
        for (const entry of entries) {
            if (out.length >= 1000) return;
            try {
                const dest = typeof entry.dest === "string" ? await doc.getDestination(entry.dest) : entry.dest;
                const target = dest?.[0];
                const page = typeof target === "number" ? target : target ? await doc.getPageIndex(target) : null;
                if (page !== null) out.push({ label: entry.title.trim() || `Page ${page + 1}`, page, level });
            } catch {
                // An entry that points nowhere is left out
            }
            if (entry.items?.length) await walk(entry.items as Entry[], level + 1);
        }
    };
    await walk((await doc.getOutline()) ?? [], 0);
    return out;
}

/** Titles that tools put in by themselves say less than the file's name */
const JUNK_TITLE = /^(untitled|microsoft (word|powerpoint)|document ?\d*$)|\.(docx?|pptx?|indd|pdf|tex|dvi|qxd)$/i;

/**
 * Reads what the library shows about a PDF: the page count, a picture of the first page, and (only when it
 * has just been added, so later edits are kept) its title and author.
 */
export async function preparePdf(id: string, takeNames: boolean): Promise<void> {
    const task = await openPdf(id);
    try {
        const doc = await task.promise;
        const info = takeNames ? ((await doc.getMetadata().catch(() => null))?.info as { Title?: string; Author?: string } | undefined) : undefined;
        const title = info?.Title?.trim();

        const first = await doc.getPage(1);
        const viewport = first.getViewport({ scale: 360 / first.getViewport({ scale: 1 }).width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await first.render({ canvas, viewport }).promise;
        const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));

        await api.finishPdf(
            id,
            doc.numPages,
            title && !JUNK_TITLE.test(title) ? title : null,
            info?.Author?.trim() || null,
            picture ? Array.from(new Uint8Array(await picture.arrayBuffer())) : null,
        );
    } finally {
        await task.destroy();
    }
}
