import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { branchTotal, sizeGate, withoutSize, withSize } from "../scripts/lib/diff-size.mjs";
import { ContractError, validateIntent } from "../scripts/lib/flow-pr-contracts.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const flowPr = path.join(root, "scripts", "flow-pr.mjs");
const flowCommit = path.join(root, "scripts", "flow-commit.mjs");

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
function write(dir, file, content) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}
const temp = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
const lines = (count, text = "x") => Array.from({ length: count }, (_, i) => `${text}${i}\n`).join("");

// main with one commit (plus `files`), then a task branch.
function branchRepo(files = {}) {
  const dir = temp("fpsz-");
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# x\n");
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", "feat/demo");
  return { dir, base, head: () => git(dir, "rev-parse", "HEAD") };
}
function commit(repo, files, removed = []) {
  for (const [file, content] of Object.entries(files)) write(repo.dir, file, content);
  for (const file of removed) fs.rmSync(path.join(repo.dir, file));
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "feat: change");
}
function gate(repo, sizeException = null) {
  return sizeGate({ root: repo.dir, baseOid: repo.base, headOid: repo.head(), sizeException });
}
function gateError(repo, sizeException = null) {
  try {
    gate(repo, sizeException);
  } catch (error) {
    return error;
  }
  assert.fail("the size gate did not block");
}

// ─── The gate: limits ────────────────────────────────────────────────────────

for (const [count, status] of [
  [450, "OK"],
  [451, "WARN"],
  [600, "WARN"],
]) {
  test(`${count} handwritten lines give ${status}`, () => {
    const repo = branchRepo();
    commit(repo, { "src/a.js": lines(count) });
    const size = gate(repo);
    assert.equal(size.status, status);
    assert.equal(size.total, count);
    assert.equal(size.added, count);
    assert.equal(size.deleted, 0);
    assert.deepEqual(size.limits, { warn: 450, block: 600 });
    assert.equal(size.head, repo.head());
    assert.equal(size.exception, null);
  });
}

test("601 handwritten lines block with size-exceeded", () => {
  const repo = branchRepo();
  commit(repo, { "src/a.js": lines(601) });
  const error = gateError(repo);
  assert.equal(error.code, "size-exceeded");
  assert.match(error.message, /601 handwritten lines/);
  assert.match(error.message, /600/);
  assert.match(error.message, /sizeException/);
});

test("deleted lines count toward the total", () => {
  const repo = branchRepo({ "src/old.js": lines(300) });
  commit(repo, { "src/new.js": lines(301) }, ["src/old.js"]);
  assert.equal(gateError(repo).code, "size-exceeded");
});

test("lockfiles, generated files, tests and .NET artifacts are not counted", () => {
  const repo = branchRepo();
  const big = lines(700);
  commit(repo, {
    "src/a.js": lines(10),
    "package-lock.json": big,
    "pnpm-lock.yaml": big,
    "packages.lock.json": big,
    "dist/app.js": big,
    "app.min.js": big,
    "test/a.test.mjs": big,
    "src/b.spec.ts": big,
    "src/Form1.Designer.cs": big,
    "Migrations/AppDbContextModelSnapshot.cs": big,
    "Api/bin/Debug/x.txt": big,
    "Api/obj/project.assets.json": big,
  });
  const size = gate(repo);
  assert.equal(size.status, "OK");
  assert.equal(size.total, 10);
  assert.deepEqual(size.excluded, [
    "Api/bin/Debug/x.txt",
    "Api/obj/project.assets.json",
    "Migrations/AppDbContextModelSnapshot.cs",
    "app.min.js",
    "dist/app.js",
    "package-lock.json",
    "packages.lock.json",
    "pnpm-lock.yaml",
    "src/Form1.Designer.cs",
    "src/b.spec.ts",
    "test/a.test.mjs",
  ]);
});

test(".flow/size.json adds patterns to the exclusion list", () => {
  const repo = branchRepo();
  commit(repo, {
    ".flow/size.json": JSON.stringify({ schema: "flow-size-config/v1", exclude: ["fixtures/**"] }),
    "fixtures/data.txt": lines(700),
    "src/a.js": lines(5),
  });
  const size = gate(repo);
  assert.equal(size.status, "OK");
  assert.equal(size.total, 6);
  assert.deepEqual(size.excluded, ["fixtures/data.txt"]);
});

for (const [label, content] of [
  ["not JSON", "{"],
  ["a wrong schema", JSON.stringify({ schema: "other", exclude: [] })],
  ["a non-list exclude", JSON.stringify({ schema: "flow-size-config/v1", exclude: "x" })],
  ["an unknown key", JSON.stringify({ schema: "flow-size-config/v1", exclude: [], limit: 900 })],
]) {
  test(`.flow/size.json with ${label} blocks with size-config-invalid`, () => {
    const repo = branchRepo();
    commit(repo, { ".flow/size.json": content, "src/a.js": lines(5) });
    const error = gateError(repo);
    assert.equal(error.code, "size-config-invalid");
    assert.match(error.message, /\.flow\/size\.json/);
  });
}

