import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ask, open as openDialog } from "@tauri-apps/plugin-dialog";
import { BookOpen, FileUp, LayoutGrid, List, MoreHorizontal, Plus, Search } from "lucide-react";
import {
    api,
    coverUrl,
    errorMessage,
    STATUS_LABEL,
    type Book,
    type ComicPosition,
    type ImportResult,
    type Status,
} from "@/lib/api";
import { updateSettings, useSettings } from "@/lib/settings";
import { canSelfUpdate } from "@/lib/update";
import { Chip, GhostButton, IconButton, PageTitle, PrimaryButton, useDismiss } from "./ui";

type TypeFilter = "all" | "epub" | "cbz";
type Sort = "recent" | "title" | "author" | "added";

const STATUSES: Status[] = ["reading", "planned", "completed", "onHold", "dropped"];

function progressLabel(b: Book): string {
    if (b.status === "completed") return "done";
    if (!b.lastRead) return "new";
    if (b.kind === "cbz" && b.pages) {
        const pos = b.position as ComicPosition | null;
        return `${(pos?.page ?? 0) + 1}/${b.pages}`;
    }
    return `${Math.round(b.progress * 100)}%`;
}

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

function EditDialog({ book, onClose, onSaved }: { book: Book; onClose: () => void; onSaved: () => void }) {
    const [title, setTitle] = useState(book.title);
    const [author, setAuthor] = useState(book.author);
    const [error, setError] = useState<string | null>(null);

    const save = async () => {
        try {
            await api.updateBookInfo(book.id, title, author);
            onSaved();
            onClose();
        } catch (e) {
            setError(errorMessage(e));
        }
    };

    const field = "w-full rounded-lg border border-border bg-transparent px-3 py-2 text-[13px] outline-none focus:border-foreground/40";
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4" role="dialog" aria-label="Edit details">
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    save();
                }}
                className="w-full max-w-sm rounded-2xl border border-border bg-popover p-5 shadow-lg"
            >
                <h2 className="font-serif text-xl">Edit details</h2>
                <label className="mt-4 block text-xs text-faint">
                    Title
                    <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus className={`${field} mt-1`} />
                </label>
                <label className="mt-3 block text-xs text-faint">
                    Author
                    <input value={author} onChange={(e) => setAuthor(e.target.value)} className={`${field} mt-1`} />
                </label>
                {error ? <p className="mt-3 text-[13px] text-destructive">{error}</p> : null}
                <div className="mt-5 flex justify-end gap-2">
                    <GhostButton onClick={onClose}>Cancel</GhostButton>
                    <PrimaryButton onClick={save}>Save</PrimaryButton>
                </div>
            </form>
        </div>
    );
}

