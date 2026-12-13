// Deterministic code-smell rules shared by /flow-refactor and /flow-commit.
// No syntax analysis: rules read lines, indentation and literal patterns, and
// report only on lines the change added. Unknown file types are skipped.

import fs from "node:fs";
import path from "node:path";

import { normalizeDraft } from "../../core/flow-debt-contract.mjs";

export const CONFIG_SCHEMA = "flow-refactor-config/v1";
export const DEFAULT_LIMITS = Object.freeze({
  functionLines: 50,
  nesting: 4,
  fileLines: 300,
  duplicateLines: 6,
});

const JS = [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte"];
const CATCH = [...JS, ".cs", ".java", ".kt", ".kts", ".swift", ".php", ".dart", ".scala", ".cc", ".cpp", ".hpp"];
const SLASH = [...CATCH, ".go", ".rs", ".c", ".h"];
const HASH = [".py", ".rb", ".sh"];
const TEST_FILE = /(?:^|\/)(?:test|tests|__tests__|spec)\/|\.(?:test|spec)\.[^/]+$|_test\.go$|(?:Tests?|Tests\/.*)\.cs$/;
const GENERATED =
  /(?:^|\/)(?:node_modules|dist|build|coverage|bin|obj|\.next|\.nuxt)\/|\.min\.js$|\.Designer\.cs$|ModelSnapshot\.cs$/;

export const RULES = Object.freeze({
  "debugger-statement": { severity: "error", summary: "A debugger statement is left in the code.", fix: "Remove the debugger statement" },
  "empty-catch": { severity: "error", summary: "An empty catch hides the error.", fix: "Handle the error or let it fail" },
  "debug-output": { severity: "warning", summary: "Debug output is present.", fix: "Remove the debug output" },
  "commented-code": { severity: "warning", summary: "Commented-out code is present.", fix: "Delete the commented-out code" },
  "magic-number": { severity: "warning", summary: "A magic number is used instead of a named constant.", fix: "Name the number with a constant" },
  "long-function": { severity: "warning", summary: "A function is longer than the limit.", fix: "Split the function" },
  "deep-nesting": { severity: "warning", summary: "Nesting is deeper than the limit.", fix: "Flatten the nesting with early returns or helpers" },
  "large-file": { severity: "warning", summary: "The file grew past the line limit.", fix: "Split the file" },
  "duplicate-block": { severity: "warning", summary: "A block of lines is duplicated in the file.", fix: "Extract the duplicated block" },
  "todo-without-task": { severity: "warning", summary: "A TODO has no task reference.", fix: "Link the TODO to a task or resolve it" },
});

const COMMENT_CODE =
  /;\s*$|^(?:const|let|var|function|return|if|for|while|import|export|class|await|def|public|private|using)\b.*[=({;:]|^[\w$.]+\s*\(.*\)\s*;?$|^[\w$.[\]]+\s*=\s*\S/;
const COMMENT_SKIP = /^(?:TODO|FIXME|eslint|@ts-|prettier|#?(?:end)?region|!)/;
// An UPPER_CASE assignment, a typed `const`, or a named property names the number.
const CONSTANT_DECLARATION =
  /\b[A-Z][A-Z0-9_]+\s*(?::[^=]+)?=(?!=)|\bconst\s+(?!val\b)\w+\s+\w+\s*=|^\s*[\w$"']+\s*:\s*-?[\d.]+\s*,?\s*$/;
const REGEX_LITERAL = /(?<=(?:^|[=(,:!&|?{};]|\breturn)\s*)\/(?![/*])(?:[^/\\[\n]|\\.|\[(?:[^\]\\]|\\.)*\])+\/[a-z]*/g;
const NUMBER = /(?<![\w.$])\d+(?:\.\d+)?(?![\w.])/g;
const PLAIN_NUMBERS = new Set(["0", "1", "2", "10", "100", "1000"]);
const TASK_REFERENCE = /#\d+\b|\b[A-Z][A-Z0-9]*-?\d+[a-z]?\b|https?:\/\//;
const CONTROL = /^\s*(?:\}\s*)?(?:if|else|for|foreach|while|switch|try|catch|do|elif|except|with)\b/;
const FUNCTION_HEAD = /\bfunction\b[^;]*\{\s*$|\)\s*(?:(?::|->)[^{}=]*)?(?:=>\s*)?\{\s*$/;
const PYTHON_HEAD = /^\s*(?:async\s+)?def\s.*:\s*$/;
const SIGNATURE = /\)\s*$/;
const OPEN_BRACE = /^\s*\{\s*$/;
const TRIVIAL = /^[\s{}()[\];,]*$/;
const DEBUG_OUTPUT = /\bconsole\.(?:log|debug)\s*\(/;
const CS_DEBUG_OUTPUT = /\bConsole\.Write(?:Line)?\s*\(/;
// A C# attribute group at the start of a line or of a parameter: its numbers are
// declared constraints (`[Range(18, 120)]`), not magic. `a[42]` is an index, not one.
const CS_ATTRIBUTE = /(?<=^|[(,])\s*\[\s*[A-Z][^\]]*\]/g;

export class RefactorConfigError extends Error {
  constructor(message) {
    super(`.flow/refactor.json ${message}`);
    this.code = "refactor-config-invalid";
  }
}

export function loadLimits(root) {
  const file = path.join(root, ".flow", "refactor.json");
  if (!fs.existsSync(file)) return { ...DEFAULT_LIMITS };
  let document;
  try {
    document = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new RefactorConfigError("is not valid JSON.");
  }
  const object = (value) => value && typeof value === "object" && !Array.isArray(value);
  if (!object(document) || document.schema !== CONFIG_SCHEMA)
    throw new RefactorConfigError(`must be an object with schema ${CONFIG_SCHEMA}.`);
  const extra = Object.keys(document).filter((key) => key !== "schema" && key !== "limits");
  if (extra.length) throw new RefactorConfigError(`has unknown properties: ${extra.join(", ")}.`);
  const limits = document.limits ?? {};
  if (!object(limits)) throw new RefactorConfigError("limits must be an object.");
  for (const [key, value] of Object.entries(limits)) {
    if (!Object.hasOwn(DEFAULT_LIMITS, key))
      throw new RefactorConfigError(`has an unknown limit: ${key}.`);
    if (!Number.isSafeInteger(value) || value < 1)
      throw new RefactorConfigError(`limit ${key} must be a positive integer.`);
  }
  return { ...DEFAULT_LIMITS, ...limits };
}

const splitLines = (text) => {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

// Lines of `lines` the change added, 1-based. A null base means every line is
// new. Common head and tail are trimmed; the middle is matched as a multiset,
// so a moved line is not reported again.
export function changedLines(lines, baseText) {
  if (baseText === null) return new Set(lines.map((_, index) => index + 1));
  const base = splitLines(baseText);
  let start = 0;
  while (start < lines.length && start < base.length && lines[start] === base[start]) start += 1;
  let tail = 0;
  while (
    tail < lines.length - start &&
    tail < base.length - start &&
    lines[lines.length - 1 - tail] === base[base.length - 1 - tail]
  )
    tail += 1;
  const pool = new Map();
  for (const line of base.slice(start, base.length - tail)) pool.set(line, (pool.get(line) ?? 0) + 1);
  const changed = new Set();
  for (let index = start; index < lines.length - tail; index += 1) {
    const left = pool.get(lines[index]) ?? 0;
    if (left > 0) pool.set(lines[index], left - 1);
    else changed.add(index + 1);
  }
  return changed;
}

function indentLevels(lines) {
  const spaces = lines
    .filter((line) => line.trim())
    .map((line) => /^ */.exec(line)[0].length)
    .filter((count) => count > 0);
  const unit = spaces.length ? Math.max(1, Math.min(...spaces)) : 2;
  return lines.map((line) => {
    const lead = /^[\t ]*/.exec(line)[0];
    const tabs = lead.split("\t").length - 1;
    return tabs + Math.floor((lead.length - tabs) / unit);
  });
}

// Function ranges as { start, end } 0-based inclusive, found by indentation.
function functionRanges(lines, levels, slash) {
  const ranges = [];
  const nextFilled = (from) => {
    let index = from;
    while (index < lines.length && !lines[index].trim()) index += 1;
    return index;
  };
  for (let start = 0; start < lines.length; start += 1) {
    const line = lines[start];
    let bodyFrom = start + 1;
    if (CONTROL.test(line) || !line.includes("(")) continue;
    if (slash && !FUNCTION_HEAD.test(line)) {
      const brace = nextFilled(start + 1);
      if (!SIGNATURE.test(line) || !OPEN_BRACE.test(lines[brace] ?? "") || levels[brace] !== levels[start]) continue;
      bodyFrom = brace + 1;
    } else if (!slash && !PYTHON_HEAD.test(line)) continue;
    let end = lines.length - 1;
    for (let index = bodyFrom; index < lines.length; index += 1) {
      if (!lines[index].trim() || levels[index] > levels[start]) continue;
      end = /^\s*[})\]]/.test(lines[index]) ? index : index - 1;
      break;
    }
    ranges.push({ start, end });
  }
  return ranges;
}

function codeOf(line, slash) {
  let bare = line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
  if (slash) bare = bare.replace(REGEX_LITERAL, '""');
  return bare.replace(slash ? /\/\/.*$|\/\*.*?\*\//g : /#.*$/, "");
}

function commentOf(line, slash) {
  const match = (slash ? /^\s*\/\/(.*)$/ : /^\s*#(?!!)(.*)$/).exec(line);
  return match ? match[1].trim() : null;
}

function emptyCatchAt(lines, index) {
  const line = lines[index];
  if (/\bcatch\b\s*(?:\([^)]*\))?\s*\{\s*\}/.test(line)) return [index];
  const filled = [];
  for (let next = index + 1; next < lines.length && filled.length < 2; next += 1)
    if (lines[next].trim()) filled.push(next);
  if (/\bcatch\b\s*(?:\([^)]*\))?\s*\{\s*$/.test(line) && /^\s*\}/.test(lines[filled[0]] ?? ""))
    return [index, filled[0]];
  if (
    /\bcatch\b\s*(?:\([^)]*\))?\s*$/.test(line) &&
    OPEN_BRACE.test(lines[filled[0]] ?? "") &&
    /^\s*\}/.test(lines[filled[1]] ?? "")
  )
    return [index, ...filled];
  return null;
}

// Returns findings { rule, path, line, severity, summary } for one text file.
/** False for a file the rules do not know: neither generated nor of a known code type. */
export function smellsCover(filePath) {
  const extension = path.posix.extname(filePath).toLowerCase();
  return GENERATED.test(filePath) || SLASH.includes(extension) || HASH.includes(extension);
}

export function scanSmells({ path: filePath, text, base = null, limits = DEFAULT_LIMITS }) {
  const extension = path.posix.extname(filePath).toLowerCase();
  const slash = SLASH.includes(extension);
  if ((!slash && !HASH.includes(extension)) || GENERATED.test(filePath)) return [];
  const lines = splitLines(text);
  const changed = changedLines(lines, base);
  if (!changed.size) return [];
  const warn = !TEST_FILE.test(filePath);
  const hits = [];
  const add = (rule, index) => {
    if (warn || RULES[rule].severity === "error") hits.push({ rule, index });
  };
  const touched = (from, to) => [...changed].some((line) => line > from && line <= to + 1);

  // A catch written inside a string or a comment (a test fixture) is not code.
  const code = lines.map((line) => codeOf(line, slash));
  lines.forEach((line, index) => {
    if (!changed.has(index + 1) && !(CATCH.includes(extension) && /\bcatch\b/.test(code[index]))) return;
    if (CATCH.includes(extension)) {
      const span = emptyCatchAt(code, index);
      if (span && span.some((at) => changed.has(at + 1))) add("empty-catch", index);
    }
    if (!changed.has(index + 1)) return;
    if (JS.includes(extension) && /^\s*debugger\s*;?\s*$/.test(line)) add("debugger-statement", index);
    if (DEBUG_OUTPUT.test(line) || (extension === ".cs" && CS_DEBUG_OUTPUT.test(line))) add("debug-output", index);
    const comment = commentOf(line, slash);
    if (comment !== null) {
      if (/\b(?:TODO|FIXME)\b/.test(comment) && !TASK_REFERENCE.test(comment)) add("todo-without-task", index);
      else if (!COMMENT_SKIP.test(comment) && COMMENT_CODE.test(comment)) add("commented-code", index);
      return;
    }
    const bare = extension === ".cs" ? code[index].replace(CS_ATTRIBUTE, "") : code[index];
    if (!CONSTANT_DECLARATION.test(bare) && [...bare.matchAll(NUMBER)].some(([value]) => !PLAIN_NUMBERS.has(value)))
      add("magic-number", index);
  });

  const levels = indentLevels(lines);
  const ranges = functionRanges(lines, levels, slash);
  for (const { start, end } of ranges)
    if (end - start + 1 > limits.functionLines && touched(start, end)) add("long-function", start);
  const reported = new Set();
  lines.forEach((line, index) => {
    if (!changed.has(index + 1) || !CONTROL.test(line)) return;
    const owner = ranges.filter((range) => range.start < index && index <= range.end).at(-1);
    const depth = levels[index] - (owner ? levels[owner.start] : -1);
    const key = owner ? owner.start : -1;
    if (depth > limits.nesting && !reported.has(key)) {
      reported.add(key);
      add("deep-nesting", index);
    }
  });

  const baseLength = base === null ? 0 : splitLines(base).length;
  if (lines.length > limits.fileLines && lines.length > baseLength) add("large-file", Math.min(...changed) - 1);

  const significant = lines.flatMap((line, index) => (TRIVIAL.test(line) ? [] : [index]));
  const seen = new Map();
  const size = limits.duplicateLines;
  for (let at = 0; at + size <= significant.length; at += 1) {
    const window = significant.slice(at, at + size);
    const key = window.map((index) => lines[index].trim()).join("\n");
    const first = seen.get(key);
    if (first === undefined) seen.set(key, at);
    else if (first + size <= at && window.some((index) => changed.has(index + 1))) {
      add("duplicate-block", window[0]);
      at += size - 1;
    }
  }

  return hits.map(({ rule, index }) => ({
    rule,
    path: filePath,
    line: index + 1,
    severity: RULES[rule].severity,
    summary: RULES[rule].summary,
  }));
}

export function smellDraft(finding) {
  const rule = RULES[finding.rule];
  return normalizeDraft({
    schema: "flow-debt-draft/v1",
    title: `${rule.fix} in ${finding.path}`,
    problem: rule.summary,
    priority: "p2",
    severity: rule.severity === "error" ? "high" : "medium",
    scope: [finding.path],
    acceptanceCriteria: [`${rule.fix} at line ${finding.line}.`],
    verification: [`Run /flow-refactor and confirm ${finding.rule} is absent at ${finding.path}:${finding.line}.`],
    producer: { kind: "flow-refactor", reference: `flow-refactor:${finding.rule}:${finding.path}:${finding.line}` },
    evidence: [{ reference: `${finding.path}:${finding.line}`, summary: finding.summary }],
  });
}

export const compareFindings = (left, right) =>
  (left.path < right.path ? -1 : left.path > right.path ? 1 : 0) ||
  left.line - right.line ||
  (left.rule < right.rule ? -1 : left.rule > right.rule ? 1 : 0);