test("a binary file is reported as uncovered, never counted", () => {
  const repo = branchRepo();
  commit(repo, { "img/logo.png": Buffer.from([0, 1, 2, 0, 255, 0]), "src/a.js": lines(3) });
  const size = gate(repo);
  assert.equal(size.total, 3);
  assert.deepEqual(size.uncovered, ["img/logo.png"]);
});

test("sizeException lets an oversized diff through as EXCEPTION", () => {
  const repo = branchRepo();
  commit(repo, { "src/a.js": lines(601) });
  const size = gate(repo, "Generated client regenerated by the vendor.");
  assert.equal(size.status, "EXCEPTION");
  assert.equal(size.total, 601);
  assert.equal(size.exception, "Generated client regenerated by the vendor.");
});

test("sizeException is unused while the diff is within the limit", () => {
  const repo = branchRepo();
  commit(repo, { "src/a.js": lines(500) });
  const size = gate(repo, "Not needed.");
  assert.equal(size.status, "WARN");
  assert.equal(size.exception, null);
});

// ─── The PR body section ─────────────────────────────────────────────────────

const exceeded = {
  status: "EXCEPTION",
  head: "a".repeat(40),
  total: 700,
  added: 650,
  deleted: 50,
  limits: { warn: 450, block: 600 },
  excluded: [],
  uncovered: [],
  exception: "Vendor <!-- regenerated --> client",
};

test("withSize adds one escaped ## Tamaño section only with an exception", () => {
  const body = withSize("## Resumen\n\nText.", exceeded);
  assert.equal(body.split("## Tamaño").length, 2);
  assert.match(body, /700 líneas escritas a mano \(650 agregadas, 50 borradas\)/);
  assert.match(body, /Vendor &lt;!-- regenerated --&gt; client/);
  assert.equal(body.includes("<!-- regenerated -->"), false);
  const normal = withSize("## Resumen", { ...exceeded, status: "WARN", total: 500, exception: null });
  assert.equal(normal, "## Resumen");
});

test("withSize drops a forged size section, also an unclosed one", () => {
  const forged = "Intro\n\n<!-- flow-pr:size -->\n## Tamaño\nfake\n<!-- /flow-pr:size -->\n\nTail";
  assert.equal(withoutSize(forged).includes("fake"), false);
  assert.match(withoutSize(forged), /Tail/);
  assert.equal(withoutSize("Intro <!-- flow-pr:size --> rest"), "Intro ");
  assert.equal(withSize(forged, exceeded).split("<!-- flow-pr:size -->").length, 2);
});

// ─── The intent ──────────────────────────────────────────────────────────────

const intent = {
  schema: "flow-pr/intent-v2",
  title: "feat: x",
  body: "Body",
  draft: false,
  labels: { add: [], remove: [] },
  updateExisting: ["title", "body", "draft", "labels"],
  deliveryMode: "same-repo",
  push: "publish",
};

test("intent.sizeException is optional and takes the person's one-line motive", () => {
  assert.equal(validateIntent({ ...intent }).sizeException, undefined);
  assert.equal(validateIntent({ ...intent, sizeException: null }).sizeException, null);
  assert.equal(validateIntent({ ...intent, sizeException: "Vendored code." }).sizeException, "Vendored code.");
  for (const bad of ["", "  ", "a\nb", "x".repeat(501), 3, true])
    assert.throws(() => validateIntent({ ...intent, sizeException: bad }), ContractError, String(bad));
});

// ─── CLI: finalize runs the gate ─────────────────────────────────────────────

