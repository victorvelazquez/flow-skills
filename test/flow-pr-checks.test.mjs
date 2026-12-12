import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  commitStatusArgs,
  localChecks,
  withEvidence,
} from "../scripts/lib/flow-pr-checks.mjs";
import {
  snapshotWithIdentity,
  validateIntent,
  validateRequest,
} from "../scripts/lib/flow-pr-contracts.mjs";
import { execute } from "../scripts/lib/flow-pr-executor.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const flowPr = path.join(root, "scripts", "flow-pr.mjs");
const node = JSON.stringify(process.execPath);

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

// A check that counts its runs in `counter` (outside the repo) and exits with `code`.
function counted(counter, code = 0) {
  const file = JSON.stringify(counter).replace(/"/g, "'");
  return `${node} -e "require('fs').appendFileSync(${file}, 'x'); console.log('ran'); process.exit(${code})"`;
}
const runs = (counter) => (fs.existsSync(counter) ? fs.readFileSync(counter, "utf8").length : 0);

// main with one commit, then a task branch with one more; `.flow/checks.json` only when `checks` is set.
function branchRepo(checks) {
  const dir = temp("fpc-");
  git(dir, "init", "-q", "-b", "main");
  write(dir, "src/a.txt", "one\n");
  if (checks)
    write(dir, ".flow/checks.json", JSON.stringify({ schema: "flow-check-config/v1", checks }, null, 2));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/b.txt", "two\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: add b");
  return { dir, base, head: () => git(dir, "rev-parse", "HEAD") };
}
function flowCheck(dir, ...args) {
  const result = spawnSync(process.execPath, [path.join(root, "scripts", "flow-check.mjs"), ...args], {
    cwd: dir,
    encoding: "utf8",
  });
  return JSON.parse(result.stdout);
}
function gateError(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail("the gate did not block");
}

test("fresh passing evidence for the branch is reused without running the checks again", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([{ id: "lint", command: counted(counter) }]);
  assert.equal(flowCheck(repo.dir, "--auto", "--since", repo.base).status, "PASS");
  assert.equal(runs(counter), 1);
  const local = localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() });
  assert.equal(local.status, "PASS");
  assert.equal(local.refreshed, false);
  assert.equal(local.head, repo.head());
  assert.deepEqual(local.checks, [{ id: "lint", status: "passed" }]);
  assert.equal(runs(counter), 1);
});

test("evidence of the branch is reused after committing the checked tree, without running the checks again", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([{ id: "lint", command: counted(counter) }]);
  write(repo.dir, "src/b.txt", "changed\n");
  flowCheck(repo.dir, "--auto", "--since", repo.base);

  git(repo.dir, "commit", "-q", "-am", "feat: change b");
  const local = localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() });

  assert.equal(local.status, "PASS");
  assert.equal(local.refreshed, false);
  assert.equal(local.head, repo.head());
  assert.equal(runs(counter), 1);
});

test("stale evidence is renewed by running the checks again, never rejected", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([{ id: "lint", command: counted(counter) }]);
  flowCheck(repo.dir, "--auto", "--since", repo.base);
  write(repo.dir, "src/c.txt", "three\n");
  git(repo.dir, "add", ".");
  git(repo.dir, "commit", "-q", "-m", "feat: add c");
  const local = localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() });
  assert.equal(local.status, "PASS");
  assert.equal(local.refreshed, true);
  assert.equal(local.head, repo.head());
  assert.equal(runs(counter), 2);
  assert.equal(flowCheck(repo.dir, "--evidence", "--since", repo.base).status, "FRESH");
});

test("missing or corrupt evidence is renewed by running the checks", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([{ id: "lint", command: counted(counter) }]);
  assert.equal(localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() }).refreshed, true);
  fs.writeFileSync(path.join(repo.dir, ".git", "flow", "check-evidence.json"), "{not json");
  const local = localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() });
  assert.equal(local.status, "PASS");
  assert.equal(local.refreshed, true);
  assert.equal(runs(counter), 2);
});

