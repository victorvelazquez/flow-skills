#!/usr/bin/env node
/**
 * flow-refactor.mjs — Deterministic, read-only smell detection and draft output.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "./lib/helpers.mjs";
import { getScopeInfo } from "./lib/scope.mjs";
import {
  compareFindings,
  loadLimits,
  scanSmells,
  smellDraft,
} from "./lib/smell-rules.mjs";

const compare = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const portablePath = (value) =>
  /^[A-Za-z0-9._/-]+$/.test(value) &&
  !value.startsWith("/") &&
  value.split("/").every((part) => part && part !== "." && part !== "..");

function git(args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  return result.status === 0 ? result.stdout : null;
}

// The revision the scope was measured against; null means every line is new.
function baseRevision(detectionMethod) {
  if (detectionMethod === "git-working-tree") return "HEAD";
  if (detectionMethod === "git-diff-head") return "HEAD~1";
  if (detectionMethod.startsWith("git-since-")) {
    const base = git(["merge-base", detectionMethod.slice("git-since-".length), "HEAD"]);
    return base ? base.trim() : null;
  }
  return null;
}

function findingsFor(file, revision, limits) {
  const bytes = fs.readFileSync(path.resolve(process.cwd(), file));
  if (bytes.subarray(0, 8000).includes(0)) return [];
  const base = revision ? git(["show", `${revision}:./${file}`]) : null;
  return scanSmells({ path: file, text: bytes.toString("utf8"), base, limits });
}

function report(fields) {
  process.stdout.write(
    `${JSON.stringify({ schema: "flow-refactor-report/v1", mode: "read-only", ...fields }, null, 2)}\n`,
  );
}

const flags = parseArgs();
if ("module" in flags && !("scope" in flags)) flags.scope = flags.module;

const resolved = getScopeInfo(flags);
const files = [...new Set(resolved.files)]
  .map((file) => file.replaceAll("\\", "/"))
  .filter(portablePath)
  .sort(compare);
const scope = {
  ...resolved,
  files,
  modules: [...new Set(resolved.modules)].sort(compare),
};

let limits;
try {
  limits = loadLimits((git(["rev-parse", "--show-toplevel"]) ?? process.cwd()).trim());
} catch (error) {
  report({ scope, status: "error", code: error.code, message: error.message, findings: [], drafts: [] });
  process.exitCode = 1;
}

if (limits) {
  const revision = baseRevision(resolved.detectionMethod);
  const findings = files
    .flatMap((file) => {
      try {
        return findingsFor(file, revision, limits);
      } catch {
        return [];
      }
    })
    .sort(compareFindings);
  const clean = findings.length === 0;
  report({
    scope,
    status: clean ? "clean" : "findings",
    message: clean ? "No supported smells detected." : "Supported smells detected.",
    findings,
    drafts: findings.map(smellDraft),
  });
}