function pathToFileUrl(dir) {
  return `file:///${dir.replace(/\\/g, "/").replace(/^\/+/, "")}`;
}
// A github.com remote rewritten to a local bare repo, and a fake `gh` with no open PR.
function cliRepo(files, prs = () => []) {
  const repo = branchRepo();
  commit(repo, files);
  const bare = temp("fpsz-bare-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(repo.dir, "remote", "add", "origin", "https://github.com/acme/demo.git");
  git(repo.dir, "config", `url.${pathToFileUrl(bare)}.insteadOf`, "https://github.com/acme/demo.git");
  git(repo.dir, "push", "-q", "origin", "main");
  const ghScript = path.join(temp("fpsz-gh-"), "gh.mjs");
  fs.writeFileSync(
    ghScript,
    `const a = process.argv.slice(2);
if (a[0] === "pr" && a[1] === "list") { console.log(${JSON.stringify(JSON.stringify(prs(repo)))}); process.exit(0); }
if (a[0] === "repo" && a[1] === "view") { console.log(JSON.stringify({ defaultBranchRef: { name: "main" } })); process.exit(0); }
console.error("unexpected gh " + a.join(" ")); process.exit(1);
`,
  );
  return { ...repo, env: { ...process.env, FLOW_PR_GH_SCRIPT: ghScript } };
}
function cli(repo, ...args) {
  const result = spawnSync(process.execPath, [flowPr, ...args], { cwd: repo.dir, encoding: "utf8", env: repo.env });
  return { code: result.status, json: JSON.parse(result.stdout) };
}
function finalize(repo, edit = {}) {
  const prepared = cli(repo, "--prepare");
  assert.equal(prepared.code, 0, JSON.stringify(prepared.json));
  const template = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  assert.equal(template.sizeException, null);
  fs.writeFileSync(
    prepared.json.intentPath,
    JSON.stringify({ ...template, title: "feat: load", body: "## Resumen\n\nLoads.", ...edit }),
  );
  return cli(repo, "--prepare", "--handle", prepared.json.handle, "--verbose");
}

test("finalize blocks with size-exceeded and exit 2 past 600 lines", () => {
  const repo = cliRepo({ "src/a.txt": lines(601) });
  const out = finalize(repo);
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.status, "blocked");
  assert.equal(out.json.blocker.code, "size-exceeded");
  assert.equal(out.json.recovery.code, "split-or-except");
  assert.match(out.json.recovery.message, /nothing was pushed or published/);
});

test("finalize with sizeException adds the ## Tamaño section and the size-exception label", () => {
  const repo = cliRepo({ "src/a.txt": lines(601) });
  const out = finalize(repo, { sizeException: "Vendored SDK, reviewed apart." });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.size.status, "EXCEPTION");
  assert.equal(out.json.approval.size.total, 601);
  assert.equal(out.json.approval.size.exception, "Vendored SDK, reviewed apart.");
  const { request } = out.json.diagnostics;
  assert.deepEqual(request.pr.labels.add, ["size-exception"]);
  assert.match(request.pr.body, /## Tamaño[\s\S]*Vendored SDK, reviewed apart\./);
  assert.equal(request.size.status, "EXCEPTION");
});

test("finalize warns past 450 lines and only the script sets the size-exception label", () => {
  const repo = cliRepo({ "src/a.txt": lines(451) });
  const out = finalize(repo, { labels: { add: ["size-exception", "docs"], remove: [] } });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.size.status, "WARN");
  assert.equal(out.json.approval.size.total, 451);
  assert.deepEqual(out.json.diagnostics.request.pr.labels, { add: ["docs"], remove: [] });
  assert.equal(out.json.diagnostics.request.pr.body.includes("## Tamaño"), false);
});

// Removing one marker can splice another together; every real section survives.
for (const forged of [
  "Hi <!-- flow-pr:rev<!-- /flow-pr:size -->iew --> t",
  "Hi <!-- flow-pr:si<!-- /flow-pr:local-checks -->ze --> t",
  "Hi <!-- flow-pr:si<!-- flow-pr:local-checks --><!-- /flow-pr:local-checks -->ze --> t",
  "Hi <!-- flow-pr:rev<!-- /flow-pr:local-checks -->iew --> t",
  "Hi <!-- flow-pr:loc<!-- /flow-pr:review -->al-checks --> t",
]) {
  test(`finalize keeps every real section against spliced markers: ${forged}`, () => {
    const repo = cliRepo({ "src/a.txt": lines(601) });
    const out = finalize(repo, { body: forged, sizeException: "Vendored SDK." });
    assert.equal(out.code, 0, JSON.stringify(out.json));
    const { body } = out.json.diagnostics.request.pr;
    for (const heading of ["## Tamaño", "## Chequeos locales", "## Revisión"])
      assert.equal(body.split(heading).length, 2, `${heading} in ${body}`);
    assert.ok(body.startsWith("Hi\n\n"), body);
  });
}

test("finalize removes a leftover size-exception label once the branch is within the limit", () => {
  const repo = cliRepo({ "src/a.txt": lines(451) }, (r) => [
    {
      number: 7,
      url: "https://github.com/acme/demo/pull/7",
      state: "OPEN",
      isDraft: false,
      headRefOid: r.head(),
      headRefName: "feat/demo",
      headRepositoryOwner: { login: "acme" },
      baseRefName: "main",
      baseRefOid: r.base,
      title: "feat: load",
      body: "Old",
      labels: [{ name: "size-exception" }, { name: "docs" }],
    },
  ]);
  const out = finalize(repo);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.size.status, "WARN");
  assert.deepEqual(out.json.diagnostics.request.pr.labels, { add: [], remove: ["size-exception"] });
});

// ─── /flow-commit: the branch total ──────────────────────────────────────────