test("evidence of another scope is renewed for the branch scope", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([{ id: "lint", command: counted(counter) }]);
  flowCheck(repo.dir, "--auto", "--all");
  const local = localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() });
  assert.equal(local.refreshed, true);
  assert.equal(runs(counter), 2);
});

test("a failing check blocks with checks-failed and names the check", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([
    { id: "lint", command: counted(counter) },
    { id: "unit", command: counted(counter, 1) },
  ]);
  const error = gateError(() => localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() }));
  assert.equal(error.code, "checks-failed");
  assert.match(error.message, /unit/);
  assert.doesNotMatch(error.message, /lint/);
});

test("fresh failing evidence is run again instead of reused", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([{ id: "unit", command: counted(counter, 1) }]);
  assert.equal(flowCheck(repo.dir, "--auto", "--since", repo.base).status, "FAIL");
  const error = gateError(() => localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() }));
  assert.equal(error.code, "checks-failed");
  assert.equal(runs(counter), 2);
});

test("a check that dirties the tree blocks: its evidence cannot describe the published commit", () => {
  const repo = branchRepo([
    { id: "gen", command: `${node} -e "require('fs').writeFileSync('generated.txt', 'x')"` },
  ]);
  const error = gateError(() => localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() }));
  assert.equal(error.code, "checks-failed");
  assert.match(error.message, /tree changed/);
});

test("without .flow/checks.json the checks are «no cubierto» and nothing blocks", () => {
  const repo = branchRepo(null);
  const local = localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() });
  assert.equal(local.status, "UNCOVERED");
  assert.match(local.reason, /\.flow\/checks\.json/);
  assert.deepEqual(local.checks, []);
});

test("checks that all skip the branch are «no cubierto», never PASS", () => {
  const repo = branchRepo([{ id: "lint", command: `${node} -e "0" {files}`, extensions: [".ts"] }]);
  assert.equal(flowCheck(repo.dir, "--auto", "--since", repo.base).status, "SKIP");
  const local = localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() });
  assert.equal(local.status, "UNCOVERED");
});

