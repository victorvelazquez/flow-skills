import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS58: scripts/flow-playbook-compare.mjs finds the playbook (CLI flag, then .flow/playbook.json, then
// FLOW_PLAYBOOK_PATH) and lists its Markdown documents as advisory candidates.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-playbook-compare.mjs");

function workspace(t, files = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-playbook-compare-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

function run(cwd, args = [], env = {}) {
  const { FLOW_PLAYBOOK_PATH, ...inherited } = process.env;
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...inherited, ...env },
  });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

test("without any configured playbook it reports unavailable", (t) => {
  const root = workspace(t);

  const result = run(root);

  assert.equal(result.status, 0);
  assert.deepEqual(result.json, {
    schema: "flow-playbook-compare/v1",
    ok: true,
    availability: "unavailable",
    source: null,
    candidates: [],
  });
});

test("the CLI path lists only the Markdown documents, sorted", (t) => {
  const root = workspace(t, { "pb/z.md": "", "pb/a.md": "", "pb/notes.txt": "", "pb/sub/b.md": "" });

  const result = run(root, ["--playbook-path", "pb"]);

  assert.equal(result.status, 0);
  assert.equal(result.json.source, "cli");
  assert.equal(result.json.playbookPath, path.join(root, "pb"));
  assert.deepEqual(
    result.json.candidates.map((candidate) => candidate.path),
    ["a.md", "z.md"],
  );
  assert.deepEqual(result.json.candidates[0], { path: "a.md", kind: "playbook-document", advisory: true });
});

test("the config file wins over the environment and the CLI wins over both", (t) => {
  const root = workspace(t, {
    ".flow/playbook.json": JSON.stringify({ playbookPath: "from-file" }),
    "from-file/f.md": "",
    "from-cli/c.md": "",
    "from-env/e.md": "",
  });
  const env = { FLOW_PLAYBOOK_PATH: path.join(root, "from-env") };

  const fromFile = run(root, [], env);
  const fromCli = run(root, ["--playbook-path", "from-cli"], env);

  assert.deepEqual([fromFile.json.source, fromFile.json.candidates[0].path], ["file", "f.md"]);
  assert.deepEqual([fromCli.json.source, fromCli.json.candidates[0].path], ["cli", "c.md"]);
});

test("an invalid or missing playbook path fails with its reason", (t) => {
  const root = workspace(t, { "file.md": "" });

  const empty = run(root, ["--playbook-path"]);
  const notDirectory = run(root, ["--playbook-path", "file.md"]);
  const fromEnv = run(root, [], { FLOW_PLAYBOOK_PATH: "nowhere" });

  assert.deepEqual([empty.status, empty.json.reason], [1, "playbook-path-invalid"]);
  assert.deepEqual([notDirectory.status, notDirectory.json.reason], [1, "playbook-path-not-directory"]);
  assert.deepEqual(
    [fromEnv.status, fromEnv.json.source, fromEnv.json.availability],
    [1, "environment", "invalid"],
  );
});
