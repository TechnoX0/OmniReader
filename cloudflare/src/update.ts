// The update feed behind the app's "Update available" prompt.
//
// The code lives in a private GitHub repo, so its release files can't be downloaded without a login.
// This Worker holds a read-only GitHub token (a secret, never in the app) and answers for the repo:
//
//   GET /v1/app/latest.json     what the desktop updater reads (Tauri's manifest, links rewritten)
//   GET /v1/app/android.json    { version, notes, url } for the phone, which can't update itself
//   GET /v1/app/download/:id    redirects to a short-lived download link for one file of the release
//
// Nothing here is secret: it is the same installer anyone would be handed. The installers are signed,
// and the app refuses an update whose signature doesn't match the key built into it, so even a
// tampered feed can't push a bad build.

export interface UpdateConfig {
    /** "owner/name" of the repository that holds the releases. */
    repo?: string;
    /** A fine-grained token with read access to that repo's contents. */
    token?: string;
    /** Injectable so tests don't reach GitHub. */
    fetch: typeof fetch;
}

interface Asset {
    id: number;
    name: string;
}
interface Release {
    tag_name: string;
    body: string | null;
    published_at: string | null;
    assets: Asset[];
}

const CORS = { "access-control-allow-origin": "*" };

function reply(status: number, body: unknown, extra: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS, ...extra },
    });
}

const fail = (status: number, message: string) => reply(status, { error: "update_unavailable", message });

const github = (cfg: UpdateConfig, path: string, accept: string, init: RequestInit = {}) =>
    cfg.fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
        ...init,
        headers: {
            accept,
            authorization: `Bearer ${cfg.token}`,
            "user-agent": "omnireader-update-feed",
            "x-github-api-version": "2022-11-28",
        },
    });

/** "v1.2.3" and "1.2.3" both mean 1.2.3. */
export const versionOf = (tag: string): string => tag.replace(/^v/i, "");

async function latestRelease(cfg: UpdateConfig): Promise<Release | Response> {
    if (!cfg.repo || !cfg.token) return fail(503, "Updates aren't set up on this server.");
    let res: Response;
    try {
        res = await github(cfg, "/releases/latest", "application/vnd.github+json");
    } catch {
        return fail(502, "Couldn't reach GitHub.");
    }
    // No release yet is a normal state, not an error
    if (res.status === 404) return fail(404, "There is no release yet.");
    if (!res.ok) return fail(502, "GitHub didn't give the latest release.");
    return (await res.json()) as Release;
}

/** The app asks for a file by number; this keeps it to files of the newest release. */
const downloadUrl = (origin: string, asset: Asset) => `${origin}/v1/app/download/${asset.id}`;

async function manifest(release: Release, cfg: UpdateConfig, origin: string): Promise<Response> {
    const file = release.assets.find((a) => a.name === "latest.json");
    // The release is made when its build starts and the update file arrives when it ends, so for a
    // while the newest release has none. To the desktop updater 204 means "nothing new yet"; a 404
    // would show up as "couldn't reach the update server".
    if (!file) return new Response(null, { status: 204, headers: { "cache-control": "no-store", ...CORS } });
    const res = await github(cfg, `/releases/assets/${file.id}`, "application/octet-stream", { redirect: "follow" });
    if (!res.ok) return fail(502, "Couldn't read the update file.");

    const data = (await res.json()) as {
        platforms?: Record<string, { url: string; signature: string }>;
        [key: string]: unknown;
    };
    // The links GitHub wrote need a login; point each at this Worker instead
    for (const platform of Object.values(data.platforms ?? {})) {
        const name = decodeURIComponent(new URL(platform.url).pathname.split("/").pop() ?? "");
        const asset = release.assets.find((a) => a.name === name);
        if (asset) platform.url = downloadUrl(origin, asset);
    }
    return reply(200, data, { "cache-control": "public, max-age=60" });
}

function android(release: Release, origin: string): Response {
    const apk = release.assets.find((a) => a.name.toLowerCase().endsWith(".apk"));
    if (!apk) return fail(404, "This release has no Android app.");
    return reply(
        200,
        { version: versionOf(release.tag_name), notes: release.body ?? "", url: downloadUrl(origin, apk) },
        { "cache-control": "public, max-age=60" },
    );
}

async function download(release: Release, cfg: UpdateConfig, id: string): Promise<Response> {
    const asset = release.assets.find((a) => String(a.id) === id);
    if (!asset) return fail(404, "That file isn't part of the latest release.");
    // GitHub answers with a redirect to a short-lived link that needs no login; hand that to the app
    const res = await github(cfg, `/releases/assets/${asset.id}`, "application/octet-stream", { redirect: "manual" });
    const to = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !to) return fail(502, "Couldn't get the download link.");
    return new Response(null, { status: 302, headers: { location: to, "cache-control": "no-store", ...CORS } });
}

const ROUTE = /^\/v1\/app\/(latest\.json|android\.json|download\/(\d+))\/?$/;

/** Returns null for anything that isn't an update route, so the caller can carry on. */
export async function handleUpdate(req: Request, cfg: UpdateConfig): Promise<Response | null> {
    const url = new URL(req.url);
    const route = ROUTE.exec(url.pathname);
    if (!route) return null;
    if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "GET" } });
    }
    if (req.method !== "GET") return fail(405, "That isn't supported here.");

    const release = await latestRelease(cfg);
    if (release instanceof Response) return release;

    const [, what, id] = route;
    if (what === "latest.json") return manifest(release, cfg, url.origin);
    if (what === "android.json") return android(release, url.origin);
    return download(release, cfg, id);
}
