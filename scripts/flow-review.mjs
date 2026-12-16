#!/usr/bin/env node
/**
 * flow-review.mjs — deterministic prefilter and verdict ledger of the review.
 *
 * The script never judges code: it classifies the changed files with the
 * `review` section of the knowledge packs, lists the candidate lines (light
 * review) and, in high risk, one pair per code file and checklist block (full
 * review), and records the verdict the agent or the person gives each one.
 *
 * Modes (every one prints `flow-review/v1`; any error exits 1):
 *   --prepare [--risk high] [--scope <path>] [--since <ref> | --all]
 *   --verdict <ok|fixed|accepted> --id <id> [--reason <text>] [--by agent|person|reviewer]
 *   --verdicts '<json array of {id, verdict, reason}>' [--by agent|person|reviewer]
 *   --evidence [--scope <path>] [--since <ref> | --all]
 *
 * The review is stored bound to the tree in `.git/flow/review-evidence.json`;
 * --prepare keeps the verdicts of items that did not change.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { emitJson } from "./lib/emit-json.mjs";
import { parseArgs } from "./lib/helpers.mjs";
import { detectPacks, loadPacks, matchesAny, scanAddedLines } from "./lib/flow-check-packs.mjs";
import { addedLines, currentHead, evidencePathFor, getScope, moveToRoot, scopeKey, treeFingerprint } from "./lib/git-scope.mjs";
import { taskCriteria } from "./lib/flow-pr-criteria.mjs";

const SCHEMA = "flow-review/v1";
const EVIDENCE_SCHEMA = "flow-review-evidence/v1";
const EVIDENCE_NAME = "review-evidence.json";
const VERDICTS = ["ok", "fixed", "accepted"];
// `reviewer` is the independent flow-review agent: it judges, it never accepts.
const AUTHORS = ["agent", "person", "reviewer"];

class ReviewError extends Error {}

function emit(mode, status, body) {
  emitJson({ schema: SCHEMA, mode, status, ...body }, { pretty: true });
  process.exitCode = status === "ERROR" ? 1 : 0;
}

const value = (flags, name) => (typeof flags[name] === "string" ? flags[name] : null);
const sha = (...parts) => createHash("sha256").update(parts.join("\0")).digest("hex");
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const blockOf = (checklist) => checklist.split(".")[0];

function contentSha(file) {
  try {
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return "";
  }
}

// ─── Prefilter ────────────────────────────────────────────────────────────────

/** First match wins: skipped, docs, tests, code, data; anything else no pack covers. */
function classify(packs, files) {
  const classes = { code: [], tests: [], docs: [], data: [], skipped: [] };
  const uncovered = [];
  const any = (pick, file) => packs.some((pack) => matchesAny(pick(pack), file));
  for (const file of [...files].sort(byName)) {
    if (any((pack) => [...pack.files.generated, ...pack.files.lockfiles], file)) classes.skipped.push(file);
    else if (any((pack) => pack.review.files.docs, file)) classes.docs.push(file);
    else if (any((pack) => pack.review.files.tests, file)) classes.tests.push(file);
    else if (packs.some((pack) => pack.review.codeExtensions.some((extension) => file.endsWith(extension)))) classes.code.push(file);
    else if (any((pack) => pack.review.files.data, file)) classes.data.push(file);
    else uncovered.push(file);
  }
  return { classes, uncovered };
}

/** The declared high-risk signals, in pack order, with the files that raise each one. */
function riskSignals(packs, files) {
  const signals = [];
  for (const pack of packs) {
    for (const signal of pack.review.highRisk) {
      const hit = [...files].sort(byName).filter(
        (file) => (signal.globs && matchesAny(signal.globs, file)) || (signal.fileClass && matchesAny(pack.files[signal.fileClass], file)),
      );
      if (hit.length) signals.push({ id: signal.id, reason: signal.reason, checklist: signal.checklist ?? null, files: hit });
    }
  }
  return signals;
}

