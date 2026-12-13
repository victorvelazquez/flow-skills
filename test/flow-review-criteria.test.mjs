import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS41: /flow-review --prepare --since <base> tells the /flow-pr and /flow-ship prompts which acceptance criteria
// the criteria gate will ask evidence for, so they launch the flow-review agent only when there is something to judge.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const flowReviewScript = path.join(root, "scripts", "flow-review.mjs");

function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
function write(dir, file, content) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}
const roadmap = (estado) => `# Roadmap\n\n| ID | Entrega | Depende de | Estado | Notas |\n| --- | --- | --- | --- | --- |\n| FX9 | Algo | — | ${estado} | — |\n`;
const ficha = "# FX9\n\n## Criterios\n\n- C1 — loads (evidencia: prueba)\n- C2 — shows it (evidencia: paso manual)\n";

// main with the roadmap and the ficha, then `branch` with one more commit.
function taskRepo({ branch = "feat/FX9-demo", estado = "Pendiente" } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "frvc-")));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "package.json", "{\"name\":\"x\"}\n");
  write(dir, "docs/ROADMAP.md", roadmap(estado));
  write(dir, "odd/tasks/FX9.md", ficha);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", branch);
  write(dir, "src/a.js", "export const a = 1;\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: a");
  return { dir, base };
}
function prepare(repo, ...args) {
  const result = spawnSync(process.execPath, [flowReviewScript, "--prepare", ...args], { cwd: repo.dir, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}
const stored = (repo) => JSON.parse(fs.readFileSync(path.join(repo.dir, ".git", "flow", "review-evidence.json"), "utf8"));

test("prepare --since lists the task's acceptance criteria from the branch name, its ficha and its C# items", () => {
  const repo = taskRepo();

  const out = prepare(repo, "--since", repo.base);

  assert.deepEqual(out.criteria, { status: "COVERED", reason: null, task: "FX9", ficha: "odd/tasks/FX9.md", criteria: ["C1", "C2"] });
  assert.equal("criteria" in stored(repo), false, "the criteria are reported, never stored with the review");
});

test("prepare without a base, without a task ID or for a row already Completada reports UNCOVERED with the reason", () => {
  const repo = taskRepo();
  assert.deepEqual(prepare(repo).criteria, { status: "UNCOVERED", reason: "no-base", task: null, ficha: null, criteria: [] });

  const noId = taskRepo({ branch: "feat/demo" });
  assert.deepEqual(prepare(noId, "--since", noId.base).criteria, { status: "UNCOVERED", reason: "no-task-id", task: null, ficha: null, criteria: [] });

  const done = taskRepo({ estado: "Completada" });
  assert.equal(prepare(done, "--since", done.base).criteria.reason, "completed-before");
});
