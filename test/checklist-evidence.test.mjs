import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// The checklist cites the files, symbols and blocking codes that back each `flow-*` evaluation. Code moves and gets
// renamed, so a citation that silently stops existing makes the document claim coverage nobody can find.
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const CHECKLIST = "docs/CHECKLIST-BUENAS-PRACTICAS.md";
// A symbol or blocking code counts as existing when one of these folders spells it: they hold what `flow-*` runs or
// tells the agent. Tests and docs do not, so a code only a test mentions is not evidence.
const CODE_DIRS = ["scripts", "core", "hosts", "packs", "skills", "templates", "playbook", ".github"];
const PRACTICE_ROW = /^\| \d+\.\d+ \|/;
const COMMAND = /^\/(flow-[a-z-]+)/;
// `path/to/file.md`, `file.md:12`, `file.md:12-20`, or `:30-40` continuing the previous file of the same row.
const FILE_CITATION = /^([\w./{}*-]*[\w*}]\.(?:md|mjs|js|ts|json|ya?ml))?(?::(\d+)(?:-(\d+))?)?$/;
const REPO_PATH = /^(?:scripts|core|hosts|packs|skills|templates|playbook|docs|test|\.github)\/|\/$/;
// kebab-case codes (`secret-detected`), UPPER_SNAKE constants and camelCase or PascalCase identifiers; plain words
// such as `format` or `strict` are prose, not citations.
const SYMBOL = /^(?:[a-z]+(?:-[a-z0-9]+)+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[a-z]+[A-Z]\w*|[A-Z][a-z]+[A-Z]\w*)$/;

function repoFiles() {
  const topLevel = readdirSync(repoRoot, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
  const nested = [...CODE_DIRS, "docs", "test"]
    .filter((dir) => existsSync(path.join(repoRoot, dir)))
    .flatMap((dir) =>
      readdirSync(path.join(repoRoot, dir), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(repoRoot, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep).join("/")),
    );
  return [...topLevel, ...nested];
}

const FILES = repoFiles();
const CODE_TEXT = FILES.filter((file) => CODE_DIRS.includes(file.split("/")[0]))
  .map((file) => readFileSync(path.join(repoRoot, file), "utf8"))
  .join("\n");

// Only the `flow:` part of a row is evidence of `flow-*`; what follows `GS:` describes Gentle Shell, outside this repo.
function flowEvidenceOf(row) {
  const start = row.indexOf("flow:");
  return start === -1 ? "" : row.slice(start).split(/\bGS:/)[0];
}

function filesMatching(citedPath) {
  if (!/[*{]/.test(citedPath)) return FILES.filter((file) => file === citedPath || file.endsWith(`/${citedPath}`));
  const pattern = citedPath
    .replace(/\./g, "\\.")
    .replace(/\*/g, "[^/]*")
    .replace(/\{([^}]*)\}/g, (_, options) => `(?:${options.split(",").join("|")})`);
  return FILES.filter((file) => new RegExp(`(?:^|/)${pattern}$`).test(file));
}

function lineCountOf(file) {
  return readFileSync(path.join(repoRoot, file), "utf8").split("\n").length;
}

function brokenCitationsOf(row) {
  const id = row.split(" | ")[0].slice(2);
  const broken = [];
  let previousFiles = null;
  for (const [, citation] of flowEvidenceOf(row).matchAll(/`([^`]+)`/g)) {
    const command = citation.match(COMMAND);
    if (command) {
      if (!existsSync(path.join(repoRoot, "skills", command[1], "SKILL.md"))) broken.push(`${id}: ${citation} (no skill)`);
      continue;
    }
    const file = citation.match(FILE_CITATION);
    if (file && (file[1] || file[2])) {
      // `.flow/*.json` is configuration of the project being checked, not a file of this repo.
      if (file[1]?.startsWith(".flow/")) continue;
      const matches = file[1] ? filesMatching(file[1]) : previousFiles;
      if (!matches?.length) {
        broken.push(`${id}: ${citation} (no file)`);
        continue;
      }
      if (file[1]) previousFiles = matches;
      const lastLine = Number(file[3] ?? file[2]);
      if (lastLine && !matches.some((match) => lineCountOf(match) >= lastLine)) broken.push(`${id}: ${citation} (no such line)`);
      continue;
    }
    if (REPO_PATH.test(citation)) {
      if (!existsSync(path.join(repoRoot, citation))) broken.push(`${id}: ${citation} (no path)`);
      continue;
    }
    if (SYMBOL.test(citation) && !CODE_TEXT.includes(citation)) broken.push(`${id}: ${citation} (no symbol)`);
  }
  return broken;
}

function brokenCitationsIn(markdown) {
  return markdown
    .split(/\r?\n/)
    .filter((line) => PRACTICE_ROW.test(line))
    .flatMap(brokenCitationsOf);
}

function practiceRow(evidence) {
  return `| 9.9 | Práctica de ejemplo. | 🟡 | ❌ | FS99 · \`/flow-pr\` | ${evidence} |`;
}

test("every flow citation of the checklist exists in this repository", () => {
  const markdown = readFileSync(path.join(repoRoot, CHECKLIST), "utf8");

  const broken = brokenCitationsIn(markdown);

  assert.ok(markdown.split(/\r?\n/).filter((line) => PRACTICE_ROW.test(line)).length > 100, "no practice row was found");
  assert.deepEqual(broken, [], `update these citations of ${CHECKLIST} to the current code`);
});

test("a cited file that does not exist is reported", () => {
  const row = practiceRow("flow: `scripts/flow-nope.mjs` lo hace. GS: nada.");

  assert.deepEqual(brokenCitationsIn(row), ["9.9: scripts/flow-nope.mjs (no file)"]);
});

test("a cited line past the end of the file is reported, also when it continues the previous file", () => {
  const row = practiceRow("flow: `scripts/flow-commit.mjs:21` y `:999999`. GS: nada.");

  assert.deepEqual(brokenCitationsIn(row), ["9.9: :999999 (no such line)"]);
});

test("a blocking code or symbol no script spells is reported", () => {
  const row = practiceRow("flow: `secret-detected` y `PROTECTED_BRANCHES` existen; `made-up-blocker` no. GS: nada.");

  assert.deepEqual(brokenCitationsIn(row), ["9.9: made-up-blocker (no symbol)"]);
});

test("a cited command without its skill is reported", () => {
  const row = practiceRow("flow: `/flow-check --run lint` sí, `/flow-nope` no. GS: nada.");

  assert.deepEqual(brokenCitationsIn(row), ["9.9: /flow-nope (no skill)"]);
});

test("citations of the Gentle Shell part and of rows without flow evidence are not checked", () => {
  const rows = [
    practiceRow("flow: nada. GS: `gentle-pi/lib/made-up.ts` y `made-up-guard`."),
    practiceRow("Ninguna regla (`comment-writer` de GS)."),
  ].join("\n");

  assert.deepEqual(brokenCitationsIn(rows), []);
});