/**
 * Data files a pattern of its pack's review blocks asks for by `paths` (an
 * `appsettings*.json`): they are scanned like code, and only by those patterns.
 */
function askedData(packs, dataFiles) {
  const asked = packs.flatMap((pack) =>
    [...pack.patterns, ...pack.review.patterns]
      .filter((pattern) => pattern.paths && pack.review.blocks.includes(blockOf(pattern.checklist)))
      .map((pattern) => pattern.paths),
  );
  return dataFiles.filter((file) => asked.some((paths) => matchesAny(paths, file)));
}

/**
 * Added lines of code files that match a pattern of the review blocks. The key
 * leaves the line number out, so a verdict survives lines moving around.
 */
function findCandidates(packs, blocks, scope, codeFiles) {
  if (codeFiles.length === 0) return [];
  const lines = addedLines({ ...scope, files: codeFiles });
  const reviewPacks = packs.map((pack) => ({
    ...pack,
    patterns: [...pack.patterns, ...pack.review.patterns].filter((pattern) => blocks.includes(blockOf(pattern.checklist))),
  }));
  const order = reviewPacks.flatMap((pack) => pack.patterns.map((pattern) => `${pack.id}/${pattern.id}`));
  const rank = (finding) => order.indexOf(`${finding.pack}/${finding.pattern}`);
  const findings = scanAddedLines(reviewPacks, lines).sort((a, b) => byName(a.file, b.file) || a.line - b.line || rank(a) - rank(b));
  const seen = new Map();
  return findings.map((finding, index) => {
    const text = lines[finding.file].find(([line]) => line === finding.line)[1].trim();
    const base = sha(finding.pattern, finding.file, text);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return {
      id: `c${index + 1}`,
      key: sha(finding.pattern, finding.file, text, String(occurrence)),
      pattern: finding.pattern,
      checklist: finding.checklist,
      message: finding.message,
      file: finding.file,
      line: finding.line,
      text,
      verdict: null,
    };
  });
}

/** Full review: one pair per reviewed file and block, keyed by the file content. */
function findPairs(blocks, files) {
  const pairs = files.flatMap((file) => {
    const content = contentSha(file);
    return blocks.map((block) => ({ file, block, key: sha(file, block, content) }));
  });
  return pairs.map((pair, index) => ({ id: `r${index + 1}`, ...pair, verdict: null }));
}

const items = (review) => [...review.candidates, ...review.pairs];
const countPending = (review) => items(review).filter((item) => item.verdict === null).length;

function reviewStatus(review) {
  if (review.coverage.packs.length === 0) return "UNCOVERED";
  return review.pending ? "PENDING" : "COMPLETE";
}

function recommend(review, status) {
  if (status === "UNCOVERED") return ["No review pack covers this project: the review is «no cubierto» and blocks nothing."];
  const out = [];
  if (review.pending) {
    out.push(`Judge the ${review.pending} pending item(s) against the checklist and record them all in one call with /flow-review --verdicts '[{"id":"<id>","verdict":"<ok|fixed|accepted>","reason":"<text>"}]'.`);
  }
  if (review.risk.level === "high" && review.pending) {
    out.push("High-risk review: an accepted verdict needs the person's motive and --by person.");
  }
  if (review.coverage.uncovered.length) {
    out.push(`No review pack covers ${review.coverage.uncovered.join(", ")}: those files are «no cubierto».`);
  }
  return out;
}

function gitLine(...args) {
  const result = spawnSync("git", args, { encoding: "utf8", shell: false });
  return result.status === 0 && !result.error ? result.stdout.trim() : null;
}

/**
 * The acceptance criteria the /flow-pr criteria gate will ask evidence for, read
 * from the commits since the base with the task ID of the branch name (the PR
 * title does not exist yet). Reported so the prompts know whether to launch the
 * flow-review agent; never stored and never a reason to fail the prefilter.
 */
