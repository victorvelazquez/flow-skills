import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { reviewGate, withoutReview, withReview } from "../scripts/lib/flow-pr-review.mjs";
import { withEvidence } from "../scripts/lib/flow-pr-checks.mjs";
import { ContractError, validateIntent } from "../scripts/lib/flow-pr-contracts.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const flowPr = path.join(root, "scripts", "flow-pr.mjs");
const flowReviewScript = path.join(root, "scripts", "flow-review.mjs");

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

const UNSAFE = "export function load(raw) {\n  const body = JSON.parse(raw);\n  return body;\n}\n";

// main with one commit; with `node` a package.json makes the node pack cover it. Then a task branch.
function branchRepo({ node = true } = {}) {
  const dir = temp("fprv-");
  git(dir, "init", "-q", "-b", "main");
  if (node) write(dir, "package.json", "{\"name\":\"x\"}\n");
  write(dir, "README.md", "# x\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", "feat/demo");
  return { dir, base, head: () => git(dir, "rev-parse", "HEAD") };
}
function commit(repo, files) {
  for (const [file, content] of Object.entries(files)) write(repo.dir, file, content);
  git(repo.dir, "add", ".");
  git(repo.dir, "commit", "-q", "-m", "feat: change");
}
function flowReview(dir, ...args) {
  const result = spawnSync(process.execPath, [flowReviewScript, ...args], { cwd: dir, encoding: "utf8" });
  return JSON.parse(result.stdout);
}
function judgeAll(repo, prefix, scope = ["--since", repo.base]) {
  const prepared = flowReview(repo.dir, "--prepare", ...scope);
  const all = [...prepared.review.candidates, ...prepared.review.pairs];
  for (const item of all.filter((entry) => entry.id.startsWith(prefix)))
    flowReview(repo.dir, "--verdict", "ok", "--id", item.id);
  return all.length;
}
const gate = (repo, extra = {}) => reviewGate({ root: repo.dir, baseOid: repo.base, headOid: repo.head(), ...extra });
function gateError(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail("expected the review gate to block");
}

// ─── The gate ────────────────────────────────────────────────────────────────

test("a branch with no review blocks with review-missing and names /flow-review", () => {
  const repo = branchRepo();
  commit(repo, { "src/load.js": UNSAFE });
  const error = gateError(() => gate(repo));
  assert.equal(error.code, "review-missing");
  assert.match(error.message, /1 item\(s\) without a verdict/);
  assert.match(error.message, /\/flow-review --prepare --since/);
  assert.match(error.message, /c1/);
});

test("a branch with nothing to judge passes with zero items and no stored review beforehand", () => {
  const repo = branchRepo();
  commit(repo, { "docs/guide.md": "eval(x)\n" });
  const review = gate(repo);
  assert.equal(review.status, "COMPLETE");
  assert.equal(review.level, "light");
  assert.equal(review.head, repo.head());
  assert.match(review.tree, /^[0-9a-f]{64}$/);
  assert.deepEqual(review.counts, { ok: 0, fixed: 0, accepted: 0 });
});

test("a review done on the working tree, stale after the commit, is not punished: its verdicts carry over", () => {
  const repo = branchRepo();
  write(repo.dir, "src/load.js", UNSAFE);
  judgeAll(repo, "c", []);
  git(repo.dir, "add", ".");
  git(repo.dir, "commit", "-q", "-m", "feat: load");
  assert.equal(flowReview(repo.dir, "--evidence", "--since", repo.base).status, "STALE");
  const review = gate(repo);
  assert.equal(review.status, "COMPLETE");
  assert.deepEqual(review.counts, { ok: 1, fixed: 0, accepted: 0 });
  assert.equal(flowReview(repo.dir, "--evidence", "--since", repo.base).status, "FRESH");
});

test("an inferred high risk also needs the full review: candidates alone block", () => {
  const repo = branchRepo();
  commit(repo, { "src/auth/login.js": UNSAFE });
  judgeAll(repo, "c");
  const error = gateError(() => gate(repo));
  assert.equal(error.code, "review-missing");
  assert.match(error.message, /high-risk/);
  assert.match(error.message, /r1/);
  judgeAll(repo, "r");
  const review = gate(repo);
  assert.equal(review.status, "COMPLETE");
  assert.equal(review.level, "full");
  assert.equal(review.risk.level, "high");
  assert.deepEqual(review.risk.signals, ["auth"]);
});

