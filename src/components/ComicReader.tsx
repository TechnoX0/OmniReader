import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, Maximize2, MoveHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import { api, bookUrl, errorMessage, type Book, type ComicPosition } from "@/lib/api";
import { updateSettings, useSettings } from "@/lib/settings";
import { IconButton } from "./ui";

const MAX_ZOOM = 5;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function ComicReader({ book, start, onClose }: { book: Book; start: unknown | null; onClose: () => void }) {
    const { comic } = useSettings();
    const fit = comic.fit;
    const initial = (start ?? book.position) as Partial<ComicPosition> | null;

    const [pages, setPages] = useState<string[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [page, setPage] = useState(Math.max(0, initial?.page ?? 0));
    const [rtl, setRtl] = useState(book.rtl);
    const [zoom, setZoom] = useState(1);
    const [chrome, setChrome] = useState(true);
    const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
    const [box, setBox] = useState({ w: 0, h: 0 });
    const [broken, setBroken] = useState(false);

    const scroller = useRef<HTMLDivElement>(null);
    const saveTimer = useRef<number | undefined>(undefined);
    const dirty = useRef(false);
    const latest = useRef({ page, total: 0 });
    latest.current = { page, total: pages?.length ?? 0 };
    const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
    const touch = useRef<{ x: number; y: number; pinch: number | null; zoom: number } | null>(null);

    useEffect(() => {
        let dead = false;
        api.comicPages(book.id)
            .then((list) => {
                if (dead) return;
                setPages(list);
                setPage((p) => clamp(p, 0, Math.max(0, list.length - 1)));
            })
            .catch((e) => !dead && setError(errorMessage(e)));
        return () => {
            dead = true;
        };
    }, [book.id]);

    // ---- saving progress -----------------------------------------------------------
    const save = useCallback(async () => {
        const { page: p, total } = latest.current;
        if (!total) return;
        dirty.current = false;
        await api
            .saveProgress(book.id, (p + 1) / total, { page: p } satisfies ComicPosition)
            .catch(() => {});
    }, [book.id]);

    useEffect(() => {
        if (!pages) return;
        dirty.current = true;
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(save, 600);
    }, [page, pages, save]);

    useEffect(() => {
        const onHide = () => document.visibilityState === "hidden" && dirty.current && save();
        document.addEventListener("visibilitychange", onHide);
        return () => {
            document.removeEventListener("visibilitychange", onHide);
            window.clearTimeout(saveTimer.current);
            if (dirty.current) save();
        };
    }, [save]);

    const close = useCallback(async () => {
        window.clearTimeout(saveTimer.current);
        if (dirty.current) await save();
        onClose();
    }, [save, onClose]);

    // ---- the page on screen --------------------------------------------------------
    useEffect(() => {
        setZoom(1);
        setNatural(null);
        setBroken(false);
        scroller.current?.scrollTo(0, 0);
    }, [page]);

    // Fetch the next pages ahead of time so turning is instant
    useEffect(() => {
        if (!pages) return;
        [1, 2, -1].forEach((d) => {
            const name = pages[page + d];
            if (name) new Image().src = bookUrl(book.id, name);
        });
    }, [page, pages, book.id]);

    useEffect(() => {
        const el = scroller.current;
        if (!el) return;
        const observer = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
        observer.observe(el);
        setBox({ w: el.clientWidth, h: el.clientHeight });
        return () => observer.disconnect();
    }, [pages]);

    const total = pages?.length ?? 0;
    const go = useCallback(
        (delta: number) => setPage((p) => clamp(p + delta, 0, Math.max(0, (latest.current.total || 1) - 1))),
        [],
    );
    /** Moves toward the screen's right or left edge, whichever way the comic reads */
    const goVisual = useCallback((dir: 1 | -1) => go(rtl ? -dir : dir), [go, rtl]);

    const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
    keyRef.current = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        switch (e.key) {
            case "ArrowRight":
                e.preventDefault();
                goVisual(1);
                break;
            case "ArrowLeft":
                e.preventDefault();
                goVisual(-1);
                break;
            case " ":
            case "PageDown":
                e.preventDefault();
                go(e.shiftKey ? -1 : 1);
                break;
            case "PageUp":
            case "Backspace":
                e.preventDefault();
                go(-1);
                break;
            case "Home":
                setPage(0);
                break;
            case "End":
                setPage(Math.max(0, total - 1));
                break;
            case "+":
            case "=":
                setZoom((z) => clamp(z * 1.25, 1, MAX_ZOOM));
                break;
            case "-":
                setZoom((z) => clamp(z / 1.25, 1, MAX_ZOOM));
                break;
            case "Escape":
                close();
                break;
        }
    };
    useEffect(() => {
        const handler = (e: KeyboardEvent) => keyRef.current(e);
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, []);

    // ---- mouse and touch ------------------------------------------------------------
    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType !== "mouse" || e.button !== 0) return;
        const el = scroller.current;
        if (el) drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
    };
    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        const el = scroller.current;
        if (!d || !el) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
        if (d.moved) {
            el.scrollLeft = d.left - dx;
            el.scrollTop = d.top - dy;
        }
    };
    const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
        const moved = drag.current?.moved;
        drag.current = null;
        if (moved) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        if (x < 0.28) goVisual(-1);
        else if (x > 0.72) goVisual(1);
        else setChrome((c) => !c);
    };
    const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
        if (!e.ctrlKey) return;
        setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 1, MAX_ZOOM));
    };
    const onTouchStart = (e: React.TouchEvent) => {
        if (e.touches.length === 2) {
            const [a, b] = [e.touches[0], e.touches[1]];
            touch.current = {
                x: 0,
                y: 0,
                pinch: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
                zoom,
            };
        } else if (e.touches.length === 1) {
            touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, pinch: null, zoom };
        }
    };
    const onTouchMove = (e: React.TouchEvent) => {
        const t = touch.current;
        if (!t || t.pinch === null || e.touches.length !== 2) return;
        const [a, b] = [e.touches[0], e.touches[1]];
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        setZoom(clamp(t.zoom * (dist / t.pinch), 1, MAX_ZOOM));
    };
    const onTouchEnd = (e: React.TouchEvent) => {
        const t = touch.current;
        touch.current = null;
        if (!t || t.pinch !== null || zoom > 1.05) return;
        const dx = e.changedTouches[0].clientX - t.x;
        const dy = e.changedTouches[0].clientY - t.y;
        // A quick sideways swipe turns the page: swiping left moves toward the right edge
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) goVisual(dx < 0 ? 1 : -1);
    };

    const toggleRtl = async () => {
        const next = !rtl;
        setRtl(next);
        await api.setRtl(book.id, next).catch(() => {});
    };

    // ---- sizing the image -----------------------------------------------------------
    let width: number | undefined;
    if (natural && box.w) {
        const base = fit === "width" ? box.w : Math.min(box.w, (box.h * natural.w) / natural.h);
        width = base * zoom;
    }

    const barClass = `absolute inset-x-0 z-10 flex items-center gap-1 bg-black/80 px-2 text-white transition-opacity duration-150 ${
        chrome ? "opacity-100" : "pointer-events-none opacity-0"
    }`;

    return (
        <div
            className="fixed inset-0 select-none overflow-hidden bg-[#0b0b0c] text-white"
            style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
        >
            {error ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
                    <p className="font-serif text-xl">This comic couldn't be opened</p>
                    <p className="max-w-sm text-[13px] text-white/60">{error}</p>
                    <button type="button" onClick={close} className="rounded-lg border border-white/30 px-4 py-2 text-[13px]">
                        Back to library
                    </button>
                </div>
            ) : (
                <>
                    <div
                        ref={scroller}
                        tabIndex={-1}
                        onClick={onClick}
                        onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2.5))}
                        onPointerDown={onPointerDown}
                        onPointerMove={onPointerMove}
                        onPointerLeave={() => (drag.current = null)}
                        onWheel={onWheel}
                        onTouchStart={onTouchStart}
                        onTouchMove={onTouchMove}
                        onTouchEnd={onTouchEnd}
                        className="scroll-on-dark flex size-full overflow-auto outline-none"
                        style={{ touchAction: "pan-x pan-y", cursor: zoom > 1 ? "grab" : "default" }}
                    >
                        {pages && pages[page] ? (
                            broken ? (
                                <p className="m-auto text-[13px] text-white/60">This page couldn't be loaded</p>
                            ) : (
                                <img
                                    key={page}
                                    src={bookUrl(book.id, pages[page])}
                                    alt={`Page ${page + 1} of ${total}`}
                                    draggable={false}
                                    onLoad={(e) =>
                                        setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                                    }
                                    onError={() => setBroken(true)}
                                    className="m-auto block max-w-none shrink-0"
                                    style={{ width: width ? `${width}px` : undefined, height: "auto", visibility: width ? "visible" : "hidden" }}
                                />
                            )
                        ) : null}
                    </div>

                    <div className={`${barClass} top-0 h-12`} style={{ top: "env(safe-area-inset-top)" }}>
                        <IconButton neutral label="Back to library" onClick={close}>
                            <ArrowLeft size={18} />
                        </IconButton>
                        <div className="min-w-0 flex-1 truncate px-2 text-center text-[13px] text-white/80">{book.title}</div>
                        <IconButton
                            label={fit === "width" ? "Fit whole page" : "Fit width"}
                            onClick={() => updateSettings({ comic: { fit: fit === "width" ? "page" : "width" } })}
                        >
                            {fit === "width" ? <Maximize2 size={17} /> : <MoveHorizontal size={17} />}
                        </IconButton>
                        <IconButton neutral label={rtl ? "Reading right to left" : "Reading left to right"} active={rtl} onClick={toggleRtl}>
                            <ArrowLeftRight size={17} />
                        </IconButton>
                        <IconButton neutral label="Zoom out" onClick={() => setZoom((z) => clamp(z / 1.25, 1, MAX_ZOOM))}>
                            <ZoomOut size={17} />
                        </IconButton>
                        <IconButton neutral label="Zoom in" onClick={() => setZoom((z) => clamp(z * 1.25, 1, MAX_ZOOM))}>
                            <ZoomIn size={17} />
                        </IconButton>
                    </div>

                    <div className={`${barClass} bottom-0 h-11 gap-3 px-4`} style={{ bottom: "env(safe-area-inset-bottom)" }}>
                        <input
                            type="range"
                            min={1}
                            max={Math.max(1, total)}
                            value={page + 1}
                            onChange={(e) => setPage(Number(e.target.value) - 1)}
                            aria-label="Page"
                            className="h-1 flex-1 cursor-pointer"
                            style={{ direction: rtl ? "rtl" : "ltr", accentColor: "#f5a524" }}
                        />
                        <span className="w-16 text-right font-mono text-xs text-white/70">
                            {page + 1} / {total}
                        </span>
                    </div>

                    {!chrome && total > 0 ? (
                        <div className="pointer-events-none absolute bottom-2 right-3 font-mono text-[11px] text-white/45">
                            {page + 1} / {total}
                        </div>
                    ) : null}
                </>
            )}
        </div>
    );
}
