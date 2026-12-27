import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion, type Variants } from "motion/react";
import { BarChart3, BookOpen, FileUp, Highlighter, Library as LibraryIcon, MoreHorizontal, Plus, Search, Settings as SettingsIcon } from "lucide-react";
import { api, type Book, type Library as LibraryData } from "@/lib/api";
import { useBackButton } from "@/lib/back";
import { easeExit, easeMove, fade, springs } from "@/lib/motion";
import { volumeAfter } from "@/lib/series";
import { currentVersion } from "@/lib/update";
import { useHidden } from "@/lib/undo";
import { useImport } from "@/lib/useImport";
import { Bookmarks } from "./components/Bookmarks";
import { ComicReader } from "./components/ComicReader";
import { EpubReader } from "./components/EpubReader";
import { Library } from "./components/Library";
import { More } from "./components/More";
import { SlideIndicator, useNarrow, useSlideIndicator } from "./components/motion";
import { Reading } from "./components/Reading";
import { Settings } from "./components/Settings";
import { Stats } from "./components/Stats";
import { GhostButton, Ground, IconButton } from "./components/ui";
import { UndoToast } from "./components/UndoToast";
import { UpdateRunner } from "./components/UpdateRunner";

type Tab = "reading" | "library" | "notes" | "stats" | "settings" | "more";

