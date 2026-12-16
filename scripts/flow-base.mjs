#!/usr/bin/env node
/**
 * flow-base.mjs — Branch listing / checkout / deletion helper
 * Node.js ESM, zero external dependencies, cross-platform (Windows + Linux/macOS)
 *
 * Modes:
 *   --auto-list                                   Fetch + classify branches → JSON
 *   <branch-or-alias>                             Resolve + checkout branch, pulling when applicable → JSON
 *   --exact-branch <name>                         Checkout exact inventory identity via direct safety path → JSON
 *   --stash [<branch-or-alias>]                   Direct switch carrying a dirty worktree: stash (incl. untracked) → switch → update → pop
 *                                                 A fast-forward adds `playbookSync`: whether the pulled changes touch
 *                                                 dependencies, infrastructure or patterns (suggests /flow-playbook-sync)
 *                                                 With .flow/ui.json, a successful switch adds `pendingScreens`
 *                                                 ({ path, count }) when screens still wait for a review
 *   --checkout --branch <name> [--pull]           Checkout local/remote branch → JSON
 *   --delete --branch <name>                      Delete local branch → JSON
 *   --delete --branch <name> --force              Force delete local branch → JSON
 *   --agents-blocks [--profile <p,q>]             Compare AGENTS.md blocks with templates/agents/ → JSON (read-only)
 *   --agents-blocks [--profile <p,q>] --apply --block <a,b>   Insert missing / update outdated AGENTS.md blocks → JSON
 *   --release-setup                               Report which release-please files of templates/release/ are missing and whether
 *                                                 GitHub lets release-please open its PR → JSON (read-only)
 *   --release-setup --apply                       Create the missing release-please files, never overwriting one → JSON
 */

import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import process from "process";
import { fileURLToPath } from "url";

import {
  applyBlocks,
  compareBlocks,
  loadCatalog,
  offeredBlocks,
  publicReport,
} from "./lib/agents-blocks.mjs";
import {
  DEFAULT_BRANCH_ORDER,
  DEVELOPMENT_FALLBACK,
  parseArgs,
  PROTECTED_BRANCHES as PROTECTED_BRANCH_NAMES,
} from "./lib/helpers.mjs";
import { playbookSignals } from "./lib/playbook-signals.mjs";
import { detectRelease, installRelease, releasePermission } from "./lib/release-setup.mjs";
import { countPendingScreens, readUiConfig } from "./lib/ui-rules.mjs";

const TEMPLATES_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "templates",
  "agents",
);
const RELEASE_TEMPLATES_DIR = path.join(path.dirname(TEMPLATES_DIR), "release");

const PROTECTED_BRANCHES = new Set(PROTECTED_BRANCH_NAMES);

function output(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + "\n");
}

function failJson(mode, error, extra = {}, nextAction = "error") {
  output({
    success: false,
    mode,
    dryRun: false,
    ...extra,
    error,
    nextAction,
  });
  process.exit(1);
}

function runGitSafe(args) {
  try {
    return {
      ok: true,
      output: execFileSync("git", args, {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
        cwd: process.cwd(),
        env: { ...process.env, LANG: "C", LC_ALL: "C" },
      }).trimEnd(),
    };
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : "";
    return { ok: false, output: stderr || err.message || String(err) };
  }
}

function parseBranchLines(rawOutput) {
  return rawOutput
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const isCurrent = line.startsWith("*");
      const cleaned = isCurrent ? line.slice(1).trim() : line;
      const [name, relativeDate = "unknown"] = cleaned.split("|");
      return {
        name: name.trim(),
        relativeDate: relativeDate.trim(),
        isCurrent,
      };
    })
    .filter(
      (branch) =>
        branch.name &&
        !branch.name.includes("HEAD ->") &&
        branch.name !== "origin",
    );
}

