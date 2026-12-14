/**
 * release-setup.mjs — Detect and install the release-please setup of templates/release/.
 * Every repository gets the same files; only the release type and the starting version vary.
 */

import fs from "fs";
import path from "path";

export const RELEASE_FILES = [
  { path: "release-please-config.json", template: "release-please-config.json" },
  { path: ".release-please-manifest.json", template: "release-please-manifest.json" },
  { path: ".github/workflows/release-please.yml", template: "release-please.yml" },
];

const WORKFLOWS_DIR = ".github/workflows";
const SEMVER = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]*)?$/;

function readPackageJson(root) {
  const file = path.join(root, "package.json");
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}); fix it before setting up releases`);
  }
}

// A repository with package.json at its root releases as node; any other one as simple (version.txt).
export function releaseType(root) {
  return readPackageJson(root) ? "node" : "simple";
}

// The manifest must start at the version the project already declares, or release-please
// would count the first release from 0.0.0.
function startVersion(root) {
  const version = readPackageJson(root)?.version;
  return typeof version === "string" && SEMVER.test(version) ? version : "0.0.0";
}

// A workflow under another name that already runs the action counts as the workflow.
function existingReleaseWorkflow(root) {
  const dir = path.join(root, WORKFLOWS_DIR);
  if (!fs.existsSync(dir)) return null;
  const match = fs
    .readdirSync(dir)
    // statSync, not the name: a directory or a broken link called *.yml is not a workflow.
    .filter((name) => /\.ya?ml$/.test(name) && fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.isFile())
    .sort()
    .find((name) => fs.readFileSync(path.join(dir, name), "utf8").includes("release-please-action"));
  return match ? `${WORKFLOWS_DIR}/${match}` : null;
}

// lstat, not exists: a symbolic link (even a broken one) is a file we must not replace.
const present = (root, relative) => fs.lstatSync(path.join(root, relative), { throwIfNoEntry: false }) !== undefined;

export function detectRelease(root) {
  const workflow = existingReleaseWorkflow(root);
  const files = RELEASE_FILES.map((file) => {
    if (present(root, file.path)) return { path: file.path, status: "present" };
    if (file.template === "release-please.yml" && workflow) return { path: workflow, status: "present" };
    return { path: file.path, status: "missing" };
  });
  return {
    releaseType: releaseType(root),
    files,
    offer: files.filter((file) => file.status === "missing").map((file) => file.path),
  };
}

function render(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (placeholder, key) => values[key] ?? placeholder);
}

const PERMISSION_STEP =
  "Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests, or a RELEASE_PLEASE_TOKEN secret";

// release-please opens its PR with GITHUB_TOKEN unless RELEASE_PLEASE_TOKEN exists, and GitHub turns
// "Allow GitHub Actions to create and approve pull requests" off by default, so the first run of a
// new repository fails. Only read-only `gh` calls: the person enables it. `gh(args)` returns
// { ok, stdout, stderr }; any failure other than a missing secret leaves the check uncovered.
export function releasePermission(gh) {
  const view = gh(["repo", "view", "--json", "nameWithOwner"]);
  if (!view.ok) return { status: "uncovered", reason: view.stderr.trim() };
  const repository = JSON.parse(view.stdout).nameWithOwner;
  const workflow = gh(["api", `repos/${repository}/actions/permissions/workflow`]);
  if (!workflow.ok) return { status: "uncovered", repository, reason: workflow.stderr.trim() };
  if (JSON.parse(workflow.stdout).can_approve_pull_request_reviews === true) return { status: "ok", repository };
  const secret = gh(["api", `repos/${repository}/actions/secrets/RELEASE_PLEASE_TOKEN`]);
  if (secret.ok) return { status: "ok", repository };
  if (!/HTTP 404/.test(secret.stderr)) return { status: "uncovered", repository, reason: secret.stderr.trim() };
  return {
    status: "missing",
    repository,
    fixCommand: `gh api -X PUT repos/${repository}/actions/permissions/workflow -F can_approve_pull_request_reviews=true`,
    fixStep: PERMISSION_STEP,
  };
}

// Writes only the missing files; the "wx" flag refuses to replace one that appeared meanwhile.
export function installRelease(root, templatesDir) {
  const { offer } = detectRelease(root);
  const values = { releaseType: releaseType(root), version: startVersion(root) };
  const created = [];
  for (const file of RELEASE_FILES.filter((entry) => offer.includes(entry.path))) {
    const target = path.join(root, file.path);
    const text = render(fs.readFileSync(path.join(templatesDir, file.template), "utf8"), values);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text, { flag: "wx" });
    created.push(file.path);
  }
  return created;
}
