#!/usr/bin/env node
/**
 * scripts/flow-ship.mjs — the mechanical part of /flow-ship, answered in JSON (FS51).
 *
 * Usage:
 *   node flow-ship.mjs [--unstage]             Which stage comes first: `commit`, `pr`, `nothing-to-ship` or `staged-files`
 *   node flow-ship.mjs --verify-commit <oid>   Verify the commit stage against the HEAD before it, then run the review
 *                                              prefilter once: `review`, `pr` or `mismatch`
 *   node flow-ship.mjs --verify-pr             Verify the PR with `gh pr view`: `published` or `mismatch`
 *
 * It writes nothing itself (the prefilter stores its evidence in .git/flow/, as /flow-review always does) and runs no agent: the agent runs flow-commit, flow-review and flow-pr, and this script tells it
 * which one comes next. It never merges. Exit codes: 0 a stage to run or a published PR, 1 the chain stops, 2 error.
 */
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { remoteBase } from "./lib/diff-size.mjs";
import { runFileSafe } from "./lib/helpers.mjs";

const SCHEMA = "flow-ship/v1";
const REVIEW_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "flow-review.mjs");

const gitEnv = { ...process.env, LANG: "C", LC_ALL: "C" };
const git = (...args) => runFileSafe("git", args, { env: gitEnv });

function finish(result, status = 0) {
  process.stdout.write(`${JSON.stringify({ schema: SCHEMA, ...result }, null, 2)}\n`);
  process.exit(status);
}

const changedTree = () => Boolean(git("status", "--porcelain").stdout);
const stagedFiles = () => Boolean(git("diff", "--cached", "--name-only").stdout);

function plan(unstage) {
  const remote = remoteBase(process.cwd());
  if (!remote) throw new Error("origin/HEAD names no default branch; run `git remote set-head origin --auto`.");
  const base = remote.replace(/^origin\//, "");
  const branch = git("symbolic-ref", "-q", "--short", "HEAD").stdout || null;
  const head = git("rev-parse", "HEAD").stdout;
  const state = { mode: "plan", branch, base, head, unstage };
  if (stagedFiles() && !unstage) return finish({ ...state, outcome: "staged-files", continue: "/flow-ship --unstage" }, 1);
  if (!branch) throw new Error("HEAD is detached; check out the task branch.");
  if (changedTree()) return finish({ ...state, outcome: "commit" });
  if (branch === base) return finish({ ...state, outcome: "nothing-to-ship" }, 1);
  return finish({ ...state, outcome: "pr" });
}

// The flow-review prefilter, once. Any failure fails closed: the PR stage still runs and its gates block.
function prefilter() {
  const since = remoteBase(process.cwd());
  if (!since) return { ok: false, error: "origin/HEAD names no default branch to compare against." };
  const command = process.env.FLOW_SHIP_REVIEW_SCRIPT || REVIEW_SCRIPT;
  const result = runFileSafe(process.execPath, [command, "--prepare", "--since", since]);
  let report = null;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    report = null;
  }
  if (!result.ok || !report || report.status === "ERROR") {
    return { ok: false, error: report?.error || result.output || `flow-review exited ${result.status}` };
  }
  const criteria = Array.isArray(report.criteria?.criteria) ? report.criteria.criteria : [];
  return { ok: true, pending: Number(report.review?.pending) || 0, criteria, ficha: report.criteria?.ficha ?? null };
}

function verifyCommit(before) {
  if (!/^[0-9a-f]{40,64}$/.test(before ?? "")) throw new Error(`--verify-commit needs the full HEAD before the commit stage, got '${before ?? ""}'.`);
  const head = git("rev-parse", "HEAD").stdout;
  const failed = [];
  if (head === before) failed.push("head-unchanged");
  if (changedTree()) failed.push("tree-dirty");
  if (stagedFiles()) failed.push("index-not-empty");
  const state = { mode: "verify-commit", before, head };
  if (failed.length) return finish({ ...state, outcome: "mismatch", failed, continue: "/flow-commit" }, 1);
  const review = prefilter();
  const needsReviewer = review.ok && (review.pending > 0 || review.criteria.length > 0);
  return finish({ ...state, outcome: needsReviewer ? "review" : "pr", prefilter: review });
}

// The same gh override as /flow-pr, so tests and wrappers fake one command for both.
function ghPrView() {
  const command = process.env.FLOW_PR_GH_SCRIPT ? process.execPath : process.env.FLOW_PR_GH || "gh";
  const prefix = process.env.FLOW_PR_GH_SCRIPT ? [process.env.FLOW_PR_GH_SCRIPT] : [];
  const result = runFileSafe(command, [...prefix, "pr", "view", "--json", "state,isDraft,headRefOid,url"]);
  try {
    return result.ok ? JSON.parse(result.stdout) : null;
  } catch {
    return null;
  }
}

function verifyPr() {
  const head = git("rev-parse", "HEAD").stdout;
  const pr = ghPrView();
  const failed = [];
  if (!pr) failed.push("pr-not-found");
  else {
    if (pr.state !== "OPEN") failed.push("pr-not-open");
    if (pr.isDraft !== false) failed.push("pr-draft");
    if (pr.headRefOid !== head) failed.push("pr-head-differs");
  }
  const state = { mode: "verify-pr", head, url: pr?.url ?? null };
  if (failed.length) return finish({ ...state, outcome: "mismatch", failed, continue: "/flow-pr" }, 1);
  return finish({ ...state, outcome: "published" });
}

function main() {
  const args = process.argv.slice(2);
  const top = git("rev-parse", "--show-toplevel");
  if (!top.ok) throw new Error("Not inside a Git repository.");
  process.chdir(top.stdout);
  if (args[0] === "--verify-commit" && args.length === 2) return verifyCommit(args[1]);
  if (args[0] === "--verify-pr" && args.length === 1) return verifyPr();
  if (args.length === 0 || (args.length === 1 && args[0] === "--unstage")) return plan(args.length === 1);
  throw new Error(`Unknown arguments '${args.join(" ")}'; use [--unstage], --verify-commit <oid> or --verify-pr.`);
}

try {
  main();
} catch (error) {
  finish({ outcome: "error", error: error.message }, 2);
}
