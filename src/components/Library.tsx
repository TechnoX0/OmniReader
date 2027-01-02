import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { LayoutGrid, LibraryBig, List, Plus, Search } from "lucide-react";
import { STATUS_LABEL, type Book, type Status } from "@/lib/api";
import { useBackButton } from "@/lib/back";
import { plural } from "@/lib/format";
import { rowMotion } from "@/lib/motion";
import { seriesIn, shelve } from "@/lib/series";
import { updateSettings, useSettings } from "@/lib/settings";
import { comicFormats } from "@/lib/update";
import { STATUSES } from "./BookMenu";
import { BookCard, BookRow, SeriesCard, SeriesRow } from "./LibraryItems";
import { useCascade, useNarrow } from "./motion";
import type { Open } from "./Reading";
import { SeriesView } from "./SeriesView";
import { Shelf } from "./Shelf";
import { CARD, Chips, EmptyState, GhostButton, IconButton, PageTitle, PrimaryButton } from "./ui";

type TypeFilter = "all" | "epub" | "cbz";
type Sort = "recent" | "title" | "author" | "added";

const VIEWS = [
    { id: "grid", label: "Covers", icon: LayoutGrid },
    { id: "list", label: "List", icon: List },
    { id: "shelf", label: "Shelf", icon: LibraryBig },
] as const;

/** Past this many, items no longer glide to new places (measuring them all makes the page slow) */
const GLIDE_LIMIT = 60;