test("the PR body gets one evidence section, replaced on every run", () => {
  const pass = {
    status: "PASS",
    refreshed: true,
    reason: null,
    head: "a".repeat(40),
    tree: "b".repeat(64),
    checks: [{ id: "lint", status: "passed" }, { id: "unit", status: "passed" }],
  };
  const once = withEvidence("## Resumen\n\nAlgo.", pass);
  assert.match(once, /^## Resumen\n\nAlgo\.\n\n<!-- flow-pr:local-checks -->\n/);
  assert.match(once, /## Chequeos locales/);
  assert.match(once, /`lint`: passed/);
  assert.match(once, /`unit`: passed/);
  assert.match(once, /aaaaaaa/);
  const uncovered = {
    status: "UNCOVERED",
    refreshed: true,
    reason: "no .flow/checks.json",
    head: "a".repeat(40),
    tree: "b".repeat(64),
    checks: [],
  };
  const twice = withEvidence(once, uncovered);
  assert.equal(twice.match(/<!-- flow-pr:local-checks -->/g).length, 1);
  assert.match(twice, /no cubierto/);
  assert.doesNotMatch(twice, /`lint`/);
  assert.ok(twice.startsWith("## Resumen\n\nAlgo.\n\n"));
});

// ─── Contracts ───────────────────────────────────────────────────────────────

const INTENT = {
  schema: "flow-pr/intent-v2",
  title: "feat: demo",
  body: "Body",
  draft: false,
  labels: { add: [], remove: [] },
  updateExisting: ["title", "body", "draft", "labels"],
  deliveryMode: "same-repo",
  push: "publish",
};

test("the intent accepts an optional boolean commitStatus and nothing else", () => {
  assert.doesNotThrow(() => validateIntent({ ...INTENT }));
  assert.doesNotThrow(() => validateIntent({ ...INTENT, commitStatus: true }));
  assert.doesNotThrow(() => validateIntent({ ...INTENT, commitStatus: false }));
  assert.throws(() => validateIntent({ ...INTENT, commitStatus: "yes" }), /commitStatus/);
  assert.throws(() => validateIntent({ ...INTENT, extra: 1 }), /unsupported/);
});

// ─── Executor: commit status ─────────────────────────────────────────────────

const NEW = "2".repeat(40);
const BASE = "3".repeat(40);
const sha = "a".repeat(64);
const repo = { host: "github.com", owner: "acme", name: "demo" };
const BRANCH = "feat/demo";
const BODY = withEvidence("Body", {
  status: "PASS",
  refreshed: false,
  reason: null,
  head: NEW,
  tree: sha,
  checks: [{ id: "lint", status: "passed" }],
});

function prFacts() {
  return {
    number: 7,
    url: "https://github.com/acme/demo/pull/7",
    state: "open",
    draft: false,
    repository: repo,
    head: { owner: "acme", ref: BRANCH, oid: NEW },
    base: { ref: "main", oid: BASE },
    title: "feat: demo",
    body: BODY,
    labels: [],
  };
}
// pushed: the branch is on the remote with its upstream set (after the push, or an existing PR).
function snapshot(pr, pushed = Boolean(pr)) {
  return snapshotWithIdentity({
    root: "/tmp/demo",
    commonDir: "/tmp/demo/.git",
    branch: BRANCH,
    headOid: NEW,
    clean: true,
    detached: false,
    committed: true,
    mergeState: "none",
    workingTree: { version: 1, statusSha256: sha, indexSha256: sha, normalizationSha256: sha, files: [] },
    target: repo,
    push: { remote: "origin", remoteHeadOid: pushed ? NEW : null, repository: repo },
    head: { oid: NEW, owner: "acme", ref: BRANCH, repository: repo },
    base: { evidence: "main", oid: BASE, ref: "main", repository: repo, source: "github-default" },
    candidate: null,
    upstream: pushed ? { remote: "origin", ref: BRANCH } : null,
    remotes: [{ name: "origin", fetch: repo, push: repo }],
    relation: pushed ? { ahead: 0, behind: 0, divergence: "equal" } : { ahead: 1, behind: 0, divergence: "ahead" },
    pr: pr
      ? { availability: "exact", exact: pr, candidates: [pr], reason: null }
      : { availability: "none", exact: null, candidates: [], reason: null },
  });
}
function request(before, checks) {
  return {
    schema: "flow-pr/request-v2",
    expected: {
      intent: before.pr.exact ? { push: "verify-existing", upstream: "verify" } : { push: "publish", upstream: "set" },
      snapshot: before,
    },
    delivery: {
      mode: "same-repo",
      target: repo,
      push: { remote: "origin", repository: repo },
      head: { owner: "acme", ref: BRANCH, repository: repo },
    },
    pr: { title: "feat: demo", body: BODY, draft: false, labels: { add: [], remove: [] }, updateExisting: [] },
    checks: {
      status: "PASS",
      refreshed: false,
      reason: null,
      head: NEW,
      tree: sha,
      checks: [{ id: "lint", status: "passed" }],
      commitStatus: false,
      ...checks,
    },
    review: { status: "UNCOVERED", head: NEW, tree: sha, uncovered: [] },
    criteria: { status: "UNCOVERED", reason: "no-roadmap", task: null, ficha: null, criteria: [] },
    ui: { status: "NONE", pilot: null, unit: "feat-x", screens: [], visual: null },
    rules: { head: NEW, regression: { status: "NOT_FIX", fix: false, tests: [], exception: null }, dependencies: { status: "UNCOVERED", added: [], lockfile: [], uncovered: [] }, docs: { status: "NOT_APPLICABLE", code: 0, docs: [] }, migration: { status: "NOT_BREAKING" }, rollback: { status: "NO_RISK", findings: [] }, adr: { status: "NO_SIGNAL", signals: [], adrs: [], uncovered: ["config", "dependency", "schema"] } },
    size: { status: "OK", head: NEW, total: 0, added: 0, deleted: 0, limits: { warn: 450, block: 600 }, excluded: [], uncovered: [], exception: null },
  };
}
function harness(before, after, { statusOk = true } = {}) {
  const calls = [];
  const inspections = [before, after];
  const inspector = () => ({ status: "inspect", snapshot: { facts: inspections.shift() || after } });
  const runner = (command, args) => {
    calls.push([command, ...args]);
    if (command === "git") return { ok: true, stdout: "", stderr: "" };
    if (args[0] === "api") return statusOk ? { ok: true, stdout: "{}", stderr: "" } : { ok: false, stdout: "", stderr: "HTTP 403" };
    if (args[1] === "view")
      return {
        ok: true,
        stdout: JSON.stringify({
          number: 7,
          url: "https://github.com/acme/demo/pull/7",
          state: "OPEN",
          isDraft: false,
          headRefOid: NEW,
          headRefName: BRANCH,
          headRepositoryOwner: { login: "acme" },
          baseRefName: "main",
          baseRefOid: BASE,
          title: "feat: demo",
          body: BODY,
          labels: [],
        }),
        stderr: "",
      };
    if (args[1] === "create") return { ok: true, stdout: "https://github.com/acme/demo/pull/7\n", stderr: "" };
    return { ok: true, stdout: "", stderr: "" };
  };
  return { calls, inspector, runner };
}
const statusCalls = (calls) => calls.filter((call) => call[1] === "api");

test("the request carries the local checks and binds PASS to the published commit", () => {
  const before = snapshot(null);
  assert.doesNotThrow(() => validateRequest(request(before)));
  assert.throws(() => validateRequest(request(before, { head: BASE })), /checks/);
  assert.throws(() => validateRequest(request(before, { status: "FAIL" })), /checks/);
  assert.throws(() => validateRequest(request(before, { commitStatus: "yes" })), /checks/);
  const withoutChecks = request(before);
  delete withoutChecks.checks;
  assert.throws(() => validateRequest(withoutChecks), /unsupported or missing/);
});

test("commitStatus publishes flow/local-checks on the pushed commit after the PR is verified", () => {
  const before = snapshot(null);
  const { calls, inspector, runner } = harness(before, snapshot(null, true));
  const out = execute(request(before, { commitStatus: true }), { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.equal(out.effects.commitStatus.state, "confirmed");
  const [call] = statusCalls(calls);
  assert.ok(call, "no commit status call");
  assert.deepEqual(call.slice(1, 5), ["api", "--method", "POST", `repos/acme/demo/statuses/${NEW}`]);
  assert.ok(call.includes("state=success"));
  assert.ok(call.includes("context=flow/local-checks"));
  const createdAt = calls.findIndex((c) => c[2] === "create");
  assert.ok(createdAt >= 0 && calls.indexOf(call) > createdAt);
});

test("an existing PR with nothing to change still publishes the requested commit status", () => {
  const before = snapshot(prFacts());
  const { calls, inspector, runner } = harness(before, before);
  const out = execute(request(before, { commitStatus: true }), { inspector, runner, env: {} });
  assert.equal(out.status, "noop");
  assert.equal(out.effects.commitStatus.state, "confirmed");
  assert.equal(statusCalls(calls).length, 1);
});

test("without commitStatus, or with uncovered checks, no commit status is published", () => {
  for (const checks of [{ commitStatus: false }, { commitStatus: true, status: "UNCOVERED", reason: "no .flow/checks.json", checks: [] }]) {
    const before = snapshot(null);
    const { calls, inspector, runner } = harness(before, snapshot(null, true));
    const out = execute(request(before, checks), { inspector, runner, env: {} });
    assert.equal(out.status, "success");
    assert.equal(out.effects.commitStatus.state, "not-attempted");
    assert.equal(statusCalls(calls).length, 0);
  }
});

test("a commit status GitHub rejects leaves the PR published and reports partial", () => {
  const before = snapshot(null);
  const { inspector, runner } = harness(before, snapshot(null, true), { statusOk: false });
  const out = execute(request(before, { commitStatus: true }), { inspector, runner, env: {} });
  assert.equal(out.status, "partial");
  assert.equal(out.exit, 4);
  assert.equal(out.effects.prCreate.state, "confirmed");
  assert.equal(out.effects.commitStatus.state, "unknown");
  assert.equal(out.error.code, "commit-status-failed");
});

// ─── CLI: prepare and finalize run the gate ──────────────────────────────────

// A github.com remote rewritten to a local bare repo, and a fake `gh` with no open PR.
function cliRepo(checks) {
  const repoState = branchRepo(checks);
  const bare = temp("fpc-bare-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(repoState.dir, "remote", "add", "origin", "https://github.com/acme/demo.git");
  git(repoState.dir, "config", `url.${pathToFileUrl(bare)}.insteadOf`, "https://github.com/acme/demo.git");
  git(repoState.dir, "push", "-q", "origin", "main");
  const ghScript = path.join(temp("fpc-gh-"), "gh.mjs");
  fs.writeFileSync(
    ghScript,
    `const a = process.argv.slice(2);
if (a[0] === "pr" && a[1] === "list") { console.log("[]"); process.exit(0); }
if (a[0] === "repo" && a[1] === "view") { console.log(JSON.stringify({ defaultBranchRef: { name: "main" } })); process.exit(0); }
console.error("unexpected gh " + a.join(" ")); process.exit(1);
`,
  );
  return { ...repoState, env: { ...process.env, FLOW_PR_GH_SCRIPT: ghScript } };
}
function pathToFileUrl(dir) {
  return `file:///${dir.replace(/\\/g, "/").replace(/^\/+/, "")}`;
}
function cli(repoState, ...args) {
  const result = spawnSync(process.execPath, [flowPr, ...args], { cwd: repoState.dir, encoding: "utf8", env: repoState.env });
  return { code: result.status, json: JSON.parse(result.stdout), stderr: result.stderr };
}
function prepareIntent(repoState, edit = {}) {
  const prepared = cli(repoState, "--prepare");
  assert.equal(prepared.code, 0, JSON.stringify(prepared.json));
  const intent = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  assert.equal(intent.commitStatus, false);
  fs.writeFileSync(prepared.json.intentPath, JSON.stringify({ ...intent, title: "feat: add b", body: "## Resumen\n\nAdds b.", ...edit }));
  return cli(repoState, "--prepare", "--handle", prepared.json.handle, "--verbose");
}

test("finalize seals the passing evidence into the PR body and the request", () => {
  const repoState = cliRepo([{ id: "lint", command: `${node} -e "0"` }]);
  const out = prepareIntent(repoState, { commitStatus: true });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  const req = out.json.diagnostics.request;
  assert.equal(req.checks.status, "PASS");
  assert.equal(req.checks.head, repoState.head());
  assert.equal(req.checks.commitStatus, true);
  assert.match(req.pr.body, /^## Resumen\n\nAdds b\.\n\n<!-- flow-pr:local-checks -->/);
  assert.match(req.pr.body, /`lint`: passed/);
  assert.equal(out.json.approval.localChecks.status, "PASS");
  assert.equal(out.json.approval.localChecks.commitStatus, true);
});

test("finalize blocks with checks-failed and exit 2 when a check fails", () => {
  const repoState = cliRepo([{ id: "unit", command: `${node} -e "process.exit(1)"` }]);
  const out = prepareIntent(repoState);
  assert.equal(out.code, 2);
  assert.equal(out.json.status, "blocked");
  assert.equal(out.json.blocker.code, "checks-failed");
  assert.match(out.json.blocker.message, /unit/);
  assert.equal(out.json.error, null);
});

test("finalize without .flow/checks.json reports «no cubierto» and does not block", () => {
  const repoState = cliRepo(null);
  const out = prepareIntent(repoState);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.diagnostics.request.checks.status, "UNCOVERED");
  assert.match(out.json.diagnostics.request.pr.body, /no cubierto/);
  assert.equal(out.json.approval.localChecks.status, "UNCOVERED");
});

// ─── Hardening from the independent verification ─────────────────────────────

test("a requested commit status always reruns the checks: a hand-edited PASS is never published", () => {
  const counter = path.join(temp("fpc-n-"), "runs");
  const repo = branchRepo([{ id: "unit", command: counted(counter, 1) }]);
  flowCheck(repo.dir, "--auto", "--since", repo.base);
  const file = path.join(repo.dir, ".git", "flow", "check-evidence.json");
  const forged = JSON.parse(fs.readFileSync(file, "utf8"));
  forged.status = "PASS";
  forged.checks = forged.checks.map((check) => ({ ...check, status: "passed" }));
  fs.writeFileSync(file, JSON.stringify(forged));
  const error = gateError(() =>
    localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head(), rerun: true }),
  );
  assert.equal(error.code, "checks-failed");
  assert.equal(runs(counter), 2);
});

test("evidence that cannot be stored blocks with a message that says so", () => {
  const repo = branchRepo([{ id: "lint", command: `${node} -e "0"` }]);
  fs.writeFileSync(path.join(repo.dir, ".git", "flow"), "not a directory");
  const error = gateError(() => localChecks({ root: repo.dir, baseOid: repo.base, headOid: repo.head() }));
  assert.equal(error.code, "checks-failed");
  assert.match(error.message, /could not be stored/);
  assert.doesNotMatch(error.message, /changed the working tree/);
});

test("a forged or inverted evidence section never survives next to the real one", () => {
  const local = { status: "UNCOVERED", refreshed: true, reason: "no .flow/checks.json", head: NEW, tree: sha, checks: [] };
  const forged = "Body\n\n<!-- flow-pr:local-checks -->\nfake PASS\n<!-- /flow-pr:local-checks -->";
  assert.doesNotMatch(withEvidence(forged, local), /fake/);
  const inverted = "Body <!-- /flow-pr:local-checks --> middle <!-- flow-pr:local-checks --> fake PASS";
  const out = withEvidence(withEvidence(inverted, local), local);
  assert.equal(out.match(/<!-- flow-pr:local-checks -->/g).length, 1);
  assert.doesNotMatch(out, /fake/);
});

test("the commit status description counts only the checks that passed", () => {
  const args = commitStatusArgs(repo, NEW, {
    checks: [{ id: "lint", status: "passed" }, { id: "ui", status: "skipped" }],
  });
  assert.ok(args.includes("description=1 local checks passed, 1 skipped (flow-check)"));
});

test("a legacy intent without commitStatus finalizes, and a non-boolean one is rejected", () => {
  const legacy = cliRepo(null);
  const prepared = cli(legacy, "--prepare");
  const intent = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  delete intent.commitStatus;
  fs.writeFileSync(prepared.json.intentPath, JSON.stringify({ ...intent, title: "feat: add b", body: "Adds b." }));
  const out = cli(legacy, "--prepare", "--handle", prepared.json.handle);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.localChecks.commitStatus, false);
  const invalid = prepareIntent(cliRepo(null), { commitStatus: "true" });
  assert.equal(invalid.code, 5);
  assert.equal(invalid.json.error.code, "invalid-contract");
});

test("a PR that fails its postconditions never gets a commit status", () => {
  const before = snapshot(null);
  const { calls, inspector, runner: base } = harness(before, snapshot(null, true));
  const runner = (command, args) => {
    const response = base(command, args);
    if (args[1] === "view") response.stdout = JSON.stringify({ ...JSON.parse(response.stdout), title: "other" });
    return response;
  };
  const out = execute(request(before, { commitStatus: true }), { inspector, runner, env: {} });
  assert.equal(out.status, "partial");
  assert.equal(out.error.code, "postcondition-failed");
  assert.equal(out.effects.commitStatus.state, "not-attempted");
  assert.equal(statusCalls(calls).length, 0);
});