function buildBranchInventory({ requireFetch = false } = {}) {
  const fetchResult = runGitSafe(["fetch", "origin"]);
  if (requireFetch && !fetchResult.ok) {
    throw new Error(`Fetch from origin failed: ${fetchResult.output}`);
  }
  const listResult = runGitSafe([
    "branch",
    "-a",
    "--sort=-committerdate",
    "--format=%(refname:short)|%(committerdate:relative)",
  ]);
  const currentResult = runGitSafe(["branch", "--show-current"]);

  if (!listResult.ok) {
    throw new Error(`Could not list branches: ${listResult.output}`);
  }

  const parsed = parseBranchLines(listResult.output);
  const locals = new Map();
  const remotes = new Map();
  const currentBranch = currentResult.ok
    ? currentResult.output.trim() || null
    : null;

  for (const branch of parsed) {
    if (branch.name.startsWith("origin/")) {
      const remoteName = branch.name.replace(/^origin\//, "");
      if (!remotes.has(remoteName))
        remotes.set(remoteName, branch.relativeDate);
      continue;
    }

    if (!locals.has(branch.name)) locals.set(branch.name, branch.relativeDate);
  }

  const orderedNames = [];
  const pushUnique = (name) => {
    if (!name || orderedNames.includes(name)) return;
    orderedNames.push(name);
  };

  if (locals.has("development") || remotes.has("development"))
    pushUnique("development");
  parsed.forEach((branch) => {
    pushUnique(branch.name.replace(/^origin\//, ""));
  });

  const entries = orderedNames.map((name) => {
    const hasLocal = locals.has(name);
    const hasRemote = remotes.has(name);
    const type =
      hasLocal && hasRemote
        ? "local+remote"
        : hasLocal
          ? "local only"
          : "remote only";
    return {
      name,
      type,
      relativeDate: locals.get(name) || remotes.get(name) || "unknown",
      isCurrent: currentBranch === name,
      protected: PROTECTED_BRANCHES.has(name),
    };
  });

  const grouped = {
    "local+remote": entries
      .filter((entry) => entry.type === "local+remote")
      .slice(0, 10),
    "local only": entries
      .filter((entry) => entry.type === "local only")
      .slice(0, 10),
    "remote only": entries
      .filter((entry) => entry.type === "remote only")
      .slice(0, 10),
  };

  const finalEntries = [
    ...grouped["local+remote"],
    ...grouped["local only"],
    ...grouped["remote only"],
  ]
    .slice(0, 30)
    .map((entry, index) => ({ ...entry, index: index + 1 }));

  const allEntries = entries.map((entry, index) => ({
    ...entry,
    index: index + 1,
  }));

  return {
    fetched: fetchResult.ok,
    currentBranch,
    branches: finalEntries,
    allBranches: allEntries,
  };
}

function buildDisplayTable(branches) {
  const lines = [];
  let lastType = null;

  for (const b of branches) {
    if (b.type !== lastType) {
      if (lastType !== null) lines.push("");
      lines.push(`**${b.type}**`);
      lastType = b.type;
    }
    const current = b.isCurrent ? " ◀" : "";
    const prot = b.protected ? " 🔒" : "";
    lines.push(`  ${b.index}. ${b.name}  (${b.relativeDate})${current}${prot}`);
  }

  return lines.join("\n");
}

function buildInteractionInstructions() {
  return [
    "Ingresá solo un número para cambiar a esa rama y hacer pull/update del remoto si corresponde.",
    "Ingresá números seguidos de `eliminar` para borrar ramas locales, por ejemplo: `2 eliminar`, `2-7 eliminar`, `3,5 eliminar`.",
  ].join("\n");
}

function resolveDirectBranch(branchOrAlias, branches) {
  if (!branchOrAlias || branchOrAlias.startsWith("-")) {
    return { status: "none", matches: [] };
  }

  if (branchOrAlias === "dev" || branchOrAlias === "develop") {
    const match = DEVELOPMENT_FALLBACK.map((name) =>
      branches.find((branch) => branch.name === name),
    ).find(Boolean);
    return match
      ? { status: "resolved", branch: match, matches: [match] }
      : { status: "none", matches: [] };
  }

  if (["development", "main", "master"].includes(branchOrAlias)) {
    const match = branches.find((branch) => branch.name === branchOrAlias);
    return match
      ? { status: "resolved", branch: match, matches: [match] }
      : { status: "none", matches: [] };
  }

  const exactMatch = branches.find((branch) => branch.name === branchOrAlias);
  if (exactMatch) {
    return { status: "resolved", branch: exactMatch, matches: [exactMatch] };
  }

  const prefixMatches = branches.filter((branch) =>
    branch.name.startsWith(branchOrAlias),
  );
  if (prefixMatches.length === 1) {
    return {
      status: "resolved",
      branch: prefixMatches[0],
      matches: prefixMatches,
    };
  }

  return {
    status: prefixMatches.length > 1 ? "ambiguous" : "none",
    matches: prefixMatches,
  };
}

function autoList(inventory = buildBranchInventory()) {
  output({
    success: true,
    mode: "auto-list",
    dryRun: false,
    currentBranch: inventory.currentBranch,
    branches: inventory.branches,
    allBranches: inventory.allBranches,
    display: buildDisplayTable(inventory.branches),
    instructions: buildInteractionInstructions(),
    nextAction: "select-branch",
  });
}

function trackingState(branch) {
  const upstreamResult = runGitSafe([
    "for-each-ref",
    "--format=%(upstream:short)",
    `refs/heads/${branch}`,
  ]);
  if (!upstreamResult.ok) {
    throw new Error(
      `Could not inspect tracking for '${branch}': ${upstreamResult.output}`,
    );
  }

  const upstream = upstreamResult.output.trim();
  if (upstream) {
    return { status: "existing", upstream };
  }

  const remoteRefsResult = runGitSafe([
    "for-each-ref",
    "--format=%(refname:short)",
    "refs/remotes",
  ]);
  if (!remoteRefsResult.ok) {
    throw new Error(
      `Could not inspect remote branches for '${branch}': ${remoteRefsResult.output}`,
    );
  }

  const suffix = `/${branch}`;
  const candidates = remoteRefsResult.output
    .split("\n")
    .map((remoteRef) => remoteRef.trim())
    .filter((remoteRef) => remoteRef.endsWith(suffix))
    .filter((remoteRef, index, all) => all.indexOf(remoteRef) === index);

  if (candidates.length === 1) {
    return { status: "configure", upstream: candidates[0] };
  }

  return {
    status: candidates.length > 1 ? "ambiguous" : "missing",
    candidates,
  };
}

function trackingError(branch, state) {
  if (state.status === "ambiguous") {
    return `Multiple remote branches correspond to '${branch}': ${state.candidates.join(", ")}; refusing to guess an upstream`;
  }
  return `No remote branch corresponds to local '${branch}', so tracking cannot be configured`;
}

function configureTracking(branch, state) {
  if (state.status !== "configure") {
    return { trackingConfigured: false, upstream: state.upstream || null };
  }

  const result = runGitSafe([
    "branch",
    "--set-upstream-to",
    state.upstream,
    branch,
  ]);
  if (!result.ok) {
    throw new Error(
      `Could not configure tracking for '${branch}' to '${state.upstream}': ${result.output}`,
    );
  }

  return { trackingConfigured: true, upstream: state.upstream };
}

function checkoutBranch(flags, options = {}) {
  const branch = flags["branch"];
  const autoPull = Boolean(flags["pull"]);
  const mode = options.mode || "checkout";

  if (!branch || branch === true) {
    failJson(mode, "Error: --checkout requires --branch <name>");
  }

  const inventory = options.inventory || buildBranchInventory();
  const entry = inventory.allBranches.find((item) => item.name === branch);
  if (!entry) {
    failJson(mode, `Branch '${branch}' not found in inventory`, { branch });
  }

  const state = entry.type === "local+remote" ? trackingState(branch) : null;
  if (state && !["existing", "configure"].includes(state.status)) {
    failJson(mode, trackingError(branch, state), {
      branch,
      type: entry.type,
      trackingConfigured: false,
    });
  }

  const checkoutResult =
    entry.type === "remote only"
      ? runGitSafe(["checkout", "--track", `origin/${branch}`])
      : runGitSafe(["checkout", branch]);

  if (!checkoutResult.ok) {
    failJson(mode, `Checkout failed: ${checkoutResult.output}`, {
      branch,
      type: entry.type,
      trackingConfigured: false,
    });
  }

  let tracking = {
    trackingConfigured: entry.type === "remote only",
    upstream: `origin/${branch}`,
  };
  if (state) {
    try {
      tracking = configureTracking(branch, state);
    } catch (error) {
      failJson(mode, error.message || String(error), {
        branch,
        type: entry.type,
        trackingConfigured: false,
      });
    }
  }

  let updateCount = null;
  let pullResult = null;
  let nextAction = "done";

  if (entry.type === "local+remote") {
    const updateCheck = runGitSafe([
      "rev-list",
      `HEAD..${tracking.upstream}`,
      "--count",
    ]);
    if (updateCheck.ok) {
      updateCount = Number.parseInt(updateCheck.output, 10) || 0;

      if (updateCount > 0) {
        if (autoPull) {
          pullResult = runGitSafe(["pull", "--ff-only"]);
          nextAction = pullResult.ok ? "done" : "pull-error";
        } else {
          nextAction = "ask-pull";
        }
      }
    }
  }

  output({
    success: true,
    mode,
    dryRun: false,
    requestedBranch: options.requestedBranch || branch,
    branch,
    type: entry.type,
    trackingConfigured: tracking.trackingConfigured,
    updateCount,
    pulled: autoPull && pullResult !== null,
    pullSuccess: pullResult ? pullResult.ok : null,
    error: pullResult && !pullResult.ok ? pullResult.output : null,
    nextAction,
  });
}

function deleteBranch(flags) {
  const branch = flags["branch"];
  const force = Boolean(flags["force"]);

  if (!branch || branch === true) {
    failJson("delete", "Error: --delete requires --branch <name>");
  }

  const inventory = buildBranchInventory();
  const entry = inventory.allBranches.find((item) => item.name === branch);
  if (!entry) {
    failJson("delete", `Branch '${branch}' not found in inventory`, { branch });
  }

  if (entry.protected) {
    failJson(
      "delete",
      `Branch '${branch}' is protected and cannot be deleted`,
      {
        branch,
        type: entry.type,
      },
    );
  }

  if (entry.type === "remote only") {
    failJson("delete", "Only local branches can be deleted", {
      branch,
      type: entry.type,
    });
  }

  if (entry.isCurrent) {
    failJson("delete", "Cannot delete the currently checked out branch", {
      branch,
      type: entry.type,
    });
  }

  const result = runGitSafe(["branch", force ? "-D" : "-d", "--", branch]);
  const unmerged =
    !force && /not fully merged|not yet merged/i.test(result.output);

  output({
    success: result.ok,
    mode: "delete",
    dryRun: false,
    branch,
    force,
    error: result.ok ? null : result.output,
    nextAction: result.ok ? "done" : unmerged ? "ask-force-delete" : "error",
  });

  if (!result.ok) {
    process.exit(1);
  }
}

function showDirectOptions(branchOrAlias, resolution, inventory) {
  const optionBranches =
    resolution.matches.length > 0
      ? resolution.matches.map((match, index) => ({
          ...match,
          index: index + 1,
        }))
      : inventory.branches;

  output({
    success: false,
    mode: "direct",
    dryRun: false,
    requestedBranch: branchOrAlias,
    currentBranch: inventory.currentBranch,
    branches: optionBranches,
    display: buildDisplayTable(optionBranches),
    instructions: buildInteractionInstructions(),
    error:
      resolution.status === "ambiguous"
        ? `Branch '${branchOrAlias}' is ambiguous: ${resolution.matches.map((match) => match.name).join(", ")}`
        : `Branch '${branchOrAlias}' was not found`,
    nextAction: resolution.status === "ambiguous" ? "select-branch" : "error",
  });
  process.exitCode = 1;
}

function directRelation(branch, upstream) {
  const result = runGitSafe([
    "rev-list",
    "--left-right",
    "--count",
    `${branch}...${upstream}`,
  ]);
  if (!result.ok)
    throw new Error(
      `Could not compare '${branch}' with ${upstream}: ${result.output}`,
    );
  const [ahead, behind] = result.output
    .trim()
    .split(/\s+/)
    .map((value) => Number.parseInt(value, 10));
  if (!Number.isSafeInteger(ahead) || !Number.isSafeInteger(behind)) {
    throw new Error(`Could not parse branch relation for '${branch}'`);
  }
  return { ahead, behind };
}

function directCheckoutError(branch, outputText) {
  if (
    /already checked out at|used by worktree|is checked out at/i.test(
      outputText,
    )
  ) {
    return `Branch '${branch}' is checked out in another worktree: ${outputText}`;
  }
  return `Checkout failed: ${outputText}`;
}

function assessFinishedCycle(target) {
  const cur = runGitSafe(["branch", "--show-current"]);
  const current = cur.ok ? cur.output.trim() : "";
  if (!current) return { ok: false, reason: "detached-head" };
  const count = runGitSafe(["rev-list", "--count", `${target}..HEAD`]);
  if (!count.ok) return { ok: false, reason: "unknown", detail: count.output };
  const commits = Number.parseInt(count.output, 10);
  if (commits === 0) return { ok: true, reason: "no-own-commits", current };
  const cherry = runGitSafe(["cherry", target, "HEAD"]);
  if (cherry.ok && !/^\+/m.test(cherry.output))
    return { ok: true, reason: "merged-equivalent", current };
  runGitSafe(["fetch", "--prune", "origin"]);
  const track = runGitSafe([
    "for-each-ref",
    "--format=%(upstream:track)",
    `refs/heads/${current}`,
  ]);
  if (track.ok && track.output.trim() === "[gone]")
    return { ok: true, reason: "upstream-deleted", current };
  const merged = mergedPrMatchesHead(current);
  if (merged) return { ok: true, reason: "merged-pr", current };
  return { ok: false, reason: "unmerged-commits", current, commits };
}

// A squash-merged PR leaves non-equivalent commits; accept it only when the
// PR's final commit is exactly the local HEAD, so unpublished commits are never lost.
function mergedPrMatchesHead(branch) {
  try {
    const head = runGitSafe(["rev-parse", "HEAD"]);
    if (!head.ok) return false;
    const out = execFileSync(
      "gh",
      ["pr", "list", "--state", "merged", "--head", branch, "--json", "headRefOid", "--limit", "20"],
      { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], cwd: process.cwd(), timeout: 15000 },
    );
    const prs = JSON.parse(out);
    return Array.isArray(prs) && prs.some((pr) => pr.headRefOid === head.output.trim());
  } catch {
    return false;
  }
}

// The suggestion is advisory: a failure here never fails the switch that already happened.
function playbookSyncSuggestion(beforeOid) {
  try {
    const root = runGitSafe(["rev-parse", "--show-toplevel"]);
    const changed = runGitSafe(["diff", "--name-only", "-z", beforeOid, "HEAD"]);
    if (!root.ok || !changed.ok) throw new Error(root.ok ? changed.output : root.output);
    return playbookSignals(root.output, changed.output.split("\0").filter(Boolean));
  } catch (error) {
    return {
      status: "ERROR",
      command: "/flow-playbook-sync",
      error: `Could not classify the merged changes: ${error.message || String(error)}`,
    };
  }
}

// Advisory like the playbook suggestion: no UI config, an invalid one or nothing pending adds nothing.
function pendingScreensReport() {
  try {
    const root = runGitSafe(["rev-parse", "--show-toplevel"]);
    if (!root.ok) return null;
    const ui = readUiConfig(root.output);
    if (!ui.present) return null;
    const pending = countPendingScreens(root.output, ui.config);
    return pending.count > 0 ? pending : null;
  } catch {
    // An unreadable .flow/ui.json is reported by /flow-ui, never by a branch switch.
    return null;
  }
}

function stashRef() {
  const result = runGitSafe(["rev-parse", "-q", "--verify", "refs/stash"]);
  return result.ok ? result.output : null;
}

function popStash(sha) {
  if (stashRef() !== sha)
    return {
      ok: false,
      output: "The saved stash is no longer the latest entry; pop it manually",
    };
  return runGitSafe(["stash", "pop", "--index"]);
}

function checkoutDirectBranch(
  branchOrAlias,
  { exact = false, inferDefault = false, stash = false } = {},
) {
  const status = runGitSafe([
    "status",
    "--porcelain=v1",
    "--untracked-files=normal",
  ]);
  if (!status.ok)
    failJson("direct", `Could not inspect worktree: ${status.output}`, {
      requestedBranch: branchOrAlias,
    });
  const dirty = Boolean(status.output);
  if (dirty && !stash) {
    failJson(
      "direct",
      "Direct branch switching requires a clean worktree; no changes were discarded. Tip: rerun with --stash to carry your local changes (stash, switch, update, restore).",
      {
        requestedBranch: branchOrAlias,
        dirty: true,
        hint: "/flow-base --stash",
      },
    );
  }

  const inventory = buildBranchInventory({ requireFetch: true });
  if (inferDefault) {
    const name = DEFAULT_BRANCH_ORDER.find((candidate) =>
      inventory.allBranches.some((item) => item.name === candidate),
    );
    if (!name) {
      autoList(inventory);
      return;
    }
    branchOrAlias = name;
  }

  const resolution =
    exact || inferDefault
      ? (() => {
          const match = inventory.allBranches.find(
            (item) => item.name === branchOrAlias,
          );
          return match
            ? { status: "resolved", branch: match, matches: [match] }
            : { status: "none", matches: [] };
        })()
      : resolveDirectBranch(branchOrAlias, inventory.allBranches);

  if (resolution.status !== "resolved") {
    showDirectOptions(branchOrAlias, resolution, inventory);
    return;
  }

  const entry = resolution.branch;
  const branch = entry.name;
  const state = entry.type === "local+remote" ? trackingState(branch) : null;
  if (state && !["existing", "configure"].includes(state.status)) {
    failJson("direct", trackingError(branch, state), {
      requestedBranch: branchOrAlias,
      branch,
      type: entry.type,
      trackingConfigured: false,
    });
  }

  const upstream = state?.upstream || `origin/${branch}`;
  const relation =
    entry.type === "local+remote"
      ? directRelation(branch, upstream)
      : { ahead: null, behind: null };
  if (relation.ahead > 0 && relation.behind > 0) {
    failJson(
      "direct",
      `Branch '${branch}' has diverged from ${upstream}; refusing a non-fast-forward update`,
      {
        requestedBranch: branchOrAlias,
        branch,
        ...relation,
      },
    );
  }

  if (dirty) {
    const target = entry.type === "local" ? branch : upstream;
    const cycle = assessFinishedCycle(target);
    if (!cycle.ok) {
      failJson(
        "direct",
        cycle.reason === "unmerged-commits"
          ? `--stash refused: '${cycle.current}' has ${cycle.commits} commit(s) not in ${target} (not merged yet). Finish that cycle (PR and merge) or switch manually; no changes were discarded`
          : cycle.reason === "detached-head"
            ? "--stash refused: HEAD is detached, so there is no finished branch cycle to leave; no changes were discarded"
            : `--stash refused: could not verify the current branch against ${target}: ${cycle.detail}`,
        {
          requestedBranch: branchOrAlias,
          branch,
          dirty: true,
          stashRefused: cycle.reason,
        },
      );
    }
  }

  let stashSha = null;
  if (dirty) {
    const before = stashRef();
    const saved = runGitSafe([
      "stash",
      "push",
      "--include-untracked",
      "-m",
      `flow-base --stash before switching to ${branch}`,
    ]);
    if (!saved.ok)
      failJson("direct", `Could not stash local changes: ${saved.output}`, {
        requestedBranch: branchOrAlias,
        branch,
        dirty: true,
      });
    const after = stashRef();
    if (after && after !== before) stashSha = after;
  }
  const stashExtras = () =>
    stashSha ? { stashed: true, stashKept: true, stashRef: stashSha } : {};

  const checkoutResult =
    entry.type === "remote only"
      ? runGitSafe(["checkout", "--track", `origin/${branch}`])
      : runGitSafe(["checkout", branch]);
  if (!checkoutResult.ok) {
    const restored = stashSha ? popStash(stashSha) : null;
    failJson("direct", directCheckoutError(branch, checkoutResult.output), {
      requestedBranch: branchOrAlias,
      branch,
      type: entry.type,
      trackingConfigured: false,
      ...(stashSha
        ? restored.ok
          ? { stashed: true, stashRestored: true }
          : { ...stashExtras(), stashRestoreError: restored.output }
        : {}),
    });
  }

  let tracking = { trackingConfigured: entry.type === "remote only", upstream };
  if (state) {
    try {
      tracking = configureTracking(branch, state);
    } catch (error) {
      failJson("direct", error.message || String(error), {
        requestedBranch: branchOrAlias,
        branch,
        type: entry.type,
        trackingConfigured: false,
        ...stashExtras(),
      });
    }
  }

  let updated = false;
  let playbookSync = null;
  if (entry.type === "local+remote" && relation.behind > 0) {
    const beforeOid = runGitSafe(["rev-parse", "HEAD"]);
    const updateResult = runGitSafe(["merge", "--ff-only", tracking.upstream]);
    if (!updateResult.ok) {
      failJson(
        "direct",
        `Fast-forward update from ${tracking.upstream} failed: ${updateResult.output}`,
        {
          requestedBranch: branchOrAlias,
          branch,
          trackingConfigured: tracking.trackingConfigured,
          ...relation,
          ...stashExtras(),
        },
        "update-error",
      );
    }
    updated = true;
    playbookSync = beforeOid.ok
      ? playbookSyncSuggestion(beforeOid.output)
      : {
          status: "ERROR",
          command: "/flow-playbook-sync",
          error: `Could not read HEAD before the update: ${beforeOid.output}`,
        };
  }

  let stashResult = {};
  if (stashSha) {
    const popped = popStash(stashSha);
    if (!popped.ok) {
      failJson(
        "direct",
        `Switched to '${branch}' but restoring your changes failed; they remain in the stash: ${popped.output}`,
        {
          requestedBranch: branchOrAlias,
          branch,
          updated,
          ...stashExtras(),
        },
        "stash-conflict",
      );
    }
    stashResult = { stashed: true, stashRestored: true };
  }

  const pendingScreens = pendingScreensReport();
  output({
    success: true,
    mode: "direct",
    dryRun: false,
    requestedBranch: branchOrAlias,
    branch,
    type: entry.type,
    fetched: true,
    trackingConfigured: tracking.trackingConfigured,
    ahead: relation.ahead,
    behind: relation.behind,
    updated,
    updateStrategy:
      entry.type === "local+remote"
        ? "ff-only"
        : entry.type === "remote only"
          ? "tracking-checkout"
          : "none",
    ...(playbookSync ? { playbookSync } : {}),
    ...(pendingScreens ? { pendingScreens } : {}),
    ...stashResult,
    nextAction: "done",
  });
}

function agentsBlocks(flags) {
  const mode = flags["apply"] ? "agents-blocks-apply" : "agents-blocks";
  const toplevel = runGitSafe(["rev-parse", "--show-toplevel"]);
  if (!toplevel.ok) failJson(mode, `Not inside a Git repository: ${toplevel.output}`);
  const file = path.join(toplevel.output, "AGENTS.md");
  const requestedProfiles =
    typeof flags["profile"] === "string" ? flags["profile"].split(",").map((name) => name.trim()).filter(Boolean) : [];
  // A --profile that names nothing is refused, never read as "base only".
  if ("profile" in flags && requestedProfiles.length === 0)
    failJson(mode, "--profile needs <name[,name]>, for example --profile panel,sala");
  let catalog;
  try {
    catalog = loadCatalog(TEMPLATES_DIR, requestedProfiles);
  } catch (error) {
    failJson(mode, error.message);
  }
  // Strict decoding: a lenient one would turn other encodings into U+FFFD outside the markers.
  const read = () => {
    if (!fs.existsSync(file)) return null;
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
    } catch (error) {
      if (error instanceof TypeError) failJson(mode, `${file} is not valid UTF-8; convert it before comparing its blocks`);
      throw error;
    }
  };
  const report = (text) => {
    const blocks = compareBlocks(text, catalog);
    const offer = offeredBlocks(blocks);
    return { agentsFile: file, exists: text !== null, profiles: catalog.profiles, blocks: publicReport(blocks), offer };
  };

  if (!flags["apply"]) {
    const result = report(read());
    output({
      success: true,
      mode,
      dryRun: true,
      ...result,
      nextAction: result.offer.length > 0 ? "ask-agents-blocks" : "done",
    });
    return;
  }

  const requested =
    typeof flags["block"] === "string"
      ? flags["block"].split(",").map((name) => name.trim()).filter(Boolean)
      : [];
  // A link could point outside the repository, and the rename below would replace it.
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())
    failJson(mode, `${file} is a symbolic link; update its blocks by hand`);
  let applied;
  try {
    applied = applyBlocks(read(), catalog, requested);
  } catch (error) {
    failJson(mode, error.message);
  }
  // Write next to the target and rename, so a failure never leaves a half-written AGENTS.md.
  const temporary = `${file}.flow-base-${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, applied.text, { flag: "wx" });
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
  output({
    success: true,
    mode,
    dryRun: false,
    applied: applied.applied,
    ...report(read()),
    nextAction: "done",
  });
}

// FLOW_BASE_GH_SCRIPT runs a Node script instead of `gh`, so the tests never reach GitHub.
function runGhReadOnly(args) {
  const fake = process.env.FLOW_BASE_GH_SCRIPT;
  try {
    const stdout = execFileSync(fake ? process.execPath : "gh", fake ? [fake, ...args] : args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
    });
    return { ok: true, stdout, stderr: "" };
  } catch (error) {
    return { ok: false, stdout: "", stderr: String(error.stderr || error.message) };
  }
}

// Advisory: a broken answer from GitHub leaves the permission uncovered, never fails the step.
function releasePermissionReport() {
  try {
    return releasePermission(runGhReadOnly);
  } catch (error) {
    return { status: "uncovered", reason: error.message };
  }
}

function releaseSetup(flags) {
  const mode = flags["apply"] ? "release-setup-apply" : "release-setup";
  const toplevel = runGitSafe(["rev-parse", "--show-toplevel"]);
  if (!toplevel.ok) failJson(mode, `Not inside a Git repository: ${toplevel.output}`);
  const root = toplevel.output;

  if (!flags["apply"]) {
    const report = detectRelease(root);
    output({
      success: true,
      mode,
      dryRun: true,
      root,
      ...report,
      releasePermission: releasePermissionReport(),
      nextAction: report.offer.length > 0 ? "ask-release-setup" : "done",
    });
    return;
  }

  const created = installRelease(root, RELEASE_TEMPLATES_DIR);
  output({
    success: true,
    mode,
    dryRun: false,
    root,
    created,
    ...detectRelease(root),
    releasePermission: releasePermissionReport(),
    nextAction: "done",
  });
}

function printHelp() {
  process.stderr.write(
    [
      "flow-base.mjs — Branch listing / checkout / deletion helper",
      "",
      "Usage:",
      "  node flow-base.mjs --default   (dev, develop, development, main, master; else list)",
      "  node flow-base.mjs list",
      "  node flow-base.mjs --auto-list",
      "  node flow-base.mjs <branch-or-alias>",
      "  node flow-base.mjs --exact-branch <name>",
      "  node flow-base.mjs --stash [<branch-or-alias>]   (carry local changes: stash -u, switch, update, pop; default branch when omitted)",
      "  node flow-base.mjs --checkout --branch <name> [--pull]",
      "  node flow-base.mjs --delete --branch <name> [--force]",
      "  node flow-base.mjs --agents-blocks [--profile <panel,sala,piloto>]   (profile base always; others add their blocks or regions)",
      "  node flow-base.mjs --agents-blocks [--profile <panel,sala,piloto>] --apply --block <name[,name]>",
      "  node flow-base.mjs --release-setup [--apply]   (release-please files from templates/release/ and the Actions permission they need; --apply never overwrites)",
    ].join("\n") + "\n",
  );
}

const argv = process.argv.slice(2);
const stashMode = argv.includes("--stash");
const rawArgs = argv.filter((arg) => arg !== "--stash");
const flags = parseArgs();
if (stashMode && !rawArgs.includes("--default")) {
  const carriable =
    rawArgs.length === 0 ||
    (rawArgs.length === 1 && !rawArgs[0].startsWith("--") && rawArgs[0] !== "list") ||
    (rawArgs.length === 2 && rawArgs[0] === "--exact-branch");
  if (!carriable) failJson("direct", "--stash only combines with a branch, --exact-branch <name> or no argument");
}
const directBranchArg =
  rawArgs.length === 1 && !rawArgs[0].startsWith("--") ? rawArgs[0] : null;
const exactBranchArg =
  rawArgs.length === 2 && rawArgs[0] === "--exact-branch" ? rawArgs[1] : null;

try {
  if (flags["agents-blocks"]) {
    agentsBlocks(flags);
  } else if (flags["release-setup"]) {
    releaseSetup(flags);
  } else if (flags["auto-list"] || rawArgs[0] === "list") {
    autoList();
  } else if (flags["default"] || (stashMode && rawArgs.length === 0)) {
    checkoutDirectBranch("", { inferDefault: true, stash: stashMode });
  } else if (directBranchArg) {
    checkoutDirectBranch(directBranchArg, { stash: stashMode });
  } else if (rawArgs[0] === "--exact-branch") {
    if (
      !exactBranchArg ||
      !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(exactBranchArg)
    )
      failJson("direct", "Exact branch requires one valid branch name");
    checkoutDirectBranch(exactBranchArg, { exact: true, stash: stashMode });
  } else if (flags["checkout"]) {
    checkoutBranch(flags);
  } else if (flags["delete"]) {
    deleteBranch(flags);
  } else {
    printHelp();
    process.exit(1);
  }
} catch (error) {
  const mode = flags["agents-blocks"]
    ? flags["apply"]
      ? "agents-blocks-apply"
      : "agents-blocks"
    : flags["release-setup"]
      ? flags["apply"]
        ? "release-setup-apply"
        : "release-setup"
    : flags["auto-list"] || rawArgs[0] === "list"
      ? "auto-list"
      : flags["default"] || stashMode || directBranchArg || rawArgs[0] === "--exact-branch"
        ? "direct"
        : flags["checkout"]
          ? "checkout"
          : flags["delete"]
            ? "delete"
            : "unknown";
  failJson(mode, error.message || String(error));
}