const TABS: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: "reading", label: "Reading", icon: BookOpen },
    { id: "library", label: "Library", icon: LibraryIcon },
    { id: "notes", label: "Notes", icon: Highlighter },
    { id: "stats", label: "Stats", icon: BarChart3 },
    { id: "settings", label: "Settings", icon: SettingsIcon },
];
/** A phone's bar has room for four: Stats and Settings are under More */
const PHONE_TABS = [...TABS.slice(0, 3), { id: "more" as const, label: "More", icon: MoreHorizontal }];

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
    `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 5px)`;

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
    /** Counts presses of the tab you're already on, which take that page back to its start */
    const [again, setAgain] = useState(0);
    const [reader, setReader] = useState<Open | null>(null);
    const [closeTo, setCloseTo] = useState<DOMRect | null>(null);
    const narrow = useNarrow();
    /** The series open inside the Library, for the path across the top */
    const [place, setPlace] = useState<string | null>(null);
    const [version, setVersion] = useState("");
    useEffect(() => {
        currentVersion()
            .then(setVersion)
            .catch(() => {});
    }, []);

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
    const hidden = useHidden();
    // More is a phone's page; a wider window shows where it mostly leads
    const page: Tab = tab === "more" && !narrow ? "settings" : tab;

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

    /** From the end of one volume straight into the next */
    const openNext = async (book: Book) => {
        await refresh().catch(() => {});
        setCloseTo(null);
        setReader({ book, start: null, from: null });
    };

    const go = (next: Tab, search = false) => {
        setSearchAsked(search);
        if (next === tab) return setAgain((n) => n + 1);
        const from = TABS.findIndex((t) => t.id === tab);
        const to = TABS.findIndex((t) => t.id === next);
        setMove(narrow ? "swap" : to > from ? "push" : "push-back");
        setTab(next);
    };

    // Android: Back returns to the home screen (from a page under More, to More first)
    const underMore = narrow && (page === "stats" || page === "settings");
    useBackButton(page !== "reading", () => go(underMore ? "more" : "reading"));

    const rail = useSlideIndicator<HTMLElement>(page);
    const bar = useSlideIndicator<HTMLElement>(page);

    const counts: Partial<Record<Tab, number>> = {
        reading: data.books.filter((b) => b.lastRead && b.status === "reading").length,
        library: data.books.length,
        notes: [...data.bookmarks, ...data.highlights].filter((n) => !hidden.has(n.id)).length,
    };
    // An empty library is started from the page itself, so the header doesn't offer it too
    const empty = loaded && data.books.length === 0 && (page === "reading" || page === "library");

    // A narrower window keeps the icons and drops the words
    const sideItem = ({ id, label, icon: Icon }: (typeof TABS)[number]) => (
        <button
            key={id}
            type="button"
            aria-label={label}
            title={label}
            onClick={() => go(id)}
            aria-current={page === id ? "page" : undefined}
            data-active={page === id}
            className={`press relative flex min-h-(--h-control) w-full items-center justify-center gap-2.5 rounded-(--r-control) px-2.5 text-[13.5px] lg:justify-start ${
                page === id ? "font-semibold text-brand" : "text-muted-foreground hover:text-foreground"
            }`}
        >
            <Icon size={17} strokeWidth={1.6} className="shrink-0" />
            <span className="hidden lg:inline">{label}</span>
            {counts[id] ? <span className="ml-auto hidden font-mono text-xs font-medium text-faint lg:inline">{counts[id]}</span> : null}
        </button>
    );

    const next = reader ? volumeAfter(reader.book, data.books) : undefined;
    const onNext = next ? () => openNext(next) : undefined;

    const content =
        page === "reading" ? (
            <Reading
                books={data.books}
                loaded={loaded}
                onOpen={openBook}
                onAdd={imports.pick}
                onSearch={() => go("library", true)}
                onLibrary={() => go("library")}
            />
        ) : page === "library" ? (
            <Library
                books={data.books}
                loaded={loaded}
                home={again}
                busy={imports.busy}
                focusSearch={searchAsked}
                onAdd={imports.pick}
                onOpen={openBook}
                onChanged={refresh}
                onPlace={setPlace}
            />
        ) : page === "notes" ? (
            <Bookmarks
                books={data.books}
                bookmarks={data.bookmarks}
                highlights={data.highlights}
                loaded={loaded}
                onOpen={openBook}
                onChanged={refresh}
                onLibrary={() => go("library")}
            />
        ) : page === "stats" ? (
            <Stats data={data} onBack={narrow ? () => go("more") : undefined} onLibrary={() => go("library")} />
        ) : page === "settings" ? (
            <Settings onChanged={refresh} onBack={narrow ? () => go("more") : undefined} />
        ) : (
            <More onStats={() => go("stats")} onSettings={() => go("settings")} />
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
                    className="relative hidden w-[60px] shrink-0 flex-col gap-0.5 border-r border-hairline bg-panel px-2 py-2.5 md:flex lg:w-[204px]"
                >
                    <SlideIndicator box={rail.box} animate={rail.animate} className="rounded-(--r-control) border border-edge bg-tint" />
                    <div className="mb-2 hidden items-baseline justify-between border-b border-hairline px-2 pb-3 pt-1 lg:flex">
                        <span className="text-[15px] font-bold">OmniReader</span>
                        <span className="font-mono text-xs text-faint">{version}</span>
                    </div>
                    {TABS.slice(0, 4).map(sideItem)}
                    <div className="flex-1" />
                    {sideItem(TABS[4])}
                </nav>

                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <header className="hidden h-[48px] shrink-0 items-center gap-2 border-b border-hairline pl-4 pr-3 md:flex">
                        <div className="mr-auto min-w-0 truncate font-mono text-xs text-faint">
                            {page === "library" && place ? (
                                <>
                                    Library / <span className="text-foreground">{place}</span>
                                </>
                            ) : (
                                <span className="text-foreground">{TABS.find((t) => t.id === page)?.label}</span>
                            )}
                        </div>
                        {page === "library" || empty ? null : (
                            <IconButton label="Search your books" onClick={() => go("library", true)}>
                                <Search size={16} />
                            </IconButton>
                        )}
                        {empty ? null : (
                            <GhostButton onClick={imports.pick} disabled={imports.busy}>
                                <Plus size={15} />
                                {imports.busy ? "Adding…" : "Add books"}
                            </GhostButton>
                        )}
                    </header>

                <main className="relative min-h-0 flex-1 overflow-hidden">
                    <AnimatePresence custom={move} initial={false}>
                        <motion.div
                            key={page}
                            custom={move}
                            variants={pages}
                            initial="enter"
                            animate="center"
                            exit="exit"
                            data-scroll
                            className="absolute inset-0 overflow-y-auto bg-background"
                        >
                            {/* Notes and Settings rule their own blank space, beside their rail */}
                            {page === "notes" || page === "settings" ? (
                                content
                            ) : (
                                <div className="flex min-h-full flex-col">
                                    <div>{content}</div>
                                    <Ground />
                                </div>
                            )}
                        </motion.div>
                    </AnimatePresence>
                </main>
                </div>

                <nav
                    ref={bar.ref}
                    data-nav
                    aria-label="Main"
                    className="relative z-10 flex shrink-0 border-t border-hairline bg-panel md:hidden"
                    style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
                >
                    <SlideIndicator box={bar.box} animate={bar.animate} className="rounded-(--r-control) border border-edge bg-tint" />
                    {PHONE_TABS.map(({ id, label, icon: Icon }) => {
                        const on = page === id || (id === "more" && underMore);
                        return (
                            <button
                                key={id}
                                type="button"
                                onClick={() => go(id)}
                                aria-current={on ? "page" : undefined}
                                data-active={on}
                                className={`press relative m-1 flex min-h-[52px] flex-1 flex-col items-center justify-center gap-1 text-xs ${
                                    on ? "font-semibold text-brand" : "text-muted-foreground"
                                }`}
                            >
                                <Icon size={21} strokeWidth={1.6} />
                                {label}
                            </button>
                        );
                    })}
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
                            <EpubReader book={reader.book} start={reader.start} onClose={closeReader} next={next} onNext={onNext} />
                        ) : (
                            <ComicReader book={reader.book} start={reader.start} onClose={closeReader} next={next} onNext={onNext} />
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
                        <span className="rounded-(--r-control) bg-foreground px-4 py-2 font-mono text-xs text-background shadow-lg">{imports.notice}</span>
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
                            className="rounded-(--r-card) border border-dashed border-edge bg-card px-10 py-8 text-center"
                            initial={{ scale: 0.9 }}
                            animate={{ scale: 1, transition: springs.base }}
                        >
                            <FileUp size={28} className="mx-auto text-brand" />
                            <p className="mt-3 text-lg font-bold">Drop to add to your library</p>
                        </motion.div>
                    </motion.div>
                ) : null}
            </AnimatePresence>

            <UndoToast />
            <UpdateRunner />
        </MotionConfig>
    );
}
