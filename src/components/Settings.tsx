import { useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { api, errorMessage } from "@/lib/api";
import { applySettings, getSettings, updateSettings, useSettings, type AppTheme } from "@/lib/settings";
import {
    canSelfUpdate,
    checkFailureText,
    checkForUpdate,
    currentVersion,
    installFailureText,
    type AvailableUpdate,
} from "@/lib/update";
import { Chip, GhostButton, PageTitle, PrimaryButton } from "./ui";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="border-t border-hairline py-5">
            <h2 className="mb-3 text-xs text-faint">{title}</h2>
            {children}
        </section>
    );
}

export function Settings({ onChanged }: { onChanged: () => void }) {
    const settings = useSettings();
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
        setUpdateMessage("Installing. The app will restart by itself.");
        try {
            await found.install();
        } catch {
            setInstalling(false);
            setUpdateMessage(installFailureText());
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
        <div className="page-in mx-auto max-w-3xl px-5 py-6 md:px-8 md:py-8">
            <PageTitle title="Settings" />
            <div className="mt-6">
                <Section title="Appearance">
                    <div className="flex gap-1">
                        {themes.map((t) => (
                            <Chip key={t.id} active={settings.theme === t.id} onClick={() => updateSettings({ theme: t.id })}>
                                {t.label}
                            </Chip>
                        ))}
                    </div>
                    <p className="mt-2 text-[13px] text-muted-foreground">
                        The reader has its own themes. Open a book and tap the text settings button.
                    </p>
                </Section>

                <Section title="Backup">
                    <p className="mb-3 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                        A backup holds your reading progress, statuses, bookmarks and settings, not the book files.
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
                    {canSelfUpdate() ? (
                        <>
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
                        </>
                    ) : (
                        <p className="text-[13px] text-muted-foreground">
                            Phone updates aren't built in yet. Install the newest version by hand for now.
                        </p>
                    )}
                </Section>

                <Section title="About">
                    <p className="text-[13px] text-muted-foreground">
                        OmniReader {version} · reads EPUB books and CBZ comics, offline.
                    </p>
                </Section>
            </div>
        </div>
    );
}
