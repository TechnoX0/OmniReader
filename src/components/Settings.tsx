import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { api, errorMessage } from "@/lib/api";
import { applySettings, getSettings, updateSettings, useSettings, type AppTheme } from "@/lib/settings";
import {
    checkFailureText,
    checkForUpdate,
    currentVersion,
    installFailureText,
    onAndroid,
    type AvailableUpdate,
} from "@/lib/update";
import { pressPoint, revealTheme } from "@/lib/motion";
import { Segmented, useCascade, useNarrow } from "./motion";
import { GhostButton, PageTitle, PrimaryButton } from "./ui";

const onPhone = onAndroid;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="border-t border-hairline py-5">
            <h2 className="mb-3 text-xs text-faint">{title}</h2>
            {children}
        </section>
    );
}

export function Settings({ onChanged, onStats }: { onChanged: () => void; onStats: () => void }) {
    const settings = useSettings();
    const narrow = useNarrow();
    const cascade = useCascade();
    const [message, setMessage] = useState<string | null>(null);
    const [version, setVersion] = useState("");
    const [checking, setChecking] = useState(false);
    const [installing, setInstalling] = useState(false);
    const [found, setFound] = useState<AvailableUpdate | null>(null);
    const [updateMessage, setUpdateMessage] = useState<string | null>(null);

    useEffect(() => {
        currentVersion()
            .then(setVersion)
            .catch(() => {});
    }, []);

    const checkNow = async () => {
        setChecking(true);
        setUpdateMessage(null);
        setFound(null);
        try {
            const update = await checkForUpdate();
            setFound(update);
            if (!update) setUpdateMessage("You're up to date.");
        } catch (e) {
            setUpdateMessage(checkFailureText(e));
        } finally {
            setChecking(false);
        }
    };

    const installNow = async () => {
        if (!found) return;
        setInstalling(true);
        setUpdateMessage(found.handsOff ? "Downloading the update…" : "Installing. The app will restart by itself.");
        try {
            await found.install();
            if (found.handsOff) {
                // The system installer is open now; it replaces the app once you tap Update there
                setInstalling(false);
                setUpdateMessage("Tap Update in the window that opened to finish.");
            }
        } catch (e) {
            setInstalling(false);
            setUpdateMessage(installFailureText(e));
        }
    };

    const [folderMessage, setFolderMessage] = useState<string | null>(null);

    const chooseFolder = async () => {
        const picked = await openDialog({ directory: true, multiple: false });
        if (!picked || Array.isArray(picked)) return;
        updateSettings({ watchFolder: picked });
        await scanNow(picked);
    };

    const scanNow = async (folder = settings.watchFolder) => {
        if (!folder) return;
        setFolderMessage("Looking through the folder…");
        try {
            const results = await api.scanFolder(folder);
            const added = results.filter((r) => r.status === "imported").length;
            const failed = results.filter((r) => r.status === "error").length;
            setFolderMessage(
                added || failed
                    ? `${added} added${failed ? `, ${failed} couldn't be added` : ""}.`
                    : "Nothing new in that folder.",
            );
            onChanged();
        } catch (e) {
            setFolderMessage(errorMessage(e));
        }
    };

    const exportBackup = async () => {
        setMessage(null);
        try {
            const path = await saveDialog({
                defaultPath: "omnireader-backup.json",
                filters: [{ name: "OmniReader backup", extensions: ["json"] }],
            });
            if (!path) return;
            await writeTextFile(path, await api.exportBackup(getSettings()));
            setMessage("Backup saved.");
        } catch (e) {
            setMessage(errorMessage(e));
        }
    };

    const restoreBackup = async () => {
        setMessage(null);
        try {
            const path = await openDialog({
                multiple: false,
                filters: [{ name: "OmniReader backup", extensions: ["json"] }],
            });
            if (!path || Array.isArray(path)) return;
            const summary = await api.restoreBackup(await readTextFile(path));
            if (summary.settings) applySettings(summary.settings);
            onChanged();
            setMessage(
                `Restored progress for ${summary.matched} ${summary.matched === 1 ? "title" : "titles"}` +
                    (summary.bookmarks ? `, ${summary.bookmarks} bookmarks` : "") +
                    (summary.highlights ? `, ${summary.highlights} highlights` : "") +
                    (summary.unmatched
                        ? `. ${summary.unmatched} in the backup aren't in your library yet: add those files, then restore again.`
                        : "."),
            );
        } catch (e) {
            setMessage(errorMessage(e));
        }
    };

    const themes: { id: AppTheme; label: string }[] = [
        { id: "system", label: "System" },
        { id: "light", label: "Light" },
        { id: "dark", label: "Dark" },
    ];

    return (
        <div className="mx-auto max-w-3xl px-5 py-4 md:px-10 md:py-7">
            <PageTitle title="Settings" />
            <div ref={cascade} className="mt-6">
                {narrow ? (
                    <section className="border-t border-hairline">
                        <button type="button" onClick={onStats} className="press flex min-h-14 w-full items-center justify-between text-[13px]">
                            Reading stats
                            <ChevronRight size={16} className="text-faint" />
                        </button>
                    </section>
                ) : null}
                <Section title="Appearance">
                    <Segmented
                        label="Theme"
                        className="max-w-xs"
                        value={settings.theme}
                        options={themes}
                        onChange={(theme, e) => revealTheme(() => updateSettings({ theme }), pressPoint(e))}
                    />
                    <p className="mt-2 text-[13px] text-muted-foreground">
                        The reader has its own themes. Open a book and tap the text settings button.
                    </p>
                </Section>

                {onPhone() ? (
                    <Section title="Reading">
                        <label className="flex items-center gap-3 text-[13px]">
                            <input
                                type="checkbox"
                                checked={settings.volumeKeys}
                                onChange={(e) => updateSettings({ volumeKeys: e.target.checked })}
                                className="size-4 accent-[#f5a524]"
                            />
                            Turn pages with the volume buttons
                        </label>
                    </Section>
                ) : (
                    <Section title="Library folder">
                        <p className="mb-3 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                            Pick a folder and any EPUB, PDF, CBZ or CBR files in it (and the folders inside) are added to your library
                            when the app opens and when you come back to it. The originals stay where they are.
                        </p>
                        {settings.watchFolder ? (
                            <p className="mb-3 break-all font-mono text-xs text-muted-foreground">{settings.watchFolder}</p>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                            <GhostButton onClick={chooseFolder}>{settings.watchFolder ? "Change folder" : "Choose folder"}</GhostButton>
                            {settings.watchFolder ? (
                                <>
                                    <GhostButton onClick={() => scanNow()}>Scan now</GhostButton>
                                    <GhostButton
                                        onClick={() => {
                                            updateSettings({ watchFolder: null });
                                            setFolderMessage(null);
                                        }}
                                    >
                                        Stop watching
                                    </GhostButton>
                                </>
                            ) : null}
                        </div>
                        {folderMessage ? (
                            <p role="status" className="mt-3 text-[13px]">
                                {folderMessage}
                            </p>
                        ) : null}
                    </Section>
                )}

                <Section title="Backup">
                    <p className="mb-3 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                        A backup holds your reading progress, statuses, bookmarks, highlights, reading time and settings, not the book files.
                        Restore it after adding the same books on another device.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <GhostButton onClick={exportBackup}>Export backup</GhostButton>
                        <GhostButton onClick={restoreBackup}>Restore backup</GhostButton>
                    </div>
                    {message ? (
                        <p role="status" className="mt-3 text-[13px]">
                            {message}
                        </p>
                    ) : null}
                </Section>

                <Section title="Updates">
                    <p className="mb-3 text-[13px] text-muted-foreground">
                        The app checks by itself when it opens. Your library and progress stay as they are.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <GhostButton onClick={checkNow} disabled={checking || installing}>
                            {checking ? "Checking…" : "Check for updates"}
                        </GhostButton>
                        {found ? (
                            <PrimaryButton onClick={installNow} disabled={installing}>
                                Update to {found.version}
                            </PrimaryButton>
                        ) : null}
                    </div>
                    {updateMessage ? (
                        <p role="status" className="mt-3 text-[13px]">
                            {updateMessage}
                        </p>
                    ) : null}
                    {found?.notes ? (
                        <pre className="mt-3 whitespace-pre-wrap font-mono text-xs text-muted-foreground">{found.notes}</pre>
                    ) : null}
                </Section>

                <Section title="About">
                    <p className="text-[13px] text-muted-foreground">
                        OmniReader {version} · reads EPUB and PDF books and CBZ or CBR comics, offline.
                    </p>
                </Section>
            </div>
        </div>
    );
}
