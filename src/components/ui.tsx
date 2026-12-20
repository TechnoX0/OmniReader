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
            className={`flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors ${tone} ${className}`}
        >
            {children}
        </button>
    );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={`rounded-lg px-3 py-1.5 text-[13px] transition-colors ${
                active ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
        >
            {children}
        </button>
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
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
            {children}
        </button>
    );
}

export function GhostButton({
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
            className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-[13px] transition-colors hover:bg-secondary disabled:opacity-50"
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
