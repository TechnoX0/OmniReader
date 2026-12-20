import { useEffect, useRef } from "react";
import { useSettings } from "./settings";

interface NativeVolume {
    enable(on: boolean): void;
}

declare global {
    interface Window {
        OmniVolume?: NativeVolume;
        __volumeKey?: (direction: "up" | "down") => void;
    }
}

/**
 * While a book is open on a phone, the volume buttons turn pages: up goes back, down goes forward.
 * The Android shell (MainActivity.kt) only claims the buttons between enable(true) and enable(false).
 */
export function useVolumeKeys(onKey: (direction: "up" | "down") => void) {
    const handler = useRef(onKey);
    handler.current = onKey;
    const wanted = useSettings().volumeKeys;

    useEffect(() => {
        const native = window.OmniVolume;
        // Switched off in Settings: leave the buttons to the phone's volume
        if (!native || !wanted) return;
        window.__volumeKey = (direction) => handler.current(direction);
        native.enable(true);
        return () => {
            native.enable(false);
            delete window.__volumeKey;
        };
    }, [wanted]);
}
