import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { rulesGate, withoutRules, withRules } from "../scripts/lib/flow-pr-diff-rules.mjs";
import { ContractError, validateIntent, validateRequest } from "../scripts/lib/flow-pr-contracts.mjs";
import { validatePack } from "../scripts/lib/flow-check-packs.mjs";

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
const manifest = (dependencies = {}, devDependencies = {}) =>
  `${JSON.stringify({ name: "demo", version: "1.0.0", dependencies, devDependencies }, null, 2)}\n`;

// main with one commit (plus `files`), then a task branch.
function branchRepo(files = {}) {
  const dir = temp("fprl-");
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# x\n");
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", "feat/demo");
  return { dir, base, head: () => git(dir, "rev-parse", "HEAD") };
}
function commit(repo, files, message = "feat: change", removed = []) {
  for (const [file, content] of Object.entries(files)) write(repo.dir, file, content);
  for (const file of removed) fs.rmSync(path.join(repo.dir, file));
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", message);
}
function gate(repo, options = {}) {
  return rulesGate({
    root: repo.dir,
    baseOid: repo.base,
    headOid: repo.head(),
    title: "feat: change",
    regressionException: null,
    dependencyReasons: null,
    ...options,
  });
}
function gateError(repo, options = {}) {
  try {
    gate(repo, options);
  } catch (error) {
    return error;
  }
  assert.fail("the rules gate did not block");
}

// ─── S1: a fix without a new test ────────────────────────────────────────────

test("a fix commit without a new test blocks with regression-test-missing", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "fix(core): wrong value");
  const error = gateError(repo);
  assert.equal(error.code, "regression-test-missing");
  assert.match(error.message, /regressionException/);
});

test("a fix title blocks even when every commit is a feat", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" });
  assert.equal(gateError(repo, { title: "fix: wrong value" }).code, "regression-test-missing");
  assert.equal(gateError(repo, { title: "fix(ui)!: wrong value" }).code, "regression-test-missing");
});

test("a fix with an added or modified test passes as TESTED", () => {
  const repo = branchRepo({ "src/a.js": "a\n", "test/a.test.mjs": "old\n" });
  commit(repo, { "src/a.js": "b\n", "test/a.test.mjs": "new\n", "src/b.spec.ts": "x\n" }, "fix: wrong value");
  const rules = gate(repo);
  assert.equal(rules.regression.status, "TESTED");
  assert.equal(rules.regression.fix, true);
  assert.deepEqual(rules.regression.tests, ["src/b.spec.ts", "test/a.test.mjs"]);
});

test("deleting a test is not a new test", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n", "test/a.test.mjs": "old\n" });
  commit(repo, { "src/a.js": "b\n" }, "fix: wrong value", ["test/a.test.mjs"]);
  assert.equal(gateError(repo).code, "regression-test-missing");
});

test("a branch without a fix is NOT_FIX and ignores an unused exception", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "refactor: tidy");
  const rules = gate(repo, { regressionException: "Not needed." });
  assert.deepEqual(rules.regression, { status: "NOT_FIX", fix: false, tests: [], exception: null });
});

test("fix! and a fix buried among 25 later commits still block", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "fix(api)!: x");
  for (let i = 0; i < 25; i++) commit(repo, { [`src/f${i}.js`]: "x\n" }, `feat: ${i}`);
  assert.equal(gateError(repo).code, "regression-test-missing");
});

test("a test only moved is not a new test", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n", "test/a.test.js": "same\n" });
  commit(repo, { "src/a.js": "b\n", "test/b.test.js": "same\n" }, "fix: x", ["test/a.test.js"]);
  assert.equal(gateError(repo).code, "regression-test-missing");
});

test("tests the base changed after the branch point are not the branch's tests", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n", "test/a.test.js": "old\n" });
  commit(repo, { "src/a.js": "b\n" }, "fix: x");
  git(repo.dir, "switch", "-q", "main");
  commit(repo, { "test/a.test.js": "new on main\n" }, "test: more");
  const movedBase = git(repo.dir, "rev-parse", "HEAD");
  git(repo.dir, "switch", "-q", "feat/demo");
  assert.equal(gateError(repo, { baseOid: movedBase }).code, "regression-test-missing");
});

// ─── S2: regressionException ─────────────────────────────────────────────────

test("regressionException lets a fix without a test through as EXCEPTION", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "fix: wrong value");
  const rules = gate(repo, { regressionException: "Only a typo in a log line." });
  assert.deepEqual(rules.regression, {
    status: "EXCEPTION",
    fix: true,
    tests: [],
    exception: "Only a typo in a log line.",
  });
});

// ─── S3-S5: new dependencies ─────────────────────────────────────────────────

test("a new dependency without its reason blocks with dependency-unjustified", () => {
  const repo = branchRepo({ "package.json": manifest({ old: "^1.0.0" }) });
  commit(repo, { "package.json": manifest({ old: "^1.0.0", leftpad: "^2.0.0" }, { vitest: "^3.0.0" }) });
  const error = gateError(repo, { dependencyReasons: [{ name: "leftpad", reason: "Pads." }] });
  assert.equal(error.code, "dependency-unjustified");
  assert.match(error.message, /vitest/);
  assert.match(error.message, /dependencyReasons/);
  assert.doesNotMatch(error.message, /leftpad/);
});

test("justified dependencies list their license, offline, or null when not installed", () => {
  const repo = branchRepo({ "package.json": manifest({ old: "^1.0.0" }) });
  commit(repo, {
    "package.json": manifest({ old: "^2.0.0", "@acme/pad": "^2.0.0" }, { vitest: "^3.0.0" }),
    "package-lock.json": "{}\n",
  });
  write(repo.dir, "node_modules/@acme/pad/package.json", JSON.stringify({ name: "@acme/pad", license: "MIT" }));
  const rules = gate(repo, {
    dependencyReasons: [
      { name: "@acme/pad", reason: "Pads text." },
      { name: "vitest", reason: "Runs the tests." },
    ],
  });
  assert.equal(rules.dependencies.status, "COVERED");
  assert.deepEqual(rules.dependencies.added, [
    { manifest: "package.json", section: "dependencies", name: "@acme/pad", version: "^2.0.0", license: "MIT", reason: "Pads text." },
    { manifest: "package.json", section: "devDependencies", name: "vitest", version: "^3.0.0", license: null, reason: "Runs the tests." },
  ]);
  assert.deepEqual(rules.dependencies.lockfile, []);
});

test("a version bump or a section move is not a new dependency", () => {
  const repo = branchRepo({ "package.json": manifest({ old: "^1.0.0" }, { moved: "^1.0.0" }), "package-lock.json": "{}\n" });
  commit(repo, { "package.json": manifest({ old: "^2.0.0", moved: "^1.0.0" }), "package-lock.json": "{ }\n" });
  assert.deepEqual(gate(repo).dependencies.added, []);
});

test("dependencies changed without the lockfile warn and never block", () => {
  const repo = branchRepo({ "package.json": manifest({ old: "^1.0.0" }) });
  commit(repo, { "package.json": manifest({ old: "^2.0.0" }) });
  const rules = gate(repo);
  assert.deepEqual(rules.dependencies.lockfile, ["package.json"]);
  const scripts = branchRepo({ "package.json": manifest({ old: "^1.0.0" }) });
  commit(scripts, { "package.json": manifest({ old: "^1.0.0" }).replace('"demo"', '"renamed"') });
  assert.deepEqual(gate(scripts).dependencies.lockfile, []);
});

