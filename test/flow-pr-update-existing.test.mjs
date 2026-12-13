import assert from "node:assert/strict";
import test from "node:test";

import { snapshotWithIdentity } from "../scripts/lib/flow-pr-contracts.mjs";
import { execute } from "../scripts/lib/flow-pr-executor.mjs";

const OLD = "1".repeat(40);
const NEW = "2".repeat(40);
const BASE = "3".repeat(40);
const OTHER = "4".repeat(40);
const sha = "a".repeat(64);
const repo = { host: "github.com", owner: "acme", name: "demo" };
const BRANCH = "feat/demo";

function prFacts(headOid, baseOid = BASE) {
  return {
    number: 7,
    url: "https://github.com/acme/demo/pull/7",
    state: "open",
    draft: false,
    repository: repo,
    head: { owner: "acme", ref: BRANCH, oid: headOid },
    base: { ref: "main", oid: baseOid },
    title: "Old title",
    body: "Old body",
    labels: [],
  };
}

function snapshot({ remoteHead, pr, equal }) {
  return snapshotWithIdentity({
    root: "/tmp/demo",
    commonDir: "/tmp/demo/.git",
    branch: BRANCH,
    headOid: NEW,
    clean: true,
    detached: false,
    committed: true,
    mergeState: "none",
    workingTree: {
      version: 1,
      statusSha256: sha,
      indexSha256: sha,
      normalizationSha256: sha,
      files: [],
    },
    target: repo,
    push: { remote: "origin", remoteHeadOid: remoteHead, repository: repo },
    head: { oid: NEW, owner: "acme", ref: BRANCH, repository: repo },
    base: {
      evidence: "pr:7",
      oid: BASE,
      ref: "main",
      repository: repo,
      source: "existing-pr",
    },
    candidate: null,
    upstream: { remote: "origin", ref: BRANCH },
    remotes: [{ name: "origin", fetch: repo, push: repo }],
    relation: equal
      ? { ahead: 0, behind: 0, divergence: "equal" }
      : { ahead: 1, behind: 0, divergence: "ahead" },
    pr: pr
      ? { availability: "exact", exact: pr, candidates: [pr], reason: null }
      : { availability: "none", exact: null, candidates: [], reason: null },
  });
}

function request(before) {
  return {
    schema: "flow-pr/request-v2",
    expected: {
      intent: { push: "publish", upstream: "set" },
      snapshot: before,
    },
    delivery: {
      mode: "same-repo",
      target: repo,
      push: { remote: "origin", repository: repo },
      head: { owner: "acme", ref: BRANCH, repository: repo },
    },
    pr: {
      title: "New title",
      body: "New body",
      draft: false,
      labels: { add: [], remove: [] },
      updateExisting: ["title", "body"],
    },
    checks: {
      status: "UNCOVERED",
      refreshed: false,
      reason: "no .flow/checks.json",
      head: NEW,
      tree: sha,
      checks: [],
      commitStatus: false,
    },
    review: { status: "UNCOVERED", head: NEW, tree: sha, uncovered: [] },
    criteria: { status: "UNCOVERED", reason: "no-roadmap", task: null, ficha: null, criteria: [] },
    ui: { status: "NONE", pilot: null, unit: "feat-x", screens: [], visual: null },
    rules: { head: NEW, regression: { status: "NOT_FIX", fix: false, tests: [], exception: null }, dependencies: { status: "UNCOVERED", added: [], lockfile: [], uncovered: [] }, docs: { status: "NOT_APPLICABLE", code: 0, docs: [] }, migration: { status: "NOT_BREAKING" }, rollback: { status: "NO_RISK", findings: [] }, adr: { status: "NO_SIGNAL", signals: [], adrs: [], uncovered: ["config", "dependency", "schema"] } },
    size: { status: "OK", head: NEW, total: 0, added: 0, deleted: 0, limits: { warn: 450, block: 600 }, excluded: [], uncovered: [], exception: null },
  };
}

// repoLabels: labels the target repository already has (null = `gh label
// list` fails); labelCreateOk: whether `gh label create` succeeds;
// labelCreateStderr: what a failing `gh label create` prints;
// prLabels: labels `gh pr view` reports on the verified PR.
function harness({
  before,
  after,
  viewHead = NEW,
  repoLabels = [],
  labelCreateOk = true,
  labelCreateStderr = "HTTP 403: Resource not accessible",
  prLabels = [],
}) {
  const calls = [];
  const argv = [];
  const inspections = [before, after];
  const inspector = () => ({
    status: "inspect",
    snapshot: { facts: inspections.shift() || after },
  });
  const runner = (command, args) => {
    calls.push([command, ...args].slice(0, 3).join(" "));
    argv.push([command, ...args]);
    if (command === "git") return { ok: true, stdout: "", stderr: "" };
    if (args[0] === "label" && args[1] === "list")
      return repoLabels
        ? { ok: true, stdout: JSON.stringify(repoLabels.map((name) => ({ name }))), stderr: "" }
        : { ok: false, stdout: "", stderr: "HTTP 403", status: 1 };
    if (args[0] === "label" && args[1] === "create")
      return labelCreateOk
        ? { ok: true, stdout: "", stderr: "" }
        : { ok: false, stdout: "", stderr: labelCreateStderr, status: 1 };
    if (args[1] === "view")
      return {
        ok: true,
        stdout: JSON.stringify({
          number: 7,
          url: "https://github.com/acme/demo/pull/7",
          state: "OPEN",
          isDraft: false,
          headRefOid: viewHead,
          headRefName: BRANCH,
          headRepositoryOwner: { login: "acme" },
          baseRefName: "main",
          baseRefOid: BASE,
          title: "New title",
          body: "New body",
          labels: prLabels.map((name) => ({ name })),
        }),
        stderr: "",
      };
    if (args[1] === "create")
      return { ok: true, stdout: "https://github.com/acme/demo/pull/7\n", stderr: "" };
    return { ok: true, stdout: "", stderr: "" };
  };
  return { calls, argv, inspector, runner };
}

