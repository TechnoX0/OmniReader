import type { Book } from "@/lib/api";
import { volumeLabel } from "@/lib/series";
import { Cover } from "./Cover";
import { Badge, CARD, GhostButton, PrimaryButton, Strip } from "./ui";

/** What a reader shows once you have turned past the end of a book that has a volume after it */
export function NextVolume({
    book,
    next,
    onStart,
    onBack,
    onShelf,
}: {
    book: Book;
    next: Book;
    onStart: () => void;
    onBack: () => void;
    onShelf: () => void;
}) {
    const verb = next.lastRead ? "Open" : "Start";
    return (
        <section aria-label="Next in this series" className="w-full max-w-md text-left font-sans">
            <div className={CARD}>
                <Strip label={volumeLabel(book) ? `End of ${volumeLabel(book)}` : "The end"}>
                    <Badge accent>Next up</Badge>
                </Strip>
                <div className="flex items-center gap-4 p-4">
                    <div className="w-[76px] shrink-0">
                        <Cover book={next} />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span className="eyebrow">Next in {next.series}</span>
                        <span className="line-clamp-3 text-lg font-bold leading-tight">{next.title}</span>
                        <span className="font-mono text-xs text-faint">{volumeLabel(next) ?? next.author}</span>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                            <PrimaryButton onClick={onStart}>
                                {verb} {volumeLabel(next) ?? "the next one"}
                            </PrimaryButton>
                            <GhostButton onClick={onShelf}>Back to the shelf</GhostButton>
                        </div>
                    </div>
                </div>
            </div>
            <button type="button" onClick={onBack} className="press mx-auto mt-3 block min-h-9 px-3 text-[13px] text-muted-foreground hover:text-foreground">
                Back to the last page
            </button>
        </section>
    );
}
