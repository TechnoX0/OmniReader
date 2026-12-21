import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion, type Variants } from "motion/react";
import { BarChart3, BookOpen, FileUp, Highlighter, Library as LibraryIcon, Settings as SettingsIcon } from "lucide-react";
import { api, type Book, type Library as LibraryData } from "@/lib/api";
import { useBackButton } from "@/lib/back";
import { easeExit, easeMove, fade, springs } from "@/lib/motion";
import { useImport } from "@/lib/useImport";
import { Bookmarks } from "./components/Bookmarks";
import { ComicReader } from "./components/ComicReader";
import { EpubReader } from "./components/EpubReader";
import { Library } from "./components/Library";
import { SlideIndicator, useNarrow, useSlideIndicator } from "./components/motion";
import { Reading } from "./components/Reading";
import { Settings } from "./components/Settings";
import { Stats } from "./components/Stats";
import { UpdateRunner } from "./components/UpdateRunner";

type Tab = "reading" | "library" | "notes" | "stats" | "settings";

const TABS: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: "reading", label: "Reading", icon: BookOpen },
    { id: "library", label: "Library", icon: LibraryIcon },
    { id: "notes", label: "Notes", icon: Highlighter },
    { id: "stats", label: "Stats", icon: BarChart3 },
    { id: "settings", label: "Settings", icon: SettingsIcon },
];
/** On a phone, Stats lives in Settings and Settings behind the gear on the home screen */
const PHONE_TABS = TABS.slice(0, 3);

// ---- how one page gives way to another (OmniApp's page moves) ---------------------------------
/** push: down the side rail, the new page slides in over the old. push-back: the other way. swap: it rises. */
type Move = "push" | "push-back" | "swap";

const pages: Variants = {
    enter: (move: Move) =>
        move === "push"
            ? { x: "100%", opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }
            : move === "push-back"
              ? { x: "0%", opacity: 0, y: 0, scale: 0.96, filter: "blur(0px)" }
              : { x: "0%", opacity: 0, y: 18, scale: 0.985, filter: "blur(8px)" },
    center: {
        x: "0%",
        y: 0,
        opacity: 1,
        scale: 1,
        filter: "blur(0px)",
        zIndex: 0,
        transition: { default: springs.page, opacity: fade.in, filter: fade.in },
        // A filter or transform left in place would trap anything fixed inside the page
        transitionEnd: { filter: "none" },
    },
    exit: (move: Move) =>
        move === "push"
            ? { opacity: 0, scale: 0.96, x: "-4%", transition: { duration: 0.42, ease: easeMove } }
            : move === "push-back"
              ? { x: "100%", zIndex: 1, transition: { duration: 0.34, ease: easeMove } }
              : { opacity: 0, scale: 0.985, filter: "blur(5px)", transition: { duration: 0.12, ease: easeExit } },
};

// ---- the reader grows out of the cover that was pressed, and closes back into it ----------------
const NO_INSET = "inset(0px 0px 0px 0px round 0px)";
const insetOf = (r: DOMRect) =>
    `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 9px)`;

const stage: Variants = {
    enter: (from: DOMRect | null) => (from ? { clipPath: insetOf(from), opacity: 0 } : { opacity: 0, y: 18, scale: 0.985 }),
    open: (from: DOMRect | null) =>
        from
            ? {
                  clipPath: NO_INSET,
                  opacity: 1,
                  transition: { clipPath: { type: "spring", visualDuration: 0.5, bounce: 0 }, opacity: { ...fade.in, duration: 0.2 } },
                  transitionEnd: { clipPath: "none" },
              }
            : { opacity: 1, y: 0, scale: 1, transition: { default: springs.page, opacity: fade.in } },
    close: (to: DOMRect | null) =>
        to
            ? {
                  clipPath: [NO_INSET, insetOf(to)],
                  opacity: 0,
                  transition: {
                      clipPath: { type: "spring", visualDuration: 0.42, bounce: 0 },
                      opacity: { duration: 0.18, delay: 0.24, ease: easeExit },
                  },
              }
            : { opacity: 0, scale: 0.985, transition: { duration: 0.16, ease: easeExit } },
};

