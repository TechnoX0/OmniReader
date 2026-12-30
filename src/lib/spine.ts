// How a book looks spine-out: its colour comes from its cover, its thickness from how long it is

import { useEffect, useState } from "react";
import { coverUrl, type Book } from "./api";

export interface SpineColor {
    bg: string;
    fg: string;
}

type RGB = [number, number, number];

const LIGHT_INK = "#f8f2e8";
const DARK_INK = "#221d14";

function luminance(rgb: RGB): number {
    const [r, g, b] = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const towardsWhite = (rgb: RGB) => rgb.map((v) => v + (255 - v) * 0.08) as RGB;

/** Keeps the cover's colour, but deep or pale enough for the title on it to be read */
function readable(rgb: RGB): SpineColor {
    let c = rgb;
    let pale = luminance(c) > 0.45;
    if (pale) while (luminance(c) < 0.6) c = towardsWhite(c);
    else {
        while (luminance(c) > 0.15) c = c.map((v) => v * 0.92) as RGB;
        // A black cover would vanish into a dark page
        while (luminance(c) < 0.022) c = towardsWhite(c);
    }
    return { bg: `rgb(${c.map(Math.round).join(",")})`, fg: pale ? DARK_INK : LIGHT_INK };
}

/** The colour there is most of, with colourful pixels counting for more than grey, black and white ones */
function mainColour(pixels: Uint8ClampedArray): RGB {
    const groups = new Map<number, { weight: number; sum: RGB }>();
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue;
        const rgb: RGB = [pixels[i], pixels[i + 1], pixels[i + 2]];
        const max = Math.max(...rgb);
        const min = Math.min(...rgb);
        const weight = min > 232 || max < 24 ? 0.05 : 0.15 + (max - min) / 255;
        const key = (rgb[0] >> 6) * 16 + (rgb[1] >> 6) * 4 + (rgb[2] >> 6);
        const group = groups.get(key) ?? { weight: 0, sum: [0, 0, 0] as RGB };
        group.weight += weight;
        group.sum = group.sum.map((v, n) => v + rgb[n] * weight) as RGB;
        groups.set(key, group);
    }
    const [most] = [...groups.values()].sort((a, b) => b.weight - a.weight);
    return most ? (most.sum.map((v) => v / most.weight) as RGB) : [74, 74, 70];
}

const known = new Map<string, SpineColor>();

function fromCover(file: string): Promise<SpineColor | null> {
    return new Promise((done) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => {
            try {
                const canvas = document.createElement("canvas");
                canvas.width = 24;
                canvas.height = 36;
                const context = canvas.getContext("2d", { willReadFrequently: true })!;
                context.drawImage(image, 0, 0, 24, 36);
                const colour = readable(mainColour(context.getImageData(0, 0, 24, 36).data));
                known.set(file, colour);
                done(colour);
            } catch {
                done(null);
            }
        };
        image.onerror = () => done(null);
        image.src = coverUrl(file);
    });
}

/** The cover's colour once it has been looked at, and `fallback` until then or without a cover */
export function useSpineColor(cover: string | null, fallback: string): SpineColor {
    const [, looked] = useState(0);
    useEffect(() => {
        if (!cover || known.has(cover)) return;
        let gone = false;
        fromCover(cover).then((colour) => {
            if (colour && !gone) looked((n) => n + 1);
        });
        return () => {
            gone = true;
        };
    }, [cover]);
    return (cover && known.get(cover)) || { bg: fallback, fg: LIGHT_INK };
}

const thickness = (size: number, thinnest: number) => Math.round(Math.min(66, Math.max(28, 28 + 8 * Math.log2(size / thinnest))));

/** In pixels: longer books are thicker, but each doubling of length adds the same amount */
export function spineWidth(book: Book): number {
    if (book.kind === "epub") return book.length ? thickness(book.length, 150_000) : 36;
    return book.pages ? thickness(book.pages, 40) : 34;
}

/** Between 182 and 226 pixels, always the same for the same name */
export function spineHeight(name: string): number {
    let n = 0;
    for (let i = 0; i < name.length; i++) n = (n * 31 + name.charCodeAt(i)) >>> 0;
    return 182 + (n % 45);
}

/** One word of the author's name, the surname where there is an obvious one */
export function shortAuthor(author: string): string {
    const [first, rest] = author.split(/[,&;]/);
    const words = first.trim().split(/\s+/);
    // "Varga, Ines" already leads with it, and a long pen name is known by its first word
    return rest !== undefined || words.length > 3 ? words[0] : words[words.length - 1];
}
