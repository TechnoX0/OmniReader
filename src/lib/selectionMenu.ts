// On Android, selecting text brings up the system's Copy / Share menu right where the reader's own
// Highlight bar goes. While `active`, the Android shell (MainActivity.kt) keeps that menu empty.

import { useEffect } from "react";

interface NativeSelectionMenu {
    hide(on: boolean): void;
    clear(): void;
}

declare global {
    interface Window {
        OmniSelection?: NativeSelectionMenu;
    }
}

export function useOwnSelectionMenu(active: boolean) {
    useEffect(() => {
        window.OmniSelection?.hide(active);
        return () => window.OmniSelection?.hide(false);
    }, [active]);
}

/** Android can fill the menu again as the selection is dragged, so this empties it once more */
export const clearSystemSelectionMenu = () => window.OmniSelection?.clear();
