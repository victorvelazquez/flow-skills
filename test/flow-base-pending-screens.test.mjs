import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "scripts",
  "flow-base.mjs",
);

const PENDING_FILE = [
  "# Pantallas pendientes de revisión",
  "",
  "- [ ] `src/pages/home.tsx`",
  "- [x] `src/pages/done.tsx`",
  "- [ ] `src/pages/settings.tsx`",
  "- [ ] `src/pages/profile.tsx`",
  "",
].join("\n");

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

/** A clone on a feature branch whose `main` is up to date with `origin/main`, holding `files`. */
function repoOnFeatureBranch(t, files) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fb-pending-")));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const origin = path.join(base, "origin.git");
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  const work = path.join(base, "work");
  git(base, "clone", "-q", origin, work);
  for (const [file, content] of Object.entries({ "README.md": "init\n", ...files })) {
    fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    fs.writeFileSync(path.join(work, file), content);
  }
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "init");
  git(work, "push", "-q", "origin", "main");
  git(work, "checkout", "-q", "-b", "feature");
  return work;
}

function runDefault(cwd) {
  const result = spawnSync(process.execPath, [script, "--default"], { cwd, encoding: "utf8" });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

test("flow-base --default reports how many screens wait for review when .flow/ui.json exists", (t) => {
  const root = repoOnFeatureBranch(t, {
    ".flow/ui.json": "{}\n",
    "docs/PANTALLAS-PENDIENTES.md": PENDING_FILE,
  });

  const { status, json } = runDefault(root);

  assert.equal(status, 0);
  assert.equal(json.success, true);
  assert.equal(json.branch, "main");
  assert.deepEqual(json.pendingScreens, { path: "docs/PANTALLAS-PENDIENTES.md", count: 3 });
});

test("flow-base --default reads the pending screens from the pendingScreens key of .flow/ui.json", (t) => {
  const root = repoOnFeatureBranch(t, {
    ".flow/ui.json": '{"pendingScreens":"ui/pending.md"}\n',
    "ui/pending.md": PENDING_FILE,
  });

  const { json } = runDefault(root);

  assert.deepEqual(json.pendingScreens, { path: "ui/pending.md", count: 3 });
});

test("flow-base --default adds no pendingScreens without .flow/ui.json", (t) => {
  const root = repoOnFeatureBranch(t, { "docs/PANTALLAS-PENDIENTES.md": PENDING_FILE });

  const { status, json } = runDefault(root);

  assert.equal(status, 0);
  assert.equal(json.success, true);
  assert.equal("pendingScreens" in json, false);
});

test("flow-base --default adds no pendingScreens when no screen is pending", (t) => {
  const root = repoOnFeatureBranch(t, {
    ".flow/ui.json": "{}\n",
    "docs/PANTALLAS-PENDIENTES.md": "# Pantallas pendientes de revisión\n\n- [x] `src/pages/done.tsx`\n",
  });

  const { json } = runDefault(root);

  assert.equal("pendingScreens" in json, false);
});

test("flow-base --default with an invalid .flow/ui.json still succeeds and adds no pendingScreens", (t) => {
  const root = repoOnFeatureBranch(t, {
    ".flow/ui.json": "{ not json\n",
    "docs/PANTALLAS-PENDIENTES.md": PENDING_FILE,
  });

  const { status, json } = runDefault(root);

  assert.equal(status, 0);
  assert.equal(json.success, true);
  assert.equal(json.nextAction, "done");
  assert.equal("pendingScreens" in json, false);
});