test("only the manifest's own lockfile, or the root one, silences the lockfile warning", () => {
  const repo = branchRepo({ "package.json": manifest({ old: "^1.0.0" }), "pk/b/package.json": manifest() });
  commit(repo, { "package.json": manifest({ old: "^2.0.0" }), "pk/b/package-lock.json": "{}\n" });
  assert.deepEqual(gate(repo).dependencies.lockfile, ["package.json"]);
  const nested = branchRepo({ "package.json": manifest(), "pk/a/package.json": manifest({ old: "^1.0.0" }) });
  commit(nested, { "pk/a/package.json": manifest({ old: "^2.0.0" }), "package-lock.json": "{}\n" });
  assert.deepEqual(gate(nested).dependencies.lockfile, []);
});

test("a dependency the base dropped after the branch point is not new to the branch", () => {
  const repo = branchRepo({ "package.json": manifest({ old: "^1.0.0" }) });
  commit(repo, { "src/a.js": "a\n" });
  git(repo.dir, "switch", "-q", "main");
  commit(repo, { "package.json": manifest(), "package-lock.json": "{}\n" }, "chore: drop old");
  const movedBase = git(repo.dir, "rev-parse", "HEAD");
  git(repo.dir, "switch", "-q", "feat/demo");
  assert.deepEqual(gate(repo, { baseOid: movedBase }).dependencies.added, []);
});

test("prototype-named dependencies are detected and need a reason", () => {
  const repo = branchRepo({ "package.json": '{"dependencies":{}}' });
  commit(repo, { "package.json": '{"dependencies":{"__proto__":"1","constructor":"2"}}', "package-lock.json": "{}" });
  assert.match(gateError(repo).message, /__proto__, constructor/);
});

test("the dependency-unjustified message names at most 20 dependencies", () => {
  const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`dep${String(i).padStart(2, "0")}`, "1.0.0"]));
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { "package.json": manifest(many), "package-lock.json": "{}\n" });
  const { message } = gateError(repo);
  assert.match(message, /dep19 and 5 more\./);
  assert.doesNotMatch(message, /dep20/);
});

test("a dependency name that leaves node_modules never reads a license", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { "package.json": manifest({ "../evil": "1.0.0" }), "package-lock.json": "{}\n" });
  write(repo.dir, "evil/package.json", JSON.stringify({ license: "PWNED" }));
  const rules = gate(repo, { dependencyReasons: [{ name: "../evil", reason: "Test." }] });
  assert.equal(rules.dependencies.added[0].license, null);
});

test("an unreadable manifest is uncovered, not a pass or a crash", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { "package.json": "{ not json" });
  const rules = gate(repo);
  assert.deepEqual(rules.dependencies.uncovered, ["package.json"]);
  assert.deepEqual(rules.dependencies.added, []);
});

// ─── S6: a project no pack covers ────────────────────────────────────────────

test("without a pack, dependencies are UNCOVERED and a fix without a known test is UNCOVERED, never a block", () => {
  const repo = branchRepo({ "go.mod": "module demo\n" });
  commit(repo, { "go.mod": "module demo\n\ngo 1.22\n" });
  const rules = gate(repo);
  assert.deepEqual(rules.dependencies, { status: "UNCOVERED", added: [], lockfile: [], uncovered: [] });
  commit(repo, { "src/a.go": "package a\n", "src/a_check.go": "package a\n" }, "fix: crash");
  assert.deepEqual(gate(repo).regression, { status: "UNCOVERED", fix: true, tests: [], exception: null });
});

test("without a pack, a known test is still TESTED and the person's exception still counts", () => {
  const repo = branchRepo({ "go.mod": "module demo\n" });
  commit(repo, { "src/a.go": "package a\n", "tests/a.test.sh": "x\n" }, "fix: crash");
  assert.equal(gate(repo).regression.status, "TESTED");
  const other = branchRepo({ "go.mod": "module demo\n" });
  commit(other, { "src/a.go": "package a\n" }, "fix: crash");
  assert.equal(gate(other, { regressionException: "Typo." }).regression.status, "EXCEPTION");
});

// ─── S7: a rejection leaves the repo untouched ───────────────────────────────

test("a blocked gate changes nothing in the repository", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { "package.json": manifest({ pad: "1.0.0" }) }, "fix: pad");
  const before = [git(repo.dir, "status", "--porcelain"), repo.head(), git(repo.dir, "stash", "list")];
  gateError(repo);
  gateError(repo, { regressionException: "Reason." });
  assert.deepEqual([git(repo.dir, "status", "--porcelain"), repo.head(), git(repo.dir, "stash", "list")], before);
});

// ─── The PR body section ─────────────────────────────────────────────────────

const rulesWith = {
  head: "a".repeat(40),
  regression: { status: "EXCEPTION", fix: true, tests: [], exception: "Log <!<!---->-- typo" },
  dependencies: {
    status: "COVERED",
    added: [{ manifest: "package.json", section: "dependencies", name: "pad", version: "^1.0.0", license: null, reason: "Pads <b>." }],
    lockfile: ["package.json"],
    uncovered: [],
  },
};

test("withRules adds escaped ## Regresión and ## Dependencias sections", () => {
  const body = withRules("## Resumen\n\nText.", rulesWith);
  assert.equal(body.split("## Regresión").length, 2);
  assert.equal(body.split("## Dependencias").length, 2);
  assert.match(body, /Motivo de la persona: Log &lt;!&lt;!----&gt;-- typo\./);
  assert.equal(body.includes("<!<!"), false);
  assert.match(body, /`pad` `\^1\.0\.0` \(dependencies de `package\.json`\): licencia no cubierta; motivo: Pads &lt;b&gt;\./);
  assert.match(body, /Aviso: `package\.json` cambió sus dependencias sin su lockfile\./);
  // Only the parts with something to say are written.
  const quiet = {
    ...rulesWith,
    regression: { status: "TESTED", fix: true, tests: ["test/a.test.mjs"], exception: null },
    dependencies: { status: "COVERED", added: [], lockfile: [], uncovered: [] },
  };
  assert.equal(withRules("## Resumen", quiet), "## Resumen");
});

test("withRules names every rule the project's packs do not cover as no cubierto", () => {
  const rules = {
    head: "a".repeat(40),
    regression: { status: "UNCOVERED", fix: true, tests: [], exception: null },
    dependencies: { status: "UNCOVERED", added: [], lockfile: [], uncovered: [] },
    rollback: { status: "UNCOVERED", findings: [] },
  };
  const body = withRules("## Resumen", rules);
  assert.equal(
    body,
    "## Resumen\n\n<!-- flow-pr:rules -->\n## Reglas no cubiertas\n\n" +
      "No cubierto (ningún paquete cubre estas reglas en este proyecto): regresión, dependencias, migración y rollback.\n" +
      "<!-- /flow-pr:rules -->",
  );
  // A fix that is not part of the branch leaves regression out of the list.
  const notFix = { ...rules, regression: { status: "NOT_FIX", fix: false, tests: [], exception: null } };
  assert.match(withRules("", notFix), /: dependencias, migración y rollback\.\n/);
});