function RowMenu({ book, onChanged }: { book: Book; onChanged: () => void }) {
    const [open, setOpen] = useState(false);
    const [editing, setEditing] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useDismiss(ref, () => setOpen(false), open);

    const choose = async (status: Status) => {
        setOpen(false);
        await api.setStatus(book.id, status);
        onChanged();
    };
    const remove = async () => {
        setOpen(false);
        const yes = await ask(`Remove “${book.title}” from your library? Your reading progress for it will be lost.`, {
            title: "Remove book",
            kind: "warning",
            okLabel: "Remove",
            cancelLabel: "Cancel",
        });
        if (!yes) return;
        await api.removeBook(book.id);
        onChanged();
    };

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                aria-label={`Options for ${book.title}`}
                onClick={(e) => {
                    e.stopPropagation();
                    setOpen((o) => !o);
                }}
                className="flex size-8 items-center justify-center rounded-lg text-faint hover:bg-accent hover:text-foreground"
            >
                <MoreHorizontal size={16} />
            </button>
            {open ? (
                <div className="absolute right-0 top-9 z-20 w-44 rounded-xl border border-border bg-popover p-1 text-[13px] shadow-lg">
                    {STATUSES.map((s) => (
                        <button
                            key={s}
                            type="button"
                            onClick={() => choose(s)}
                            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-secondary ${
                                book.status === s ? "text-foreground" : "text-muted-foreground"
                            }`}
                        >
                            {STATUS_LABEL[s]}
                            {book.status === s ? <span className="size-1.5 rounded-full bg-primary" /> : null}
                        </button>
                    ))}
                    <div className="my-1 border-t border-hairline" />
                    <button
                        type="button"
                        onClick={() => {
                            setOpen(false);
                            setEditing(true);
                        }}
                        className="w-full rounded-lg px-3 py-2 text-left text-muted-foreground hover:bg-secondary"
                    >
                        Edit details
                    </button>
                    <button
                        type="button"
                        onClick={remove}
                        className="w-full rounded-lg px-3 py-2 text-left text-destructive hover:bg-secondary"
                    >
                        Remove from library
                    </button>
                </div>
            ) : null}
            {editing ? <EditDialog book={book} onClose={() => setEditing(false)} onSaved={onChanged} /> : null}
        </div>
    );
}

export function Library({
    books,
    loaded,
    onOpen,
    onChanged,
}: {
    books: Book[];
    loaded: boolean;
    onOpen: (book: Book) => void;
    onChanged: () => void;
}) {
    const [query, setQuery] = useState("");
    const [type, setType] = useState<TypeFilter>("all");
    const [status, setStatus] = useState<Status | "all">("all");
    const [sort, setSort] = useState<Sort>("recent");
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [dragging, setDragging] = useState(false);
    const { libraryView: view, watchFolder } = useSettings();

    const importPaths = useCallback(
        async (paths: string[]) => {
            if (!paths.length) return;
            setBusy(true);
            setNotice(null);
            try {
                const results = await api.importBooks(paths);
                setNotice(summarize(results));
                onChanged();
            } catch (e) {
                setNotice(errorMessage(e));
            } finally {
                setBusy(false);
            }
        },
        [onChanged],
    );

    const pick = async () => {
        const picked = await openDialog({
            multiple: true,
            filters: [{ name: "Books and comics", extensions: ["epub", "cbz", "cbr"] }],
        });
        if (picked) await importPaths(Array.isArray(picked) ? picked : [picked]);
    };

    // Dropping files onto the window adds them (desktop)
    const importRef = useRef(importPaths);
    importRef.current = importPaths;
    useEffect(() => {
        let cancelled = false;
        let unlisten: (() => void) | undefined;
        getCurrentWebview()
            .onDragDropEvent((event) => {
                const p = event.payload;
                if (p.type === "enter" || p.type === "over") setDragging(true);
                else if (p.type === "drop") {
                    setDragging(false);
                    importRef.current(p.paths);
                } else setDragging(false);
            })
            .then((fn) => (cancelled ? fn() : (unlisten = fn)))
            .catch(() => {});
        return () => {
            cancelled = true;
            unlisten?.();
        };
    }, []);

    // Desktop: look through the chosen folder for new books when the library opens and when you come back to it
    const lastScan = useRef(0);
    const changedRef = useRef(onChanged);
    changedRef.current = onChanged;
    useEffect(() => {
        if (!watchFolder || !canSelfUpdate()) return;
        let stopped = false;
        const scan = async () => {
            if (Date.now() - lastScan.current < 15_000) return;
            lastScan.current = Date.now();
            try {
                const results = await api.scanFolder(watchFolder);
                if (stopped || results.length === 0) return;
                setNotice(`From your folder: ${summarize(results)}`);
                changedRef.current();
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

    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = books.filter(
            (b) =>
                (type === "all" || b.kind === type) &&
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

    const resume = useMemo(
        () =>
            books
                .filter((b) => b.lastRead && b.status === "reading")
                .sort((a, b) => (b.lastRead ?? 0) - (a.lastRead ?? 0))[0],
        [books],
    );

    const inProgress = books.filter((b) => b.status === "reading").length;
    const filtering = query || type !== "all" || status !== "all";

    return (
        <div className="page-in relative mx-auto max-w-3xl px-5 py-6 md:px-8 md:py-8">
            <div className="mb-6 flex items-start justify-between gap-4">
                <PageTitle
                    title="Library"
                    sub={`${books.length} ${books.length === 1 ? "title" : "titles"} · ${inProgress} in progress`}
                />
                <PrimaryButton onClick={pick} disabled={busy}>
                    <Plus size={15} />
                    {busy ? "Adding…" : "Add"}
                </PrimaryButton>
            </div>

            {notice ? (
                <div role="status" className="mb-4 rounded-lg border border-border bg-secondary px-3 py-2 text-[13px]">
                    {notice}
                </div>
            ) : null}

            {resume ? (
                <button
                    type="button"
                    onClick={() => onOpen(resume)}
                    className="mb-6 flex w-full items-center gap-4 border-y border-hairline py-4 text-left"
                >
                    {resume.cover ? (
                        <img
                            src={coverUrl(resume.cover)}
                            alt=""
                            className="h-[84px] w-14 shrink-0 rounded-md bg-secondary object-cover"
                        />
                    ) : (
                        <div className="flex h-[84px] w-14 shrink-0 items-center justify-center rounded-md bg-secondary text-faint">
                            <BookOpen size={20} />
                        </div>
                    )}
                    <div className="min-w-0 flex-1">
                        <div className="text-xs text-faint">Continue reading</div>
                        <div className="truncate font-serif text-[22px] leading-tight">{resume.title}</div>
                        <div className="mt-0.5 truncate text-[13px] text-muted-foreground">{resume.author || "Unknown author"}</div>
                        <div className="mt-2 flex items-center gap-3">
                            <div className="h-1 flex-1 rounded-full bg-secondary">
                                <div
                                    className="h-1 rounded-full bg-foreground/70"
                                    style={{ width: `${Math.round(resume.progress * 100)}%` }}
                                />
                            </div>
                            <span className="font-mono text-xs text-muted-foreground">{progressLabel(resume)}</span>
                        </div>
                    </div>
                    <span className="hidden rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground sm:block">
                        Resume
                    </span>
                </button>
            ) : null}

            {books.length > 0 ? (
                <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-2">
                    <label className="flex min-w-[180px] flex-1 items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-[13px]">
                        <Search size={14} className="text-faint" />
                        <input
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
                        {view === "list" ? <LayoutGrid size={16} /> : <List size={16} />}
                    </IconButton>
                    <select
                        value={sort}
                        onChange={(e) => setSort(e.target.value as Sort)}
                        aria-label="Sort by"
                        className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-[13px]"
                    >
                        <option value="recent">Recently read</option>
                        <option value="added">Recently added</option>
                        <option value="title">Title</option>
                        <option value="author">Author</option>
                    </select>
                    <div className="flex w-full flex-wrap items-center gap-1">
                        <Chip active={type === "all"} onClick={() => setType("all")}>All</Chip>
                        <Chip active={type === "epub"} onClick={() => setType("epub")}>Books</Chip>
                        <Chip active={type === "cbz"} onClick={() => setType("cbz")}>Comics</Chip>
                        <span className="mx-1 h-4 w-px bg-hairline" />
                        <select
                            value={status}
                            onChange={(e) => setStatus(e.target.value as Status | "all")}
                            aria-label="Filter by status"
                            className="rounded-lg bg-transparent px-2 py-1.5 text-[13px] text-muted-foreground"
                        >
                            <option value="all">Any status</option>
                            {STATUSES.map((s) => (
                                <option key={s} value={s}>
                                    {STATUS_LABEL[s]}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            ) : null}

            {!loaded ? null : books.length === 0 ? (
                <div className="mt-10 border-t border-hairline pt-10 text-center">
                    <FileUp size={28} className="mx-auto text-faint" />
                    <h2 className="mt-4 font-serif text-2xl">Add your first book</h2>
                    <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                        Pick EPUB books and CBZ comics, or drop them onto this window. They're copied into the app, so
                        they keep working even if you move the originals.
                    </p>
                    <div className="mt-5 flex justify-center">
                        <PrimaryButton onClick={pick}>
                            <Plus size={15} />
                            Add books
                        </PrimaryButton>
                    </div>
                </div>
            ) : shown.length === 0 ? (
                <p className="border-t border-hairline py-10 text-center text-[13px] text-muted-foreground">
                    {filtering ? "Nothing matches that." : "Nothing here yet."}
                </p>
            ) : view === "grid" ? (
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-4 gap-y-6 border-t border-hairline pt-5">
                    {shown.map((b) => (
                        <li key={b.id} className="relative">
                            <button type="button" onClick={() => onOpen(b)} className="block w-full text-left">
                                {b.cover ? (
                                    <img
                                        src={coverUrl(b.cover)}
                                        alt=""
                                        loading="lazy"
                                        className="aspect-[2/3] w-full rounded-md bg-secondary object-cover"
                                    />
                                ) : (
                                    <div className="flex aspect-[2/3] w-full items-center justify-center rounded-md bg-secondary text-faint">
                                        <BookOpen size={22} />
                                    </div>
                                )}
                                <div className="mt-2 line-clamp-2 text-[13px] leading-snug">{b.title}</div>
                                <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-faint">
                                    <span className="truncate">{b.author || "Unknown author"}</span>
                                    <span className="shrink-0 font-mono">{progressLabel(b)}</span>
                                </div>
                            </button>
                            <div className="absolute right-1 top-1 rounded-lg bg-background/80 backdrop-blur-sm">
                                <RowMenu book={b} onChanged={onChanged} />
                            </div>
                        </li>
                    ))}
                </ul>
            ) : (
                <ul className="border-t border-hairline">
                    {shown.map((b) => (
                        <li key={b.id} className="border-b border-hairline">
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
                                            <span className="sm:hidden"> · {b.kind === "epub" ? "book" : "comic"}</span>
                                        </span>
                                    </span>
                                    <span className="hidden w-24 text-xs text-muted-foreground sm:block">
                                        {STATUS_LABEL[b.status]}
                                    </span>
                                    <span className="hidden w-10 font-mono text-xs text-faint sm:block">{b.kind}</span>
                                    <span className="w-14 text-right font-mono text-xs text-muted-foreground">
                                        {progressLabel(b)}
                                    </span>
                                </button>
                                <RowMenu book={b} onChanged={onChanged} />
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {dragging ? (
                <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85">
                    <div className="rounded-2xl border border-dashed border-foreground/40 px-10 py-8 text-center">
                        <FileUp size={28} className="mx-auto" />
                        <p className="mt-3 font-serif text-xl">Drop to add to your library</p>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