test("pushing new commits to an existing PR updates its description in one run", () => {
  const before = snapshot({ remoteHead: OLD, pr: prFacts(OLD), equal: false });
  const after = snapshot({ remoteHead: NEW, pr: prFacts(NEW), equal: true });
  const { calls, inspector, runner } = harness({ before, after });
  const out = execute(request(before), { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.equal(out.blocker, null);
  assert.equal(out.effects.push.state, "confirmed");
  assert.equal(out.effects.prUpdate.state, "confirmed");
  assert.ok(calls.some((call) => call.startsWith("git push")));
  assert.ok(calls.some((call) => call.startsWith("gh pr edit")));
});

test("a PR that does not point at the pushed commit still blocks before any PR edit", () => {
  const before = snapshot({ remoteHead: OLD, pr: prFacts(OLD), equal: false });
  const after = snapshot({ remoteHead: NEW, pr: prFacts(OTHER), equal: true });
  const { calls, inspector, runner } = harness({ before, after });
  const out = execute(request(before), { inspector, runner, env: {} });
  assert.notEqual(out.status, "success");
  assert.equal(out.blocker.code, "pr-incompatible");
  assert.ok(!calls.some((call) => call.startsWith("gh pr edit")));
});

test("another immutable PR change during the push is still post-push drift", () => {
  const before = snapshot({ remoteHead: OLD, pr: prFacts(OLD), equal: false });
  const after = snapshot({
    remoteHead: NEW,
    pr: prFacts(NEW, OTHER),
    equal: true,
  });
  const { calls, inspector, runner } = harness({ before, after });
  const out = execute(request(before), { inspector, runner, env: {} });
  assert.equal(out.status, "partial");
  assert.equal(out.blocker.code, "post-push-authority-drift");
  assert.ok(!calls.some((call) => call.startsWith("gh pr edit")));
});

test("creating a new PR after a push is unchanged", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({ before, after });
  const req = request(before);
  req.pr.updateExisting = [];
  const out = execute(req, { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.ok(calls.some((call) => call.startsWith("gh pr create")));
  assert.ok(!calls.some((call) => call.startsWith("gh label")));
});

function newPrRequest(before, labels) {
  const req = request(before);
  req.pr.updateExisting = [];
  req.pr.labels.add = labels;
  return req;
}

test("a label the repository lacks is created before the PR that carries it", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, argv, inspector, runner } = harness({
    before,
    after,
    repoLabels: ["bug"],
    prLabels: ["size-exception"],
  });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  const created = argv.find((call) => call[1] === "label" && call[2] === "create");
  assert.deepEqual(created.slice(1, 5), ["label", "create", "--repo", "acme/demo"]);
  assert.deepEqual(created.slice(-2), ["--", "size-exception"]);
  assert.ok(created.includes("--color") && created.includes("--description"));
  assert.ok(
    calls.indexOf("gh label create") < calls.indexOf("gh pr create"),
    "the label must exist before gh pr create --label",
  );
  assert.deepEqual(out.pr.labels, ["size-exception"]);
});

test("a label the repository already has is not created again", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: ["size-exception"],
    prLabels: ["size-exception"],
  });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.ok(!calls.includes("gh label create"));
  assert.ok(calls.includes("gh pr create"));
});

test("a label that cannot be created stops before the PR with the label and the command to create it", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: [],
    labelCreateOk: false,
  });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.status, "partial");
  assert.equal(out.exit, 4);
  assert.equal(out.error.code, "label-missing");
  assert.equal(out.error.diagnostics.label, "size-exception");
  assert.match(out.error.message, /"size-exception"/);
  assert.match(out.error.message, /gh label create --repo acme\/demo --color [0-9A-F]{6} --description "[^"]+" -- "size-exception"$/);
  assert.ok(!out.error.message.includes("HTTP 403"), "gh output is never relayed");
  assert.equal(out.recovery.code, "create-label");
  assert.equal(out.effects.push.state, "confirmed");
  assert.equal(out.effects.prCreate.state, "not-attempted");
  assert.equal(out.effects.labels.state, "not-attempted");
  assert.ok(!calls.includes("gh pr create"));
});

