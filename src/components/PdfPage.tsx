import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

/** Phones run out of memory with very large canvases */
const MAX_PIXELS = 12_000_000;

/**
 * One page of a PDF, drawn on a canvas. It is drawn as sharply as it is shown (so zooming redraws it), only
 * while it is on or near the screen, and the canvas is emptied again once it scrolls well away.
 * The canvas is sized by `className` and `style`, like an image.
 */
export function PdfPage({
    doc,
    index,
    label,
    className,
    style,
    onSize,
    onError,
}: {
    doc: PDFDocumentProxy;
    index: number;
    label: string;
    className?: string;
    style?: React.CSSProperties;
    /** The page's own width and height, as soon as they are known */
    onSize?: (w: number, h: number) => void;
    onError: () => void;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    const [near, setNear] = useState(false);
    /** Pixels wide to draw at */
    const [width, setWidth] = useState(0);
    const report = useRef({ onSize, onError });
    report.current = { onSize, onError };

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        let timer: number | undefined;
        const measure = () => setWidth(Math.round(canvas.clientWidth * (window.devicePixelRatio || 1)));
        // While zooming the old drawing is stretched, and redrawn once the size settles
        const resized = new ResizeObserver(() => {
            window.clearTimeout(timer);
            timer = window.setTimeout(measure, 120);
        });
        resized.observe(canvas);
        // Measured against the area the pages scroll in, so pages just off it are drawn ahead
        const seen = new IntersectionObserver((entries) => setNear(entries[entries.length - 1].isIntersecting), {
            root: canvas.closest("[data-pages]"),
            rootMargin: "150% 100%",
        });
        seen.observe(canvas);
        return () => {
            window.clearTimeout(timer);
            resized.disconnect();
            seen.disconnect();
        };
    }, []);

    // The shape first, so the page takes its place before it is drawn
    useEffect(() => {
        let dead = false;
        doc.getPage(index + 1)
            .then((page) => {
                if (dead || !ref.current) return;
                const { width: w, height: h } = page.getViewport({ scale: 1 });
                if (!ref.current.dataset.drawn) {
                    ref.current.width = Math.round(w);
                    ref.current.height = Math.round(h);
                }
                report.current.onSize?.(w, h);
            })
            .catch(() => !dead && report.current.onError());
        return () => {
            dead = true;
        };
    }, [doc, index]);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        if (!near) {
            // Keep the shape, give back the memory
            if (canvas.dataset.drawn) {
                canvas.width = Math.round(canvas.width / 10) || 1;
                canvas.height = Math.round(canvas.height / 10) || 1;
                delete canvas.dataset.drawn;
            }
            return;
        }
        if (!width) return;
        let dead = false;
        let task: RenderTask | null = null;
        doc.getPage(index + 1)
            .then(async (page) => {
                if (dead) return;
                const base = page.getViewport({ scale: 1 });
                const scale = Math.min(width / base.width, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
                const viewport = page.getViewport({ scale });
                // Drawn aside and copied over, so the page never blinks blank while it sharpens
                const next = document.createElement("canvas");
                next.width = Math.round(viewport.width);
                next.height = Math.round(viewport.height);
                task = page.render({ canvas: next, viewport });
                await task.promise;
                if (dead) return;
                canvas.width = next.width;
                canvas.height = next.height;
                canvas.getContext("2d")?.drawImage(next, 0, 0);
                canvas.dataset.drawn = "true";
                next.width = next.height = 0;
            })
            .catch((e) => {
                if (!dead && e?.name !== "RenderingCancelledException") report.current.onError();
            });
        return () => {
            dead = true;
            task?.cancel();
        };
    }, [doc, index, near, width]);

    return <canvas ref={ref} role="img" aria-label={label} className={`bg-white ${className ?? ""}`} style={style} />;
}
