import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "flow-base.mjs");
const templatesDir = path.join(root, "templates", "release");
const CONFIG = "release-please-config.json";
const MANIFEST = ".release-please-manifest.json";
const WORKFLOW = ".github/workflows/release-please.yml";
const ALL = [CONFIG, MANIFEST, WORKFLOW];

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function repo(files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-base-release-")));
  git(dir, "init", "-q", "-b", "main");
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

// A fake `gh` (a Node script run through FLOW_BASE_GH_SCRIPT) that answers the read-only calls of the
// permission check and logs every call, so a test can prove nothing was changed on GitHub.
function fakeGh({ canApprove = false, secret = false, offline = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flow-base-gh-"));
  const log = path.join(dir, "calls.log");
  const ghScript = path.join(dir, "gh.mjs");
  fs.writeFileSync(
    ghScript,
    `import fs from "node:fs";
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, a.join(" ") + "\\n");
if (${offline}) { console.error("error connecting to api.github.com"); process.exit(1); }
if (a[0] === "repo" && a[1] === "view") { console.log(JSON.stringify({ nameWithOwner: "acme/demo" })); process.exit(0); }
if (a[0] === "api" && a[1] === "repos/acme/demo/actions/permissions/workflow") {
  console.log(JSON.stringify({ default_workflow_permissions: "read", can_approve_pull_request_reviews: ${canApprove} }));
  process.exit(0);
}
if (a[0] === "api" && a[1] === "repos/acme/demo/actions/secrets/RELEASE_PLEASE_TOKEN") {
  if (${secret}) { console.log(JSON.stringify({ name: "RELEASE_PLEASE_TOKEN" })); process.exit(0); }
  console.error("gh: Not Found (HTTP 404)"); process.exit(1);
}
console.error("unexpected gh " + a.join(" ")); process.exit(1);
`,
  );
  return { env: { FLOW_BASE_GH_SCRIPT: ghScript }, calls: () => fs.readFileSync(log, "utf8").trim().split("\n") };
}

// Without a fake, `gh` is unreachable, so no test ever touches the network.
const NO_GH = fakeGh({ offline: true }).env;

function run(cwd, ...args) {
  const env = typeof args.at(-1) === "object" ? args.pop() : NO_GH;
  const result = spawnSync(process.execPath, [script, "--release-setup", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  // Every mode prints JSON on stdout; let a malformed output fail the test loudly.
  const json = result.stdout.trim() ? JSON.parse(result.stdout) : null;
  return { ...result, json };
}

const read = (dir, name) => fs.readFileSync(path.join(dir, name), "utf8");
const exists = (dir, name) => fs.existsSync(path.join(dir, name));
const PACKAGE = JSON.stringify({ name: "demo", version: "1.4.2" });

test("a Node repository without release-please is offered every file as type node, and nothing is written", () => {
  const dir = repo({ "package.json": PACKAGE });

  const result = run(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.success, true);
  assert.equal(result.json.mode, "release-setup");
  assert.equal(result.json.dryRun, true);
  assert.equal(result.json.releaseType, "node");
  assert.deepEqual(result.json.offer, ALL);
  assert.equal(result.json.nextAction, "ask-release-setup");
  for (const name of ALL) assert.equal(exists(dir, name), false, name);
});

test("a repository without package.json gets release type simple", () => {
  const dir = repo({ "App.csproj": "<Project />" });

  const result = run(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.releaseType, "simple");
  assert.deepEqual(result.json.offer, ALL);
});

test("--apply writes the templates, starts the manifest at the package version and leaves the index empty", () => {
  const dir = repo({ "package.json": PACKAGE });

  const result = run(dir, "--apply");

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.mode, "release-setup-apply");
  assert.equal(result.json.dryRun, false);
  assert.deepEqual(result.json.created, ALL);
  assert.deepEqual(JSON.parse(read(dir, CONFIG)).packages["."]["release-type"], "node");
  assert.deepEqual(JSON.parse(read(dir, MANIFEST)), { ".": "1.4.2" });
  assert.equal(read(dir, WORKFLOW), fs.readFileSync(path.join(templatesDir, "release-please.yml"), "utf8"));
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "");
});

test("a simple repository starts its manifest at 0.0.0", () => {
  const dir = repo();

  run(dir, "--apply");

  assert.deepEqual(JSON.parse(read(dir, MANIFEST)), { ".": "0.0.0" });
  assert.equal(JSON.parse(read(dir, CONFIG)).packages["."]["release-type"], "simple");
});

test("every repository of the same type gets byte-identical files", () => {
  const first = repo({ "package.json": PACKAGE });
  const second = repo({ "package.json": JSON.stringify({ name: "other", version: "1.4.2" }) });

  run(first, "--apply");
  run(second, "--apply");

  for (const name of ALL) assert.equal(read(first, name), read(second, name), name);
});

test("the workflow pins the action by SHA, keeps minimal permissions and releases only the default branch", () => {
  const workflow = fs.readFileSync(path.join(templatesDir, "release-please.yml"), "utf8");

  assert.match(workflow, /uses: googleapis\/release-please-action@[0-9a-f]{40} # v\d+\.\d+\.\d+/);
  assert.match(workflow, /permissions:\n {2}contents: write\n {2}pull-requests: write\n/);
  assert.match(workflow, /if: github\.ref_name == github\.event\.repository\.default_branch/);
  assert.doesNotMatch(workflow, /prerelease/);
  // A fixed group would let a skipped feature-branch run cancel a pending default-branch release.
  assert.match(workflow, /group: release-please-\$\{\{ github\.ref \}\}/);
  assert.doesNotMatch(fs.readFileSync(path.join(templatesDir, CONFIG), "utf8"), /prerelease/);
});

test("--apply never overwrites an existing file and creates only the missing ones", () => {
  const custom = '{ "packages": { ".": { "release-type": "python" } } }\n';
  const dir = repo({ "package.json": PACKAGE, [CONFIG]: custom });

  const result = run(dir, "--apply");

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.json.created, [MANIFEST, WORKFLOW]);
  assert.equal(read(dir, CONFIG), custom);
});

test("a repository that already has it is not offered anything, and --apply creates nothing", () => {
  const dir = repo({ "package.json": PACKAGE });
  run(dir, "--apply");
  const before = ALL.map((name) => read(dir, name));

  const check = run(dir);
  const again = run(dir, "--apply");

  assert.deepEqual(check.json.offer, []);
  assert.equal(check.json.nextAction, "done");
  assert.deepEqual(again.json.created, []);
  assert.deepEqual(ALL.map((name) => read(dir, name)), before);
});

test("a release-please workflow under another name counts as present", () => {
  const dir = repo({
    "package.json": PACKAGE,
    ".github/workflows/release.yaml": "jobs:\n  r:\n    steps:\n      - uses: googleapis/release-please-action@v4\n",
  });

  const result = run(dir);

  assert.deepEqual(result.json.offer, [CONFIG, MANIFEST]);
  assert.equal(result.json.files.find((file) => file.status === "present").path, ".github/workflows/release.yaml");
});

test("a directory named like a workflow is ignored instead of failing", () => {
  const dir = repo({ "package.json": PACKAGE, ".github/workflows/odd.yml/.keep": "" });

  const result = run(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.json.offer, ALL);
});

test("outside a Git repository it fails without writing", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-base-release-nogit-")));

  const result = run(dir, "--apply");

  assert.equal(result.status, 1);
  assert.equal(result.json.success, false);
  assert.equal(result.json.mode, "release-setup-apply");
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("with the Actions permission off and no RELEASE_PLEASE_TOKEN it reports the missing permission and how to enable it, changing nothing", () => {
  const dir = repo({ "package.json": PACKAGE });
  const gh = fakeGh();

  const result = run(dir, gh.env);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.success, true);
  assert.deepEqual(result.json.releasePermission, {
    status: "missing",
    repository: "acme/demo",
    fixCommand: "gh api -X PUT repos/acme/demo/actions/permissions/workflow -F can_approve_pull_request_reviews=true",
    fixStep:
      "Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests, or a RELEASE_PLEASE_TOKEN secret",
  });
  for (const call of gh.calls()) assert.doesNotMatch(call, /-X|--method|PUT|POST|PATCH|DELETE/, call);
  for (const name of ALL) assert.equal(exists(dir, name), false, name);
});

test("with the Actions permission on the release permission is ok", () => {
  const dir = repo({ "package.json": PACKAGE });

  const result = run(dir, fakeGh({ canApprove: true }).env);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.json.releasePermission, { status: "ok", repository: "acme/demo" });
});

test("with the permission off but a RELEASE_PLEASE_TOKEN secret the release permission is ok", () => {
  const dir = repo({ "package.json": PACKAGE });

  const result = run(dir, fakeGh({ secret: true }).env);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.json.releasePermission, { status: "ok", repository: "acme/demo" });
});