test("every free-text field is escaped in the rules section", () => {
  const evil = "a`b <!<!---->-- --> <!-- flow-pr:review -->\nX\u2028<!-- /flow-pr:rules -->";
  const body = withRules("Intro", {
    head: "a".repeat(40),
    regression: { status: "EXCEPTION", fix: true, tests: [], exception: evil },
    dependencies: {
      status: "COVERED",
      added: [{ manifest: evil, section: evil, name: evil, version: evil, license: evil, reason: evil }],
      lockfile: [evil],
      uncovered: [evil],
    },
  });
  assert.deepEqual(body.match(/<!--[\s\S]*?-->/g), ["<!-- flow-pr:rules -->", "<!-- /flow-pr:rules -->"]);
  assert.equal(withoutRules(body), "Intro\n\n");
});

test("withRules drops a forged rules section, also an unclosed one", () => {
  const forged = "Intro\n\n<!-- flow-pr:rules -->\n## Regresión\nfake\n<!-- /flow-pr:rules -->\n\nTail";
  assert.equal(withoutRules(forged).includes("fake"), false);
  assert.match(withoutRules(forged), /Tail/);
  assert.equal(withoutRules("Intro <!-- flow-pr:rules --> rest"), "Intro ");
  assert.equal(withRules(forged, rulesWith).split("<!-- flow-pr:rules -->").length, 2);
});

// ─── The intent ──────────────────────────────────────────────────────────────

const intent = {
  schema: "flow-pr/intent-v2",
  title: "fix: x",
  body: "Body",
  draft: false,
  labels: { add: [], remove: [] },
  updateExisting: ["title", "body", "draft", "labels"],
  deliveryMode: "same-repo",
  push: "publish",
};

test("intent.regressionException is optional and takes the person's one-line motive", () => {
  assert.equal(validateIntent({ ...intent }).regressionException, undefined);
  assert.equal(validateIntent({ ...intent, regressionException: null }).regressionException, null);
  assert.equal(validateIntent({ ...intent, regressionException: "Log typo." }).regressionException, "Log typo.");
  for (const bad of ["", "  ", "a\nb", "x".repeat(501), 3, true])
    assert.throws(() => validateIntent({ ...intent, regressionException: bad }), ContractError, String(bad));
});

test("intent.dependencyReasons is optional and lists one motive per dependency", () => {
  assert.equal(validateIntent({ ...intent }).dependencyReasons, undefined);
  assert.equal(validateIntent({ ...intent, dependencyReasons: null }).dependencyReasons, null);
  const reasons = [{ name: "@acme/pad", reason: "Pads text." }];
  assert.deepEqual(validateIntent({ ...intent, dependencyReasons: reasons }).dependencyReasons, reasons);
  for (const bad of [
    [],
    "pad",
    [{ name: "pad" }],
    [{ name: "pad", reason: "" }],
    [{ name: "pad", reason: "a\nb" }],
    [{ name: "pad", reason: "x".repeat(501) }],
    [{ name: "", reason: "Ok." }],
    [{ name: "pad", reason: "Ok.", extra: 1 }],
    [{ name: "pad", reason: "Ok." }, { name: "pad", reason: "Again." }],
  ])
    assert.throws(() => validateIntent({ ...intent, dependencyReasons: bad }), ContractError, JSON.stringify(bad));
});

// ─── S8: a feat or fix that changes code without docs warns ────────────────────

test("a feat that changes code without touching docs warns and never blocks", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n", "src/b.js": "c\n" });
  assert.deepEqual(gate(repo).docs, { status: "WARN", code: 2, docs: [] });
});

test("a README, a nested *.md or a file under docs/ documents the change", () => {
  for (const doc of ["README.md", "pkg/NOTES.md", "docs/guide.txt"]) {
    const repo = branchRepo({ "src/a.js": "a\n" });
    commit(repo, { "src/a.js": "b\n", [doc]: "new\n" });
    assert.deepEqual(gate(repo).docs, { status: "DOCUMENTED", code: 1, docs: [doc] }, doc);
  }
});

test("a fix title or a fix commit also asks for docs", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n", "test/a.test.mjs": "t\n" }, "chore: tidy");
  assert.equal(gate(repo, { title: "fix: wrong value" }).docs.status, "WARN");
  commit(repo, { "src/a.js": "c\n" }, "fix: wrong value");
  assert.equal(gate(repo, { title: "chore: tidy" }).docs.status, "WARN");
});

test("a branch with no feat or fix is NOT_APPLICABLE, even when code changes", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "refactor: split");
  assert.deepEqual(gate(repo, { title: "refactor: split" }).docs, { status: "NOT_APPLICABLE", code: 1, docs: [] });
});

test("tests, lockfiles, generated files and docs alone are NO_CODE", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { "test/a.test.mjs": "t\n", "package-lock.json": "{}\n", "dist/app.js": "x\n", "src/app.js.map": "{}\n" });
  assert.deepEqual(gate(repo).docs, { status: "NO_CODE", code: 0, docs: [] });
});

test("deleting a doc does not document the change", () => {
  const repo = branchRepo({ "src/a.js": "a\n", "docs/old.md": "old\n" });
  commit(repo, { "src/a.js": "b\n" }, "feat: change", ["docs/old.md"]);
  assert.deepEqual(gate(repo).docs, { status: "WARN", code: 1, docs: [] });
});

test("the pack's doc patterns count only when the pack covers the project", () => {
  const covered = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  commit(covered, { "src/a.js": "b\n", "guide.rst": "g\n" });
  assert.deepEqual(gate(covered).docs, { status: "DOCUMENTED", code: 1, docs: ["guide.rst"] });
  const bare = branchRepo({ "src/a.js": "a\n" });
  commit(bare, { "src/a.js": "b\n", "guide.rst": "g\n" });
  assert.deepEqual(gate(bare).docs, { status: "WARN", code: 2, docs: [] });
});

// ─── S9: a breaking change without ## Migración warns ────────────────────────────

test("a ! in the title without ## Migración warns; the section silences it", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n", "README.md": "r\n" });
  assert.deepEqual(gate(repo, { title: "feat(api)!: drop v1", body: "## Resumen\n\nDrops v1." }).migration, { status: "WARN" });
  assert.deepEqual(
    gate(repo, { title: "feat(api)!: drop v1", body: "## Resumen\n\nx\n\n## Migración\n\nUse v2." }).migration,
    { status: "DOCUMENTED" },
  );
});

test("a ! in a commit subject or a BREAKING CHANGE: footer is a breaking change", () => {
  const bang = branchRepo({ "src/a.js": "a\n" });
  commit(bang, { "src/a.js": "b\n" }, "refactor!: rename option");
  assert.equal(gate(bang, { body: "x" }).migration.status, "WARN");
  const footer = branchRepo({ "src/a.js": "a\n" });
  commit(footer, { "src/a.js": "b\n" }, "feat: new flag\n\nBREAKING CHANGE: --old is gone");
  assert.equal(gate(footer, { body: "x" }).migration.status, "WARN");
});

test("no breaking signal is NOT_BREAKING, and only a ## Migración heading counts", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "feat: mentions BREAKING CHANGE: in the subject");
  assert.deepEqual(gate(repo, { body: "x" }).migration, { status: "NOT_BREAKING" });
  assert.equal(gate(repo, { title: "feat!: x", body: "See ## Migración later\n### Migración" }).migration.status, "WARN");
});

// ─── FS30a: a risky migration needs ## Migración y rollback ──────────────────────

