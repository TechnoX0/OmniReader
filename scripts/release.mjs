// Publishes a new version in one command:
//
//   npm run release -- patch        0.1.3 -> 0.1.4   (a fix)
//   npm run release -- minor        0.1.3 -> 0.2.0   (a feature)
//   npm run release -- major        0.1.3 -> 1.0.0
//   npm run release -- 0.2.0        an exact version
//   npm run release -- patch --dry  show what would happen, change nothing
//
// It sets the version everywhere, commits it, tags it and pushes the branch and the tag. The tag
// starts the Release workflow on GitHub (see .github/workflows/release.yml).
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const what = args.find((a) => !a.startsWith("--"));

const fail = (message) => {
    console.error(`\n${message}\n`);
    process.exit(1);
};
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();

if (!what) fail("Say what to release: patch, minor, major, or a version like 0.2.0.");

const current = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const [major, minor, patch] = current.split(".").map(Number);
const version =
    what === "patch" ? `${major}.${minor}.${patch + 1}`
    : what === "minor" ? `${major}.${minor + 1}.0`
    : what === "major" ? `${major + 1}.0.0`
    : what.replace(/^v/i, "");

if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`"${what}" isn't patch, minor, major or a version like 0.2.0.`);

const newer = (a, b) => {
    const [x, y] = [a, b].map((v) => v.split(".").map(Number));
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
};
if (!newer(version, current)) fail(`${version} isn't higher than the current ${current}; the updater would never offer it.`);

const tag = `v${version}`;
const branch = git("rev-parse", "--abbrev-ref", "HEAD");
if (git("status", "--porcelain")) fail("There are uncommitted changes. Commit or stash them first, so the release only contains finished work.");
if (git("tag", "--list", tag)) fail(`The tag ${tag} already exists.`);
if (branch === "HEAD") fail("You're not on a branch.");

console.log(`\nRelease ${current} -> ${version} from branch "${branch}" (tag ${tag})`);
if (dry) {
    console.log("Dry run: nothing changed.\n");
    process.exit(0);
}

const run = (cmd, ...a) => {
    const r = spawnSync(cmd, a, { cwd: root, stdio: "inherit" });
    if (r.status !== 0) fail(`"${[cmd, ...a].join(" ")}" failed, so the release stopped. Nothing was pushed.`);
};

run("node", "scripts/set-version.mjs", version);
run("git", "add", "package.json", "src-tauri/tauri.conf.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock");
run("git", "commit", "-m", `Version ${version}`);
run("git", "tag", tag);
run("git", "push", "origin", branch, tag);

console.log(`\nPushed ${tag}. Watch the build under the repository's Actions tab; it takes about 20 minutes.\n`);