test("the person's riskException lowers a high risk to the light review and is recorded", () => {
  const repo = branchRepo();
  commit(repo, { "src/auth/login.js": UNSAFE });
  judgeAll(repo, "c");
  const review = gate(repo, { riskException: "Solo renombra una variable." });
  assert.equal(review.status, "COMPLETE");
  assert.equal(review.level, "light");
  assert.equal(review.risk.level, "normal");
  assert.equal(review.risk.inferred, "high");
  assert.equal(review.risk.exception, "Solo renombra una variable.");
});

test("risk high in the intent raises a normal review to the full one", () => {
  const repo = branchRepo();
  commit(repo, { "src/load.js": UNSAFE });
  judgeAll(repo, "c");
  assert.equal(gate(repo).status, "COMPLETE");
  const error = gateError(() => gate(repo, { risk: "high" }));
  assert.equal(error.code, "review-missing");
  assert.match(error.message, /r1/);
});

test("the gate counts who judged each required item: reviewer, agent and person", () => {
  const repo = branchRepo();
  commit(repo, { "src/a.js": UNSAFE, "src/b.js": UNSAFE, "src/c.js": UNSAFE, "src/d.js": UNSAFE });
  flowReview(repo.dir, "--prepare", "--since", repo.base);
  flowReview(repo.dir, "--verdict", "ok", "--id", "c1", "--by", "reviewer");
  flowReview(repo.dir, "--verdict", "fixed", "--id", "c2", "--by", "reviewer");
  flowReview(repo.dir, "--verdict", "ok", "--id", "c3");
  flowReview(repo.dir, "--verdict", "accepted", "--id", "c4", "--reason", "kept", "--by", "person");
  const review = gate(repo);
  assert.equal(review.status, "COMPLETE");
  assert.deepEqual(review.judges, { agent: 1, person: 1, reviewer: 2 });
});

test("a verdict with an unknown signature blocks with review-missing instead of being counted", () => {
  const repo = branchRepo();
  commit(repo, { "src/a.js": UNSAFE });
  judgeAll(repo, "c");
  const file = path.join(repo.dir, ".git", "flow", "review-evidence.json");
  const record = JSON.parse(fs.readFileSync(file, "utf8"));
  record.review.candidates[0].verdict.by = "boss";
  fs.writeFileSync(file, JSON.stringify(record));
  const error = gateError(() => gate(repo));
  assert.equal(error.code, "review-missing");
  assert.match(error.message, /^c1 has a verdict with an unknown signature/);
});

test("a project no review pack covers is «no cubierto» and never blocks", () => {
  const repo = branchRepo({ node: false });
  commit(repo, { "src/load.js": UNSAFE });
  const review = gate(repo);
  assert.equal(review.status, "UNCOVERED");
  assert.equal(review.head, repo.head());
});

// ─── The PR body ─────────────────────────────────────────────────────────────

const HEAD = "a".repeat(40);
const TREE = "b".repeat(64);
const complete = {
  status: "COMPLETE",
  head: HEAD,
  tree: TREE,
  level: "full",
  risk: { level: "high", inferred: "high", requested: null, exception: null, signals: ["auth"] },
  counts: { ok: 2, fixed: 1, accepted: 1 },
  judges: { agent: 1, person: 1, reviewer: 2 },
  accepted: [{ id: "c2", where: "src/a.js:3", reason: "Validated\nupstream <!-- /flow-pr:review -->", by: "person" }],
  uncovered: ["tool.py"],
};