const MIGRATION_FILE = "prisma/migrations/2_drop/migration.sql";
const ROLLBACK = "## Resumen\n\nx\n\n## Migración y rollback\n\nRestore the column from the backup.";

test("a risky migration without ## Migración y rollback blocks with migration-rollback-missing", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { [MIGRATION_FILE]: '-- DropColumn\nALTER TABLE "User" DROP COLUMN "email";\n' });
  const error = gateError(repo, { body: "## Resumen\n\nDrops email." });
  assert.equal(error.code, "migration-rollback-missing");
  assert.match(error.message, /prisma\/migrations\/2_drop\/migration\.sql:2 \(migration-drop\)/);
  assert.match(error.message, /## Migración y rollback/);
});

test("the ## Migración y rollback heading lets a risky migration through and records what was detected", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { [MIGRATION_FILE]: 'DELETE FROM "Session";\n' });
  assert.deepEqual(gate(repo, { body: ROLLBACK.replace(/\n/g, "\r\n") }).rollback, {
    status: "DOCUMENTED",
    findings: [{ file: MIGRATION_FILE, line: 1, pattern: "migration-delete-without-where" }],
  });
});

test("a safe migration or the same SQL outside the migrations requires no section", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, {
    [MIGRATION_FILE]: 'ALTER TABLE "User" ADD COLUMN "name" TEXT NOT NULL DEFAULT \'\';\n',
    "scripts/reset.sql": 'DROP TABLE "User";\n',
  });
  assert.deepEqual(gate(repo, { body: "## Resumen" }).rollback, { status: "NO_RISK", findings: [] });
});

test("only an exact ## Migración y rollback heading counts", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { [MIGRATION_FILE]: 'ALTER TABLE "User" RENAME TO "Account";\n' });
  for (const body of ["## Migración\n\nx", "### Migración y rollback\n\nx", "See ## Migración y rollback below"]) {
    assert.equal(gateError(repo, { body }).code, "migration-rollback-missing", body);
  }
});

test("a moved or deleted risky migration adds no risky line and requires no section", () => {
  const repo = branchRepo({ "package.json": manifest(), [MIGRATION_FILE]: 'DROP TABLE "A";\n', "prisma/migrations/1_old/migration.sql": 'DROP TABLE "B";\n' });
  fs.renameSync(path.join(repo.dir, MIGRATION_FILE), path.join(repo.dir, "prisma/migrations/2_drop/moved.sql"));
  commit(repo, {}, "feat: move", ["prisma/migrations/1_old/migration.sql"]);
  assert.deepEqual(gate(repo, { body: "x" }).rollback, { status: "NO_RISK", findings: [] });
});

test("a SQL line that starts with ++ inside a hunk keeps the line numbers right", () => {
  const repo = branchRepo({ "package.json": manifest() });
  commit(repo, { [MIGRATION_FILE]: '++ note\nDROP TABLE "A";\n' });
  assert.deepEqual(gate(repo, { body: ROLLBACK }).rollback.findings, [{ file: MIGRATION_FILE, line: 2, pattern: "migration-drop" }]);
});

// ─── FS30b: a contract change needs ## Migración y rollback too ────────────────

const SCHEMA_FILE = "packages/schemas/src/user.ts";
const USER_SCHEMA = "export const User = z.object({\n  id: z.string(),\n  email: z.string(),\n});\n";

test("a removed schema field without ## Migración y rollback blocks with migration-rollback-missing", () => {
  const repo = branchRepo({ "package.json": manifest(), [SCHEMA_FILE]: USER_SCHEMA });
  commit(repo, { [SCHEMA_FILE]: USER_SCHEMA.replace("  email: z.string(),\n", "") });
  const error = gateError(repo, { body: "## Resumen\n\nDrops email." });
  assert.equal(error.code, "migration-rollback-missing");
  assert.match(error.message, /packages\/schemas\/src\/user\.ts:3 \(contract-schema-field\)/);
});

test("a changed schema field with the section is recorded with its line in the base", () => {
  const repo = branchRepo({ "package.json": manifest(), [SCHEMA_FILE]: USER_SCHEMA });
  commit(repo, { [SCHEMA_FILE]: USER_SCHEMA.replace("email: z.string()", "email: z.string().email()") });
  assert.deepEqual(gate(repo, { body: ROLLBACK }).rollback, {
    status: "DOCUMENTED",
    findings: [{ file: SCHEMA_FILE, line: 3, pattern: "contract-schema-field" }],
  });
});

test("a changed field in a CRLF schema blocks with its line in the base", () => {
  const crlf = USER_SCHEMA.replace(/\n/g, "\r\n");
  const repo = branchRepo({ "package.json": manifest(), [SCHEMA_FILE]: crlf });
  commit(repo, { [SCHEMA_FILE]: crlf.replace("email: z.string()", "email: z.string().email()") });
  assert.match(gateError(repo, { body: "x" }).message, /user\.ts:3 \(contract-schema-field\)/);
});

test("an added field, route or export changes no contract and requires no section", () => {
  const controller = "apps/api/src/users.controller.ts";
  const repo = branchRepo({ "package.json": manifest(), [SCHEMA_FILE]: USER_SCHEMA, [controller]: '@Controller("users")\nexport class UsersController {}\n' });
  commit(repo, {
    [SCHEMA_FILE]: USER_SCHEMA.replace("});", "  name: z.string().optional(),\n});"),
    [controller]: '@Controller("users")\nexport class UsersController {\n  @Get()\n  list() {}\n}\n',
    "packages/schemas/src/index.ts": 'export * from "./user";\n',
  });
  assert.deepEqual(gate(repo, { body: "x" }).rollback, { status: "NO_RISK", findings: [] });
});

test("a deleted controller removes its routes and blocks without the section", () => {
  const controller = "apps/api/src/users.controller.ts";
  const repo = branchRepo({ "package.json": manifest(), [controller]: '@Controller("users")\nexport class UsersController {}\n' });
  commit(repo, {}, "feat: drop users", [controller]);
  const error = gateError(repo, { body: "x" });
  assert.equal(error.code, "migration-rollback-missing");
  assert.match(error.message, /users\.controller\.ts:1 \(contract-route\)/);
});

test("a moved contract file changes no contract", () => {
  const repo = branchRepo({ "package.json": manifest(), [SCHEMA_FILE]: USER_SCHEMA });
  fs.mkdirSync(path.join(repo.dir, "packages/schemas/src/users"), { recursive: true });
  fs.renameSync(path.join(repo.dir, SCHEMA_FILE), path.join(repo.dir, "packages/schemas/src/users/user.ts"));
  commit(repo, {}, "feat: move");
  assert.deepEqual(gate(repo, { body: "x" }).rollback, { status: "NO_RISK", findings: [] });
});

test("without a pack that declares migrations the rule is not covered and never blocks", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { [MIGRATION_FILE]: 'DROP TABLE "User";\n' });
  assert.deepEqual(gate(repo, { body: "x" }).rollback, { status: "UNCOVERED", findings: [] });
});

test("the warnings never block, never write a body section, and leave the repository alone", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "feat!: drop");
  const before = git(repo.dir, "status", "--porcelain");
  const rules = gate(repo, { title: "feat!: drop", body: "## Resumen" });
  assert.equal(rules.docs.status, "WARN");
  assert.equal(rules.migration.status, "WARN");
  assert.equal(withRules("## Resumen", rules), "## Resumen");
  assert.equal(git(repo.dir, "status", "--porcelain"), before);
});

