import { test } from "node:test";
import assert from "node:assert/strict";
import { handleUpdate, versionOf, type UpdateConfig } from "./update.ts";

const ORIGIN = "https://feed.example.workers.dev";
const SIGNED = "https://objects.example.com/signed-link?sig=abc";

const RELEASE = {
    tag_name: "v0.2.0",
    body: "Faster pages",
    published_at: "2026-11-24T00:00:00Z",
    assets: [
        { id: 11, name: "latest.json" },
        { id: 12, name: "omnireader_0.2.0_x64-setup.exe" },
        { id: 13, name: "omnireader_0.2.0_x64-setup.exe.sig" },
        { id: 14, name: "omnireader-0.2.0.apk" },
    ],
};

const LATEST = {
    version: "0.2.0",
    notes: "Faster pages",
    pub_date: "2026-11-24T00:00:00Z",
    platforms: {
        "windows-x86_64": {
            signature: "SIG",
            url: "https://github.com/TechnoX0/OmniReader/releases/download/v0.2.0/omnireader_0.2.0_x64-setup.exe",
        },
    },
};

const seen: { url: string; auth: string | null; accept: string | null; redirect?: string }[] = [];

function feed(overrides: Partial<Record<string, () => Response>> = {}): UpdateConfig {
    seen.length = 0;
    return {
        repo: "TechnoX0/OmniReader",
        token: "read-only-token",
        fetch: (async (input: string, init?: RequestInit) => {
            const headers = new Headers(init?.headers);
            seen.push({ url: input, auth: headers.get("authorization"), accept: headers.get("accept"), redirect: init?.redirect });
            const path = input.replace("https://api.github.com/repos/TechnoX0/OmniReader", "");
            const hit = overrides[path];
            if (hit) return hit();
            if (path === "/releases/latest") return Response.json(RELEASE);
            if (path === "/releases/assets/11") return Response.json(LATEST);
            if (path === "/releases/assets/12") return new Response(null, { status: 302, headers: { location: SIGNED } });
            return new Response("no", { status: 404 });
        }) as typeof fetch,
    };
}

const get = (path: string, cfg: UpdateConfig, method = "GET") =>
    handleUpdate(new Request(ORIGIN + path, { method }), cfg);

test("versionOf drops a leading v", () => {
    assert.equal(versionOf("v1.2.3"), "1.2.3");
    assert.equal(versionOf("1.2.3"), "1.2.3");
});

test("other paths are left to the caller", async () => {
    assert.equal(await get("/v1/vaults/x", feed()), null);
});

test("the manifest points every file at this Worker, signatures untouched", async () => {
    const res = (await get("/v1/app/latest.json", feed()))!;
    assert.equal(res.status, 200);
    const body = (await res.json()) as typeof LATEST;
    assert.equal(body.version, "0.2.0");
    assert.equal(body.platforms["windows-x86_64"].signature, "SIG");
    assert.equal(body.platforms["windows-x86_64"].url, `${ORIGIN}/v1/app/download/12`);
    // GitHub is only ever asked with the token, which the app never sees
    assert.ok(seen.every((r) => r.auth === "Bearer read-only-token"));
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
});

test("the phone gets the version, notes and APK link", async () => {
    const res = (await get("/v1/app/android.json", feed()))!;
    assert.deepEqual(await res.json(), { version: "0.2.0", notes: "Faster pages", url: `${ORIGIN}/v1/app/download/14` });
});

test("a download redirects to GitHub's short-lived link without leaking the token", async () => {
    const res = (await get("/v1/app/download/12", feed()))!;
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), SIGNED);
    const asked = seen.find((r) => r.url.endsWith("/releases/assets/12"))!;
    assert.equal(asked.accept, "application/octet-stream");
    assert.equal(asked.redirect, "manual");
});

test("only files of the latest release can be downloaded", async () => {
    const res = (await get("/v1/app/download/999", feed()))!;
    assert.equal(res.status, 404);
    assert.ok(!seen.some((r) => r.url.endsWith("/releases/assets/999")));
});

test("no release yet is a quiet 404", async () => {
    const res = (await get("/v1/app/latest.json", feed({ "/releases/latest": () => new Response("{}", { status: 404 }) })))!;
    assert.equal(res.status, 404);
});

test("a release still being built has no update file yet, which is not an error", async () => {
    const building = feed({ "/releases/latest": () => Response.json({ ...RELEASE, assets: [] }) });
    const res = (await get("/v1/app/latest.json", building))!;
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("cache-control"), "no-store");
});

test("a release without an APK says so for the phone", async () => {
    const cfg = feed({ "/releases/latest": () => Response.json({ ...RELEASE, assets: RELEASE.assets.slice(0, 3) }) });
    assert.equal((await get("/v1/app/android.json", cfg))!.status, 404);
});

test("without a token configured nothing is served", async () => {
    const res = (await get("/v1/app/latest.json", { ...feed(), token: undefined }))!;
    assert.equal(res.status, 503);
});

test("GitHub being down is a 502, not a crash", async () => {
    const cfg = feed();
    cfg.fetch = (async () => {
        throw new Error("offline");
    }) as typeof fetch;
    assert.equal((await get("/v1/app/android.json", cfg))!.status, 502);
});

test("only GET works, and OPTIONS answers the browser's check", async () => {
    assert.equal((await get("/v1/app/latest.json", feed(), "POST"))!.status, 405);
    assert.equal((await get("/v1/app/android.json", feed(), "OPTIONS"))!.status, 204);
});