function pendingCriteria(flags) {
  const none = (status, reason) => ({ status, reason, task: null, ficha: null, criteria: [] });
  const since = value(flags, "since");
  if (!since) return none("UNCOVERED", "no-base");
  try {
    const baseOid = gitLine("rev-parse", "--verify", `${since}^{commit}`);
    const headOid = gitLine("rev-parse", "--verify", "HEAD");
    if (!baseOid || !headOid) return none("ERROR", `could not resolve ${since} and HEAD to commits`);
    const branch = gitLine("rev-parse", "--abbrev-ref", "HEAD") ?? "";
    return taskCriteria({ root: process.cwd(), baseOid, headOid, title: "", branch });
  } catch (err) {
    return none("ERROR", err.message);
  }
}

// ─── Evidence bound to the tree ───────────────────────────────────────────────

function readEvidence(file) {
  if (!fs.existsSync(file)) return null;
  let record;
  try {
    record = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new ReviewError(`${file} is not valid evidence: ${err.message}; run /flow-review --prepare to replace it`);
  }
  const review = record?.review;
  if (
    record?.schema !== EVIDENCE_SCHEMA || typeof record.tree !== "string" || typeof record.scope !== "object" || !record.scope ||
    !Array.isArray(review?.candidates) || !Array.isArray(review?.pairs)
  ) {
    throw new ReviewError(`${file} is not valid evidence: expected schema ${EVIDENCE_SCHEMA}; run /flow-review --prepare to replace it`);
  }
  return record;
}

function writeEvidence(file, record) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(record, null, 2) + "\n");
    fs.renameSync(temp, file);
  } catch (err) {
    throw new ReviewError(`could not store the review in ${file}: ${err.message}`);
  }
}

function treeReasons(record) {
  const reasons = [];
  if (record.head !== currentHead()) reasons.push("head changed");
  if (record.tree !== treeFingerprint()) reasons.push("tree changed");
  return reasons;
}

// ─── Modes ────────────────────────────────────────────────────────────────────

function prepare(flags) {
  if ("risk" in flags && flags.risk !== "high") {
    throw new ReviewError("--risk only accepts high: lowering the risk is the person's decision, with riskException in the /flow-pr intent");
  }
  const scope = getScope(flags, "flow-review");
  const packs = detectPacks(loadPacks(), process.cwd()).filter((pack) => pack.review);
  const { classes, uncovered } = classify(packs, scope.files);
  const signals = riskSignals(packs, scope.files);
  const requested = flags.risk === "high" ? "high" : null;
  const risk = { level: signals.length || requested ? "high" : "normal", requested, signals };
  const level = risk.level === "high" ? "full" : "light";
  // A full review also judges the files that raised the risk, even when they are not code.
  const reviewed = level === "full" ? [...new Set([...classes.code, ...signals.flatMap((signal) => signal.files)])].sort(byName) : classes.code;
  const scanned = [...classes.code, ...askedData(packs, classes.data)].sort(byName);
  const blocks = reviewed.length || scanned.length ? [...new Set(packs.flatMap((pack) => pack.review.blocks))] : [];
  const review = {
    level,
    risk,
    coverage: { packs: packs.map((pack) => pack.id), uncovered },
    files: classes,
    blocks,
    candidates: findCandidates(packs, blocks, scope, scanned),
    pairs: level === "full" ? findPairs(blocks, reviewed) : [],
    pending: 0,
  };

  const file = evidencePathFor(EVIDENCE_NAME);
  let previous = null;
  try {
    previous = readEvidence(file);
  } catch {
    /* a corrupt review is replaced */
  }
  // In a high-risk review only the person accepts: an accepted verdict from the agent is judged again.
  const keeps = (verdict) => verdict && !(level === "full" && verdict.value === "accepted" && verdict.by !== "person");
  const kept = new Map(previous ? items(previous.review).filter((item) => keeps(item.verdict)).map((item) => [item.key, item.verdict]) : []);
  for (const item of items(review)) item.verdict = kept.get(item.key) ?? null;
  review.pending = countPending(review);

  const status = reviewStatus(review);
  const recommendations = recommend(review, status);
  const record = { schema: EVIDENCE_SCHEMA, at: new Date().toISOString(), status, head: currentHead(), tree: treeFingerprint(), scope: scopeKey(scope), files: scope.files, review };
  let stored = file;
  try {
    writeEvidence(file, record);
  } catch (err) {
    stored = null;
    recommendations.push(err.message);
  }
  emit("prepare", status, { review, criteria: pendingCriteria(flags), evidence: { stored }, recommendations });
}