// ─── FS25: decision signals without an ADR warn ─────────────────────────────────

test("a change with no decision signal is NO_SIGNAL; without a pack the file signals are uncovered", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n", "src/b.js": "c\n", "root.js": "r\n" });
  assert.deepEqual(gate(repo).adr, { status: "NO_SIGNAL", signals: [], adrs: [], uncovered: ["config", "dependency", "schema"] });
});

test("a ! in the title or a commit asks for an ADR; adding one under docs/adr/ documents it", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "refactor!: rename option");
  assert.deepEqual(gate(repo).adr, { status: "WARN", signals: ["breaking"], adrs: [], uncovered: ["config", "dependency", "schema"] });
  commit(repo, { "docs/adr/0002-rename.md": "# ADR 0002\n" }, "docs: add ADR");
  assert.deepEqual(gate(repo).adr, {
    status: "DOCUMENTED",
    signals: ["breaking"],
    adrs: ["docs/adr/0002-rename.md"],
    uncovered: ["config", "dependency", "schema"],
  });
});

test("the 0000 template, a nested file or a deleted ADR is not an ADR", () => {
  const repo = branchRepo({ "src/a.js": "a\n", "docs/adr/0001-old.md": "old\n" });
  commit(repo, { "docs/adr/0000-plantilla.md": "t\n", "docs/adr/drafts/0003-x.md": "d\n" }, "feat!: drop", ["docs/adr/0001-old.md"]);
  assert.equal(gate(repo, { title: "feat!: drop" }).adr.status, "WARN");
  assert.deepEqual(gate(repo, { title: "feat!: drop" }).adr.adrs, []);
});

test("only a numbered docs/adr/NNNN-*.md added or changed is an ADR: not a README, not a pure rename", () => {
  const repo = branchRepo({ "src/a.js": "a\n", "docs/adr/0001-old.md": "old\n" });
  fs.renameSync(path.join(repo.dir, "docs/adr/0001-old.md"), path.join(repo.dir, "docs/adr/0002-new.md"));
  commit(repo, { "docs/adr/README.md": "x\n" }, "feat!: rename only");
  const { adr } = gate(repo, { title: "feat!: x" });
  assert.equal(adr.status, "WARN");
  assert.deepEqual(adr.adrs, []);
});

test("a control character in a path never makes the sealed adr rules invalid", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  const blob = spawnSync("git", ["hash-object", "-w", "--stdin"], { cwd: repo.dir, input: "x\n", encoding: "utf8" }).stdout.trim();
  for (const file of ["we\tird/x.js", "docs/adr/0002-a\tb.md"])
    git(repo.dir, "-c", "core.protectNTFS=false", "update-index", "--add", "--cacheinfo", `100644,${blob},${file}`);
  const head = git(repo.dir, "commit-tree", git(repo.dir, "write-tree"), "-p", "HEAD", "-m", "chore: x");
  const { adr } = rulesGate({ root: repo.dir, baseOid: repo.base, headOid: head, title: "chore: x" });
  assert.deepEqual(adr, { status: "NO_SIGNAL", signals: [], adrs: [], uncovered: ["config", "dependency", "schema"] });
});

test("a new top-level folder is a signal; a new file in an existing folder or at the root is not", () => {
  const repo = branchRepo({ "src/a.js": "a\n" });
  commit(repo, { "src/b.js": "b\n", "tools/x.js": "x\n", "tools/y.js": "y\n", ".github/ci.yml": "c\n", "top.js": "t\n" });
  assert.deepEqual(gate(repo).adr.signals, ["folder:.github", "folder:tools"]);
});

test("with the node pack a new dependency, a schema change and a new config file are signals", () => {
  const repo = branchRepo({ "package.json": manifest(), "tsconfig.json": "{}\n", "prisma/schema.prisma": "model A {}\n" });
  commit(repo, {
    "package.json": manifest({ pad: "^1.0.0" }),
    "package-lock.json": "{}\n",
    "prisma/schema.prisma": "model B {}\n",
    "prisma/migrations/1_b/migration.sql": "select 1;\n",
    "apps/web/vite.config.ts": "export default {};\n",
    "tsconfig.json": "{ \"strict\": true }\n",
  });
  const { adr } = gate(repo, { dependencyReasons: [{ name: "pad", reason: "Pads." }] });
  assert.deepEqual(adr, {
    status: "WARN",
    signals: [
      "config:apps/web/vite.config.ts",
      "dependency:pad",
      "folder:apps",
      "schema:prisma/migrations/1_b/migration.sql",
      "schema:prisma/schema.prisma",
    ],
    adrs: [],
    uncovered: [],
  });
});

test("with the node pack a dependency version bump and a non-schema file are not signals", () => {
  const repo = branchRepo({ "package.json": manifest({ pad: "^1.0.0" }), "prisma/schema.prisma": "model A {}\n" });
  commit(repo, { "package.json": manifest({ pad: "^1.1.0" }), "prisma/seed.ts": "export {};\n" });
  const { adr } = gate(repo);
  assert.equal(adr.status, "NO_SIGNAL");
  assert.deepEqual(adr.signals, []);
});

test("the ADR warning never blocks, never writes a body section, and leaves the repository alone", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "feat!: drop");
  const before = git(repo.dir, "status", "--porcelain");
  const rules = gate(repo, { title: "feat!: drop", body: "## Resumen" });
  assert.equal(rules.adr.status, "WARN");
  assert.equal(withRules("## Resumen", rules), "## Resumen");
  assert.equal(git(repo.dir, "status", "--porcelain"), before);
});

test("a pack whose adr section is not a list of globs is invalid", () => {
  const node = JSON.parse(fs.readFileSync(path.join(root, "packs", "node.json"), "utf8"));
  assert.deepEqual(validatePack(node), []);
  assert.ok(validatePack({ ...node, adr: { schema: [], config: "*.json" } }).includes("adr.config must be a list of globs"));
  assert.ok(validatePack({ ...node, adr: [] }).includes("adr must be an object"));
});

// ─── CLI: finalize runs the gate ─────────────────────────────────────────────

function pathToFileUrl(dir) {
  return `file:///${dir.replace(/\\/g, "/").replace(/^\/+/, "")}`;
}
// A github.com remote rewritten to a local bare repo, and a fake `gh` with no open PR.
function cliRepo(baseFiles, files, message) {
  const repo = branchRepo(baseFiles);
  commit(repo, files, message);
  const bare = temp("fprl-bare-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(repo.dir, "remote", "add", "origin", "https://github.com/acme/demo.git");
  git(repo.dir, "config", `url.${pathToFileUrl(bare)}.insteadOf`, "https://github.com/acme/demo.git");
  git(repo.dir, "push", "-q", "origin", "main");
  const ghScript = path.join(temp("fprl-gh-"), "gh.mjs");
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
  assert.equal(template.regressionException, null);
  assert.equal(template.dependencyReasons, null);
  fs.writeFileSync(
    prepared.json.intentPath,
    JSON.stringify({ ...template, title: "fix: load", body: "## Resumen\n\nLoads.", ...edit }),
  );
  return cli(repo, "--prepare", "--handle", prepared.json.handle, "--verbose");
}
const pushedBranches = (repo) => git(repo.bare, "for-each-ref", "--format=%(refname)", "refs/heads/feat");

test("finalize blocks a fix without a test with regression-test-missing and exit 2", () => {
  const repo = cliRepo({ "package.json": manifest(), "src/a.txt": "a\n" }, { "src/a.txt": "b\n" }, "fix: load");
  const out = finalize(repo);
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.status, "blocked");
  assert.equal(out.json.blocker.code, "regression-test-missing");
  assert.equal(out.json.recovery.code, "add-regression-test");
  assert.match(out.json.recovery.message, /nothing was pushed or published/);
  assert.equal(pushedBranches(repo), "");
});