test("without gh or network the permission is uncovered and the step still succeeds, also with --apply", () => {
  const dir = repo({ "package.json": PACKAGE });

  const check = run(dir);
  const apply = run(dir, "--apply");

  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.json.success, true);
  assert.equal(check.json.releasePermission.status, "uncovered");
  assert.match(check.json.releasePermission.reason, /error connecting to api\.github\.com/);
  assert.equal(apply.status, 0, apply.stderr);
  assert.deepEqual(apply.json.created, ALL);
  assert.equal(apply.json.releasePermission.status, "uncovered");
});

test("the skill, the README and ADR 0006 say release-please needs the Actions permission or the token", () => {
  const skill = fs.readFileSync(path.join(root, "skills", "flow-base", "SKILL.md"), "utf8");
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const adr = fs.readFileSync(path.join(root, "docs", "adr", "0006-releases-con-release-please.md"), "utf8");

  // The instruction belongs to the row that runs --release-setup, the only step whose output carries it.
  const releaseRow = skill.split("\n").find((line) => line.startsWith("| The `--agents-blocks` step ended"));
  const agentsRow = skill.split("\n").find((line) => line.includes("run the runtime with `--agents-blocks`"));
  assert.match(releaseRow, /`releasePermission`/);
  assert.doesNotMatch(releaseRow, /On `nextAction: "done"` add nothing\./);
  assert.doesNotMatch(agentsRow, /releasePermission/);
  for (const doc of [skill, readme, adr]) {
    assert.match(doc, /Allow GitHub Actions to create and approve pull requests/);
    assert.match(doc, /RELEASE_PLEASE_TOKEN/);
  }
});

test("the help and the skill document the release setup step", () => {
  const help = spawnSync(process.execPath, [script], { encoding: "utf8" }).stderr;
  const skill = fs.readFileSync(path.join(root, "skills", "flow-base", "SKILL.md"), "utf8");

  assert.match(help, /--release-setup \[--apply\]/);
  assert.match(skill, /Run the runtime with `--release-setup` \(read-only\)/);
  assert.match(skill, /ask-release-setup/);
  assert.match(skill, /`--release-setup --apply`/);
});