test("a label list that fails still creates the label before the PR", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: null,
    prLabels: ["size-exception"],
  });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.ok(calls.includes("gh label create"));
  assert.ok(calls.indexOf("gh label create") < calls.indexOf("gh pr create"));
});

test("a label the repository has with other casing is not created again", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: ["Size-Exception"],
    prLabels: ["size-exception"],
  });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.ok(!calls.includes("gh label create"));
});

test("a create that fails because the label already exists still creates the PR", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: null,
    labelCreateOk: false,
    labelCreateStderr: 'label with name "size-exception" already exists; use `--force` to update its color and description',
    prLabels: ["size-exception"],
  });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.ok(calls.includes("gh pr create"));
});

test("label-missing quotes an unusual label name and stays within 512 UTF-8 bytes", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { argv, inspector, runner } = harness({ before, after, repoLabels: [], labelCreateOk: false });
  const spaced = execute(newPrRequest(before, ['-h my "label"']), { inspector, runner, env: {} });
  assert.equal(spaced.error.code, "label-missing");
  assert.match(spaced.error.message, / -- "-h my \\"label\\""$/);
  assert.deepEqual(argv.find((call) => call[2] === "create").slice(-2), ["--", '-h my "label"']);
  const long = harness({ before, after, repoLabels: [], labelCreateOk: false });
  const out = execute(newPrRequest(before, ["é".repeat(400)]), { inspector: long.inspector, runner: long.runner, env: {} });
  assert.equal(out.error.code, "label-missing");
  assert.equal(out.error.diagnostics.label, "é".repeat(400));
  assert.ok(Buffer.byteLength(out.error.message) <= 512);
  assert.ok(!out.error.message.includes("\uFFFD"));
});

test("a label that can be neither listed nor created is reported as label-missing, never as pr-create-exit-nonzero", () => {
  const before = snapshot({ remoteHead: null, pr: null, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: null,
    labelCreateOk: false,
  });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.error.code, "label-missing");
  assert.match(out.error.message, /could not be checked/);
  assert.ok(!calls.includes("gh pr create"));
});

test("adding a missing label to an existing PR creates it before gh pr edit", () => {
  const before = snapshot({ remoteHead: OLD, pr: prFacts(OLD), equal: false });
  const after = snapshot({ remoteHead: NEW, pr: prFacts(NEW), equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: [],
    prLabels: ["size-exception"],
  });
  const req = request(before);
  req.pr.labels.add = ["size-exception"];
  req.pr.updateExisting = ["title", "body", "labels"];
  const out = execute(req, { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.ok(calls.includes("gh label create"));
  assert.ok(calls.indexOf("gh label create") < calls.indexOf("gh pr edit"));
});

test("a label failure with nothing pushed in this run is a failure, not partial", () => {
  const before = snapshot({ remoteHead: NEW, pr: null, equal: true });
  const { calls, inspector, runner } = harness({ before, after: before, repoLabels: [], labelCreateOk: false });
  const out = execute(newPrRequest(before, ["size-exception"]), { inspector, runner, env: {} });
  assert.equal(out.error.code, "label-missing");
  assert.equal(out.status, "failure");
  assert.equal(out.exit, 5);
  assert.ok(!calls.includes("gh pr create"));
});

test("a label the existing PR already carries is never listed or created", () => {
  const labeled = { ...prFacts(OLD), labels: ["size-exception"] };
  const before = snapshot({ remoteHead: OLD, pr: labeled, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: { ...labeled, head: { ...labeled.head, oid: NEW } }, equal: true });
  const { calls, inspector, runner } = harness({
    before,
    after,
    repoLabels: null,
    labelCreateOk: false,
    prLabels: ["size-exception", "docs"],
  });
  const req = request(before);
  req.pr.labels.add = ["size-exception", "docs"];
  req.pr.updateExisting = ["title", "body", "labels"];
  const out = execute(req, { inspector, runner, env: {} });
  assert.equal(out.error.code, "label-missing");
  assert.equal(out.error.diagnostics.label, "docs");
  assert.equal(out.effects.prUpdate.state, "not-attempted");
  assert.ok(!calls.includes("gh pr edit"));
});

test("removing a label from an existing PR never lists or creates labels", () => {
  const labeled = { ...prFacts(OLD), labels: ["size-exception"] };
  const before = snapshot({ remoteHead: OLD, pr: labeled, equal: false });
  const after = snapshot({ remoteHead: NEW, pr: { ...labeled, head: { ...labeled.head, oid: NEW } }, equal: true });
  const { calls, inspector, runner } = harness({ before, after, repoLabels: null });
  const req = request(before);
  req.pr.labels.remove = ["size-exception"];
  req.pr.updateExisting = ["title", "body", "labels"];
  const out = execute(req, { inspector, runner, env: {} });
  assert.equal(out.status, "success");
  assert.ok(!calls.some((call) => call.startsWith("gh label")));
  assert.ok(calls.includes("gh pr edit"));
});
