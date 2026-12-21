import { useMemo } from "react";
import { ArrowLeft } from "lucide-react";
import type { Library } from "@/lib/api";
import { Odometer, useCascade } from "./motion";
import { IconButton, PageTitle } from "./ui";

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

function Figure({ value, label }: { value: string; label: string }) {
    return (
        <div className="border-t border-hairline py-4">
            <div className="font-serif text-[28px] leading-none">
                <Odometer text={value} />
            </div>
            <div className="mt-2 text-xs text-faint">{label}</div>
        </div>
    );
}

export function Stats({ data, onBack }: { data: Library; onBack?: () => void }) {
    const cascade = useCascade();
    const stats = useMemo(() => {
        const today = new Date();
        const days = data.readingDays;
        const total = Object.values(days).reduce((a, b) => a + b, 0);
        let week = 0;
        const recent: { key: string; label: string; seconds: number }[] = [];
        for (let i = 13; i >= 0; i--) {
            const d = addDays(today, -i);
            const seconds = days[dayKey(d)] ?? 0;
            if (i < 7) week += seconds;
            recent.push({ key: dayKey(d), label: d.toLocaleDateString(undefined, { weekday: "short" }), seconds });
        }
        return {
            total,
            week,
            today: days[dayKey(today)] ?? 0,
            recent,
            ...streaks(days, today),
            finished: data.books.filter((b) => b.status === "completed").length,
            reading: data.books.filter((b) => b.status === "reading").length,
            highlights: data.highlights.length,
        };
    }, [data]);

    const tallest = Math.max(60, ...stats.recent.map((d) => d.seconds));

    return (
        <div ref={cascade} className="mx-auto max-w-3xl px-5 py-4 md:px-10 md:py-7">
            <div className="flex items-start gap-2">
                {onBack ? (
                    <IconButton label="Back to settings" onClick={onBack} className="-ml-2">
                        <ArrowLeft size={18} />
                    </IconButton>
                ) : null}
                <PageTitle title="Stats" sub="Time counts while a book is open and you're reading" />
            </div>

            <div className="mt-6 grid grid-cols-2 gap-x-6 sm:grid-cols-3">
                <Figure value={duration(stats.today)} label="Today" />
                <Figure value={duration(stats.week)} label="Last 7 days" />
                <Figure value={duration(stats.total)} label="All time" />
                <Figure value={`${stats.current} ${stats.current === 1 ? "day" : "days"}`} label="Current streak" />
                <Figure value={`${stats.longest} ${stats.longest === 1 ? "day" : "days"}`} label="Longest streak" />
                <Figure value={String(stats.finished)} label="Finished" />
            </div>

            <section className="mt-8 border-t border-hairline pt-5">
                <h2 className="mb-4 text-xs text-faint">Last 14 days</h2>
                <div className="flex h-28 items-end gap-1.5" role="img" aria-label="Minutes read per day over the last 14 days">
                    {stats.recent.map((d, i) => (
                        <div key={d.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${d.key}: ${duration(d.seconds)}`}>
                            <div
                                className="grow-y w-full rounded-sm bg-primary"
                                style={{
                                    height: `${d.seconds ? Math.max(4, (d.seconds / tallest) * 100) : 0}%`,
                                    minHeight: d.seconds ? 3 : 0,
                                    animationDelay: `${150 + i * 30}ms`,
                                }}
                            />
                            <span className="text-[10px] text-faint">{d.label.slice(0, 2)}</span>
                        </div>
                    ))}
                </div>
            </section>

            <p className="mt-8 border-t border-hairline pt-5 text-[13px] text-muted-foreground">
                {stats.reading} in progress · {stats.highlights} {stats.highlights === 1 ? "highlight" : "highlights"} saved
            </p>
        </div>
    );
}