function prepareCommit(dir) {
  const result = spawnSync(process.execPath, [flowCommit, "--prepare"], { cwd: dir, encoding: "utf8" });
  return { code: result.status, json: JSON.parse(result.stdout) };
}

test("/flow-commit --prepare reports the branch total against origin, pending changes included", () => {
  const seed = temp("fpsz-seed-");
  git(seed, "init", "-q", "-b", "main");
  write(seed, "src/keep.js", lines(4));
  git(seed, "add", ".");
  git(seed, "commit", "-q", "-m", "init");
  const bare = temp("fpsz-origin-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(seed, "push", "-q", bare, "main");
  const parent = temp("fpsz-clone-");
  git(parent, "clone", "-q", bare, "work");
  const dir = path.join(parent, "work");
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.js", lines(10));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: a");
  write(dir, "src/keep.js", lines(2));
  write(dir, "src/new.js", lines(3));
  write(dir, "package-lock.json", lines(100));
  const out = prepareCommit(dir);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.deepEqual(out.json.branchTotal, {
    base: "origin/main",
    added: 13,
    deleted: 2,
    total: 15,
    excluded: 1,
    uncovered: [],
  });
});

test("/flow-commit --prepare has no branch total without a remote base", () => {
  const dir = temp("fpsz-local-");
  git(dir, "init", "-q", "-b", "work");
  write(dir, "a.txt", "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  write(dir, "a.txt", "two\n");
  const out = prepareCommit(dir);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(Object.hasOwn(out.json, "branchTotal"), false);
  assert.equal(branchTotal(dir), null);
});

// ─── FS66: task records leave the limit; the block carries the data to draft a motive ──

test("task records (odd/tasks and docs/ROADMAP.md) are not counted, other docs still are", () => {
  const repo = branchRepo();
  commit(repo, {
    "src/a.js": lines(10),
    "odd/tasks/FS1.md": lines(700),
    "docs/ROADMAP.md": lines(50),
    "docs/guide.md": lines(5),
  });
  const size = gate(repo);
  assert.equal(size.status, "OK");
  assert.equal(size.total, 15);
  assert.deepEqual(size.excluded, ["docs/ROADMAP.md", "odd/tasks/FS1.md"]);
});

test("only the fichas of odd/tasks leave the count: code placed there still counts", () => {
  const repo = branchRepo();
  commit(repo, { "odd/tasks/FS1.md": lines(700), "odd/tasks/FS2/notes.md": lines(10), "odd/tasks/hide.mjs": lines(601) });
  const error = gateError(repo);
  assert.equal(error.code, "size-exceeded");
  assert.deepEqual(error.data.files, [{ path: "odd/tasks/hide.mjs", lines: 601 }]);
});

test("/flow-commit --prepare leaves task records out of the branch total", () => {
  const seed = temp("fpsz-seed-");
  git(seed, "init", "-q", "-b", "main");
  write(seed, "src/keep.js", lines(4));
  git(seed, "add", ".");
  git(seed, "commit", "-q", "-m", "init");
  const bare = temp("fpsz-origin-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(seed, "push", "-q", bare, "main");
  const parent = temp("fpsz-clone-");
  git(parent, "clone", "-q", bare, "work");
  const dir = path.join(parent, "work");
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.js", lines(10));
  write(dir, "odd/tasks/FS1.md", lines(300));
  write(dir, "docs/ROADMAP.md", lines(20));
  const out = prepareCommit(dir);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.branchTotal.total, 10);
  assert.equal(out.json.branchTotal.excluded, 2);
});

test("size-exceeded carries the counted lines, the limit and the counted files, largest first", () => {
  const repo = branchRepo();
  commit(repo, { "src/a.js": lines(400), "src/b.js": lines(201), "odd/tasks/FS1.md": lines(50) });
  const error = gateError(repo);
  assert.equal(error.code, "size-exceeded");
  assert.match(error.message, /task records/);
  assert.deepEqual(error.data, {
    total: 601,
    added: 601,
    deleted: 0,
    limit: 600,
    files: [
      { path: "src/a.js", lines: 400 },
      { path: "src/b.js", lines: 201 },
    ],
  });
});

test("finalize relays the size data in blocker.data and its recovery asks to propose a motive the person chooses", () => {
  const repo = cliRepo({ "src/a.txt": lines(601) });
  const out = finalize(repo);
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.blocker.code, "size-exceeded");
  assert.equal(out.json.blocker.data.total, 601);
  assert.equal(out.json.blocker.data.limit, 600);
  assert.deepEqual(out.json.blocker.data.files, [{ path: "src/a.txt", lines: 601 }]);
  assert.match(out.json.recovery.message, /propose a motive from blocker\.data/);
  assert.match(out.json.recovery.message, /accept, edit or cancel/);
});
