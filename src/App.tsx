import { useCallback, useEffect, useState } from "react";
import { BarChart3, Bookmark, BookOpen, Settings as SettingsIcon } from "lucide-react";
import { api, type Book, type Library as LibraryData } from "@/lib/api";
import { Bookmarks } from "./components/Bookmarks";
import { ComicReader } from "./components/ComicReader";
import { EpubReader } from "./components/EpubReader";
import { Library } from "./components/Library";
import { Settings } from "./components/Settings";
import { Stats } from "./components/Stats";
import { UpdateRunner } from "./components/UpdateRunner";

type Tab = "library" | "bookmarks" | "stats" | "settings";
type Screen = { name: Tab } | { name: "reader"; book: Book; start: unknown | null };

const TABS: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: "library", label: "Library", icon: BookOpen },
    { id: "bookmarks", label: "Saved", icon: Bookmark },
    { id: "stats", label: "Stats", icon: BarChart3 },
    { id: "settings", label: "Settings", icon: SettingsIcon },
];

export default function App() {
    const [data, setData] = useState<LibraryData>({ books: [], bookmarks: [], highlights: [], readingDays: {} });
    const [loaded, setLoaded] = useState(false);
    const [screen, setScreen] = useState<Screen>({ name: "library" });
    const [tab, setTab] = useState<Tab>("library");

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

    const openBook = (book: Book, start: unknown | null = null) => setScreen({ name: "reader", book, start });

    const closeReader = async () => {
        await refresh().catch(() => {});
        setScreen({ name: tab });
    };

    const go = (next: Tab) => {
        setTab(next);
        setScreen({ name: next });
    };

    if (screen.name === "reader") {
        const { book, start } = screen;
        return book.kind === "epub" ? (
            <EpubReader key={book.id} book={book} start={start} onClose={closeReader} />
        ) : (
            <ComicReader key={book.id} book={book} start={start} onClose={closeReader} />
        );
    }

    return (
        <div className="flex h-full flex-col bg-background md:flex-row" style={{ paddingTop: "env(safe-area-inset-top)" }}>
            <nav className="hidden w-[176px] shrink-0 flex-col gap-0.5 border-r border-hairline px-3 py-6 md:flex">
                <div className="px-3 pb-6 font-serif text-xl">OmniReader</div>
                {TABS.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => go(id)}
                        aria-current={screen.name === id ? "page" : undefined}
                        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors ${
                            screen.name === id
                                ? "bg-secondary text-foreground"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        <Icon size={16} />
                        {label}
                    </button>
                ))}
            </nav>

            <main className="min-h-0 flex-1 overflow-y-auto">
                {screen.name === "library" ? (
                    <Library books={data.books} loaded={loaded} onOpen={(b) => openBook(b)} onChanged={refresh} />
                ) : screen.name === "bookmarks" ? (
                    <Bookmarks
                        books={data.books}
                        bookmarks={data.bookmarks}
                        highlights={data.highlights}
                        onOpen={(b, position) => openBook(b, position)}
                        onChanged={refresh}
                    />
                ) : screen.name === "stats" ? (
                    <Stats data={data} />
                ) : (
                    <Settings onChanged={refresh} />
                )}
            </main>

            <UpdateRunner />

            <nav
                className="flex shrink-0 justify-around border-t border-hairline md:hidden"
                style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
                {TABS.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => go(id)}
                        aria-current={screen.name === id ? "page" : undefined}
                        className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] ${
                            screen.name === id ? "text-foreground" : "text-faint"
                        }`}
                    >
                        <Icon size={18} />
                        {label}
                    </button>
                ))}
            </nav>
        </div>
    );
}
