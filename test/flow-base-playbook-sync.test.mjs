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

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function commitFiles(cwd, files, message) {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), content);
  }
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", message);
}

/**
 * A clone sitting on a finished feature branch whose local `main` is behind
 * `origin/main` by one commit (the merged PR) that adds `mergedFiles`.
 */
function repoBehindMergedPr(initialFiles, mergedFiles) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fb-playbook-")));
  const origin = path.join(base, "origin.git");
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  const work = path.join(base, "work");
  git(base, "clone", "-q", origin, work);
  commitFiles(work, { "README.md": "init\n", ...initialFiles }, "init");
  git(work, "push", "-q", "origin", "main");
  const other = path.join(base, "other");
  git(base, "clone", "-q", origin, other);
  commitFiles(other, mergedFiles, "feat: merged pull request");
  git(other, "push", "-q", "origin", "main");
  git(work, "checkout", "-q", "-b", "feature");
  return work;
}

function runDefault(cwd) {
  const result = spawnSync(process.execPath, [script, "--default"], { cwd, encoding: "utf8" });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

test("flow-base --default suggests flow-playbook-sync when the merged PR changed dependencies", () => {
  const root = repoBehindMergedPr({}, {
    "package.json": '{"dependencies":{"zod":"^3.0.0"}}\n',
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
  });

  const { status, json } = runDefault(root);

  assert.equal(status, 0);
  assert.equal(json.success, true);
  assert.equal(json.updated, true);
  assert.deepEqual(json.playbookSync, {
    status: "SUGGEST",
    command: "/flow-playbook-sync",
    signals: {
      dependencies: ["package.json", "pnpm-lock.yaml"],
      infrastructure: [],
      patterns: [],
    },
    uncovered: [],
  });
});

test("flow-base --default suggests flow-playbook-sync when the merged PR changed infrastructure and patterns", () => {
  const root = repoBehindMergedPr({ "package.json": "{}\n" }, {
    ".github/workflows/ci.yml": "name: ci\n",
    "prisma/schema.prisma": "model A { id Int @id }\n",
    "docs/adr/0002-cache.md": "# ADR\n",
    "src/app.ts": "export {};\n",
  });

  const { json } = runDefault(root);

  assert.equal(json.playbookSync.status, "SUGGEST");
  assert.deepEqual(json.playbookSync.signals, {
    dependencies: [],
    infrastructure: [".github/workflows/ci.yml", "prisma/schema.prisma"],
    patterns: ["docs/adr/0002-cache.md"],
  });
});

test("flow-base --default does not suggest flow-playbook-sync when the merged PR only changed code", () => {
  const root = repoBehindMergedPr({ "package.json": "{}\n" }, { "src/app.ts": "export {};\n" });

  const { json } = runDefault(root);

  assert.equal(json.updated, true);
  assert.deepEqual(json.playbookSync, {
    status: "NO_SIGNAL",
    command: "/flow-playbook-sync",
    signals: { dependencies: [], infrastructure: [], patterns: [] },
    uncovered: [],
  });
});

test("flow-base --default reports dependencies and infrastructure as uncovered when no pack knows the project", () => {
  const root = repoBehindMergedPr({}, {
    "App.csproj": "<Project />\n",
    ".agent/rules/playbook.md": "# rules\n",
  });

  const { json } = runDefault(root);

  assert.equal(json.playbookSync.status, "SUGGEST");
  assert.deepEqual(json.playbookSync.signals, {
    dependencies: [],
    infrastructure: [],
    patterns: [".agent/rules/playbook.md"],
  });
  assert.deepEqual(json.playbookSync.uncovered, ["dependencies", "infrastructure"]);
});

test("flow-base --default without a pull keeps its previous output and adds no playbookSync", () => {
  const root = repoBehindMergedPr({}, { "package.json": "{}\n" });
  git(root, "checkout", "-q", "main");
  git(root, "fetch", "-q", "origin");
  git(root, "merge", "-q", "--ff-only", "origin/main");
  git(root, "checkout", "-q", "feature");

  const { status, json } = runDefault(root);

  assert.equal(status, 0);
  assert.equal(json.updated, false);
  assert.equal("playbookSync" in json, false);
  assert.deepEqual(Object.keys(json), [
    "success", "mode", "dryRun", "requestedBranch", "branch", "type", "fetched",
    "trackingConfigured", "ahead", "behind", "updated", "updateStrategy", "nextAction",
  ]);
});
