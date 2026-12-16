import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand } from "../scripts/lib/run-command.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// FS57a: these files used to carry their own copy of the git wrapper.
const FORMER_COPIES = [
  "scripts/flow-commit.mjs",
  "scripts/flow-refactor.mjs",
  "scripts/flow-pr.mjs",
  "scripts/lib/diff-size.mjs",
  "scripts/lib/flow-pr-diff-rules.mjs",
  "scripts/lib/git-scope.mjs",
  "scripts/lib/flow-pr-executor.mjs",
  "scripts/lib/flow-pr-inspection.mjs",
];

test("the former copies spawn processes only through runCommand", () => {
  for (const file of FORMER_COPIES) {
    const source = fs.readFileSync(path.join(root, file), "utf8");

    assert.doesNotMatch(source, /\bspawnSync\b/, `${file} still calls spawnSync itself`);
    assert.match(source, /from "\.{1,2}\/(lib\/)?run-command\.mjs"/, `${file} does not import runCommand`);
  }
});

test("runCommand reports a successful command with its output", () => {
  const result = runCommand(process.execPath, ["-e", "process.stdout.write('out'); process.stderr.write('err')"]);

  assert.deepEqual(result, { ok: true, stdout: "out", stderr: "err", status: 0, signal: null, error: null });
});

test("runCommand reports a failing command without throwing", () => {
  const result = runCommand(process.execPath, ["-e", "process.exit(3)"]);

  assert.equal(result.ok, false);
  assert.equal(result.status, 3);
  assert.equal(result.stdout, "");
});

test("runCommand passes cwd, env and input to the child", () => {
  const script = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write([process.cwd(),process.env.FS57_PROBE,s].join('|')))";

  const result = runCommand(process.execPath, ["-e", script], {
    cwd: root,
    env: { ...process.env, FS57_PROBE: "probe" },
    input: "piped",
  });

  assert.equal(result.stdout, `${root}|probe|piped`);
});

test("runCommand surfaces the spawn error message when the program does not exist", () => {
  const result = runCommand("fs57-program-that-does-not-exist", []);

  assert.equal(result.ok, false);
  assert.equal(result.status, null);
  assert.ok(result.error);
  assert.equal(result.stderr, result.error.message);
});

test("runCommand never goes through a shell", () => {
  const result = runCommand(process.execPath, ["-e", "process.stdout.write(process.argv[1])", "$(echo injected)"]);

  assert.equal(result.stdout, "$(echo injected)");
});
