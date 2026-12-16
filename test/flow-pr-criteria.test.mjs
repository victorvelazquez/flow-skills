import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { criteriaGate, parseCriteria, withCriteria, withoutCriteria } from "../scripts/lib/flow-pr-criteria.mjs";
import { ContractError, validateIntent, validateRequest } from "../scripts/lib/flow-pr-contracts.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const flowPr = path.join(root, "scripts", "flow-pr.mjs");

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

const roadmap = (rows, ficha = false) =>
  [
    "# Roadmap",
    "",
    `| ID | Entrega | Depende de | Estado | Notas |${ficha ? " Ficha |" : ""}`,
    `| --- | --- | --- | --- | --- |${ficha ? " --- |" : ""}`,
    ...rows.map(([id, estado, cell]) => `| ${id} | Algo | — | ${estado} | — |${ficha ? ` ${cell ?? ""} |` : ""}`),
    "",
  ].join("\n");
const criterios = "# FX9\n\n## Criterios\n\n- C1 — loads (evidencia: prueba)\n- C2 — shows it (evidencia: paso manual)\n\n## Log\n\n- C9 — not a criterion\n";

// main with one commit (plus `files`), then a task branch.
function branchRepo(files = {}, branch = "feat/demo") {
  const dir = temp("fprc-");
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# x\n");
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", branch);
  return { dir, base, branch, head: () => git(dir, "rev-parse", "HEAD") };
}
function commit(repo, files, message = "feat: change") {
  for (const [file, content] of Object.entries(files)) write(repo.dir, file, content);
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", message);
}
// The usual task: FX9 is Pendiente at the base and its ficha has C1 and C2; the branch adds a test.
function taskRepo(baseFiles = {}, branchFiles = {}, branch = "feat/demo") {
  const repo = branchRepo({ "docs/ROADMAP.md": roadmap([["FX9", "Pendiente"]]), "odd/tasks/FX9.md": criterios, ...baseFiles }, branch);
  commit(repo, { "test/a.test.mjs": "// test\n", "docs/ROADMAP.md": roadmap([["FX9", "Completada"]]), ...branchFiles });
  return repo;
}
const evidence = [
  { id: "C1", kind: "test", ref: "test/a.test.mjs" },
  { id: "C2", kind: "manual", ref: "Opened the page and saw the list." },
];
function gate(repo, options = {}) {
  return criteriaGate({ root: repo.dir, baseOid: repo.base, headOid: repo.head(), title: "feat: FX9 criteria", branch: repo.branch, criteriaEvidence: null, ...options });
}
function gateError(repo, options = {}) {
  try {
    gate(repo, options);
  } catch (error) {
    return error;
  }
  assert.fail("the criteria gate did not block");
}

// ─── Parsing ─────────────────────────────────────────────────────────────────

test("parseCriteria reads C# under ## Criterios and S# under ## Specs, once each, and nothing from other sections", () => {
  const text = "## Specs\n\n- S1 — a\n- S2 — b\n- S1 — again\n\n### Detail\n\n- S3 — nested still counts\n\n## Tasks\n\n- S4 — no\n\n## Criterios\n\n* **C1** — c\n- S5 — wrong prefix\n";
  assert.deepEqual(parseCriteria(text), ["S1", "S2", "S3", "C1"]);
  assert.deepEqual(parseCriteria("# Title\n\n- C1 — outside any section\n"), []);
});

// ─── Gate: uncovered, never blocks ───────────────────────────────────────────

test("without a roadmap, a task ID, a ficha or criteria the task is UNCOVERED and does not block", () => {
  const plain = branchRepo();
  commit(plain, { "src/a.txt": "a\n" });
  assert.equal(gate(plain).reason, "no-roadmap");

  const repo = taskRepo();
  assert.deepEqual(gate(repo, { title: "feat: something else" }), { status: "UNCOVERED", reason: "no-task-id", task: null, ficha: null, criteria: [] });

  const noFicha = branchRepo({ "docs/ROADMAP.md": roadmap([["FX9", "Pendiente"]]) });
  commit(noFicha, { "src/a.txt": "a\n" });
  assert.equal(gate(noFicha).reason, "no-ficha");

  const noCriteria = branchRepo({ "docs/ROADMAP.md": roadmap([["FX9", "Pendiente"]]), "odd/tasks/FX9.md": "# FX9\n\n## Log\n\n- L1\n" });
  commit(noCriteria, { "src/a.txt": "a\n" });
  assert.deepEqual(gate(noCriteria), { status: "UNCOVERED", reason: "no-criteria", task: "FX9", ficha: "odd/tasks/FX9.md", criteria: [] });
});

