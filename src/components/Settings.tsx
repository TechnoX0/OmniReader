import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { api, errorMessage } from "@/lib/api";
import { ACCENTS, applySettings, getSettings, updateSettings, useSettings, type Accent, type AppTheme } from "@/lib/settings";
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
import { Outline } from "./Outline";
import { Badge, CARD, GhostButton, PageTitle, PrimaryButton, Strip } from "./ui";

const onPhone = onAndroid;

function Section({ title, badge, children }: { title: string; badge?: string; children: React.ReactNode }) {
    return (
        <section data-part={title} className={CARD}>
            <Strip label={title}>{badge ? <Badge>{badge}</Badge> : null}</Strip>
            <div className="p-3.5">{children}</div>
        </section>
    );
}

/** The accent presets, as dots of their colour */
function Swatches({ value }: { value: Accent }) {
    return (
        <div role="group" aria-label="Accent colour" className="flex flex-wrap gap-2.5">
            {(Object.keys(ACCENTS) as Accent[]).map((id) => (
                <button
                    key={id}
                    type="button"
                    aria-label={ACCENTS[id].label}
                    title={ACCENTS[id].label}
                    aria-pressed={value === id}
                    onClick={() => updateSettings({ accent: id })}
                    className={`press size-7 rounded-full border border-black/25 ${value === id ? "ring-2 ring-foreground ring-offset-2 ring-offset-card" : ""}`}
                    style={{ background: ACCENTS[id].fill }}
                />
            ))}
        </div>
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

    const parts = ["Appearance", onPhone() ? "Reading" : "Library folder", "Backup", "Updates", "About"];

    return (
        <div className="flex min-h-full">
            <div className="min-w-0 flex-1">
                <div className="mx-auto max-w-3xl px-4 py-4 md:px-9 md:py-7">
                    <PageTitle title="Settings" sub={version ? `OmniReader ${version} · works offline` : null} />
                    <div ref={cascade} className="mt-5 flex flex-col gap-3">
                        {narrow ? (
                            <section className={CARD}>
                                <button type="button" onClick={onStats} className="press flex min-h-12 w-full items-center justify-between px-3.5 text-[13px] font-semibold">
                                    Reading stats
                                    <ChevronRight size={16} className="text-faint" />
                                </button>
                            </section>
                        ) : null}
                        <Section title="Appearance">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <span className="text-[13px]">Theme</span>
                                <Segmented
                                    label="Theme"
                                    className="w-full max-w-[240px]"
                                    value={settings.theme}
                                    options={themes}
                                    onChange={(theme, e) => revealTheme(() => updateSettings({ theme }), pressPoint(e))}
                                />
                            </div>
                            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
                                <span className="text-[13px]">Accent</span>
                                <Swatches value={settings.accent} />
                            </div>
                            <p className="mt-3 text-[13px] text-muted-foreground">
                                The reader has its own themes. Open a book and tap the text settings button.
                            </p>
                        </Section>

                        {onPhone() ? (
                            <Section title="Reading">
                                <div className="flex items-center justify-between gap-3 text-[13px]">
                                    <span>Turn pages with the volume buttons</span>
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={settings.volumeKeys}
                                        aria-label="Turn pages with the volume buttons"
                                        onClick={() => updateSettings({ volumeKeys: !settings.volumeKeys })}
                                        className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors ${settings.volumeKeys ? "bg-primary" : "bg-border"}`}
                                    >
                                        <span
                                            className={`absolute left-[3px] top-[3px] size-4 rounded-full transition-[translate,background-color] ${
                                                settings.volumeKeys ? "translate-x-4 bg-primary-foreground" : "bg-white"
                                            }`}
                                        />
                                    </button>
                                </div>
                            </Section>
                        ) : (
                            <Section title="Library folder" badge={settings.watchFolder ? "Watching" : "Off"}>
                                <p className="mb-3 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                                    Pick a folder and any EPUB, PDF, CBZ or CBR files in it (and the folders inside) are added to your library
                                    when the app opens and when you come back to it. The originals stay where they are.
                                </p>
                                {settings.watchFolder ? (
                                    <p className="mb-3 inline-block break-all rounded-md border border-hairline bg-panel px-2 py-1 font-mono text-xs">
                                        {settings.watchFolder}
                                    </p>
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

                        <Section title="Backup" badge="JSON">
                            <p className="mb-3 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                                A backup holds your reading progress, statuses, bookmarks, highlights, reading time and settings, not the book
                                files. Restore it after adding the same books on another device.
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
            </div>
            <Outline parts={parts.map((p) => ({ id: p, label: p }))} />
        </div>
    );
}