export function Library({
    books,
    loaded,
    busy,
    focusSearch,
    home,
    onAdd,
    onOpen,
    onChanged,
    onPlace,
}: {
    books: Book[];
    loaded: boolean;
    busy: boolean;
    /** Put the cursor in the search box on arrival */
    focusSearch: boolean;
    /** Changes when the Library tab is pressed again */
    home: number;
    onAdd: () => void;
    onOpen: Open;
    onChanged: () => void;
    /** Names the series being looked inside, or null for the whole library */
    onPlace: (series: string | null) => void;
}) {
    const narrow = useNarrow();
    const [query, setQuery] = useState("");
    const [type, setType] = useState<TypeFilter>("all");
    const [status, setStatus] = useState<Status | "all">("all");
    const [sort, setSort] = useState<Sort>("recent");
    const { libraryView: view } = useSettings();
    const cascade = useCascade();
    const search = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (focusSearch) search.current?.focus({ preventScroll: true });
    }, [focusSearch]);

    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = books.filter(
            (b) =>
                (type === "all" || (type === "cbz") === (b.kind === "cbz")) &&
                (status === "all" || b.status === status) &&
                (!q || [b.title, b.author, b.series ?? ""].some((text) => text.toLowerCase().includes(q))),
        );
        const by: Record<Sort, (a: Book, b: Book) => number> = {
            recent: (a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0) || b.added - a.added,
            title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }),
            author: (a, b) => a.author.localeCompare(b.author, undefined, { sensitivity: "base" }),
            added: (a, b) => b.added - a.added,
        };
        return list.sort(by[sort]);
    }, [books, query, type, status, sort]);

    const series = useMemo(() => seriesIn(books), [books]);
    const seriesNames = useMemo(() => [...new Set(books.map((b) => b.series).filter((n): n is string => !!n))].sort(), [books]);
    const entries = useMemo(() => {
        const list = shelve(shown, series);
        // By title, a series files under its own name rather than its first book's
        if (sort === "title") {
            const name = (e: (typeof list)[number]) => (e.type === "book" ? e.book.title : e.series.name);
            list.sort((a, b) => name(a).localeCompare(name(b), undefined, { numeric: true, sensitivity: "base" }));
        }
        return list;
    }, [shown, series, sort]);

    // On the shelf a series isn't folded away: its books stand together, in order
    const groups = useMemo(() => {
        const ids = new Set(shown.map((b) => b.id));
        return entries.map((e) => (e.type === "book" ? [e.book] : e.series.books.filter((b) => ids.has(b.id))));
    }, [entries, shown]);

    // ---- inside one series ---------------------------------------------------------
    const [openKey, setOpenKey] = useState<string | null>(null);
    const inside = openKey ? series.get(openKey) : undefined;
    const insideName = inside?.name ?? null;
    useEffect(() => {
        onPlace(insideName);
        return () => onPlace(null);
    }, [insideName, onPlace]);
    const page = useRef<HTMLDivElement | null>(null);
    /** Where the library was scrolled to before going into a series */
    const left = useRef(0);
    const scroller = () => page.current?.closest("[data-scroll]");
    const scrollTo = (top: number) => requestAnimationFrame(() => scroller()?.scrollTo({ top }));
    const enter = (key: string) => {
        left.current = scroller()?.scrollTop ?? 0;
        setOpenKey(key);
        scrollTo(0);
    };
    const leave = () => {
        setOpenKey(null);
        scrollTo(left.current);
    };
    useBackButton(!!inside, leave);
    // Pressing the tab again goes back out to the whole library
    const pressed = useRef(home);
    useEffect(() => {
        if (pressed.current === home) return;
        pressed.current = home;
        if (inside) leave();
    }, [home, inside]);
    const item = { onOpen, onChanged, seriesNames };

    const inProgress = books.filter((b) => b.status === "reading").length;
    const filtering = query || type !== "all" || status !== "all";
    const glide = entries.length <= GLIDE_LIMIT;
    const select = "h-(--h-control) rounded-(--r-control) border border-hairline bg-card px-2.5 text-[13px]";
    const clear = () => {
        setQuery("");
        setType("all");
        setStatus("all");
    };

    if (inside) {
        return (
            <div ref={page} key="series" className="mx-auto max-w-[1180px] px-4 py-4 md:px-9 md:py-7">
                <SeriesView
                    series={inside}
                    seriesNames={seriesNames}
                    onBack={leave}
                    onRenamed={async (key) => {
                        onChanged();
                        // Stays inside under the new name; ungrouping goes back to the library
                        setOpenKey(key);
                    }}
                    onOpen={onOpen}
                    onChanged={onChanged}
                />
            </div>
        );
    }

    return (
        <div
            ref={(el) => {
                page.current = el;
                cascade.current = el;
            }}
            className="mx-auto max-w-[1180px] px-4 py-4 md:px-9 md:py-7"
        >
            <div className="mb-5 flex items-start justify-between gap-4">
                <PageTitle title="Library" sub={books.length ? `${plural(books.length, "title")} · ${inProgress} in progress` : null} />
                {/* Wider windows have "Add books" across the top */}
                {narrow && books.length ? (
                    <PrimaryButton onClick={onAdd} disabled={busy}>
                        <Plus size={15} />
                        {busy ? "Adding…" : "Add"}
                    </PrimaryButton>
                ) : null}
            </div>

            <div className={`mb-4 flex flex-wrap items-center gap-2 ${books.length ? "" : "hidden"}`}>
                <label className="flex h-(--h-control) min-w-[180px] flex-1 items-center gap-2 rounded-(--r-control) border border-hairline bg-card px-3 text-[13px] focus-within:border-edge">
                    <Search size={14} className="text-faint" />
                    <input
                        ref={search}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search title or author"
                        aria-label="Search your library"
                        className="w-full bg-transparent outline-none placeholder:text-faint"
                    />
                </label>
                <div role="group" aria-label="View" className="flex rounded-(--r-control) border border-hairline bg-card">
                    {VIEWS.map(({ id, label, icon: Icon }) => (
                        <IconButton key={id} label={label} active={view === id} onClick={() => updateSettings({ libraryView: id })} className="size-[calc(var(--h-control)-2px)]">
                            <Icon size={16} />
                        </IconButton>
                    ))}
                </div>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by" className={select}>
                    <option value="recent">Recently read</option>
                    <option value="added">Recently added</option>
                    <option value="title">Title</option>
                    <option value="author">Author</option>
                </select>
                <Chips
                    label="Kind"
                    value={type}
                    onChange={setType}
                    options={[
                        { id: "all", label: "All" },
                        { id: "epub", label: "Books" },
                        { id: "cbz", label: "Comics" },
                    ]}
                />
                <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as Status | "all")}
                    aria-label="Filter by status"
                    className={select}
                >
                    <option value="all">Any status</option>
                    {STATUSES.map((s) => (
                        <option key={s} value={s}>
                            {STATUS_LABEL[s]}
                        </option>
                    ))}
                </select>
            </div>

            <div>
                {!loaded || shown.length ? null : filtering ? (
                    <EmptyState title="Nothing matches that" action={<GhostButton onClick={clear}>Clear search and filters</GhostButton>}>
                        Try part of a title, author or series.
                    </EmptyState>
                ) : (
                    <EmptyState
                        title="No books yet"
                        action={
                            <PrimaryButton onClick={onAdd} disabled={busy}>
                                <Plus size={15} />
                                {busy ? "Adding…" : "Add books"}
                            </PrimaryButton>
                        }
                    >
                        Add EPUB or PDF books and {comicFormats()} comics to start your library.
                    </EmptyState>
                )}
                {view === "grid" ? (
                    <ul key="grid" className="grid grid-cols-3 gap-x-3.5 gap-y-5 md:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] md:gap-5">
                        <AnimatePresence mode="popLayout">
                            {entries.map((entry, i) => (
                                <motion.li key={entry.type === "book" ? entry.book.id : entry.series.key} {...rowMotion(i, glide)} className="min-w-0">
                                    {entry.type === "book" ? (
                                        <BookCard book={entry.book} {...item} />
                                    ) : (
                                        <SeriesCard series={entry.series} onOpen={() => enter(entry.series.key)} />
                                    )}
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                ) : view === "shelf" ? (
                    shown.length ? <Shelf key="shelf" groups={groups} seriesKeys={series} onSeries={enter} {...item} /> : null
                ) : (
                    <ul key="list" className={`relative ${entries.length ? CARD : ""}`}>
                        <AnimatePresence mode="popLayout">
                            {entries.map((entry, i) => (
                                <motion.li
                                    key={entry.type === "book" ? entry.book.id : entry.series.key}
                                    {...rowMotion(i, glide)}
                                    className="w-full border-b border-hairline last:border-b-0"
                                >
                                    {entry.type === "book" ? (
                                        <BookRow book={entry.book} {...item} />
                                    ) : (
                                        <SeriesRow series={entry.series} onOpen={() => enter(entry.series.key)} />
                                    )}
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                )}
            </div>
        </div>
    );
}
