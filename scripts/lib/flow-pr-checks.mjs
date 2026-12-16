import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The local checks gate of /flow-pr: it consumes the evidence of /flow-check
// bound to the tree, renews it when it is stale, and blocks when a check fails.

const FLOW_CHECK = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "flow-check.mjs",
);
const MAX_OUTPUT = 64 * 1024 * 1024;
const START = "<!-- flow-pr:local-checks -->";
const END = "<!-- /flow-pr:local-checks -->";
export const STATUS_CONTEXT = "flow/local-checks";

function checksFailed(message) {
  return Object.assign(new Error(message), { code: "checks-failed" });
}

function flowCheck(root, args) {
  const response = spawnSync(process.execPath, [FLOW_CHECK, ...args], {
    cwd: root,
    encoding: "utf8",
    shell: false,
    maxBuffer: MAX_OUTPUT,
  });
  try {
    return JSON.parse(response.stdout);
  } catch {
    throw checksFailed(
      `flow-check ${args[0]} did not return its result; run /flow-check ${args[0]} to see why.`,
    );
  }
}

function failedIds(record) {
  return (record.checks || [])
    .filter((check) => check.status === "failed" || check.status === "error")
    .map((check) => check.id);
}

/**
 * Returns the checks evidence of the branch (`--since <baseOid>`) for the
 * commit `headOid`. Fresh passing or unconfigured evidence is reused; anything
 * else (missing, stale, corrupt or failing) runs `--auto` again, and so does
 * `rerun`: the stored file is local and unauthenticated, so a status published
 * to GitHub is always backed by a run of its own. Throws `checks-failed` when a
 * check fails or the run cannot be bound to the tree. Messages are static.
 */
export function localChecks({ root, baseOid, headOid, rerun = false }) {
  const scope = ["--since", baseOid];
  let refreshed = false;
  let evidence = flowCheck(root, ["--evidence", ...scope]);
  const reusable =
    !rerun &&
    evidence.status === "FRESH" &&
    ["PASS", "UNCONFIGURED", "SKIP"].includes(evidence.evidence?.stored?.status);
  if (!reusable) {
    const run = flowCheck(root, ["--auto", ...scope]);
    if (run.status === "ERROR")
      throw checksFailed(
        "flow-check could not run the checks (for example an invalid .flow/checks.json); run /flow-check --auto to see why.",
      );
    refreshed = true;
    const dirty = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: root,
      encoding: "utf8",
      shell: false,
    });
    if (dirty.status !== 0 || dirty.stdout.trim())
      throw checksFailed(
        "The checks changed the working tree (tree changed): their evidence cannot describe the commit to publish. Make them leave the tree clean, or ignore what they write.",
      );
    evidence = flowCheck(root, ["--evidence", ...scope]);
    if (evidence.status === "MISSING")
      throw checksFailed(
        "The checks ran but their evidence could not be stored in .git/flow/; run /flow-check --auto to see why.",
      );
    if (evidence.status !== "FRESH")
      throw checksFailed(
        `The checks evidence does not describe the commit to publish (${evidence.status}); run /flow-check --evidence to see why.`,
      );
  }
  // The evidence may come from before the commit of the same tree: the commit it
  // describes is `evidence.head`, not the HEAD the run saw.
  const record = { ...evidence.evidence.stored, head: evidence.evidence.head };
  if (record.head !== headOid)
    throw checksFailed("The checks evidence belongs to another commit; prepare again.");
  const failed = failedIds(record);
  if (record.status === "FAIL")
    throw checksFailed(
      failed.length
        ? `Local checks failed: ${failed.join(", ")}. Fix them, commit, and run /flow-pr again.`
        : "Local checks failed on an error finding. Run /flow-check --auto to see it.",
    );
  const checks = (record.checks || []).map(({ id, status }) => ({ id, status }));
  if (record.status === "PASS")
    return { status: "PASS", refreshed, reason: null, head: record.head, tree: record.tree, checks };
  return {
    status: "UNCOVERED",
    refreshed,
    reason:
      record.status === "UNCONFIGURED"
        ? "no .flow/checks.json"
        : "no configured check applies to the files of the branch",
    head: record.head,
    tree: record.tree,
    checks,
  };
}

