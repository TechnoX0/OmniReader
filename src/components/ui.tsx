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
            className={`press flex shrink-0 items-center justify-center rounded-[7px] border ${className.includes("size-") ? "" : "size-9"} ${tone} ${className}`}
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
            className="press flex min-h-9 items-center justify-center gap-2 rounded-[7px] border border-[color-mix(in_srgb,var(--primary)_55%,var(--brand))] bg-primary px-4 text-[13px] font-bold text-primary-foreground hover:brightness-95 disabled:opacity-50"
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
            className="press flex min-h-9 items-center justify-center gap-2 rounded-[7px] border border-border bg-card px-3.5 text-[13px] font-medium hover:border-faint disabled:opacity-50"
        >
            {children}
        </button>
    );
}

export function PageTitle({ title, sub }: { title: string; sub?: ReactNode }) {
    return (
        <div className="min-w-0">
            <h1 className="border-l-[3px] border-primary pl-2.5 text-[23px] font-bold leading-tight tracking-tight md:pl-3 md:text-[27px]">{title}</h1>
            {sub ? <p className="eyebrow mt-2 pl-[13px] md:pl-[15px]">{sub}</p> : null}
        </div>
    );
}

export function Badge({ children, accent }: { children: ReactNode; accent?: boolean }) {
    return (
        <span
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-[3px] font-mono text-xs font-bold uppercase leading-none ${
                accent ? "border-edge bg-tint text-brand" : "border-border bg-secondary text-muted-foreground"
            }`}
        >
            {children}
        </span>
    );
}

/** A card's header strip: a label on the left, anything small on the right */
export function Strip({ label, children }: { label: ReactNode; children?: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-2.5 border-b border-hairline bg-panel px-3.5 py-1.5">
            <span className="eyebrow truncate">{label}</span>
            {children}
        </div>
    );
}

export const CARD = "overflow-hidden rounded-[9px] border border-hairline bg-card";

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
