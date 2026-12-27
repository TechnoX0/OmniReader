import { type ReactNode, type RefObject, useEffect } from "react";

/** Calls `onClose` when the pointer goes down outside `ref`, or Escape is pressed */
export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void, active = true) {
    useEffect(() => {
        if (!active) return;
        const down = (e: PointerEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) onClose();
        };
        const key = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("pointerdown", down);
        document.addEventListener("keydown", key);
        return () => {
            document.removeEventListener("pointerdown", down);
            document.removeEventListener("keydown", key);
        };
    }, [ref, onClose, active]);
}

export function IconButton({
    label,
    onClick,
    active,
    children,
    className = "",
    neutral = false,
}: {
    label: string;
    onClick?: () => void;
    active?: boolean;
    children: ReactNode;
    className?: string;
    /** Use grays that read on any background (the readers have their own themes) */
    neutral?: boolean;
}) {
    const tone = active
        ? "border-edge bg-tint text-brand"
        : `border-transparent ${neutral ? "hover:bg-[#7f7f7f26]" : "hover:bg-secondary"}`;
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onClick={onClick}
            className={`press flex shrink-0 items-center justify-center rounded-(--r-control) border ${className.includes("size-") ? "" : "size-(--h-control)"} ${tone} ${className}`}
        >
            {children}
        </button>
    );
}

export function ProgressBar({ value, className = "" }: { value: number; className?: string }) {
    return (
        <span className={`block overflow-hidden rounded-full bg-hairline ${className}`}>
            {/* On a light page the pale accent needs some of its ink to be seen */}
            <span
                className="grow-x block h-full rounded-full bg-[color-mix(in_srgb,var(--primary)_55%,var(--brand))]"
                style={{ width: `${Math.round(value * 100)}%` }}
            />
        </span>
    );
}

export function PrimaryButton({
    onClick,
    children,
    disabled,
}: {
    onClick: (e: React.MouseEvent) => void;
    children: ReactNode;
    disabled?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="press flex min-h-(--h-control) items-center justify-center gap-2 rounded-(--r-control) border border-[color-mix(in_srgb,var(--primary)_55%,var(--brand))] bg-primary px-4 text-[13px] font-bold text-primary-foreground hover:brightness-95 disabled:opacity-50"
        >
            {children}
        </button>
    );
}

export function GhostButton({
    onClick,
    children,
    disabled,
    autoFocus,
}: {
    onClick: () => void;
    children: ReactNode;
    disabled?: boolean;
    autoFocus?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            autoFocus={autoFocus}
            className="press flex min-h-(--h-control) items-center justify-center gap-2 rounded-(--r-control) border border-border bg-card px-3.5 text-[13px] font-medium hover:border-faint disabled:opacity-50"
        >
            {children}
        </button>
    );
}

export function PageTitle({ title, sub }: { title: string; sub?: ReactNode }) {
    return (
        <div className="min-w-0">
            <h1 className="text-[23px] font-bold leading-tight tracking-tight md:text-[27px]">{title}</h1>
            <span aria-hidden className="mt-2 block h-[3px] w-8 bg-primary" />
            {sub ? <p className="eyebrow mt-2">{sub}</p> : null}
        </div>
    );
}

export function Badge({ children, accent }: { children: ReactNode; accent?: boolean }) {
    return (
        <span
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-(--r-badge) border px-1.5 py-[3px] font-mono text-xs font-bold uppercase leading-none ${
                accent ? "border-edge bg-tint text-brand" : "border-border bg-secondary text-muted-foreground"
            }`}
        >
            {children}
        </span>
    );
}

/** A card's header: a label on the left, anything small on the right, and a line under them */
export function Strip({ label, children }: { label: ReactNode; children?: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-2.5 border-b border-hairline px-3.5 py-1.5">
            <span className="eyebrow truncate">{label}</span>
            {children}
        </div>
    );
}

export const CARD = "overflow-hidden rounded-(--r-card) border border-hairline bg-card";

/** A heading over a block of the page: its name, a rule, and perhaps a note */
export function SectionHeader({ title, note }: { title: string; note?: ReactNode }) {
    return (
        <div className="mb-3 flex items-center gap-2.5">
            <h2 className="min-w-0 truncate text-[15px] font-bold">{title}</h2>
            <span className="h-px min-w-4 flex-1 bg-hairline" />
            {note ? <span className="eyebrow shrink-0">{note}</span> : null}
        </div>
    );
}

/** Filters that narrow a list: one is on at a time. (Switching the parts of a page is Segmented's job.) */
export function Chips<T extends string>({
    value,
    options,
    onChange,
    label,
}: {
    value: T;
    options: { id: T; label: string }[];
    onChange: (v: T) => void;
    label: string;
}) {
    return (
        <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
            {options.map((o) => (
                <button
                    key={o.id}
                    type="button"
                    aria-pressed={value === o.id}
                    onClick={() => onChange(o.id)}
                    className={`press min-h-(--h-control) min-w-11 whitespace-nowrap rounded-(--r-control) border px-3 text-[13px] ${
                        value === o.id ? "border-edge bg-tint font-semibold text-brand" : "border-hairline bg-card text-muted-foreground hover:border-faint"
                    }`}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

/** A list or chart with nothing in it: what goes there, and the button that starts it */
export function EmptyState({ title, children, action, className = "" }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
    return (
        <div className={`rounded-(--r-card) border border-dashed border-border px-6 py-10 text-center ${className}`}>
            <h2 className="text-lg font-bold">{title}</h2>
            {children ? <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">{children}</p> : null}
            {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
        </div>
    );
}

/** Ruled paper over whatever of the page is left blank */
export function Ground() {
    return <div aria-hidden className="ground-ruled mt-3 flex-1" />;
}
