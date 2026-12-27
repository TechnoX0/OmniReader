import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { fade } from "@/lib/motion";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import {
    ArrowLeft,
    ArrowLeftRight,
    BookOpen,
    Bookmark as BookmarkIcon,
    Check,
    GalleryVertical,
    List,
    Maximize2,
    MoveHorizontal,
    RectangleVertical,
    ZoomIn,
    ZoomOut,
} from "lucide-react";
import { api, bookUrl, errorMessage, type Book, type Bookmark, type ComicPosition } from "@/lib/api";
import { openPdf, pdfError, preparePdf, readOutline, type OutlineItem } from "@/lib/pdf";
import { updateSettings, useSettings, type Settings } from "@/lib/settings";
import { useBackButton } from "@/lib/back";
import { useReadingTime } from "@/lib/readingTime";
import { useVolumeKeys } from "@/lib/volume";
import { removeLater, useHidden } from "@/lib/undo";
import { SwapIcon, useNarrow } from "./motion";
import { NextVolume } from "./NextVolume";
import { PdfPage } from "./PdfPage";
import { PdfPanel } from "./PdfPanel";
import { IconButton } from "./ui";

const MAX_ZOOM = 5;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Reads anything made of pages: comics, whose pages are pictures, and PDFs, whose pages are drawn here */
export function ComicReader({
    book,
    start,
    onClose,
    next,
    onNext,
}: {
    book: Book;
    start: unknown | null;
    onClose: () => void;
    /** The volume after this one, when there is one */
    next?: Book;
    onNext?: () => void;
}) {
    const settings = useSettings();
    const isPdf = book.kind === "pdf";
    // PDFs and comics are read differently, so each keeps its own view
    const view = isPdf ? settings.pdf : settings.comic;
    const setView = (patch: Partial<Settings["comic"]>) => updateSettings(isPdf ? { pdf: patch } : { comic: patch });
    const fit = view.fit;
    const mode = view.mode;
    const narrow = useNarrow();
    const initial = (start ?? book.position) as Partial<ComicPosition> | null;

    const [pages, setPages] = useState<string[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [page, setPage] = useState(Math.max(0, initial?.page ?? 0));
    const [rtl, setRtl] = useState(book.rtl);
    const [zoom, setZoom] = useState(1);
    const [chrome, setChrome] = useState(true);
    const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
    const [box, setBox] = useState({ w: 0, h: 0 });
    const [broken, setBroken] = useState<Set<number>>(new Set());
    /** width / height of each page once it has loaded, so the strip keeps its length steady */
    const [ratios, setRatios] = useState<Record<number, number>>({});
    const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
    /** A PDF's first page shape, which the others usually share */
    const [shape, setShape] = useState(2 / 3);
    const [outline, setOutline] = useState<OutlineItem[]>([]);
    const [marks, setMarks] = useState<Bookmark[]>([]);
    const hidden = useHidden();
    const [panel, setPanel] = useState(false);
    const [marked, setMarked] = useState(false);
    /** Turned past the last page of a book that has a volume after it */
    const [ended, setEnded] = useState(false);
    const endedRef = useRef(ended);
    endedRef.current = ended;
    const nextRef = useRef(next);
    nextRef.current = next;

    const scroller = useRef<HTMLDivElement>(null);
    const saveTimer = useRef<number | undefined>(undefined);
    const dirty = useRef(false);
    const latest = useRef({ page, total: 0 });
    latest.current = { page, total: pages?.length ?? 0 };
    const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
    const touch = useRef<{ x: number; y: number; pinch: number | null; zoom: number } | null>(null);
    const slots = useRef<(HTMLDivElement | null)[]>([]);
    const raf = useRef(0);
    const scrolledTo = useRef(false);

    useEffect(() => {
        let dead = false;
        let task: PDFDocumentLoadingTask | null = null;
        const show = (list: string[]) => {
            setPages(list);
            setPage((p) => clamp(p, 0, Math.max(0, list.length - 1)));
        };
        const open = async () => {
            if (!isPdf) {
                const list = await api.comicPages(book.id);
                if (!dead) show(list);
                return;
            }
            task = await openPdf(book.id);
            if (dead) return void task.destroy();
            const pdf = await task.promise;
            const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
            if (dead) return;
            setShape(first.width / first.height);
            setDoc(pdf);
            show(Array.from({ length: pdf.numPages }, (_, i) => String(i)));
            const contents = await readOutline(pdf);
            if (!dead) setOutline(contents);
            // A PDF that was added without a cover gets one now
            if (!book.cover) preparePdf(book.id, false).catch(() => {});
        };
        open().catch((e) => !dead && setError(isPdf ? pdfError(e) : errorMessage(e)));
        if (isPdf) {
            api.library()
                .then((l) => !dead && setMarks(l.bookmarks.filter((m) => m.bookId === book.id)))
                .catch(() => {});
        }
        return () => {
            dead = true;
            task?.destroy();
        };
    }, [book.id, book.cover, isPdf]);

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

    // In the strip, zooming keeps what is in the middle of the screen where it is
    const zoomed = useRef(zoom);
    useLayoutEffect(() => {
        const el = scroller.current;
        const by = zoom / zoomed.current;
        zoomed.current = zoom;
        if (!el || mode !== "scroll" || by === 1) return;
        el.scrollTop = (el.scrollTop + el.clientHeight / 2) * by - el.clientHeight / 2;
        el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * by - el.clientWidth / 2;
    }, [zoom, mode]);

    // ---- the page on screen --------------------------------------------------------
    useEffect(() => {
        if (mode === "scroll") return;
        setZoom(1);
        // A PDF keeps its canvas, with the old page on it until the new one is drawn
        if (!isPdf) setNatural(null);
        setBroken(new Set());
        scroller.current?.scrollTo(0, 0);
    }, [page, mode, isPdf]);

    useReadingTime();
    const strip = mode === "scroll";
    const cols = mode === "spread" && box.w > box.h * 1.05 ? 2 : 1;

    // Fetch the next pages ahead of time so turning is instant
    useEffect(() => {
        if (!pages || strip || isPdf) return;
        [cols, cols + 1, cols + 2, -1, -2].forEach((d) => {
            const name = pages[page + d];
            if (name) new Image().src = bookUrl(book.id, name);
        });
    }, [page, pages, book.id, cols, strip, isPdf]);

    useEffect(() => {
        const el = scroller.current;
        if (!el) return;
        const observer = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
        observer.observe(el);
        setBox({ w: el.clientWidth, h: el.clientHeight });
        return () => observer.disconnect();
    }, [pages]);

    const total = pages?.length ?? 0;
    const last = Math.max(0, total - 1);

    /** The page a pair starts on: the cover stands alone, then (1, 2), (3, 4) and so on */
    const pairStart = useCallback((p: number) => (cols === 2 && p > 0 ? (p % 2 === 0 ? p - 1 : p) : p), [cols]);
    useEffect(() => setPage((p) => pairStart(p)), [pairStart]);

    const scrollToPage = useCallback((i: number) => {
        const slot = slots.current[clamp(i, 0, Math.max(0, latest.current.total - 1))];
        slot?.scrollIntoView({ block: "start" });
    }, []);

    /** Moves one page (or one pair) forward or back */
    const go = useCallback(
        (dir: 1 | -1) => {
            const max = Math.max(0, latest.current.total - 1);
            // From the end page, back is the last page again and forward goes nowhere
            if (endedRef.current) {
                if (dir < 0) setEnded(false);
                return;
            }
            // In the strip the end card follows the last page, so scrolling on reaches it
            if (!strip && dir > 0 && nextRef.current && max > 0 && latest.current.page >= (cols === 2 ? pairStart(max) : max)) {
                setEnded(true);
                return;
            }
            if (strip) {
                const el = scroller.current;
                if (el) el.scrollBy({ top: dir * el.clientHeight * 0.85, behavior: "smooth" });
                return;
            }
            setPage((p) => {
                if (cols === 2) return dir > 0 ? (p === 0 ? Math.min(1, max) : Math.min(p + 2, pairStart(max))) : p <= 1 ? 0 : p - 2;
                return clamp(p + dir, 0, max);
            });
        },
        [cols, pairStart, strip],
    );
    /** Moves toward the screen's right or left edge, whichever way the comic reads */
    const goVisual = useCallback((dir: 1 | -1) => go(rtl && !strip ? (-dir as 1 | -1) : dir), [go, rtl, strip]);

    /** The slider and the Home and End keys: jump to a page */
    const jump = useCallback(
        (i: number) => {
            setEnded(false);
            if (strip) {
                setPage(i);
                scrollToPage(i);
            } else setPage(pairStart(i));
        },
        [strip, scrollToPage, pairStart],
    );

    // Phones: the volume buttons turn pages (up goes back, down goes forward)
    useVolumeKeys((d) => go(d === "up" ? -1 : 1));

    // In the strip, the page you are on is whichever one is at the top of the screen
    const onStripScroll = () => {
        if (!strip || raf.current) return;
        raf.current = requestAnimationFrame(() => {
            raf.current = 0;
            const el = scroller.current;
            if (!el) return;
            const line = el.getBoundingClientRect().top + el.clientHeight * 0.3;
            let current = 0;
            for (let i = 0; i < slots.current.length; i++) {
                const slot = slots.current[i];
                if (slot && slot.getBoundingClientRect().top <= line) current = i;
                else if (slot) break;
            }
            setPage(current);
        });
    };

    // Opening in the strip lands on the page you left
    useEffect(() => {
        if (!strip) {
            scrolledTo.current = false;
            return;
        }
        if (!pages || !box.w || scrolledTo.current) return;
        scrolledTo.current = true;
        requestAnimationFrame(() => scrollToPage(latest.current.page));
    }, [strip, pages, box.w, scrollToPage]);

    const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
    keyRef.current = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        switch (e.key) {
            case "ArrowRight":
                e.preventDefault();
                if (strip) go(1);
                else goVisual(1);
                break;
            case "ArrowLeft":
                e.preventDefault();
                if (strip) go(-1);
                else goVisual(-1);
                break;
            case "ArrowDown":
            case "ArrowUp":
                if (strip) {
                    e.preventDefault();
                    scroller.current?.scrollBy({ top: e.key === "ArrowDown" ? 90 : -90 });
                }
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
                jump(0);
                break;
            case "End":
                jump(last);
                break;
            case "+":
            case "=":
                setZoom((z) => clamp(z * 1.25, 1, MAX_ZOOM));
                break;
            case "-":
                setZoom((z) => clamp(z / 1.25, 1, MAX_ZOOM));
                break;
            case "Escape":
                if (panel) setPanel(false);
                else if (ended) setEnded(false);
                else close();
                break;
        }
    };
    useEffect(() => {
        const handler = (e: KeyboardEvent) => keyRef.current(e);
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, []);

    useBackButton(true, close);
    useBackButton(panel, () => setPanel(false));
    useBackButton(ended, () => setEnded(false));

    const startNext = async () => {
        window.clearTimeout(saveTimer.current);
        if (dirty.current) await save();
        onNext?.();
    };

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
        if (!t || t.pinch !== null || zoom > 1.05 || strip) return;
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

    const addMark = async () => {
        const at = outline.filter((item) => item.page <= page).pop();
        const label = `${at ? `${at.label} · ` : ""}Page ${page + 1}`;
        try {
            const m = await api.addBookmark(book.id, label, (page + 1) / Math.max(1, total), { page } satisfies ComicPosition);
            setMarks((x) => [...x, m]);
            setMarked(true);
            setTimeout(() => setMarked(false), 1800);
        } catch {
            // Nothing was saved, so the tick doesn't show
        }
    };
    const removeMark = (id: string) => removeLater(id, "Bookmark", () => api.removeBookmark(id));

    // ---- sizing the image -----------------------------------------------------------
    let width: number | undefined;
    if (natural && box.w) {
        const base = fit === "width" ? box.w : Math.min(box.w, (box.h * natural.w) / natural.h);
        width = base * zoom;
    }
    /** In a spread each page gets half the window (or the whole height, fitting the page) */
    const spreadStyle: React.CSSProperties =
        fit === "width" ? { width: `${(box.w / 2) * zoom}px`, height: "auto" } : { height: `${box.h * zoom}px`, width: "auto" };
    const shown = cols === 2 ? (page > 0 && page + 1 < total ? [page, page + 1] : [page]) : [page];
    const pageLabel = !strip && shown.length === 2 ? `${page + 1}–${page + 2}` : `${page + 1}`;
    const modeLabel = mode === "page" ? "One page at a time" : mode === "spread" ? "Two pages side by side" : "Vertical scroll";
    const nextMode = { page: "spread", spread: "scroll", scroll: "page" } as const;
    const markBroken = (i: number) => setBroken((b) => new Set(b).add(i));
    // A PDF page at full width on a big monitor would be enormous
    const stripWidth = isPdf ? Math.min(box.w, 900) : box.w;

    /** One page, however this kind of book draws it */
    const picture = (i: number, props: { key?: React.Key; className: string; style?: React.CSSProperties; onSize?: (w: number, h: number) => void }) => {
        const { key = i, onSize, ...look } = props;
        const label = `Page ${i + 1} of ${total}`;
        if (doc) return <PdfPage key={key} doc={doc} index={i} label={label} onSize={onSize} onError={() => markBroken(i)} {...look} />;
        return (
            <img
                key={key}
                src={bookUrl(book.id, pages![i])}
                alt={label}
                loading={strip ? "lazy" : undefined}
                draggable={false}
                onLoad={(e) => onSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
                onError={() => markBroken(i)}
                {...look}
            />
        );
    };

    const barClass = `absolute inset-x-0 z-10 flex items-center gap-1 bg-black/80 px-2 text-white transition-[opacity,translate] duration-300 ease-out-soft ${
        chrome ? "opacity-100" : "pointer-events-none opacity-0"
    }`;

    return (
        <div
            className="fixed inset-0 select-none overflow-hidden bg-[#0b0b0c] text-white"
            style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
        >
            {error ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
                    <p className="text-xl font-bold">This {isPdf ? "PDF" : "comic"} couldn't be opened</p>
                    <p className="max-w-sm text-[13px] text-white/60">{error}</p>
                    <button type="button" onClick={close} className="min-h-(--h-control) rounded-(--r-control) border border-white/30 px-4 text-[13px]">
                        Back to library
                    </button>
                </div>
            ) : (
                <>
                    <div
                        ref={scroller}
                        data-pages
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
                        onScroll={onStripScroll}
                        className={`scroll-on-dark flex size-full overflow-auto outline-none ${isPdf ? "scroll-pt-14" : ""}`}
                        style={{ touchAction: "pan-x pan-y", cursor: zoom > 1 ? "grab" : "default" }}
                    >
                        {pages && strip ? (
                            <div
                                className={`mx-auto flex h-max shrink-0 flex-col ${isPdf ? "gap-2 py-14" : ""}`}
                                style={{ width: box.w ? `${stripWidth * zoom}px` : "100%" }}
                            >
                                {pages.map((name, i) => (
                                    <div
                                        key={name}
                                        ref={(el) => {
                                            slots.current[i] = el;
                                        }}
                                        style={{ aspectRatio: String(ratios[i] ?? (isPdf ? shape : 2 / 3)) }}
                                        className="w-full"
                                    >
                                        {broken.has(i) ? (
                                            <p className="pt-8 text-center text-[13px] text-white/60">Page {i + 1} couldn't be loaded</p>
                                        ) : (
                                            picture(i, {
                                                className: "block w-full",
                                                onSize: (w, h) => {
                                                    if (w && h) setRatios((r) => (r[i] ? r : { ...r, [i]: w / h }));
                                                },
                                            })
                                        )}
                                    </div>
                                ))}
                                {next ? (
                                    // Its clicks are its own: they neither turn pages nor zoom
                                    <div
                                        className="dark flex justify-center px-5 py-16"
                                        onClick={(e) => e.stopPropagation()}
                                        onDoubleClick={(e) => e.stopPropagation()}
                                        onPointerDown={(e) => e.stopPropagation()}
                                    >
                                        <NextVolume book={book} next={next} onStart={startNext} onBack={() => scrollToPage(last)} onShelf={close} />
                                    </div>
                                ) : null}
                            </div>
                        ) : pages && pages[page] ? (
                            cols === 2 ? (
                                <div
                                    className={`m-auto flex shrink-0 items-center ${rtl ? "flex-row-reverse" : ""}`}
                                    style={{ visibility: box.w ? "visible" : "hidden" }}
                                >
                                    {shown.map((i) =>
                                        broken.has(i) ? (
                                            <p key={i} className="px-8 text-[13px] text-white/60">
                                                Page {i + 1} couldn't be loaded
                                            </p>
                                        ) : (
                                            picture(i, { className: "block max-w-none shrink-0", style: spreadStyle })
                                        ),
                                    )}
                                </div>
                            ) : broken.has(page) ? (
                                <p className="m-auto text-[13px] text-white/60">This page couldn't be loaded</p>
                            ) : (
                                picture(page, {
                                    key: isPdf ? "page" : page,
                                    className: "m-auto block max-w-none shrink-0",
                                    style: { width: width ? `${width}px` : undefined, height: "auto", visibility: width ? "visible" : "hidden" },
                                    onSize: (w, h) => setNatural({ w, h }),
                                })
                            )
                        ) : (
                            <p role="status" className="m-auto font-mono text-xs uppercase tracking-widest text-white/60">
                                Opening…
                            </p>
                        )}
                    </div>

                    <div className={`${barClass} top-0 h-12 ${chrome ? "" : "-translate-y-full"}`} style={{ top: "env(safe-area-inset-top)" }}>
                        <IconButton neutral label="Back to library" onClick={close}>
                            <ArrowLeft size={18} />
                        </IconButton>
                        <div className="min-w-0 flex-1 truncate px-2 text-center text-[13px] text-white/80">{book.title}</div>
                        {isPdf ? (
                            <>
                                <IconButton neutral label="Contents and bookmarks" onClick={() => setPanel(true)}>
                                    <List size={17} />
                                </IconButton>
                                <IconButton neutral label="Add bookmark" onClick={addMark}>
                                    <SwapIcon showSecond={marked} first={<BookmarkIcon size={17} />} second={<Check size={17} className="text-primary" />} />
                                </IconButton>
                            </>
                        ) : null}
                        <IconButton
                            neutral
                            label={`${modeLabel}. Change view`}
                            onClick={() => setView({ mode: nextMode[mode] })}
                        >
                            {mode === "page" ? <RectangleVertical size={17} /> : mode === "spread" ? <BookOpen size={17} /> : <GalleryVertical size={17} />}
                        </IconButton>
                        {strip ? null : (
                            <IconButton
                                neutral
                                label={fit === "width" ? "Fit whole page" : "Fit width"}
                                onClick={() => setView({ fit: fit === "width" ? "page" : "width" })}
                            >
                                {fit === "width" ? <Maximize2 size={17} /> : <MoveHorizontal size={17} />}
                            </IconButton>
                        )}
                        {strip || isPdf ? null : (
                            <IconButton neutral label={rtl ? "Reading right to left" : "Reading left to right"} active={rtl} onClick={toggleRtl}>
                                <ArrowLeftRight size={17} />
                            </IconButton>
                        )}
                        {/* A phone has no room for these, and pinching does the same */}
                        {isPdf && narrow ? null : (
                            <>
                                <IconButton neutral label="Zoom out" onClick={() => setZoom((z) => clamp(z / 1.25, 1, MAX_ZOOM))}>
                                    <ZoomOut size={17} />
                                </IconButton>
                                <IconButton neutral label="Zoom in" onClick={() => setZoom((z) => clamp(z * 1.25, 1, MAX_ZOOM))}>
                                    <ZoomIn size={17} />
                                </IconButton>
                            </>
                        )}
                    </div>

                    <div className={`${barClass} bottom-0 h-11 gap-3 px-4 ${chrome ? "" : "translate-y-full"}`} style={{ bottom: "env(safe-area-inset-bottom)" }}>
                        <input
                            type="range"
                            min={1}
                            max={Math.max(1, total)}
                            value={page + 1}
                            onChange={(e) => jump(Number(e.target.value) - 1)}
                            aria-label="Page"
                            className="h-1 flex-1 cursor-pointer"
                            style={{ direction: rtl && !strip ? "rtl" : "ltr", accentColor: "var(--primary)" }}
                        />
                        <span className="min-w-16 whitespace-nowrap text-right font-mono text-xs text-white/70">
                            {pageLabel} / {total}
                        </span>
                    </div>

                    <AnimatePresence>
                        {ended && next && !strip ? (
                            <motion.div
                                key="end"
                                className="dark absolute inset-0 z-20 flex select-text items-center justify-center overflow-y-auto bg-[#0b0b0c] p-5 text-foreground"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1, transition: fade.in }}
                                exit={{ opacity: 0, transition: fade.out }}
                            >
                                <NextVolume book={book} next={next} onStart={startNext} onBack={() => setEnded(false)} onShelf={close} />
                            </motion.div>
                        ) : null}
                    </AnimatePresence>

                    {!chrome && total > 0 ? (
                        <div className="pointer-events-none absolute bottom-2 right-3 font-mono text-xs text-white/45">
                            {pageLabel} / {total}
                        </div>
                    ) : null}
                    <AnimatePresence>
                        {panel ? (
                            <PdfPanel
                                key="panel"
                                outline={outline}
                                marks={marks.filter((m) => !hidden.has(m.id))}
                                onAdd={addMark}
                                page={page}
                                onJump={(p) => {
                                    setPanel(false);
                                    jump(p);
                                }}
                                onRemove={removeMark}
                                onClose={() => setPanel(false)}
                            />
                        ) : null}
                    </AnimatePresence>
                </>
            )}
        </div>
    );
}