function signer(flags) {
  const by = "by" in flags ? flags.by : "agent";
  if (!AUTHORS.includes(by)) throw new ReviewError("--by must be agent, person or reviewer");
  return by;
}

/** The stored review, refused when it no longer matches HEAD and the working tree. */
function freshRecord(file) {
  const record = readEvidence(file);
  if (!record) throw new ReviewError("no stored review: run /flow-review --prepare first");
  const reasons = treeReasons(record);
  if (reasons.length) {
    throw new ReviewError(`the stored review is stale (${reasons.join(", ")}): run /flow-review --prepare again before recording verdicts`);
  }
  return record;
}

function refuseReviewerAccepted(given, by) {
  if (given === "accepted" && by === "reviewer") {
    throw new ReviewError("the reviewer never records accepted: stop and ask the person, who records it with --by person");
  }
}

/**
 * The rules every verdict obeys, single or in a batch: the item exists, accepted
 * has a motive, the reviewer never accepts and in high risk only the person does.
 * Returns the item it judges; `reasonName` words the error for each input form.
 */
function judgedItem(review, { given, id, reason, by }, reasonName) {
  refuseReviewerAccepted(given, by);
  const item = items(review).find((entry) => entry.id === id);
  if (!item) throw new ReviewError(`${id} is not a candidate or pair of the stored review`);
  if (given === "accepted" && !reason) throw new ReviewError(`accepted needs ${reasonName} with the motive`);
  if (given === "accepted" && review.risk?.level === "high" && by !== "person") {
    throw new ReviewError("high-risk review: accepted is the person's decision; record it with --by person after they give the motive");
  }
  return item;
}

function storeVerdicts(mode, file, record, judged) {
  const at = new Date().toISOString();
  for (const { item, given, reason, by } of judged) item.verdict = { value: given, reason, by, at };
  const { review } = record;
  review.pending = countPending(review);
  record.status = reviewStatus(review);
  writeEvidence(file, record);
  emit(mode, record.status, { review, evidence: { stored: file }, recommendations: recommend(review, record.status) });
}

function verdict(flags) {
  const given = flags.verdict;
  if (!VERDICTS.includes(given)) throw new ReviewError("--verdict must be ok, fixed or accepted");
  const id = value(flags, "id");
  if (!id) throw new ReviewError("--verdict needs --id <candidate or pair id>");
  const by = signer(flags);
  refuseReviewerAccepted(given, by);
  const file = evidencePathFor(EVIDENCE_NAME);
  const record = freshRecord(file);
  const verdictInput = { given, id, reason: value(flags, "reason")?.trim() || null, by };
  const item = judgedItem(record.review, verdictInput, "--reason");
  storeVerdicts("verdict", file, record, [{ item, ...verdictInput }]);
}

const BATCH_FIELDS = ["id", "verdict", "reason"];

function parseBatch(raw) {
  const shape = "--verdicts must be a non-empty JSON array of {id, verdict, reason}";
  if (typeof raw !== "string") throw new ReviewError(shape);
  let entries;
  try {
    entries = JSON.parse(raw);
  } catch (err) {
    throw new ReviewError(`--verdicts must be a JSON array of {id, verdict, reason}: ${err.message}`);
  }
  if (!Array.isArray(entries) || entries.length === 0) throw new ReviewError(shape);
  return entries;
}

