/**
 * Performance budgets of `.flow/checks.json` (checklist 12.1): the gzip weight of
 * files a build already produced, against a budget the project declares. It never
 * runs the build: with no built files a budget is "not covered", never a pass.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { globToRegExp } from "./flow-check-packs.mjs";

/** The reason a `budgets` list is malformed, or null when it is valid. */
export function budgetsError(budgets, where) {
  if (budgets === undefined) return null;
  if (!Array.isArray(budgets)) return `${where}: budgets must be a list`;
  const seen = new Set();
  for (const budget of budgets) {
    if (typeof budget?.id !== "string" || !budget.id) return `${where}: every budget needs an id`;
    if (seen.has(budget.id)) return `${where}: budget id '${budget.id}' is repeated`;
    const validFiles = typeof budget.files === "string" && budget.files.trim() !== "";
    const validMax = typeof budget.maxGzipKb === "number" && Number.isFinite(budget.maxGzipKb) && budget.maxGzipKb > 0;
    if (!validFiles || !validMax) return `${where}: budget '${budget.id}' needs files (a glob) and maxGzipKb (a positive number)`;
    seen.add(budget.id);
  }
  return null;
}

// Build output is usually ignored by git, so the files are listed from disk,
// starting at the glob's literal directory instead of walking the whole project.
function filesMatching(glob, cwd) {
  const segments = glob.split("/");
  const firstWild = segments.findIndex((segment) => /[*?]/.test(segment));
  const start = firstWild <= 0 ? "" : segments.slice(0, firstWild).join("/");
  const pattern = globToRegExp(glob);
  const found = [];
  const walk = (rel) => {
    let entries;
    try {
      entries = fs.readdirSync(path.join(cwd, rel), { withFileTypes: true });
    } catch {
      return; // A missing build directory means nothing was built: the budget is not covered.
    }
    for (const entry of entries) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".git") walk(child);
      else if (entry.isFile() && pattern.test(child)) found.push(child);
    }
  };
  walk(start);
  return found.sort();
}

const gzipSize = (file) => zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;

/** Measures every budget; an exceeded one becomes a `warning` finding, an unbuilt one a recommendation. */
export function measureBudgets(budgets = [], cwd) {
  const measured = [];
  const findings = [];
  const recommendations = [];
  for (const budget of budgets) {
    const files = filesMatching(budget.files, cwd);
    if (files.length === 0) {
      measured.push({ id: budget.id, files: 0, gzipBytes: null, maxGzipKb: budget.maxGzipKb, status: "not-covered" });
      recommendations.push(`Budget '${budget.id}' is not covered: no file matches ${budget.files}; build the frontend before /flow-check to measure it.`);
      continue;
    }
    const gzipBytes = files.reduce((total, file) => total + gzipSize(path.join(cwd, file)), 0);
    const over = gzipBytes > budget.maxGzipKb * 1024;
    measured.push({ id: budget.id, files: files.length, gzipBytes, maxGzipKb: budget.maxGzipKb, status: over ? "over" : "within" });
    if (over) {
      const count = files.length === 1 ? "1 file" : `${files.length} files`;
      findings.push({
        file: budget.files,
        line: null,
        checklist: "12.1",
        severity: "warning",
        message: `budget '${budget.id}' exceeded: ${(gzipBytes / 1024).toFixed(1)} KB gzip in ${count}, budget ${budget.maxGzipKb} KB`,
      });
    }
  }
  return { budgets: measured, findings, recommendations };
}
