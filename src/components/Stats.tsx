import { useMemo } from "react";
import { ArrowLeft } from "lucide-react";
import type { Library } from "@/lib/api";
import { Odometer, useCascade } from "./motion";
import { Badge, CARD, EmptyState, GhostButton, PageTitle, Strip } from "./ui";

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => {
    const next = new Date(d);
    next.setDate(next.getDate() + n);
    return next;
};

/** "3 h 20 min", "45 min", or "0 min" */
export function duration(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
}

/** A day counts toward a streak once you've read for a minute */
const READ_DAY = 60;

export function streaks(days: Record<string, number>, today = new Date()): { current: number; longest: number } {
    const read = (d: Date) => (days[dayKey(d)] ?? 0) >= READ_DAY;
    // Today may not have been read yet, which doesn't break a streak that ran up to yesterday
    let cursor = read(today) ? today : addDays(today, -1);
    let current = 0;
    while (read(cursor)) {
        current++;
        cursor = addDays(cursor, -1);
    }
    let longest = 0;
    let run = 0;
    const keys = Object.keys(days).filter((k) => days[k] >= READ_DAY).sort();
    let previous: string | null = null;
    for (const key of keys) {
        const [y, m, d] = key.split("-").map(Number);
        const date = new Date(y, m - 1, d);
        run = previous && dayKey(addDays(date, -1)) === previous ? run + 1 : 1;
        previous = key;
        longest = Math.max(longest, run);
    }
    return { current, longest: Math.max(longest, current) };
}

const dayCount = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

function Figure({ value, label, note }: { value: string; label: string; note: string }) {
    return (
        <div className={`${CARD} px-3.5 py-3`}>
            <div className="eyebrow">{label}</div>
            <div className="mt-1.5 text-[25px] font-bold leading-tight tracking-tight">
                <Odometer text={value} />
            </div>
            <div className="mt-1 font-mono text-xs text-faint">{note}</div>
        </div>
    );
}

/** Round numbers of minutes for the lines across the chart: at most four of them */
function scale(tallest: number): { top: number; lines: number[] } {
    const step = [5, 10, 15, 30, 60, 120, 240, 360].find((n) => tallest / n <= 4) ?? 720;
    const top = Math.max(1, Math.ceil(tallest / step)) * step;
    return { top, lines: Array.from({ length: top / step }, (_, i) => (i + 1) * step) };
}

export function Stats({ data, onBack, onLibrary }: { data: Library; onBack?: () => void; onLibrary: () => void }) {
    const cascade = useCascade();
    const stats = useMemo(() => {
        const today = new Date();
        const days = data.readingDays;
        const total = Object.values(days).reduce((a, b) => a + b, 0);
        let week = 0;
        const recent: { key: string; label: string; date: string; seconds: number }[] = [];
        for (let i = 13; i >= 0; i--) {
            const d = addDays(today, -i);
            const seconds = days[dayKey(d)] ?? 0;
            if (i < 7) week += seconds;
            recent.push({
                key: dayKey(d),
                label: d.toLocaleDateString(undefined, { weekday: "short" }),
                date: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
                seconds,
            });
        }
        return {
            total,
            week,
            today: days[dayKey(today)] ?? 0,
            yesterday: days[dayKey(addDays(today, -1))] ?? 0,
            daysRead: Object.values(days).filter((s) => s >= READ_DAY).length,
            recent,
            ...streaks(days, today),
            finished: data.books.filter((b) => b.status === "completed").length,
            reading: data.books.filter((b) => b.status === "reading").length,
        };
    }, [data]);

    const { top, lines } = scale(Math.ceil(Math.max(...stats.recent.map((d) => d.seconds)) / 60));

    return (
        <div ref={cascade} className="mx-auto max-w-3xl px-4 py-4 md:px-9 md:py-7">
            {onBack ? (
                <div className="mb-4 flex">
                    <GhostButton onClick={onBack}>
                        <ArrowLeft size={15} />
                        More
                    </GhostButton>
                </div>
            ) : null}
            <PageTitle title="Stats" sub="Time counts while a book is open and you're reading" />

            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <Figure value={duration(stats.today)} label="Today" note={`${duration(stats.yesterday)} yesterday`} />
                <Figure value={duration(stats.week)} label="Last 7 days" note={`${duration(stats.week / 7)} a day`} />
                <Figure value={duration(stats.total)} label="All time" note={stats.daysRead ? `over ${dayCount(stats.daysRead)}` : "no days yet"} />
                <Figure
                    value={dayCount(stats.current)}
                    label="Current streak"
                    note={stats.current && stats.today < READ_DAY ? "read today to keep it" : "a minute a day counts"}
                />
                <Figure
                    value={dayCount(stats.longest)}
                    label="Longest streak"
                    note={stats.current && stats.current === stats.longest ? "still going" : "your best run"}
                />
                <Figure value={String(stats.finished)} label="Finished" note={`${stats.reading} in progress`} />
            </div>

            <section className={`mt-6 ${CARD}`}>
                <Strip label="Last 14 days">
                    <Badge>Minutes</Badge>
                </Strip>
                {stats.total === 0 ? (
                    <EmptyState title="No reading time yet" className="m-3.5" action={<GhostButton onClick={onLibrary}>Pick a book to read</GhostButton>}>
                        Each day you read shows up here as a bar.
                    </EmptyState>
                ) : (
                <div className="px-3.5 pb-2.5 pt-5">
                    <div className="relative ml-9 h-40 border-b border-border" role="img" aria-label="Minutes read per day over the last 14 days">
                        {lines.map((m) => (
                            <div key={m} className="absolute inset-x-0 border-t border-dashed border-hairline" style={{ bottom: `${(m / top) * 100}%` }}>
                                <span className="absolute -top-2.5 right-full mr-2 font-mono text-xs text-faint">{m}</span>
                            </div>
                        ))}
                        <div className="absolute inset-0 flex items-end gap-0.5">
                            {stats.recent.map((d, i) => (
                                <div key={d.key} tabIndex={0} className="group relative flex h-full flex-1 items-end justify-center outline-offset-0 hover:bg-secondary">
                                    <div
                                        className="grow-y w-full max-w-6 rounded-t-(--r-badge) bg-[color-mix(in_srgb,var(--primary)_55%,var(--brand))]"
                                        style={{
                                            height: `${(d.seconds / 60 / top) * 100}%`,
                                            minHeight: d.seconds ? 3 : 0,
                                            animationDelay: `${150 + i * 30}ms`,
                                        }}
                                    />
                                    <span
                                        className={`pointer-events-none absolute z-10 hidden whitespace-nowrap rounded-(--r-badge) bg-foreground px-2 py-1 font-mono text-xs text-background group-hover:block group-focus:block ${
                                            i < 2 ? "left-0" : i > 11 ? "right-0" : "left-1/2 -translate-x-1/2"
                                        }`}
                                        style={{ bottom: `calc(${(d.seconds / 60 / top) * 100}% + 6px)` }}
                                    >
                                        {d.date} · {duration(d.seconds)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                    <div className="ml-9 mt-1.5 flex gap-0.5" aria-hidden>
                        {stats.recent.map((d) => (
                            <span key={d.key} className="flex-1 text-center font-mono text-xs text-faint">
                                {d.label.slice(0, 2)}
                            </span>
                        ))}
                    </div>
                </div>
                )}
            </section>
        </div>
    );
}
