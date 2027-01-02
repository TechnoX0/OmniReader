import { animate } from "motion";
import { reducedMotion } from "./motion";

const COLOURS = ["var(--accent-fill)", "#a3d9a5", "#2f7de1", "#7c5cf0", "#d6407f"];

/** A short burst of confetti from a point ("that one is finished"). The pieces remove themselves. */
export function burst(at: { x: number; y: number }, { count = 18, spread = 160 } = {}): void {
    if (reducedMotion()) return;
    for (let i = 0; i < count; i++) {
        const piece = document.createElement("span");
        const size = 5 + Math.random() * 5;
        const round = Math.random() < 0.4;
        Object.assign(piece.style, {
            position: "fixed",
            left: `${at.x - size / 2}px`,
            top: `${at.y - size / 2}px`,
            width: `${size}px`,
            height: `${round ? size : size * 0.45}px`,
            borderRadius: round ? "9999px" : "1px",
            background: COLOURS[i % COLOURS.length],
            pointerEvents: "none",
            zIndex: "9999",
        });
        document.body.appendChild(piece);

        // Out in a fan that leans upward, then pulled down by gravity
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
        const speed = spread * (0.5 + Math.random() * 0.7);
        const dx = Math.cos(angle) * speed;
        const peak = Math.sin(angle) * speed;
        const fall = 70 + Math.random() * 70;
        const turn = (Math.random() - 0.5) * 900;

        void animate(
            piece,
            {
                x: [0, dx * 0.7, dx],
                y: [0, peak, peak + fall + Math.abs(peak) * 0.6],
                rotate: [0, turn * 0.5, turn],
                scale: [0.4, 1, 0.9],
                opacity: [1, 1, 0],
            },
            {
                duration: 0.8 + Math.random() * 0.5,
                times: [0, 0.4, 1],
                ease: [
                    [0.2, 0.75, 0.35, 1],
                    [0.55, 0, 0.9, 0.7],
                ],
            },
        ).then(() => piece.remove());
    }
}
