import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { STATUS_LABEL, type Book, type ComicPosition, type Status } from "@/lib/api";
import { rowMotion } from "@/lib/motion";
import { updateSettings, useSettings } from "@/lib/settings";
import { BookMenu, STATUSES } from "./BookMenu";
import { Cover } from "./Cover";
import { Segmented, SwapIcon, useCascade } from "./motion";
import type { Open } from "./Reading";
import { IconButton, PageTitle, PrimaryButton, ProgressBar } from "./ui";

type TypeFilter = "all" | "epub" | "cbz";
type Sort = "recent" | "title" | "author" | "added";

/** Past this many, items no longer glide to new places (measuring them all makes the page slow) */
const GLIDE_LIMIT = 60;

function progressLabel(b: Book): string {
    if (b.status === "completed") return "done";
    if (!b.lastRead) return "new";
    if (b.kind !== "epub" && b.pages) {
        const pos = b.position as ComicPosition | null;
        return `${(pos?.page ?? 0) + 1}/${b.pages}`;
    }
    return `${Math.round(b.progress * 100)}%`;
}

export function Library({
    books,
    busy,
    focusSearch,
    onAdd,
    onOpen,
    onChanged,
}: {
    books: Book[];
    busy: boolean;
    /** Put the cursor in the search box on arrival */
    focusSearch: boolean;
    onAdd: () => void;
    onOpen: Open;
    onChanged: () => void;
}) {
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
                (!q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)),
        );
        const by: Record<Sort, (a: Book, b: Book) => number> = {
            recent: (a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0) || b.added - a.added,
            title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }),
            author: (a, b) => a.author.localeCompare(b.author, undefined, { sensitivity: "base" }),
            added: (a, b) => b.added - a.added,
        };
        return list.sort(by[sort]);
    }, [books, query, type, status, sort]);

    const inProgress = books.filter((b) => b.status === "reading").length;
    const filtering = query || type !== "all" || status !== "all";
    const glide = shown.length <= GLIDE_LIMIT;
    const select = "h-10 rounded-[10px] border border-border bg-background px-2.5 text-[13px]";

    return (
        <div ref={cascade} className="mx-auto max-w-[1180px] px-5 py-4 md:px-10 md:py-7">
            <div className="mb-5 flex items-start justify-between gap-4">
                <PageTitle title="Library" sub={`${books.length} ${books.length === 1 ? "title" : "titles"} · ${inProgress} in progress`} />
                <PrimaryButton onClick={onAdd} disabled={busy}>
                    <Plus size={15} />
                    {busy ? "Adding…" : "Add"}
                </PrimaryButton>
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-2">
                <label className="flex h-10 min-w-[180px] flex-1 items-center gap-2 rounded-[10px] border border-border px-3 text-[13px] focus-within:border-foreground/40">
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
                <IconButton
                    label={view === "list" ? "Show covers" : "Show list"}
                    onClick={() => updateSettings({ libraryView: view === "list" ? "grid" : "list" })}
                >
                    <SwapIcon showSecond={view === "grid"} first={<LayoutGrid size={16} />} second={<List size={16} />} />
                </IconButton>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by" className={select}>
                    <option value="recent">Recently read</option>
                    <option value="added">Recently added</option>
                    <option value="title">Title</option>
                    <option value="author">Author</option>
                </select>
                <Segmented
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
                {shown.length === 0 ? (
                    <p className="border-t border-hairline py-10 text-center text-[13px] text-muted-foreground">
                        {filtering ? "Nothing matches that." : "Nothing here yet."}
                    </p>
                ) : null}
                {view === "grid" ? (
                    <ul key="grid" className="grid grid-cols-3 gap-x-3.5 gap-y-5 md:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] md:gap-5">
                        <AnimatePresence mode="popLayout">
                            {shown.map((b, i) => (
                                <motion.li key={b.id} {...rowMotion(i, glide)} className="min-w-0">
                                    <motion.button
                                        type="button"
                                        whileHover={{ y: -5 }}
                                        whileTap={{ scale: 0.96 }}
                                        onClick={(e) => onOpen(b, null, e.currentTarget.querySelector("[data-morph]"))}
                                        aria-label={`Open ${b.title}`}
                                        className="block w-full"
                                    >
                                        <Cover book={b} />
                                    </motion.button>
                                    {b.lastRead ? <ProgressBar value={b.progress} className="mt-2 h-[3px]" /> : null}
                                    <div className="mt-1.5 flex items-start gap-1">
                                        <div className="min-w-0 flex-1">
                                            <div className="line-clamp-2 text-[13px] leading-snug">{b.title}</div>
                                            <div className="mt-0.5 truncate text-xs text-faint">{b.author || "Unknown author"}</div>
                                            <div className="font-mono text-xs text-faint">{progressLabel(b)}</div>
                                        </div>
                                        <BookMenu book={b} onChanged={onChanged} className="-mr-2 -mt-1.5 shrink-0 text-faint hover:bg-accent hover:text-foreground" />
                                    </div>
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                ) : (
                    <ul key="list" className="relative border-t border-hairline">
                        <AnimatePresence mode="popLayout">
                            {shown.map((b, i) => (
                                <motion.li key={b.id} {...rowMotion(i, glide)} className="w-full border-b border-hairline">
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => onOpen(b)}
                                            className="flex min-w-0 flex-1 items-baseline gap-4 py-3 text-left"
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[15px]">{b.title}</span>
                                                <span className="block truncate text-xs text-faint">
                                                    {b.author || "Unknown author"}
                                                    <span className="sm:hidden"> · {b.kind === "cbz" ? "comic" : b.kind === "pdf" ? "PDF" : "book"}</span>
                                                </span>
                                            </span>
                                            <span className="hidden w-24 text-xs text-muted-foreground sm:block">{STATUS_LABEL[b.status]}</span>
                                            <span className="hidden w-10 font-mono text-xs text-faint sm:block">{b.kind}</span>
                                            <span className="w-14 text-right font-mono text-xs text-muted-foreground">{progressLabel(b)}</span>
                                        </button>
                                        <BookMenu book={b} onChanged={onChanged} className="text-faint hover:bg-accent hover:text-foreground" />
                                    </div>
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ul>
                )}
            </div>
        </div>
    );
}
