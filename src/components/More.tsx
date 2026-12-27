import { BarChart3, ChevronRight, Settings as SettingsIcon } from "lucide-react";
import { useCascade } from "./motion";
import { CARD, PageTitle } from "./ui";

/** Phones: the pages that don't fit in the bar at the bottom */
export function More({ onStats, onSettings }: { onStats: () => void; onSettings: () => void }) {
    const cascade = useCascade();
    const rows = [
        { label: "Stats", about: "Reading time and streaks", icon: BarChart3, run: onStats },
        { label: "Settings", about: "Theme, backup and updates", icon: SettingsIcon, run: onSettings },
    ];
    return (
        <div ref={cascade} className="mx-auto max-w-3xl px-4 py-4">
            <PageTitle title="More" />
            <ul className={`mt-5 ${CARD}`}>
                {rows.map(({ label, about, icon: Icon, run }) => (
                    <li key={label} className="border-b border-hairline last:border-b-0">
                        <button type="button" onClick={run} className="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-secondary focus-visible:-outline-offset-2">
                            <Icon size={18} strokeWidth={1.6} className="shrink-0 text-faint" />
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold">{label}</span>
                                <span className="block truncate font-mono text-xs text-faint">{about}</span>
                            </span>
                            <ChevronRight size={16} className="shrink-0 text-faint" />
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