test("the review section summarizes level, risk, verdicts, accepted motives and uncovered files", () => {
  const body = withReview("## Resumen\n\nBody.", complete);
  assert.match(body, /^## Resumen\n\nBody\.\n\n<!-- flow-pr:review -->\n## Revisión\n/);
  assert.match(body, /Estado: completa en `aaaaaaa`: revisión completa, riesgo alto \(señales: auth\)\./);
  assert.match(body, /Veredictos: 2 ok, 1 fixed, 1 accepted\.\nJuzgaron: 2 revisor, 1 agente, 1 persona\.\n/);
  assert.match(body, /- `c2` `src\/a\.js:3` accepted \(persona\): Validated upstream/);
  assert.match(body, /No cubierto: `tool\.py`\./);
  assert.equal(body.match(/<!-- \/flow-pr:review -->/g).length, 1);
  assert.ok(body.endsWith("<!-- /flow-pr:review -->"));
});

test("the section says when the person lowered or raised the risk, and when nothing was reviewed", () => {
  const lowered = withReview("", {
    ...complete,
    level: "light",
    risk: { level: "normal", inferred: "high", requested: null, exception: "Solo docs", signals: ["auth"] },
    accepted: [],
    uncovered: [],
  });
  assert.match(lowered, /Riesgo bajado a normal por la persona: Solo docs\./);
  const raised = withReview("", { ...complete, risk: { ...complete.risk, requested: "high", signals: [] } });
  assert.match(raised, /Riesgo subido a alto por la persona\./);
  const onlyReviewer = withReview("", { ...complete, judges: { agent: 0, person: 0, reviewer: 4 } });
  assert.match(onlyReviewer, /\nJuzgaron: 4 revisor\.\n/);
  const nothing = withReview("", { ...complete, counts: { ok: 0, fixed: 0, accepted: 0 }, judges: { agent: 0, person: 0, reviewer: 0 }, accepted: [] });
  assert.doesNotMatch(nothing, /Juzgaron/);
  const uncovered = withReview("", { status: "UNCOVERED", head: HEAD, tree: TREE, uncovered: [] });
  assert.match(uncovered, /Estado: no cubierto \(ningún paquete de revisión cubre el proyecto\): no se revisó `aaaaaaa`\./);
});

test("accepted reasons and riskException never rebuild an HTML comment or raw HTML in the section", () => {
  const repo = branchRepo();
  commit(repo, { "src/a.js": UNSAFE, "src/b.js": UNSAFE });
  flowReview(repo.dir, "--prepare", "--since", repo.base);
  flowReview(repo.dir, "--verdict", "accepted", "--id", "c1", "--reason", "<!<!---->-- first");
  flowReview(repo.dir, "--verdict", "accepted", "--id", "c2", "--reason", "<details><summary>ok</summary> second");
  const review = gate(repo);
  const body = withReview("body", { ...review, risk: { ...review.risk, exception: "<!<!---->-- x" } });
  const inner = body.slice(body.indexOf("## Revisión"), body.lastIndexOf("<!-- /flow-pr:review -->"));
  assert.doesNotMatch(inner, /<|>/);
  assert.match(inner, /&lt;details&gt;&lt;summary&gt;ok&lt;\/summary&gt; second/);
  assert.match(inner, /Veredictos: 0 ok, 0 fixed, 2 accepted\./);
});

test("a path carrying a marker never survives stripping the published section again", () => {
  const marked = {
    ...complete,
    accepted: [{ id: "c1", where: "src/<!-- /flow-pr:review -->x.js:1", reason: "r", by: "person" }],
    counts: { ok: 0, fixed: 0, accepted: 1 },
    uncovered: ["docs/<!-- /flow-pr:review -->.md"],
  };
  assert.equal(withoutReview(withReview("body", marked)), "body\n\n");
});

test("verdicts recorded under another scope carry over and a later unrelated commit still passes", () => {
  const repo = branchRepo();
  commit(repo, { "src/load.js": UNSAFE });
  judgeAll(repo, "c", ["--all"]);
  commit(repo, { "docs/a.md": "x\n" });
  assert.equal(flowReview(repo.dir, "--evidence", "--since", repo.base).status, "STALE");
  assert.deepEqual(gate(repo).counts, { ok: 1, fixed: 0, accepted: 0 });
});

test("forged sections of either kind never survive next to the real ones, whatever the order", () => {
  const local = { status: "UNCOVERED", refreshed: true, reason: "no .flow/checks.json", head: HEAD, tree: TREE, checks: [] };
  const forged = [
    "Body <!-- flow-pr:review --> fake review",
    "Body <!-- flow-pr:local-checks --> fake checks",
    "Body <!-- /flow-pr:review --> x <!-- flow-pr:review -->\nfake review\n<!-- /flow-pr:review -->",
  ];
  for (const intentBody of forged) {
    const body = withReview(withEvidence(withoutReview(intentBody), local), complete);
    assert.doesNotMatch(body, /fake/);
    assert.equal(body.match(/<!-- flow-pr:review -->/g).length, 1);
    assert.equal(body.match(/<!-- flow-pr:local-checks -->/g).length, 1);
    assert.match(body, /## Chequeos locales/);
    assert.match(body, /## Revisión/);
  }
});

// ─── The intent ──────────────────────────────────────────────────────────────

const INTENT = {
  schema: "flow-pr/intent-v2",
  title: "feat: x",
  body: "",
  draft: false,
  commitStatus: false,
  risk: null,
  riskException: null,
  labels: { add: [], remove: [] },
  updateExisting: [],
  deliveryMode: "same-repo",
  push: "publish",
};

test("the intent accepts risk high or a riskException, and an intent without them stays valid", () => {
  assert.equal(validateIntent({ ...INTENT }).risk, null);
  assert.equal(validateIntent({ ...INTENT, risk: "high" }).risk, "high");
  assert.equal(validateIntent({ ...INTENT, riskException: "Solo docs" }).riskException, "Solo docs");
  const legacy = { ...INTENT };
  delete legacy.risk;
  delete legacy.riskException;
  assert.doesNotThrow(() => validateIntent(legacy));
});

test("the intent rejects another risk, a blank or multiline motive, and raising and lowering at once", () => {
  for (const edit of [
    { risk: "low" },
    { risk: "normal" },
    { riskException: "" },
    { riskException: "   " },
    { riskException: "a\nb" },
    { riskException: 1 },
    { riskException: "x".repeat(501) },
    { risk: "high", riskException: "Solo docs" },
  ])
    assert.throws(() => validateIntent({ ...INTENT, ...edit }), ContractError, JSON.stringify(edit));
});

// ─── CLI: finalize runs the gate ─────────────────────────────────────────────

function pathToFileUrl(dir) {
  return `file:///${dir.replace(/\\/g, "/").replace(/^\/+/, "")}`;
}
// A github.com remote rewritten to a local bare repo, and a fake `gh` with no open PR.
function cliRepo(files) {
  const repo = branchRepo();
  commit(repo, files);
  const bare = temp("fprv-bare-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(repo.dir, "remote", "add", "origin", "https://github.com/acme/demo.git");
  git(repo.dir, "config", `url.${pathToFileUrl(bare)}.insteadOf`, "https://github.com/acme/demo.git");
  git(repo.dir, "push", "-q", "origin", "main");
  const ghScript = path.join(temp("fprv-gh-"), "gh.mjs");
  fs.writeFileSync(
    ghScript,
    `const a = process.argv.slice(2);
if (a[0] === "pr" && a[1] === "list") { console.log("[]"); process.exit(0); }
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
  const intent = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  assert.equal(intent.risk, null);
  assert.equal(intent.riskException, null);
  fs.writeFileSync(prepared.json.intentPath, JSON.stringify({ ...intent, title: "feat: load", body: "## Resumen\n\nLoads.", ...edit }));
  return cli(repo, "--prepare", "--handle", prepared.json.handle, "--verbose");
}

test("finalize blocks with review-missing and exit 2 when an item has no verdict", () => {
  const repo = cliRepo({ "src/load.js": UNSAFE });
  const out = finalize(repo);
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.status, "blocked");
  assert.equal(out.json.blocker.code, "review-missing");
  assert.match(out.json.blocker.message, /\/flow-review/);
  assert.equal(out.json.recovery.code, "review");
  assert.equal(out.json.error, null);
});

test("fail closed (FS41): a reviewer that signs only some items before failing leaves finalize blocked with review-missing", () => {
  const repo = cliRepo({ "src/a.js": UNSAFE, "src/b.js": UNSAFE });
  flowReview(repo.dir, "--prepare", "--since", repo.base);
  flowReview(repo.dir, "--verdict", "ok", "--id", "c1", "--by", "reviewer");

  const out = finalize(repo);

  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.blocker.code, "review-missing");
  assert.match(out.json.blocker.message, /without a verdict: c2\./);
});

test("finalize seals the complete review into the PR body and the approval", () => {
  const repo = cliRepo({ "src/load.js": UNSAFE });
  judgeAll(repo, "c");
  const out = finalize(repo);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  const req = out.json.diagnostics.request;
  assert.equal(req.review.status, "COMPLETE");
  assert.equal(req.review.head, repo.head());
  assert.match(req.pr.body, /^## Resumen\n\nLoads\.\n\n<!-- flow-pr:local-checks -->[\s\S]*<!-- flow-pr:review -->\n## Revisión\n/);
  assert.equal(out.json.approval.review.status, "COMPLETE");
  assert.equal(out.json.approval.review.level, "light");
  assert.deepEqual(out.json.approval.review.counts, { ok: 1, fixed: 0, accepted: 0 });
  assert.deepEqual(out.json.approval.review.judges, { agent: 1, person: 0, reviewer: 0 });
  assert.match(req.pr.body, /\nJuzgaron: 1 agente\.\n/);
});

test("finalize passes the intent's risk to the gate: risk high blocks a light-only review", () => {
  const repo = cliRepo({ "src/load.js": UNSAFE });
  judgeAll(repo, "c");
  const out = finalize(repo, { risk: "high" });
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.blocker.code, "review-missing");
});
