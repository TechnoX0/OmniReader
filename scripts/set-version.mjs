// Sets the app's version everywhere it lives, so the copies can't disagree:
//
//   node scripts/set-version.mjs 0.2.0      (or: npm run set-version -- 0.2.0)
//
// The updater compares the installed version with the newest release, so the number inside a build
// has to be the release's number. The release workflow runs this from the tag name ("v0.2.0").
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const version = (process.argv[2] ?? "").replace(/^v/i, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) {
    console.error('Give a version like 0.2.0 (or the tag, "v0.2.0").');
    process.exit(1);
}

/** Rewrites one file, keeping its line endings, and says if nothing matched. */
function update(file, pattern, replacement) {
    const path = join(root, file);
    const text = readFileSync(path, "utf8");
    const next = text.replace(pattern, replacement);
    if (next === text && !pattern.test(text)) throw new Error(`No version found in ${file}.`);
    writeFileSync(path, next);
    console.log(`${file} -> ${version}`);
}

update("package.json", /("version":\s*")[^"]+(")/, `$1${version}$2`);
update("src-tauri/tauri.conf.json", /("version":\s*")[^"]+(")/, `$1${version}$2`);
// Only the package's own version: the first `version = "..."` line, under [package]
update("src-tauri/Cargo.toml", /^(version\s*=\s*")[^"]+(")/m, `$1${version}$2`);
// The lock file records it too; Cargo would rewrite it on the next build and leave the tree dirty
update("src-tauri/Cargo.lock", /(name = "omnireader"\r?\nversion = ")[^"]+(")/, `$1${version}$2`);