/**
 * The checks of /flow-commit (FS55) on the pending tree, scoped like /flow-pr
 * (`--since <baseOid>`) so the evidence it stores is the one /flow-pr reuses
 * once the commits hold exactly that tree. Fresh evidence is reused. It never
 * throws: a failure is a status to warn about, because /flow-pr is the gate.
 */
export function pendingChecks({ root, baseOid }) {
  if (!fs.existsSync(path.join(root, ".flow", "checks.json")))
    return { status: "UNCOVERED", reused: false, reason: "no .flow/checks.json", failed: [] };
  const scope = ["--since", baseOid];
  try {
    const evidence = flowCheck(root, ["--evidence", ...scope]);
    const reused = evidence.status === "FRESH" && Boolean(evidence.evidence?.stored?.status);
    const record = reused ? evidence.evidence.stored : flowCheck(root, ["--auto", ...scope]);
    const checks = (reused ? record.checks : record.evidence?.checks) || [];
    if (record.status === "ERROR")
      return { status: "ERROR", reused, reason: "run /flow-check --auto to see why", failed: [] };
    if (record.status === "FAIL") return { status: "FAIL", reused, reason: null, failed: failedIds({ checks }) };
    if (record.status === "PASS") return { status: "PASS", reused, reason: null, failed: [] };
    return { status: "UNCOVERED", reused, reason: "no configured check applies to the changed files", failed: [] };
  } catch (error) {
    return { status: "ERROR", reused: false, reason: error.message, failed: [] };
  }
}

function section(local) {
  const lines = [START, "## Chequeos locales", ""];
  const origin = local.refreshed
    ? "corridos por `/flow-pr` con `/flow-check --auto`"
    : "evidencia vigente de `/flow-check --auto`";
  if (local.status === "PASS") {
    lines.push(`Estado: PASS en \`${local.head.slice(0, 7)}\`, ${origin}.`, "");
    for (const check of local.checks) lines.push(`- \`${check.id}\`: ${check.status}`);
  } else {
    lines.push(`Estado: no cubierto (${local.reason}): ningún chequeo corrió sobre \`${local.head.slice(0, 7)}\`.`);
  }
  lines.push(END);
  return lines.join("\n");
}

/** The body without any local checks section or stray local checks marker. */
export function withoutEvidence(body) {
  let kept = body;
  // A start marker without its end drops the rest: no forged section survives.
  for (let start = kept.indexOf(START); start >= 0; start = kept.indexOf(START)) {
    const end = kept.indexOf(END, start);
    kept = kept.slice(0, start) + (end < 0 ? "" : kept.slice(end + END.length));
  }
  return kept.split(END).join("");
}

/** The PR body with exactly one local checks section, replacing a previous one. */
export function withEvidence(body, local) {
  const trimmed = withoutEvidence(body).replace(/\s+$/, "");
  return `${trimmed ? `${trimmed}\n\n` : ""}${section(local)}`;
}

function description(checks) {
  const passed = checks.filter((check) => check.status === "passed").length;
  const skipped = checks.length - passed;
  return `${passed} local checks passed${skipped ? `, ${skipped} skipped` : ""} (flow-check)`;
}

/** `gh` arguments that publish the passing checks as a commit status of `sha` in `target`. */
export function commitStatusArgs(target, sha, local) {
  return [
    "api",
    "--method",
    "POST",
    `repos/${target.owner}/${target.name}/statuses/${sha}`,
    "-f",
    "state=success",
    "-f",
    `context=${STATUS_CONTEXT}`,
    "-f",
    `description=${description(local.checks)}`,
  ];
}