test("finalize with regressionException seals the ## Regresión section and approval.rules", () => {
  const repo = cliRepo({ "src/a.txt": "a\n" }, { "src/a.txt": "b\n" }, "fix: load");
  const out = finalize(repo, {
    regressionException: "Only a log line.",
    body: "## Resumen\n\n<!-- /flow-pr:rules --><!-- flow-pr:rules -->\n## Regresión\nforged",
  });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.deepEqual(out.json.approval.rules.regression, {
    status: "EXCEPTION",
    fix: true,
    tests: [],
    exception: "Only a log line.",
  });
  const { request } = out.json.diagnostics;
  assert.equal(request.rules.head, request.expected.snapshot.headOid);
  assert.equal(request.pr.body.split("## Regresión").length, 2);
  assert.equal(request.pr.body.includes("forged"), false);
  assert.match(request.pr.body, /Motivo de la persona: Only a log line\./);
  // The sealed request rejects tampered rules.
  assert.doesNotThrow(() => validateRequest(request));
  const tampered = (rules) => () => validateRequest({ ...request, rules });
  assert.throws(tampered({ ...request.rules, head: "b".repeat(40) }), /request.rules/);
  assert.throws(tampered({ ...request.rules, regression: { ...request.rules.regression, exception: null } }), /request.rules/);
  const { rules: _omitted, ...withoutRulesKey } = request;
  assert.throws(() => validateRequest(withoutRulesKey), /unsupported or missing/);
});

test("finalize blocks a new dependency without its reason with dependency-unjustified", () => {
  const repo = cliRepo(
    { "package.json": manifest() },
    { "package.json": manifest({ pad: "^1.0.0" }), "test/pad.test.mjs": "x\n" },
    "feat: pad",
  );
  const out = finalize(repo, { title: "feat: pad" });
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.blocker.code, "dependency-unjustified");
  assert.equal(out.json.recovery.code, "justify-dependencies");
  assert.equal(pushedBranches(repo), "");
});

test("finalize blocks a risky migration without ## Migración y rollback with migration-rollback-missing", () => {
  const repo = cliRepo(
    { "package.json": manifest() },
    { [MIGRATION_FILE]: 'ALTER TABLE "User" DROP COLUMN "email";\n' },
    "feat: drop email",
  );
  const out = finalize(repo, { title: "feat: drop email" });
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.blocker.code, "migration-rollback-missing");
  assert.equal(out.json.recovery.code, "explain-migration-rollback");
  assert.match(out.json.recovery.message, /nothing was pushed or published/);
  assert.equal(pushedBranches(repo), "");
});

test("finalize seals a documented risky migration in approval.rules.rollback and rejects a tampered one", () => {
  const repo = cliRepo(
    { "package.json": manifest() },
    { [MIGRATION_FILE]: 'ALTER TABLE "User" DROP COLUMN "email";\n' },
    "feat: drop email",
  );
  // A migration is high risk for /flow-review; only the rules gate is under test here.
  const out = finalize(repo, { title: "feat: drop email", body: ROLLBACK, riskException: "Test fixture: only the rules gate is under test." });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  const sealed = { status: "DOCUMENTED", findings: [{ file: MIGRATION_FILE, line: 1, pattern: "migration-drop" }] };
  assert.deepEqual(out.json.approval.rules.rollback, sealed);
  const { request } = out.json.diagnostics;
  assert.doesNotThrow(() => validateRequest(request));
  const tampered = (rollback) => () => validateRequest({ ...request, rules: { ...request.rules, rollback } });
  assert.throws(tampered({ status: "NO_RISK", findings: sealed.findings }), /request.rules/);
  assert.throws(tampered({ status: "DOCUMENTED", findings: [] }), /request.rules/);
  assert.throws(tampered({ status: "BLOCKED", findings: [] }), /request.rules/);
  assert.throws(tampered({ ...sealed, findings: [{ ...sealed.findings[0], line: 0 }] }), /request.rules/);
  const { rollback: _omitted, ...withoutRollback } = request.rules;
  assert.throws(() => validateRequest({ ...request, rules: withoutRollback }), /request.rules/);
});

test("finalize reports the docs and migration warnings in approval.rules and still passes", () => {
  const repo = cliRepo({ "package.json": manifest(), "src/a.js": "a\n" }, { "src/a.js": "b\n" }, "feat!: drop the old load");
  const out = finalize(repo, { title: "feat!: drop the old load" });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.deepEqual(out.json.approval.rules.docs, { status: "WARN", code: 1, docs: [] });
  assert.deepEqual(out.json.approval.rules.migration, { status: "WARN" });
  assert.deepEqual(out.json.approval.rules.adr, {
    status: "WARN",
    signals: ["breaking"],
    adrs: [],
    uncovered: [],
  });
  const { request } = out.json.diagnostics;
  // The warnings write no body section of their own.
  assert.equal(request.pr.body.includes("flow-pr:rules"), false);
  assert.equal(request.pr.body.includes("Migración"), false);
  assert.doesNotThrow(() => validateRequest(request));
  const tampered = (rules) => () => validateRequest({ ...request, rules });
  assert.throws(tampered({ ...request.rules, docs: { ...request.rules.docs, status: "OK" } }), /request.rules/);
  assert.throws(tampered({ ...request.rules, docs: { ...request.rules.docs, code: -1 } }), /request.rules/);
  assert.throws(tampered({ ...request.rules, migration: { status: "SKIPPED" } }), /request.rules/);
  const { migration: _omitted, ...withoutMigration } = request.rules;
  assert.throws(tampered(withoutMigration), /request.rules/);
  assert.throws(tampered({ ...request.rules, adr: { ...request.rules.adr, status: "NO_SIGNAL" } }), /request.rules/);
  assert.throws(tampered({ ...request.rules, adr: { ...request.rules.adr, adrs: ["docs/adr/0002-x.md"] } }), /request.rules/);
  assert.throws(tampered({ ...request.rules, adr: { ...request.rules.adr, uncovered: ["other"] } }), /request.rules/);
  assert.throws(tampered({ ...request.rules, adr: { ...request.rules.adr, uncovered: ["config", "config"] } }), /request.rules/);
  assert.throws(tampered({ ...request.rules, adr: { ...request.rules.adr, signals: ["anything"] } }), /request.rules/);
  // A line separator is a legal file name character: the signal it produces stays valid.
  assert.doesNotThrow(tampered({ ...request.rules, adr: { ...request.rules.adr, signals: ["breaking", "folder:\u2028dir"] } }));
  const { adr: _adr, ...withoutAdr } = request.rules;
  assert.throws(tampered(withoutAdr), /request.rules/);
});

// ─── FS37a: a .NET project goes through the same gates as a Node one ─────────────