/** The entry as verdict input; any shape error names its position in the batch. */
function batchEntry(entry, label) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ReviewError(`${label}: must be an object {id, verdict, reason}`);
  if (typeof entry.id !== "string" || !entry.id) throw new ReviewError(`${label}: needs an id, the candidate or pair id`);
  const named = `${label} (${entry.id})`;
  const unknown = Object.keys(entry).find((key) => !BATCH_FIELDS.includes(key));
  if (unknown) {
    throw new ReviewError(`${named}: unknown field ${unknown}: an entry has only id, verdict and reason, and --by signs the whole batch`);
  }
  if (!VERDICTS.includes(entry.verdict)) throw new ReviewError(`${named}: verdict must be ok, fixed or accepted`);
  if ("reason" in entry && typeof entry.reason !== "string") throw new ReviewError(`${named}: reason must be text`);
  const reason = entry.reason?.trim() || null;
  return { named, given: entry.verdict, id: entry.id, reason };
}

/** All or nothing: every entry passes the rules of --verdict before any is stored. */
function verdicts(flags) {
  if ("verdict" in flags) throw new ReviewError("use --verdict or --verdicts, not both");
  const entries = parseBatch(flags.verdicts);
  const by = signer(flags);
  const file = evidencePathFor(EVIDENCE_NAME);
  const record = freshRecord(file);
  const seen = new Set();
  const judged = entries.map((entry, index) => {
    const { named, ...verdictInput } = batchEntry(entry, `verdict ${index + 1}`);
    if (seen.has(verdictInput.id)) throw new ReviewError(`${named}: ${verdictInput.id} appears twice in the batch`);
    seen.add(verdictInput.id);
    try {
      return { item: judgedItem(record.review, { ...verdictInput, by }, "a reason"), ...verdictInput, by };
    } catch (err) {
      throw new ReviewError(`${named}: ${err.message}`);
    }
  });
  storeVerdicts("verdicts", file, record, judged);
}

/** FRESH when the stored review matches HEAD, the working tree and the scope asked for; STALE says why not. */
function evidence(flags) {
  const file = evidencePathFor(EVIDENCE_NAME);
  const record = readEvidence(file);
  if (!record) {
    emit("evidence", "MISSING", {
      evidence: { file, stored: null, reasons: [] },
      recommendations: ["No stored review for this tree: run /flow-review --prepare."],
    });
    return;
  }
  const wanted = scopeKey(getScope(flags, "flow-review"));
  const reasons = treeReasons(record);
  if (record.scope.mode !== wanted.mode || record.scope.base !== wanted.base || record.scope.path !== wanted.path) {
    reasons.push("scope changed");
  }
  emit("evidence", reasons.length ? "STALE" : "FRESH", {
    evidence: { file, stored: record, reasons },
    recommendations: reasons.length
      ? [`The stored review is stale (${reasons.join(", ")}): run /flow-review --prepare again; verdicts of unchanged candidates are kept.`]
      : [],
  });
}

const USAGE =
  "usage: flow-review.mjs --prepare [--risk high] | --verdict <ok|fixed|accepted> --id <id> [--reason <text>] [--by agent|person|reviewer]" +
  " | --verdicts '<json array of {id, verdict, reason}>' [--by agent|person|reviewer] | --evidence" +
  " (scope modifiers: --scope <path>, --since <ref>, --all)";

function main() {
  const flags = parseArgs();
  const mode = ["prepare", "verdicts", "verdict", "evidence"].find((name) => name in flags) || "usage";
  try {
    moveToRoot(flags);
    if (mode === "prepare") return prepare(flags);
    if (mode === "verdicts") return verdicts(flags);
    if (mode === "verdict") return verdict(flags);
    if (mode === "evidence") return evidence(flags);
    throw new ReviewError(USAGE);
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    emit(mode, "ERROR", { error: err.message, recommendations: [] });
  }
}

main();
