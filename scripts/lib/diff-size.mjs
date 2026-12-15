import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { matchesAny } from "./flow-check-packs.mjs";

// Size of the handwritten diff: the size gate of /flow-pr and the branch total
// of /flow-commit. Lockfiles, generated files and tests are not handwritten, so
// they never count, and neither do the task records (fichas and the roadmap):
// the limit keeps the code reviewable. `.flow/size.json` adds patterns of the
// project's own.

export const LIMITS = { warn: 450, block: 600 };
export const CONFIG_FILE = ".flow/size.json";
const CONFIG_SCHEMA = "flow-size-config/v1";
/** Test files: never handwritten size, and the new test a `fix` must bring. */
export const TEST_PATTERNS = ["*.test.*", "*.spec.*", "**/__tests__/**", "test/**", "tests/**", "e2e/**", "*Tests.cs", "*Test.cs", "**/*Tests/**"];
export const DEFAULT_EXCLUDE = [
  // Lockfiles.
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "packages.lock.json",
  // Generated files.
  "**/dist/**",
  "**/build/**",
  "**/coverage/**",
  "*.min.js",
  "*.map",
  "*.Designer.cs",
  "*ModelSnapshot.cs",
  "**/bin/**",
  "**/obj/**",
  // Tests.
  ...TEST_PATTERNS,
  // Task records: only the fichas, so code placed under odd/tasks/ still counts.
  "odd/tasks/**/*.md",
  "docs/ROADMAP.md",
];
/** How many counted files a `size-exceeded` block lists, largest first. */
const MAX_LISTED_FILES = 20;
const START = "<!-- flow-pr:size -->";
const END = "<!-- /flow-pr:size -->";
const MAX_OUTPUT = 64 * 1024 * 1024;

const gateError = (message, code) => Object.assign(new Error(message), { code });

function git(root, args) {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false, maxBuffer: MAX_OUTPUT });
  return { ok: result.status === 0 && !result.error, stdout: result.stdout || "" };
}

/** The exclusion patterns: the defaults plus the `exclude` list of `.flow/size.json`. */
export function excludePatterns(root) {
  const file = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(file)) return DEFAULT_EXCLUDE;
  const invalid = (why) =>
    gateError(`${CONFIG_FILE} is invalid (${why}); fix it and run /flow-pr again.`, "size-config-invalid");
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw invalid("not JSON");
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) throw invalid("not an object");
  if (Object.keys(config).sort().join() !== "exclude,schema") throw invalid("keys must be schema and exclude");
  if (config.schema !== CONFIG_SCHEMA) throw invalid(`schema must be ${CONFIG_SCHEMA}`);
  if (
    !Array.isArray(config.exclude) ||
    config.exclude.some((glob) => typeof glob !== "string" || !glob.trim() || /[\u0000-\u001f\u007f]/.test(glob))
  )
    throw invalid("exclude must be a list of glob patterns");
  return [...DEFAULT_EXCLUDE, ...config.exclude];
}

// `git diff --numstat -z --no-renames`: `added\tdeleted\tpath\0`, `-` for binary files.
function numstat(stdout) {
  return stdout
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const [added, deleted, ...name] = record.split("\t");
      const binary = added === "-";
      return { path: name.join("\t"), added: binary ? 0 : Number(added), deleted: binary ? 0 : Number(deleted), binary };
    });
}

function tally(rows, exclude) {
  const total = { added: 0, deleted: 0, excluded: [], uncovered: [], counted: [] };
  for (const row of rows) {
    if (matchesAny(exclude, row.path)) total.excluded.push(row.path);
    else if (row.binary) total.uncovered.push(row.path);
    else {
      total.added += row.added;
      total.deleted += row.deleted;
      total.counted.push({ path: row.path, lines: row.added + row.deleted });
    }
  }
  total.excluded.sort();
  total.uncovered.sort();
  return { ...total, total: total.added + total.deleted };
}

/**
 * The size gate of /flow-pr over `baseOid..headOid`. Past `LIMITS.warn` it
 * warns (`WARN`); past `LIMITS.block` it throws `size-exceeded` unless the
 * person's `sizeException` lets it through (`EXCEPTION`).
 */
