// Android's Back button (or back swipe) closes what is on top: a sheet, a menu, the reader, a sub-page.
//
// Each of those registers itself while it is open. The app only listens for Back while at least one is, so on
// the home screen the system handles it as usual and leaves the app.

import { useEffect, useRef } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { onAndroid } from "./update";

/** What is open, oldest first: Back closes the last */
const layers: { close: () => void }[] = [];
let listener: ReturnType<typeof onBackButtonPress> | null = null;

function sync() {
    if (layers.length && !listener) {
        listener = onBackButtonPress(() => layers[layers.length - 1]?.close());
    } else if (!layers.length && listener) {
        const old = listener;
        listener = null;
        old.then((l) => l.unregister()).catch(() => {});
    }
}

/** While `open`, Back calls `close` (unless something opened after this is still up) */
export function useBackButton(open: boolean, close: () => void) {
    const latest = useRef(close);
    latest.current = close;

    useEffect(() => {
        if (!open || !onAndroid()) return;
        const layer = { close: () => latest.current() };
        layers.push(layer);
        // Waits until everything from this update has registered, so swapping one for another doesn't flicker
        queueMicrotask(sync);
        return () => {
            layers.splice(layers.indexOf(layer), 1);
            queueMicrotask(sync);
        };
    }, [open]);
}
