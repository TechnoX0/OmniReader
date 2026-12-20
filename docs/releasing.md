# Releasing and updates

How a new version gets from your computer to your devices. The repository stays **private**; there is no second repository.

```
you push a tag  ─▶  GitHub Actions builds + signs  ─▶  a GitHub Release (private)
                                                              │ read with a read-only token
   the app: "Update available"  ◀──────  your Cloudflare Worker (omnireader-updates)
```

| Piece | File |
|---|---|
| The build and publish workflow | [.github/workflows/release.yml](../.github/workflows/release.yml) |
| The update feed | [cloudflare/src/update.ts](../cloudflare/src/update.ts) |
| The app side (checking, the notice, Settings → Updates) | [src/lib/update.ts](../src/lib/update.ts), [src/components/UpdateRunner.tsx](../src/components/UpdateRunner.tsx), [src/components/Settings.tsx](../src/components/Settings.tsx) |
| Keeping the version number in step | [scripts/set-version.mjs](../scripts/set-version.mjs) |

One-time setup (Worker, the read-only token, the two GitHub secrets, the key backup) is in [cloudflare/README.md](../cloudflare/README.md).

## Publishing a version

Commit your work first (the command refuses to run with uncommitted changes), then:

```powershell
npm run release -- patch
```

Use `patch` for a fix (0.1.3 to 0.1.4), `minor` for a feature (to 0.2.0), `major` for a big change, or an exact number such as `0.5.0`.
Add `--dry` to see what it would do without changing anything.

It refuses a version that isn't higher than the current one (the updater would never offer it) and a tag that already exists.
The version lives in `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`.

The tag starts the **Release** workflow (watch it under the repository's *Actions* tab):

1. **release** creates the GitHub Release first, with notes (your commit messages since the previous tag).
2. **windows** builds the `.exe` installer, signs the update file and attaches both, with `latest.json`.

### Why a second workflow keeps caches warm

GitHub only lets a tag run reuse caches made on the **default branch**, so the Release workflow can't save a cache for itself.
[.github/workflows/cache.yml](../.github/workflows/cache.yml) does it on `main`, whenever `Cargo.toml` or `Cargo.lock` change and weekly.
It only helps once your work is on `main`.

## How "Update available" works

- A few seconds after the app opens, and every six hours, it asks the Worker `GET /v1/app/latest.json`.
- The Worker reads the latest release from GitHub with the read-only token and rewrites the download links to point at itself.
- The app downloads the signed installer, verifies its signature against the public key built into the app (`plugins.updater.pubkey` in `src-tauri/tauri.conf.json`), installs it quietly and restarts. A wrong signature is refused.
- Settings → Updates has a **Check for updates** button for doing it on demand.
- **Phones don't update themselves yet.** Android needs its own signing key and an installer bridge; that comes with the Android release flow.

## The first install

Copies installed before the updater existed can't update themselves. Install the first release by hand (the installer from the GitHub Release);
from then on updates are automatic. A good first test is to publish a throwaway version, install it, publish the next one, and watch the old one offer it.

## Building on your own PC

Because updates are signed, `npm run tauri build` wants the update key:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.omnireader-signing\omnireader-updater.key" -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = Get-Content "$env:USERPROFILE\.omnireader-signing\omnireader-updater.password" -Raw
npm run tauri build
```

or skip the update files:

```powershell
npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

`npm run tauri dev` is not affected.