/** Where a book's cover is on screen right now, if it is */
function coverBox(el: Element | null | undefined): DOMRect | null {
    const box = el?.getBoundingClientRect();
    if (!box || box.width === 0 || box.bottom < 0 || box.top > innerHeight) return null;
    return box;
}

const nextFrame = () =>
    new Promise<void>((done) => {
        requestAnimationFrame(() => done());
        // A hidden window draws no frames
        setTimeout(done, 80);
    });

interface Open {
    book: Book;
    start: unknown | null;
    from: DOMRect | null;
}

export default function App() {
    const [data, setData] = useState<LibraryData>({ books: [], bookmarks: [], highlights: [], readingDays: {} });
    const [loaded, setLoaded] = useState(false);
    const [tab, setTab] = useState<Tab>("reading");
    const [move, setMove] = useState<Move>("swap");
    const [searchAsked, setSearchAsked] = useState(false);
    const [reader, setReader] = useState<Open | null>(null);
    const [closeTo, setCloseTo] = useState<DOMRect | null>(null);
    const narrow = useNarrow();

    const refresh = useCallback(async () => {
        try {
            setData(await api.library());
        } finally {
            setLoaded(true);
        }
    }, []);

    useEffect(() => {
        refresh().catch(() => {});
    }, [refresh]);

    const imports = useImport(refresh);

    const openBook = (book: Book, start: unknown = null, from?: Element | null) => {
        setCloseTo(null);
        setReader({ book, start: start ?? null, from: coverBox(from) });
    };

    const closeReader = async () => {
        const id = reader?.book.id;
        await refresh().catch(() => {});
        await nextFrame();
        setCloseTo(id ? coverBox(document.querySelector(`[data-morph="${CSS.escape(id)}"]`)) : null);
        setReader(null);
    };

    const go = (next: Tab, search = false) => {
        setSearchAsked(search);
        if (next === tab) return;
        const from = TABS.findIndex((t) => t.id === tab);
        const to = TABS.findIndex((t) => t.id === next);
        setMove(narrow ? "swap" : to > from ? "push" : "push-back");
        setTab(next);
    };

    // Android: Back returns to the home screen (from Stats, which is inside Settings on a phone, to Settings first)
    useBackButton(tab !== "reading", () => go(tab === "stats" && narrow ? "settings" : "reading"));

    const rail = useSlideIndicator<HTMLElement>(tab);
    const bar = useSlideIndicator<HTMLElement>(tab);

    const railButton = ({ id, label, icon: Icon }: (typeof TABS)[number]) => (
        <button
            key={id}
            type="button"
            aria-label={label}
            title={label}
            onClick={() => go(id)}
            aria-current={tab === id ? "page" : undefined}
            data-active={tab === id}
            className={`press relative flex size-11 items-center justify-center rounded-xl ${
                tab === id ? "text-brand" : "text-muted-foreground hover:text-foreground"
            }`}
        >
            <Icon size={21} strokeWidth={1.6} />
        </button>
    );

    return (
        <MotionConfig reducedMotion="user">
            <div
                inert={reader !== null}
                className="flex h-full flex-col bg-background md:flex-row"
                style={{ paddingTop: "env(safe-area-inset-top)" }}
            >
                <nav
                    ref={rail.ref}
                    data-nav
                    aria-label="Main"
                    className="relative hidden w-[72px] shrink-0 flex-col items-center gap-2.5 border-r border-hairline py-5 md:flex"
                >
                    <SlideIndicator box={rail.box} animate={rail.animate} className="rounded-xl bg-card" />
                    {TABS.slice(0, 4).map(railButton)}
                    <div className="flex-1" />
                    {railButton(TABS[4])}
                </nav>

                <main className="relative min-h-0 flex-1 overflow-hidden">
                    <AnimatePresence custom={move} initial={false}>
                        <motion.div
                            key={tab}
                            custom={move}
                            variants={pages}
                            initial="enter"
                            animate="center"
                            exit="exit"
                            className="absolute inset-0 overflow-y-auto bg-background"
                        >
                            {tab === "reading" ? (
                                <Reading
                                    books={data.books}
                                    loaded={loaded}
                                    busy={imports.busy}
                                    onOpen={openBook}
                                    onAdd={imports.pick}
                                    onSearch={() => go("library", true)}
                                    onLibrary={() => go("library")}
                                    onSettings={() => go("settings")}
                                />
                            ) : tab === "library" ? (
                                <Library
                                    books={data.books}
                                    busy={imports.busy}
                                    focusSearch={searchAsked}
                                    onAdd={imports.pick}
                                    onOpen={openBook}
                                    onChanged={refresh}
                                />
                            ) : tab === "notes" ? (
                                <Bookmarks
                                    books={data.books}
                                    bookmarks={data.bookmarks}
                                    highlights={data.highlights}
                                    onOpen={openBook}
                                    onChanged={refresh}
                                />
                            ) : tab === "stats" ? (
                                <Stats data={data} onBack={narrow ? () => go("settings") : undefined} />
                            ) : (
                                <Settings onChanged={refresh} onStats={() => go("stats")} />
                            )}
                        </motion.div>
                    </AnimatePresence>
                </main>

                <nav
                    ref={bar.ref}
                    data-nav
                    aria-label="Main"
                    className="relative z-10 flex shrink-0 border-t border-hairline bg-background md:hidden"
                    style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
                >
                    <SlideIndicator box={bar.box} animate={bar.animate} className="rounded-2xl bg-card" />
                    {PHONE_TABS.map(({ id, label, icon: Icon }) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => go(id)}
                            aria-current={tab === id ? "page" : undefined}
                            data-active={tab === id}
                            className={`press relative m-1 flex min-h-[54px] flex-1 flex-col items-center justify-center gap-1 text-xs ${
                                tab === id ? "text-brand" : "text-muted-foreground"
                            }`}
                        >
                            <Icon size={21} strokeWidth={1.6} />
                            {label}
                        </button>
                    ))}
                </nav>
            </div>

            <AnimatePresence custom={closeTo}>
                {reader ? (
                    <motion.div
                        key={reader.book.id}
                        custom={reader.from}
                        variants={stage}
                        initial="enter"
                        animate="open"
                        exit="close"
                        className="fixed inset-0 z-30"
                    >
                        {reader.book.kind === "epub" ? (
                            <EpubReader book={reader.book} start={reader.start} onClose={closeReader} />
                        ) : (
                            <ComicReader book={reader.book} start={reader.start} onClose={closeReader} />
                        )}
                    </motion.div>
                ) : null}
            </AnimatePresence>

            <AnimatePresence>
                {imports.notice && !reader ? (
                    <motion.div
                        role="status"
                        className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 md:bottom-6"
                        initial={{ opacity: 0, y: 24, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1, transition: { default: springs.base, opacity: fade.in } }}
                        exit={{ opacity: 0, y: 12, transition: fade.out }}
                    >
                        <span className="rounded-full bg-foreground px-4 py-2 text-[13px] text-background shadow-lg">{imports.notice}</span>
                    </motion.div>
                ) : null}
                {imports.dragging ? (
                    <motion.div
                        className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: fade.in }}
                        exit={{ opacity: 0, transition: fade.out }}
                    >
                        <motion.div
                            className="rounded-2xl border border-dashed border-foreground/40 px-10 py-8 text-center"
                            initial={{ scale: 0.9 }}
                            animate={{ scale: 1, transition: springs.base }}
                        >
                            <FileUp size={28} className="mx-auto" />
                            <p className="mt-3 font-serif text-xl">Drop to add to your library</p>
                        </motion.div>
                    </motion.div>
                ) : null}
            </AnimatePresence>

            <UpdateRunner />
        </MotionConfig>
    );
}
