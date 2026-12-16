import { spawnSync } from "node:child_process";

import { TEST_PATTERNS } from "./diff-size.mjs";
import { matchesAny } from "./flow-check-packs.mjs";

// Acceptance criteria of /flow-pr: the task ID comes from the PR title or the
// branch name, its row from docs/ROADMAP.md and its criteria from its ficha
// (`## Criterios` with C#, or `## Specs` with S#), all read from the commits,
// never from the working tree. Every criterion needs the person's evidence in
// intent.criteriaEvidence. Not retroactive: a task whose row was already
// `Completada` at the base, or one without ID, row, ficha or criteria, is
// UNCOVERED and never blocks.

const START = "<!-- flow-pr:criteria -->";
const END = "<!-- /flow-pr:criteria -->";
const ROADMAP = "docs/ROADMAP.md";
const MAX_OUTPUT = 16 * 1024 * 1024;
const ROW_ID = /^[A-Za-z][A-Za-z0-9._-]*$/;
const SECTIONS = { Criterios: "C", Specs: "S" };

const gateError = (message, code) => Object.assign(new Error(message), { code });

function show(root, oid, file) {
  const result = spawnSync("git", ["-C", root, "show", `${oid}:${file}`], { encoding: "utf8", shell: false, maxBuffer: MAX_OUTPUT });
  return result.status === 0 && !result.error ? result.stdout.replace(/\r\n/g, "\n") : null;
}
function mergeBaseOf(root, baseOid, headOid) {
  const result = spawnSync("git", ["-C", root, "merge-base", baseOid, headOid], { encoding: "utf8", shell: false });
  if (result.status !== 0 || result.error) throw gateError("Could not read the merge base of the branch; run /flow-pr again.", "criteria-unreadable");
  return result.stdout.trim();
}
function existsAt(root, oid, file) {
  const result = spawnSync("git", ["-C", root, "cat-file", "-e", `${oid}:${file}`], { shell: false });
  return result.status === 0 && !result.error;
}

const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());

// The roadmap rows by ID: { estado, ficha } from the first table whose header has `ID` and `Estado`.
function roadmapRows(text) {
  const rows = new Map();
  if (text === null) return rows;
  let header = null;
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("|")) {
      if (header && rows.size) break;
      header = null;
      continue;
    }
    const row = cells(line);
    if (!header) {
      if (row.includes("ID") && row.includes("Estado")) header = row;
      continue;
    }
    if (row.every((cell) => /^:?-+:?$/.test(cell))) continue;
    const value = (name) => row[header.indexOf(name)] ?? "";
    const id = value("ID").replace(/`/g, "");
    if (ROW_ID.test(id)) rows.set(id, { estado: value("Estado"), ficha: header.includes("Ficha") ? value("Ficha") : "" });
  }
  return rows;
}

// The first roadmap ID that appears as a whole token in the text, ignoring case;
// at the same position the longest wins (`FX9.1` over `FX9`). The first one is
// the task: a later mention of an older task never replaces it.
function idIn(text, ids) {
  const lower = String(text).toLowerCase();
  let best = null;
  for (const id of ids) {
    const at = (from) => lower.indexOf(id.toLowerCase(), from);
    for (let index = at(0); index >= 0; index = at(index + 1)) {
      const before = lower[index - 1] ?? "";
      const after = lower[index + id.length] ?? "";
      if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) continue;
      if (!best || index < best.index || (index === best.index && id.length > best.id.length)) best = { id, index };
      break;
    }
  }
  return best?.id ?? null;
}

// `**Completada**`, `` `Completada` `` and `completada` are the same state.
const isCompleted = (estado) => estado?.replace(/[*`_]/g, "").trim().toLowerCase() === "completada";

