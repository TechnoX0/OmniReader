# OmniReader update feed

A tiny Cloudflare Worker that tells the app when a new version exists. It stores nothing.

The code is in a **private** GitHub repo, whose release files can't be downloaded without a login. So the Worker
reads them with a read-only token and hands the app a link. The token stays on Cloudflare; it is never in the app.

```
you push a tag  ->  GitHub Actions builds + signs  ->  a GitHub Release
                                                           |
   app: "Update available"  <-  this Worker (read-only token)
```

Every installer is signed, and the app refuses one whose signature doesn't match the key built into it, so even a
tampered feed can't push a bad build.

| Request | Meaning |
|---|---|
| `GET /v1/app/latest.json` | What the desktop updater reads: Tauri's manifest, with the download links pointed at this Worker. `204` while a release is still being built. |
| `GET /v1/app/android.json` | `{ version, notes, url }` for a phone, which downloads the APK and opens the system installer. |
| `GET /v1/app/download/:id` | A short-lived redirect to one file of the latest release. |

## Setting it up (once)

You need the free Cloudflare account you already use for OmniApp. Nothing here needs a card.

**1. Sign in and publish the Worker.**

```powershell
cd cloudflare
npm install
npx wrangler login
npx wrangler deploy
```

The first deploy prints the address, `https://omnireader-updates.<your-name>.workers.dev`. The app expects
`omnireader-updates.meroypaul.workers.dev`; if yours differs, change `FEED` in `src/lib/update.ts` and `endpoints`
in `src-tauri/tauri.conf.json`.

**2. A read-only GitHub token for the Worker.** GitHub: Settings → Developer settings → Personal access tokens →
Fine-grained tokens → Generate new token. Choose *Only select repositories* → `OmniReader`, and under Repository
permissions set **Contents: Read-only** (nothing else). Pick the longest expiry offered and put the date in your
calendar: when it expires, updates quietly stop until you make a new one. Give it to the Worker:

```powershell
npx wrangler secret put GITHUB_TOKEN
```

(`GITHUB_REPO` in `wrangler.jsonc` already names `TechnoX0/OmniReader`.)

**3. Two secrets in the GitHub repo.** Repo → Settings → Secrets and variables → Actions → New repository secret.
These copy the value to the clipboard so you can paste it:

`TAURI_SIGNING_PRIVATE_KEY`, the update key:

```powershell
Get-Content "$env:USERPROFILE\.omnireader-signing\omnireader-updater.key" -Raw | Set-Clipboard
```

`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, its password:

```powershell
Get-Content "$env:USERPROFILE\.omnireader-signing\omnireader-updater.password" -Raw | Set-Clipboard
```

**4. Back up `%USERPROFILE%\.omnireader-signing\`.** Lose the update key and installed copies can never accept another
update; you would reinstall by hand.

## Releasing a version

```powershell
npm run release -- patch
```

That raises the version everywhere, commits it, tags it and pushes. The tag starts the Release workflow, and about 10 to
20 minutes later the release appears on GitHub. Open apps check a few seconds after starting and every 6 hours.
See [docs/releasing.md](../docs/releasing.md).

## Working on it

```powershell
npm test           # the feed's tests, with GitHub faked
npm run typecheck
```
