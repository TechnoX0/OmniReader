import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { checkForUpdate, installFailureText, type AvailableUpdate } from "@/lib/update";
import { GhostButton, IconButton, PrimaryButton } from "./ui";

const FIRST_CHECK_MS = 10_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Looks for a new version a little after the app opens and every few hours, and says so once with a
 * small notice. Renders nothing while there is nothing to say.
 */
export function UpdateRunner() {
    const [update, setUpdate] = useState<AvailableUpdate | null>(null);
    const [state, setState] = useState<"idle" | "installing" | "failed">("idle");
    const [failure, setFailure] = useState("");

    useEffect(() => {
        let stopped = false;
        let announced = "";
        let timer: ReturnType<typeof setTimeout> | undefined;

        const look = async () => {
            try {
                const found = await checkForUpdate();
                if (!stopped && found && found.version !== announced) {
                    announced = found.version;
                    setState("idle");
                    setUpdate(found);
                }
            } catch {
                // Offline, or the feed isn't set up yet: try again next time
            }
            if (!stopped) timer = setTimeout(look, CHECK_EVERY_MS);
        };

        timer = setTimeout(look, FIRST_CHECK_MS);
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }, []);

    if (!update) return null;

    const install = async () => {
        setState("installing");
        try {
            await update.install();
            // On a phone the system installer is open now and the app is replaced after you tap Update there
            if (update.handsOff) setUpdate(null);
        } catch (e) {
            setFailure(installFailureText(e));
            setState("failed");
        }
    };

    return (
        <div
            role="status"
            className="animate-swap fixed bottom-4 right-4 z-50 w-[min(340px,calc(100vw-2rem))] rounded-xl border border-hairline bg-background p-4 shadow-lg"
            style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
            <div className="flex items-start justify-between gap-3">
                <div>
                    <div className="text-[13px]">Update available</div>
                    <div className="mt-0.5 font-mono text-xs text-muted-foreground">version {update.version}</div>
                </div>
                {state !== "installing" ? (
                    <IconButton label="Dismiss" onClick={() => setUpdate(null)}>
                        <X size={16} />
                    </IconButton>
                ) : null}
            </div>
            <p className="mt-2 text-[13px] text-muted-foreground">
                {state === "installing"
                    ? update.handsOff
                        ? "Downloading. Your phone will ask you to tap Update."
                        : "Installing. The app will restart by itself."
                    : state === "failed"
                      ? failure
                      : "Your library and progress stay as they are."}
            </p>
            <div className="mt-3 flex gap-2">
                <PrimaryButton onClick={install} disabled={state === "installing"}>
                    {state === "failed" ? "Try again" : "Update"}
                </PrimaryButton>
                {state !== "installing" ? <GhostButton onClick={() => setUpdate(null)}>Later</GhostButton> : null}
            </div>
        </div>
    );
}