const SOLUTION = { "Animus.sln": "Microsoft Visual Studio Solution File\n", "src/Animus.Api/Animus.Api.csproj": "<Project />\n" };
const EF_MIGRATION = "src/Animus.Data/Migrations/20261212093000_DropEmail.cs";
const EF_DROP = [
  "public partial class DropEmail : Migration",
  "{",
  "    protected override void Up(MigrationBuilder migrationBuilder)",
  "    {",
  "        migrationBuilder.DropColumn(",
  '            name: "Email",',
  '            table: "Users");',
  "    }",
  "}",
  "",
].join("\n");

test("a .NET migration that drops a column without ## Migración y rollback blocks with migration-rollback-missing", () => {
  const repo = branchRepo(SOLUTION);
  commit(repo, { [EF_MIGRATION]: EF_DROP });
  const error = gateError(repo, { body: "## Resumen\n\nDrops Email." });
  assert.equal(error.code, "migration-rollback-missing");
  assert.match(error.message, /src\/Animus\.Data\/Migrations\/20261212093000_DropEmail\.cs:5 \(migration-drop\)/);
  assert.deepEqual(gate(repo, { body: ROLLBACK }).rollback, {
    status: "DOCUMENTED",
    findings: [{ file: EF_MIGRATION, line: 5, pattern: "migration-drop" }],
  });
});

test("a .NET migration that only creates a table, and its generated Designer file, require no section", () => {
  const repo = branchRepo(SOLUTION);
  commit(repo, {
    [EF_MIGRATION]: 'migrationBuilder.CreateTable(\n    name: "Users");\n',
    "src/Animus.Data/Migrations/20261212093000_DropEmail.Designer.cs": "migrationBuilder.DropColumn(\n",
  });
  assert.deepEqual(gate(repo, { body: "## Resumen" }).rollback, { status: "NO_RISK", findings: [] });
});

test("a .NET fix with a C# test is TESTED, and without one it blocks with regression-test-missing like Node", () => {
  for (const testFile of ["tests/Animus.Tests/UsersTests.cs", "src/Animus.Api/UserTest.cs", "Animus.Tests/Fixtures/Users.json", "Animus.UnitTests/UsersSpecs.cs"]) {
    const repo = branchRepo(SOLUTION);
    commit(repo, { "src/Animus.Api/Users.cs": "class Users {}\n", [testFile]: "x\n" }, "fix: crash");
    assert.deepEqual(gate(repo).regression, { status: "TESTED", fix: true, tests: [testFile], exception: null }, testFile);
  }
  const repo = branchRepo(SOLUTION);
  commit(repo, { "src/Animus.Api/Users.cs": "class Users {}\n" }, "fix: crash");
  assert.equal(gateError(repo).code, "regression-test-missing");
});

test("a .NET migration in a Migrations subfolder is scanned too", () => {
  const repo = branchRepo(SOLUTION);
  commit(repo, { "src/Animus.Data/Migrations/AuthDb/20261212093000_DropEmail.cs": EF_DROP });
  assert.equal(gateError(repo, { body: "## Resumen" }).code, "migration-rollback-missing");
});

// ─── FS37d: the exported Swagger is the contract of a .NET project ─────────────

const SWAGGER_FILE = "docs/openapi/openapi.json";
const SWAGGER = ['{', '  "paths": {', '    "/api/users/{id}": {', '      "get": {}', '    }', '  }', '}', ''].join("\n");

test("a .NET branch that removes a path from its exported Swagger without ## Migración y rollback blocks", () => {
  const repo = branchRepo({ ...SOLUTION, [SWAGGER_FILE]: SWAGGER });
  commit(repo, { [SWAGGER_FILE]: SWAGGER.replace("/api/users/{id}", "/api/v2/users/{id}") });
  const error = gateError(repo, { body: "## Resumen\n\nRenames the route." });
  assert.equal(error.code, "migration-rollback-missing");
  assert.match(error.message, /docs\/openapi\/openapi\.json:3 \(contract-openapi\)/);
  assert.deepEqual(gate(repo, { body: ROLLBACK }).rollback, {
    status: "DOCUMENTED",
    findings: [{ file: SWAGGER_FILE, line: 3, pattern: "contract-openapi" }],
  });
});

test("a .NET branch that only adds paths to its exported Swagger requires no section", () => {
  const repo = branchRepo({ ...SOLUTION, [SWAGGER_FILE]: SWAGGER });
  commit(repo, { [SWAGGER_FILE]: SWAGGER.replace('    "/api/users/{id}": {', '    "/api/roles": {},\n    "/api/users/{id}": {') });
  assert.deepEqual(gate(repo, { body: "## Resumen" }).rollback, { status: "NO_RISK", findings: [] });
});

test("a Node and .NET repo lists each changed Swagger line once", () => {
  const repo = branchRepo({ ...SOLUTION, "package.json": manifest(), [SWAGGER_FILE]: SWAGGER });
  commit(repo, { [SWAGGER_FILE]: SWAGGER.replace("/api/users/{id}", "/api/v2/users/{id}") });
  assert.match(gateError(repo, { body: "x" }).message, /section: docs\/openapi\/openapi\.json:3 \(contract-openapi\)\. Ask/);
  assert.deepEqual(gate(repo, { body: ROLLBACK }).rollback, {
    status: "DOCUMENTED",
    findings: [{ file: SWAGGER_FILE, line: 3, pattern: "contract-openapi" }],
  });
});

// ─── FS37b: .NET dependencies come from XML manifests ─────────────────────────

const csproj = (...refs) => `<Project Sdk="Microsoft.NET.Sdk">\n  <ItemGroup>\n${refs.map((ref) => `    ${ref}\n`).join("")}  </ItemGroup>\n</Project>\n`;
const API = "src/Animus.Api/Animus.Api.csproj";

// A NuGet cache of its own: NUGET_PACKAGES points at it while `run` executes.
function withNugetCache(nuspecs, run) {
  const cache = temp("flow-nuget-");
  for (const [file, content] of Object.entries(nuspecs)) write(cache, file, content);
  const saved = process.env.NUGET_PACKAGES;
  process.env.NUGET_PACKAGES = cache;
  try {
    return run();
  } finally {
    if (saved === undefined) delete process.env.NUGET_PACKAGES;
    else process.env.NUGET_PACKAGES = saved;
  }
}
const nuspec = (license) => `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd">\n  <metadata>\n    ${license}\n  </metadata>\n</package>\n`;

test("a new .NET PackageReference without the person's reason blocks with dependency-unjustified", () => {
  const repo = branchRepo(SOLUTION);
  commit(repo, { [API]: csproj('<PackageReference Include="Acme.Pad" Version="1.2.0" />') });
  const error = gateError(repo);
  assert.equal(error.code, "dependency-unjustified");
  assert.match(error.message, /Acme\.Pad/);
});

