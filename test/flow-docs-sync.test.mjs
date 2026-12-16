import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS58: scripts/flow-docs-sync.mjs snapshots the codebase, stores it as the docs cache and says which
// documents a later change touches.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-docs-sync.mjs");
const CACHE = path.join(".flow-skills", "cache", "docs-analysis.json");

function project(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-docs-sync-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) write(root, name, text);
  return root;
}

function write(root, name, text) {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), text);
}

function run(cwd, args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  return { status: result.status, stderr: result.stderr, stdout: result.stdout };
}

function json(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("--snapshot lists the exported components and the test files", (t) => {
  const root = project(t, {
    "src/Button.tsx": "export default function Button() { return null; }\n",
    "src/helper.tsx": "const x = 1;\n",
    "src/Button.test.tsx": "export const a = 1;\n",
  });

  const snapshot = json(run(root, ["--snapshot"]));

  assert.deepEqual(
    snapshot.components.map((component) => component.name),
    ["Button"],
  );
  assert.deepEqual(snapshot._testFiles, ["src/Button.test.tsx"]);
  assert.equal(fs.existsSync(path.join(root, CACHE)), false);
});

test("--diff without a cache asks for a full sync", (t) => {
  const root = project(t, { "src/Button.tsx": "export default function Button() {}\n" });

  const diff = json(run(root, ["--diff"]));

  assert.equal(diff.cacheExists, false);
  assert.ok(diff.changed.some((entry) => entry.file === "docs/components.md"));
  assert.deepEqual(diff.unchanged, []);
});

test("--update-cache stores the snapshot and --diff then reports only the new component", (t) => {
  const root = project(t, { "src/Button.tsx": "export default function Button() {}\n" });

  const update = json(run(root, ["--update-cache"]));
  write(root, "src/Card.tsx", "export function Card() {}\n");
  const diff = json(run(root, ["--diff"]));

  assert.deepEqual([update.ok, update.written, update.components], [true, ".flow-skills/cache/docs-analysis.json", 1]);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(root, CACHE), "utf8")).components,
    [{ name: "Button", path: "src/Button.tsx" }],
  );
  const components = diff.changed.find((entry) => entry.file === "docs/components.md");
  assert.deepEqual(components.changes, ["+1 components: Card"]);
  assert.ok(diff.unchanged.includes("docs/styling.md"));
});

test("without a mode it prints the usage and exits 1", (t) => {
  const root = project(t, {});

  const result = run(root, []);

  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^Usage:\n {2}node flow-docs-sync\.mjs --auto \[--dry-run\]/);
});
