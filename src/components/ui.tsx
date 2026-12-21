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
    const tone = neutral
        ? `hover:bg-[#7f7f7f33] ${active ? "bg-[#7f7f7f44]" : ""}`
        : `hover:bg-accent/70 ${active ? "bg-accent" : ""}`;
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            className={`press flex shrink-0 items-center justify-center rounded-lg ${className.includes("size-") ? "" : "size-9"} ${tone} ${className}`}
        >
            {children}
        </button>
    );
}

export function ProgressBar({ value, className = "" }: { value: number; className?: string }) {
    return (
        <span className={`block overflow-hidden rounded-full bg-border ${className}`}>
            <span className="grow-x block h-full rounded-full bg-primary" style={{ width: `${Math.round(value * 100)}%` }} />
        </span>
    );
}

export function PrimaryButton({
    onClick,
    children,
    disabled,
}: {
    onClick: () => void;
    children: ReactNode;
    disabled?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="press flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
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
            className="press flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-[13px] hover:bg-secondary disabled:opacity-50"
        >
            {children}
        </button>
    );
}

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
    return (
        <div>
            <h1 className="font-serif text-[32px] leading-[1.1] tracking-tight">{title}</h1>
            {sub ? <p className="mt-1.5 font-mono text-xs text-faint">{sub}</p> : null}
        </div>
    );
}
