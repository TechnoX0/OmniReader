import { coverUrl, type Book } from "@/lib/api";

const CLOTH = ["#2f4a43", "#7a3b2e", "#33415c", "#1f5560", "#5b4a2f", "#43364f", "#2c4a5a", "#4a4a46", "#6a3147", "#3d5230", "#71491d"];

/** The same title always gets the same colour */
export function clothFor(title: string): string {
    let n = 0;
    for (let i = 0; i < title.length; i++) n = (n * 31 + title.charCodeAt(i)) >>> 0;
    return CLOTH[n % CLOTH.length];
}

/**
 * A book's cover, or for a book without art a cloth-bound one with its title. Marked `data-morph` so
 * that the reader can grow out of it and close back into it.
 */
export function Cover({ book, className = "" }: { book: Book; className?: string }) {
    return (
        <div data-morph={book.id} className={`@container aspect-[2/3] overflow-hidden rounded-(--r-badge) border border-border ${className}`}>
            {book.cover ? (
                <img src={coverUrl(book.cover)} alt="" loading="lazy" draggable={false} className="size-full bg-secondary object-cover" />
            ) : (
                <div className="size-full p-[7cqw]" style={{ background: clothFor(book.title) }}>
                    <div className="flex size-full flex-col items-center justify-between gap-[4cqw] rounded-(--r-badge) border border-[#f6f1e759] px-[5cqw] py-[11cqw] text-center text-[#f6f1e7] @max-[84px]:justify-center @max-[84px]:px-0">
                        <span aria-hidden className="hidden font-serif text-lg @max-[84px]:block">{book.seriesIndex ?? book.title.trim().charAt(0)}</span>
                        <span className="line-clamp-5 max-w-full break-words font-serif text-[max(12px,13cqw)] leading-[1.2] @max-[84px]:hidden">{book.title}</span>
                        <span className="line-clamp-2 max-w-full text-[max(12px,7.5cqw)] leading-tight @max-[84px]:hidden">{book.author}</span>
                    </div>
                </div>
            )}
        </div>
    );
}