// A relative path to a markdown file inside the repo, or null.
export function safePath(candidate) {
  const file = candidate.trim();
  if (!/\.md$/.test(file) || file.startsWith("/") || /^[A-Za-z]:/.test(file) || file.split("/").includes("..") || /[\u0000-\u001f\u007f\\]/.test(file))
    return null;
  return file;
}
// A markdown link of docs/ROADMAP.md is relative to docs/; a path in a code span is relative to the repo root.
export function fromDocs(link) {
  const target = link.replace(/#.*$/, "");
  if (target.trim().startsWith("/")) return null;
  const parts = ["docs"];
  for (const part of target.trim().split("/")) {
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return safePath(parts.join("/"));
}
// The ficha the row cites (a link or code span in its `Ficha` cell), then odd/tasks/<ID>.md, then the split row's shared one.
function fichaCandidates(id, cell) {
  const cited = [...cell.matchAll(/\]\(([^)]+)\)|`([^`]+)`/g)]
    .map((match) => (match[1] !== undefined ? (/^[a-z][a-z0-9+.-]*:/i.test(match[1].trim()) ? null : fromDocs(match[1])) : safePath(match[2])))
    .filter(Boolean);
  const shared = id.replace(/[a-z]+$/, "");
  return [...new Set([...cited, `odd/tasks/${id}.md`, ...(shared && shared !== id ? [`odd/tasks/${shared}.md`] : [])])];
}

// A rejected ref is echoed so the agent sees what it sent: on one line and cut, so it can never forge a line of the message.
function shownRef(ref) {
  const line = String(ref).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/"/g, "'");
  return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}

// The C# items of `## Criterios` and the S# items of `## Specs`, in order.
export function parseCriteria(text) {
  const criteria = [];
  let prefix = null;
  let fence = null;
  for (const line of text.split("\n")) {
    // Nothing inside a fenced code block is a heading or a criterion.
    // As in markdown: at most three spaces of indent, and only a bare marker closes the fence.
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
    if (!fence && open) {
      fence = open;
      continue;
    }
    if (fence && close && close[0] === fence[0] && close.length >= fence.length) {
      fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{1,6})[ \t]+(.*?)[ \t]*$/.exec(line);
    if (heading) {
      prefix = heading[1].length === 2 ? (SECTIONS[heading[2]] ?? null) : heading[1].length < 2 ? null : prefix;
      continue;
    }
    if (!prefix) continue;
    const item = /^[ \t]*[-*][ \t]+(?:\[[ xX]\][ \t]+)?[*`]*([CS][1-9]\d{0,3})\b/.exec(line);
    if (item && item[1][0] === prefix && !criteria.includes(item[1])) criteria.push(item[1]);
  }
  return criteria;
}

/**
 * The acceptance criteria /flow-pr asks evidence for over `baseOid..headOid`:
 * `COVERED` with the task, its ficha and its criterion IDs, or `UNCOVERED` with
 * the reason. Throws `criteria-unreadable` when the merge base cannot be read.
 */
export function taskCriteria({ root, baseOid, headOid, title, branch }) {
  const uncovered = (reason, extra = {}) => ({ status: "UNCOVERED", reason, task: null, ficha: null, criteria: [], ...extra });
  const rows = roadmapRows(show(root, headOid, ROADMAP));
  if (!rows.size) return uncovered("no-roadmap");
  const ids = [...rows.keys()];
  const task = idIn(title, ids) ?? idIn(branch, ids);
  if (!task) return uncovered("no-task-id");
  const before = roadmapRows(show(root, mergeBaseOf(root, baseOid, headOid), ROADMAP)).get(task);
  if (isCompleted(before?.estado)) return uncovered("completed-before", { task });
  const ficha = fichaCandidates(task, rows.get(task).ficha).find((file) => existsAt(root, headOid, file)) ?? null;
  if (!ficha) return uncovered("no-ficha", { task });
  const criteria = parseCriteria(show(root, headOid, ficha) ?? "");
  if (!criteria.length) return uncovered("no-criteria", { task, ficha });
  return { status: "COVERED", reason: null, task, ficha, criteria };
}

/**
 * The criteria gate of /flow-pr over `baseOid..headOid`: throws
 * `criteria-unverified` while a criterion of the task lacks evidence in
 * `criteriaEvidence`, or when a test reference is not a test file of the
 * branch's head. Never blocks an UNCOVERED task.
 */
export function criteriaGate({ root, baseOid, headOid, title, branch, criteriaEvidence = null }) {
  const evidence = criteriaEvidence ?? [];
  const found = taskCriteria({ root, baseOid, headOid, title, branch });
  if (found.status === "UNCOVERED") {
    if (evidence.length)
      throw gateError(`intent.criteriaEvidence was set but the task has no criteria to check (${found.reason}); remove it and run /flow-pr again.`, "criteria-unverified");
    return found;
  }
  const { task, ficha, criteria } = found;
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const unknown = evidence.map((item) => item.id).filter((id) => !criteria.includes(id));
  if (unknown.length)
    throw gateError(`intent.criteriaEvidence names criteria that ${ficha} does not have: ${unknown.join(", ")}.`, "criteria-unverified");
  const missing = criteria.filter((id) => !byId.has(id));
  if (missing.length)
    throw gateError(
      `Task ${task} has criteria without evidence: ${missing.join(", ")}. Set intent.criteriaEvidence with a test file ` +
        `or the manual step that proves each one and run /flow-pr again.`,
      "criteria-unverified",
    );
  const notTests = evidence.filter((item) => item.kind === "test" && !(matchesAny(TEST_PATTERNS, item.ref) && existsAt(root, headOid, item.ref)));
  if (notTests.length)
    throw gateError(
      `Evidence of kind "test" must name a test file of the branch's head: ${notTests.map((item) => `${item.id} (ref "${shownRef(item.ref)}")`).join(", ")}. ` +
        `The ref holds only the file path, never a test name: {id, kind: "test", ref: "test/<file>"}.`,
      "criteria-unverified",
    );
  return { status: "COVERED", reason: null, task, ficha, criteria: criteria.map((id) => ({ id, kind: byId.get(id).kind, ref: byId.get(id).ref })) };
}

// Same escaping as the other sections: free text never breaks out of its line.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
const plain = (text) => oneLine(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const code = (text) => `\`${oneLine(text).replace(/`/g, "'").replace(/</g, "‹").replace(/>/g, "›")}\``;

function section(result) {
  if (result.status !== "COVERED") return null;
  const lines = [START, "## Criterios", "", `Tarea ${code(result.task)}, criterios de ${code(result.ficha)}.`, ""];
  for (const item of result.criteria)
    lines.push(item.kind === "test" ? `- ${item.id}: prueba ${code(item.ref)}.` : `- ${item.id}: paso manual: ${plain(item.ref).replace(/\.+$/, "")}.`);
  lines.push(END);
  return lines.join("\n");
}

/** The body without any criteria section or stray criteria marker. */
export function withoutCriteria(body) {
  let kept = body;
  // A start marker without its end drops the rest: no forged section survives.
  for (let start = kept.indexOf(START); start >= 0; start = kept.indexOf(START)) {
    const end = kept.indexOf(END, start);
    kept = kept.slice(0, start) + (end < 0 ? "" : kept.slice(end + END.length));
  }
  return kept.split(END).join("");
}

/** The PR body with one criteria section when the task is covered, none otherwise. */
export function withCriteria(body, result) {
  const kept = withoutCriteria(body);
  const text = section(result);
  if (text === null) return kept;
  const trimmed = kept.replace(/\s+$/, "");
  return `${trimmed ? `${trimmed}\n\n` : ""}${text}`;
}
