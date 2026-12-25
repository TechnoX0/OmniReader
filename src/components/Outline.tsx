import { useEffect, useRef, useState } from "react";

/**
 * "On this page": a rail down the right of a long page, marking the part you're at. Parts carry
 * `data-part="<id>"`; the page scrolls inside the nearest `data-scroll`.
 */
export function Outline({ parts }: { parts: { id: string; label: string }[] }) {
    const ref = useRef<HTMLElement>(null);
    const [current, setCurrent] = useState<string | null>(null);
    /** A part pressed in the rail stays marked until you scroll by hand, even if the page can't reach it */
    const pressed = useRef<string | null>(null);
    const ids = parts.map((p) => p.id).join("|");

    const find = (scroller: Element, id: string) => scroller.querySelector<HTMLElement>(`[data-part="${CSS.escape(id)}"]`);

    useEffect(() => {
        const scroller = ref.current?.closest<HTMLElement>("[data-scroll]");
        if (!scroller) return;
        const spy = () => {
            const list = ids.split("|");
            const top = scroller.getBoundingClientRect().top;
            let at = list[0];
            for (const id of list) {
                const el = find(scroller, id);
                if (el && el.getBoundingClientRect().top - top < 140) at = id;
            }
            if (scroller.scrollTop > 4 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 3) at = list[list.length - 1];
            setCurrent(pressed.current ?? at);
        };
        const release = () => (pressed.current = null);
        spy();
        scroller.addEventListener("scroll", spy, { passive: true });
        for (const type of ["wheel", "touchstart", "pointerdown"]) scroller.addEventListener(type, release, { passive: true });
        return () => {
            scroller.removeEventListener("scroll", spy);
            for (const type of ["wheel", "touchstart", "pointerdown"]) scroller.removeEventListener(type, release);
        };
    }, [ids]);

    const go = (id: string) => {
        const scroller = ref.current?.closest<HTMLElement>("[data-scroll]");
        const el = scroller && find(scroller, id);
        if (!scroller || !el) return;
        pressed.current = id;
        setCurrent(id);
        scroller.scrollBy({ top: el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16, behavior: "smooth" });
    };

    return (
        <aside ref={ref} className="hidden w-[196px] shrink-0 border-l border-hairline bg-panel xl:block">
            <nav aria-label="On this page" className="sticky top-0 max-h-screen overflow-y-auto py-5">
                <div className="eyebrow px-4 pb-2.5">On this page</div>
                <div className="ml-3.5">
                    {parts.map((p) => (
                        <button
                            key={p.id}
                            type="button"
                            // Held back from the scroller's own pointerdown, which would forget the press
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => go(p.id)}
                            aria-current={current === p.id ? "location" : undefined}
                            className={`block w-full border-l-2 py-1.5 pl-3 pr-3 text-left text-[13px] leading-snug ${
                                current === p.id ? "border-brand font-semibold text-brand" : "border-hairline text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            {p.label}
                        </button>
                    ))}
                </div>
            </nav>
        </aside>
    );
}