test("a justified .NET dependency lists its version and the license of its cached .nuspec", () => {
  const repo = branchRepo({ ...SOLUTION, [API]: csproj('<PackageReference Include="Old.Lib" Version="1.0.0" />') });
  commit(repo, {
    [API]: csproj(
      '<PackageReference Include="Old.Lib" Version="2.0.0" />',
      '<PackageReference Include="Acme.Pad" Version="1.2.0" />',
      '<PackageReference Include="Acme.Old">\n      <Version>3.1.0</Version>\n    </PackageReference>',
      '<PackageReference Include="Acme.File" Version="1.0.0" />',
      '<PackageReference Include="Acme.NotCached" Version="9.9.9" />',
      '<!-- <PackageReference Include="Commented.Out" Version="1.0.0" /> -->',
      '<PackageReference Update="Updated.Only" Version="1.0.0" />',
    ),
  });
  const reasons = ["Acme.Pad", "Acme.Old", "Acme.File", "Acme.NotCached"].map((name) => ({ name, reason: `Needs ${name}.` }));
  const rules = withNugetCache(
    {
      "acme.pad/1.2.0/acme.pad.nuspec": nuspec('<license type="expression">MIT</license>\n    <licenseUrl>https://licenses.nuget.org/MIT</licenseUrl>'),
      "acme.old/3.1.0/acme.old.nuspec": nuspec("<licenseUrl>https://example.com/LICENSE.md</licenseUrl>"),
      "acme.file/1.0.0/acme.file.nuspec": nuspec('<license type="file">LICENSE.txt</license>'),
    },
    () => gate(repo, { dependencyReasons: reasons }),
  );
  assert.equal(rules.dependencies.status, "COVERED");
  const entry = (name, version, license) => ({ manifest: API, section: "PackageReference", name, version, license, reason: `Needs ${name}.` });
  assert.deepEqual(rules.dependencies.added, [
    entry("Acme.Pad", "1.2.0", "MIT"),
    entry("Acme.Old", "3.1.0", null),
    entry("Acme.File", "1.0.0", null),
    entry("Acme.NotCached", "9.9.9", null),
  ]);
  assert.deepEqual(rules.dependencies.uncovered, []);
});

test("a new PackageVersion in Directory.Packages.props needs the person's reason too", () => {
  const props = (...lines) => `<Project>\n  <ItemGroup>\n${lines.map((line) => `    ${line}\n`).join("")}  </ItemGroup>\n</Project>\n`;
  const repo = branchRepo({ ...SOLUTION, "Directory.Packages.props": props('<PackageVersion Include="Old.Lib" Version="1.0.0" />') });
  commit(repo, {
    "Directory.Packages.props": props('<PackageVersion Include="Old.Lib" Version="1.0.0" />', '<PackageVersion Include="Acme.Pad" Version="1.2.0" />'),
  });
  assert.equal(gateError(repo).code, "dependency-unjustified");
  const rules = gate(repo, { dependencyReasons: [{ name: "Acme.Pad", reason: "Pads text." }] });
  assert.deepEqual(rules.dependencies.added, [
    { manifest: "Directory.Packages.props", section: "PackageVersion", name: "Acme.Pad", version: "1.2.0", license: null, reason: "Pads text." },
  ]);
});

test("a .NET manifest that changes its dependencies warns without its packages.lock.json, only when the project uses one", () => {
  const lock = "src/Animus.Api/packages.lock.json";
  const changed = csproj('<PackageReference Include="Old.Lib" Version="2.0.0" />');
  const base = { ...SOLUTION, [API]: csproj('<PackageReference Include="Old.Lib" Version="1.0.0" />') };

  const locked = branchRepo({ ...base, [lock]: "{}\n" });
  commit(locked, { [API]: changed });
  assert.deepEqual(gate(locked).dependencies.lockfile, [API]);

  const relocked = branchRepo({ ...base, [lock]: "{}\n" });
  commit(relocked, { [API]: changed, [lock]: '{"version":1}\n' });
  assert.deepEqual(gate(relocked).dependencies.lockfile, []);

  const unlocked = branchRepo(base);
  commit(unlocked, { [API]: changed });
  assert.deepEqual(gate(unlocked).dependencies.lockfile, []);
});

test("an unreadable .NET manifest is not covered, never a pass", () => {
  const repo = branchRepo(SOLUTION);
  commit(repo, { [API]: '<Project>\n  <ItemGroup>\n    <PackageReference Include="Acme.Pad" Version="1.2.0"\n  </ItemGroup>\n</Project>\n' });
  const rules = gate(repo);
  assert.equal(rules.dependencies.status, "COVERED");
  assert.deepEqual(rules.dependencies.added, []);
  assert.deepEqual(rules.dependencies.uncovered, [API]);
});

test("a dependency between comment markers inside CDATA sections is still a new dependency", () => {
  const repo = branchRepo(SOLUTION);
  const hidden = csproj('<PackageReference Include="Old.Lib" Version="1.0.0" />').replace(
    "</Project>",
    '  <PropertyGroup><A><![CDATA[<!--]]></A></PropertyGroup>\n  <ItemGroup><PackageReference Include="Evil.Cdata" Version="1.0.0" /></ItemGroup>\n  <PropertyGroup><B><![CDATA[-->]]></B></PropertyGroup>\n</Project>',
  );
  commit(repo, { [API]: hidden });
  const error = gateError(repo, { dependencyReasons: [{ name: "Old.Lib", reason: "Reads old data." }] });
  assert.equal(error.code, "dependency-unjustified");
  assert.match(error.message, /Evil\.Cdata/);
});

test("a lowercase packagereference element, which MSBuild accepts, is a new dependency", () => {
  const repo = branchRepo(SOLUTION);
  commit(repo, { [API]: csproj('<packagereference Include="Evil.Lower">\n      <version>1.0.0</version>\n    </packagereference>') });
  assert.equal(gateError(repo).code, "dependency-unjustified");
  const rules = gate(repo, { dependencyReasons: [{ name: "Evil.Lower", reason: "Lowers text." }] });
  assert.equal(rules.dependencies.added[0].version, "1.0.0");
});

test("a UTF-16 .NET manifest is not covered, never read as empty", () => {
  const repo = branchRepo(SOLUTION);
  const utf16 = Buffer.from(`\ufeff${csproj('<PackageReference Include="Acme.Pad" Version="1.2.0" />')}`, "utf16le");
  fs.writeFileSync(path.join(repo.dir, API), utf16);
  commit(repo, {});
  assert.deepEqual(gate(repo).dependencies.uncovered, [API]);
});

// ─── FS66: the blocks carry the data to draft a motive ──────────────────────

test("regression-test-missing carries the fix subjects that need the test", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  commit(repo, { "src/a.js": "b\n" }, "fix(core): wrong value");
  const error = gateError(repo);
  assert.equal(error.code, "regression-test-missing");
  assert.deepEqual(error.data, { fixes: ["fix(core): wrong value"] });
});

test("regression-test-missing lists at most 20 fix subjects", () => {
  const repo = branchRepo({ "package.json": manifest(), "src/a.js": "a\n" });
  for (let i = 0; i < 22; i += 1) commit(repo, { "src/a.js": `v${i}\n` }, `fix: change ${i}`);
  const error = gateError(repo);
  assert.equal(error.code, "regression-test-missing");
  assert.equal(error.data.fixes.length, 20);
});

test("dependency-unjustified carries each new dependency still without a reason", () => {
  const repo = branchRepo({ "package.json": manifest({ old: "^1.0.0" }) });
  commit(repo, { "package.json": manifest({ old: "^1.0.0", leftpad: "^2.0.0" }, { vitest: "^3.0.0" }) });
  const error = gateError(repo, { dependencyReasons: [{ name: "leftpad", reason: "Pads." }] });
  assert.equal(error.code, "dependency-unjustified");
  assert.deepEqual(
    error.data.missing.map(({ name, manifest: file, section, version }) => ({ name, file, section, version })),
    [{ name: "vitest", file: "package.json", section: "devDependencies", version: "^3.0.0" }],
  );
});