test("not retroactive: a row already Completada at the base never blocks, even with criteria and no evidence", () => {
  const repo = branchRepo({ "docs/ROADMAP.md": roadmap([["FX9", "Completada"]]), "odd/tasks/FX9.md": criterios });
  commit(repo, { "src/a.txt": "a\n" });
  assert.deepEqual(gate(repo), { status: "UNCOVERED", reason: "completed-before", task: "FX9", ficha: null, criteria: [] });
});

// ─── Gate: blocks ────────────────────────────────────────────────────────────

test("a criterion without evidence blocks with criteria-unverified naming it", () => {
  const repo = taskRepo();
  const error = gateError(repo, { criteriaEvidence: [evidence[0]] });
  assert.equal(error.code, "criteria-unverified");
  assert.match(error.message, /FX9 has criteria without evidence: C2\./);
  assert.equal(gateError(repo).code, "criteria-unverified");
});

test("evidence of an unknown criterion, test evidence that is not a test file of the head, or evidence for an uncovered task block", () => {
  const repo = taskRepo({}, { "src/a.txt": "a\n" });
  assert.match(gateError(repo, { criteriaEvidence: [...evidence, { id: "C3", kind: "manual", ref: "x" }] }).message, /does not have: C3/);
  for (const ref of ["src/a.txt", "test/missing.test.mjs"]) {
    const error = gateError(repo, { criteriaEvidence: [{ ...evidence[0], ref }, evidence[1]] });
    assert.equal(error.code, "criteria-unverified");
    assert.match(error.message, /test file of the branch's head: C1/);
  }
  assert.equal(gateError(repo, { title: "feat: other", criteriaEvidence: evidence }).code, "criteria-unverified");
});

test("a test ref with text after the path blocks showing the rejected ref and the bare-path form it expects (FS72)", () => {
  const repo = taskRepo();
  const withName = { id: "C1", kind: "test", ref: "test/a.test.mjs — 'loads' (asserts it)" };

  const error = gateError(repo, { criteriaEvidence: [withName, evidence[1]] });

  assert.equal(error.code, "criteria-unverified");
  assert.equal(
    error.message,
    `Evidence of kind "test" must name a test file of the branch's head: C1 (ref "test/a.test.mjs — 'loads' (asserts it)"). ` +
      `The ref holds only the file path, never a test name: {id, kind: "test", ref: "test/<file>"}.`,
  );
});

test("a rejected ref that breaks its line or runs long is shown on one line and cut (FS72)", () => {
  const repo = taskRepo();
  const forged = { id: "C1", kind: "test", ref: `test/a.test.mjs\nforged: yes ${"x".repeat(200)}` };

  const message = gateError(repo, { criteriaEvidence: [forged, evidence[1]] }).message;

  assert.doesNotMatch(message, /[\n\r]/);
  assert.match(message, /C1 \(ref "test\/a\.test\.mjs forged: yes x+…"\)/);
  assert.ok(message.length < 400, `message has ${message.length} characters`);
});

// ─── Gate: covered ───────────────────────────────────────────────────────────

test("full evidence covers the task with every criterion in ficha order", () => {
  const repo = taskRepo();
  assert.deepEqual(gate(repo, { criteriaEvidence: [evidence[1], evidence[0]] }), {
    status: "COVERED",
    reason: null,
    task: "FX9",
    ficha: "odd/tasks/FX9.md",
    criteria: evidence,
  });
});

test("the ID comes from the branch name ignoring case, the longest ID wins and a split row uses the shared ficha", () => {
  const repo = branchRepo(
    { "docs/ROADMAP.md": roadmap([["FX9", "Completada"], ["FX9a", "Pendiente"]]), "odd/tasks/FX9.md": criterios },
    "feat/fx9a-criteria",
  );
  commit(repo, { "test/a.test.mjs": "// test\n" });
  const result = gate(repo, { title: "feat: criteria", criteriaEvidence: evidence });
  assert.equal(result.task, "FX9a");
  assert.equal(result.ficha, "odd/tasks/FX9.md");
  assert.equal(gate(repo, { title: "feat: fx9ab", branch: "feat/other" }).reason, "no-task-id");

  const dotted = branchRepo({ "docs/ROADMAP.md": roadmap([["FX9", "Pendiente"], ["FX9.1", "Pendiente"]]) });
  commit(dotted, { "src/a.txt": "a\n" });
  assert.equal(gate(dotted, { title: "feat: FX9.1 then FX9" }).task, "FX9.1");
});

test("the Ficha cell of the row wins over odd/tasks/<ID>.md, and ## Specs with S# count as criteria", () => {
  const repo = branchRepo({
    "docs/ROADMAP.md": roadmap([["FX9", "Pendiente", "[ficha](tasks/fx9.md)"]], true),
    "docs/tasks/fx9.md": "## Specs\n\n- S1 — a\n",
    "odd/tasks/FX9.md": criterios,
  });
  commit(repo, { "src/a.txt": "a\n" });
  assert.equal(gateError(repo).message.includes("S1"), true);
  assert.equal(gate(repo, { criteriaEvidence: [{ id: "S1", kind: "manual", ref: "checked" }] }).ficha, "docs/tasks/fx9.md");
});

test("the gate reads the commits, not the working tree: uncommitted criteria do not count", () => {
  const repo = branchRepo({ "docs/ROADMAP.md": roadmap([["FX9", "Pendiente"]]) });
  commit(repo, { "src/a.txt": "a\n" });
  write(repo.dir, "odd/tasks/FX9.md", criterios);
  assert.equal(gate(repo).reason, "no-ficha");
});

// ─── Section ─────────────────────────────────────────────────────────────────

test("the ## Criterios section escapes free text and forged markers never survive", () => {
  const result = { status: "COVERED", reason: null, task: "FX9", ficha: "odd/tasks/FX9.md", criteria: [{ id: "C1", kind: "manual", ref: "<!--<!---->--> hide" }] };
  const forged = "Intro\n<!-- flow-pr:criteria -->\nfake\n<!-- /flow-pr:criteria -->\n";
  const body = withCriteria(forged, result);
  assert.equal(body.split("<!-- flow-pr:criteria -->").length, 2);
  assert.match(body, /^Intro\n\n<!-- flow-pr:criteria -->\n## Criterios\n/);
  assert.match(body, /- C1: paso manual: &lt;!--&lt;!----&gt;--&gt; hide\./);
  assert.ok(!body.includes("fake"));
  assert.equal(withoutCriteria("a <!-- flow-pr:criteria --> rest"), "a ");
  assert.equal(withCriteria("Body", { ...result, status: "UNCOVERED", criteria: [] }), "Body");
});

// ─── Contracts ───────────────────────────────────────────────────────────────

const intent = (extra) => ({
  schema: "flow-pr/intent-v2",
  title: "feat: x",
  body: "",
  draft: false,
  labels: { add: [], remove: [] },
  updateExisting: [],
  deliveryMode: "same-repo",
  push: "publish",
  ...extra,
});

test("validateIntent accepts null or a list of {id, kind, ref} and rejects every other shape", () => {
  assert.doesNotThrow(() => validateIntent(intent({ criteriaEvidence: null })));
  assert.doesNotThrow(() => validateIntent(intent({ criteriaEvidence: evidence })));
  for (const bad of [
    [],
    [{ id: "C1", kind: "review", ref: "x" }],
    [{ id: "X1", kind: "manual", ref: "x" }],
    [{ id: "C1", kind: "manual", ref: " " }],
    [{ id: "C1", kind: "manual", ref: "a\nb" }],
    [{ id: "C1", kind: "manual" }],
    [evidence[1], { ...evidence[1], ref: "again" }],
  ])
    assert.throws(() => validateIntent(intent({ criteriaEvidence: bad })), ContractError, JSON.stringify(bad));
});

// ─── CLI: finalize runs the gate ─────────────────────────────────────────────

function pathToFileUrl(dir) {
  return `file:///${dir.replace(/\\/g, "/").replace(/^\/+/, "")}`;
}
// A github.com remote rewritten to a local bare repo, and a fake `gh` with no open PR.
function cliRepo() {
  const repo = taskRepo();
  const bare = temp("fprc-bare-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(repo.dir, "remote", "add", "origin", "https://github.com/acme/demo.git");
  git(repo.dir, "config", `url.${pathToFileUrl(bare)}.insteadOf`, "https://github.com/acme/demo.git");
  git(repo.dir, "push", "-q", "origin", "main");
  const ghScript = path.join(temp("fprc-gh-"), "gh.mjs");
  fs.writeFileSync(
    ghScript,
    `const a = process.argv.slice(2);
if (a[0] === "pr" && a[1] === "list") { console.log("[]"); process.exit(0); }
if (a[0] === "repo" && a[1] === "view") { console.log(JSON.stringify({ defaultBranchRef: { name: "main" } })); process.exit(0); }
console.error("unexpected gh " + a.join(" ")); process.exit(1);
`,
  );
  return { ...repo, bare, env: { ...process.env, FLOW_PR_GH_SCRIPT: ghScript } };
}
function cli(repo, ...args) {
  const result = spawnSync(process.execPath, [flowPr, ...args], { cwd: repo.dir, encoding: "utf8", env: repo.env });
  return { code: result.status, json: JSON.parse(result.stdout) };
}
function finalize(repo, edit = {}) {
  const prepared = cli(repo, "--prepare");
  assert.equal(prepared.code, 0, JSON.stringify(prepared.json));
  const template = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  assert.equal(template.criteriaEvidence, null);
  fs.writeFileSync(prepared.json.intentPath, JSON.stringify({ ...template, title: "feat: FX9 criteria", body: "## Resumen\n\nCriteria.", ...edit }));
  return cli(repo, "--prepare", "--handle", prepared.json.handle, "--verbose");
}
const pushedBranches = (repo) => git(repo.bare, "for-each-ref", "--format=%(refname)", "refs/heads/feat");

test("finalize blocks a task with criteria and no evidence with criteria-unverified and exit 2, pushing nothing", () => {
  const repo = cliRepo();
  const out = finalize(repo);
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.status, "blocked");
  assert.equal(out.json.blocker.code, "criteria-unverified");
  assert.equal(out.json.recovery.code, "verify-criteria");
  assert.match(out.json.recovery.message, /nothing was pushed or published/);
  assert.equal(pushedBranches(repo), "");
});

test("fail closed (FS41): a reviewer report with evidence for only some criteria leaves finalize blocked with criteria-unverified", () => {
  const repo = cliRepo();

  const out = finalize(repo, { criteriaEvidence: [evidence[0]] });

  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.blocker.code, "criteria-unverified");
  assert.match(out.json.blocker.message, /criteria without evidence: C2\./);
  assert.equal(pushedBranches(repo), "");
});

test("fail closed (FS41): a reviewer report with an unknown criterion or a non-test ref is still blocked", () => {
  const repo = cliRepo();

  for (const extra of [{ id: "C9", kind: "manual", ref: "x" }, { ...evidence[0], ref: "src/a.js" }]) {
    const out = finalize(repo, { criteriaEvidence: [...evidence.filter((item) => item.id !== extra.id), extra] });

    assert.equal(out.code, 2, JSON.stringify(out.json));
    assert.equal(out.json.blocker.code, "criteria-unverified");
  }
  assert.equal(pushedBranches(repo), "");
});

test("finalize with criteriaEvidence seals the ## Criterios section and approval.criteria", () => {
  const repo = cliRepo();
  const out = finalize(repo, { criteriaEvidence: evidence });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.deepEqual(out.json.approval.criteria, { status: "COVERED", reason: null, task: "FX9", ficha: "odd/tasks/FX9.md", criteria: evidence });
  const body = out.json.diagnostics.request.pr.body;
  assert.match(body, /<!-- flow-pr:criteria -->\n## Criterios\n\nTarea `FX9`, criterios de `odd\/tasks\/FX9\.md`\.\n\n- C1: prueba `test\/a\.test\.mjs`\.\n- C2: paso manual: Opened the page and saw the list\.\n<!-- \/flow-pr:criteria -->/);
  const request = structuredClone(out.json.diagnostics.request);
  request.criteria.criteria[0].kind = "review";
  assert.throws(() => validateRequest(request), ContractError);
  const missing = structuredClone(out.json.diagnostics.request);
  missing.criteria.criteria = [];
  assert.throws(() => validateRequest(missing), ContractError);
});

// ─── Verifier findings ───────────────────────────────────────────────────────

test("the first ID of the title wins, so a mention of an older task never hides the current one", () => {
  const repo = branchRepo({ "docs/ROADMAP.md": roadmap([["FX2a", "Completada"], ["FX9", "Pendiente"]]), "odd/tasks/FX9.md": criterios });
  commit(repo, { "src/a.txt": "a\n" });
  assert.equal(gateError(repo, { title: "feat: FX9 follow-up of FX2a" }).code, "criteria-unverified");
});

test("a link in the Ficha cell is relative to docs/, a code span to the repo root", () => {
  const repo = branchRepo({
    "docs/ROADMAP.md": roadmap([["FX9", "Pendiente", "[f](../tasks/fx9.md)"], ["FX8", "Pendiente", "[f](tasks/fx8.md)"], ["FX7", "Pendiente", "`tasks/fx7.md`"]], true),
    "tasks/fx9.md": "## Criterios\n\n- C1 — a\n",
    "docs/tasks/fx8.md": "## Criterios\n\n- C2 — b\n",
    "tasks/fx7.md": "## Criterios\n\n- C3 — c\n",
  });
  commit(repo, { "src/a.txt": "a\n" });
  assert.match(gateError(repo).message, /: C1\./);
  assert.match(gateError(repo, { title: "feat: FX8" }).message, /: C2\./);
  assert.match(gateError(repo, { title: "feat: FX7" }).message, /: C3\./);
});

test("Completada in bold, code or lowercase still exempts the task", () => {
  for (const estado of ["**Completada**", "`Completada`", "completada"]) {
    const repo = branchRepo({ "docs/ROADMAP.md": roadmap([["FX9", estado]]), "odd/tasks/FX9.md": criterios });
    commit(repo, { "src/a.txt": "a\n" });
    assert.equal(gate(repo).reason, "completed-before", estado);
  }
});

test("parseCriteria reads checkbox and code-span items and ignores fenced code", () => {
  const text = "## Criterios\n\n- [ ] C1 — a\n- [x] `C2` — b\n\n```md\n## Specs\n- S1 — inside a fence\n```\n";
  assert.deepEqual(parseCriteria(text), ["C1", "C2"]);
});

test("a row added in the branch is checked; only Completada at the base is exempt", () => {
  const repo = branchRepo({ "docs/ROADMAP.md": roadmap([["FX1", "Completada"]]) });
  commit(repo, { "docs/ROADMAP.md": roadmap([["FX1", "Completada"], ["FX9", "Pendiente"]]), "odd/tasks/FX9.md": criterios });
  assert.equal(gateError(repo).code, "criteria-unverified");
});

test("an intent written before criteriaEvidence existed finalizes in a repo without criteria and adds no section", () => {
  const repo = cliRepo();
  const prepared = cli(repo, "--prepare");
  const template = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  delete template.criteriaEvidence;
  fs.writeFileSync(prepared.json.intentPath, JSON.stringify({ ...template, title: "feat: demo", body: "B" }));
  const out = cli(repo, "--prepare", "--handle", prepared.json.handle, "--verbose");
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.criteria.reason, "no-task-id");
  assert.ok(!out.json.diagnostics.request.pr.body.includes("flow-pr:criteria"));
});

test("parseCriteria follows markdown fences: only a bare marker closes one, an indented marker opens none", () => {
  assert.deepEqual(parseCriteria("## Criterios\n- [ ] C1 a\n- [x] C2\n- `C3` c\n````\n```\n- C8\n```\n- C9\n````\n~~~\n- C7\n~~~\n- C4\n"), ["C1", "C2", "C3", "C4"]);
  assert.deepEqual(parseCriteria("## Criterios\n```\n```js\n- C2\n```\n- C3\n"), ["C3"]);
  assert.deepEqual(parseCriteria("## Criterios\n    ```\n- C3\n"), ["C3"]);
  assert.deepEqual(parseCriteria("## Notas\n```\n## Criterios\n- C5\n```\n- C6\n"), []);
});

test("parseCriteria returns only ids the contract accepts", () => {
  assert.deepEqual(parseCriteria("## Criterios\n- C0\n- C10000\n- C01\n- c1\n- C1_x\n- C9999\n- C12.\n"), ["C9999", "C12"]);
});

test("a ficha link with an anchor still reads the cited ficha", () => {
  const repo = branchRepo({
    "docs/ROADMAP.md": roadmap([["FX9", "Pendiente", "[f](../tasks/fx9.md#criterios)"]], true),
    "tasks/fx9.md": "## Criterios\n\n- C4 — d\n",
    "odd/tasks/FX9.md": criterios,
  });
  commit(repo, { "src/a.txt": "a\n" });
  assert.match(gateError(repo).message, /: C4\./);
});