export function sizeGate({ root, baseOid, headOid, sizeException = null }) {
  const exclude = excludePatterns(root);
  const diff = git(root, ["diff", "--numstat", "-z", "--no-renames", `${baseOid}..${headOid}`]);
  if (!diff.ok) throw gateError("Could not measure the diff of the branch; run /flow-pr again.", "size-exceeded");
  const counted = tally(numstat(diff.stdout), exclude);
  const over = counted.total > LIMITS.block;
  if (over && sizeException === null)
    throw Object.assign(
      gateError(
        `The branch has ${counted.total} handwritten lines (added + deleted, without lockfiles, generated files, tests or task records); ` +
          `the limit is ${LIMITS.block}. Split the work, or set intent.sizeException with the motive the person chose and run /flow-pr again.`,
        "size-exceeded",
      ),
      // The data the principal agent drafts a motive from; it never asserts what it did not observe.
      {
        data: {
          total: counted.total,
          added: counted.added,
          deleted: counted.deleted,
          limit: LIMITS.block,
          files: counted.counted
            .sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
            .slice(0, MAX_LISTED_FILES),
        },
      },
    );
  return {
    status: over ? "EXCEPTION" : counted.total > LIMITS.warn ? "WARN" : "OK",
    head: headOid,
    total: counted.total,
    added: counted.added,
    deleted: counted.deleted,
    limits: { ...LIMITS },
    excluded: counted.excluded,
    uncovered: counted.uncovered,
    exception: over ? sizeException : null,
  };
}

export function remoteBase(root) {
  const head = git(root, ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"]);
  if (head.ok && head.stdout.trim()) return head.stdout.trim();
  return ["origin/main", "origin/master"].find((ref) => git(root, ["rev-parse", "--verify", "-q", ref]).ok) ?? null;
}

function untracked(root) {
  const listed = git(root, ["ls-files", "-o", "--exclude-standard", "-z"]);
  if (!listed.ok) return null;
  return listed.stdout
    .split("\0")
    .filter(Boolean)
    .map((name) => {
      const bytes = fs.readFileSync(path.join(root, name));
      if (bytes.subarray(0, 8000).includes(0)) return { path: name, added: 0, deleted: 0, binary: true };
      const text = bytes.toString("utf8");
      const added = text.split("\n").length - (text.endsWith("\n") || !text ? 1 : 0);
      return { path: name, added, deleted: 0, binary: false };
    });
}

/**
 * The handwritten lines of the branch against its remote base (`origin/HEAD`,
 * `origin/main` or `origin/master`), pending changes included; `null` when
 * there is no remote base or it cannot be measured.
 */
export function branchTotal(root) {
  try {
    const base = remoteBase(root);
    if (!base) return null;
    const mergeBase = git(root, ["merge-base", "HEAD", base]);
    if (!mergeBase.ok) return null;
    const diff = git(root, ["diff", "--numstat", "-z", "--no-renames", mergeBase.stdout.trim()]);
    const extra = untracked(root);
    if (!diff.ok || extra === null) return null;
    const counted = tally([...numstat(diff.stdout), ...extra], excludePatterns(root));
    return {
      base,
      added: counted.added,
      deleted: counted.deleted,
      total: counted.total,
      excluded: counted.excluded.length,
      uncovered: counted.uncovered,
    };
  } catch {
    return null;
  }
}

// Same escaping as the review section: free text never breaks out of its line.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
const plain = (text) => oneLine(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const code = (text) => `\`${oneLine(text).replace(/`/g, "'").replace(/</g, "‹").replace(/>/g, "›")}\``;

function section(size) {
  const lines = [
    START,
    "## Tamaño",
    "",
    `Estado: excepción en \`${size.head.slice(0, 7)}\`: ${size.total} líneas escritas a mano (${size.added} agregadas, ${size.deleted} borradas), por encima del tope de ${size.limits.block}.`,
    `Motivo de la persona: ${plain(size.exception)}.`,
  ];
  if (size.uncovered.length) lines.push(`No cubierto: ${size.uncovered.map(code).join(", ")}.`);
  lines.push(END);
  return lines.join("\n");
}

/** The body without any size section or stray size marker. */
export function withoutSize(body) {
  let kept = body;
  // A start marker without its end drops the rest: no forged section survives.
  for (let start = kept.indexOf(START); start >= 0; start = kept.indexOf(START)) {
    const end = kept.indexOf(END, start);
    kept = kept.slice(0, start) + (end < 0 ? "" : kept.slice(end + END.length));
  }
  return kept.split(END).join("");
}

/** The PR body with one size section when an exception let the diff through, none otherwise. */
export function withSize(body, size) {
  const kept = withoutSize(body);
  if (size.status !== "EXCEPTION") return kept;
  const trimmed = kept.replace(/\s+$/, "");
  return `${trimmed ? `${trimmed}\n\n` : ""}${section(size)}`;
}
