/**
 * flow-check-packs.mjs — the single engine that reads knowledge packs.
 *
 * A pack (`packs/<id>.json`, schema `flow-check-pack/v1`) is data only: how to
 * recognise an ecosystem, which files are manifests, lockfiles, migrations,
 * contracts or generated, which check commands to propose, and which line patterns to flag;
 * an optional `review` section feeds the review prefilter.
 * Nothing here knows any ecosystem by name; every decision comes from the data.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PACK_SCHEMA = "flow-check-pack/v1";
export const FILE_CLASSES = ["manifests", "lockfiles", "migrations", "contracts", "generated"];
export const REVIEW_CLASSES = ["docs", "tests", "data"];
export const DEFAULT_PACKS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "packs");

const SEVERITIES = new Set(["error", "warning"]);
const LINE_SIDES = ["added", "removed"];
const isStringArray = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasWildcard = (text) => /[*?]/.test(text);

function conditionErrors(when, where) {
  if (when === undefined) return [];
  if (!isObject(when)) return [`${where}.when must be an object`];
  const errors = [];
  for (const key of Object.keys(when)) {
    if (key === "anyFile") {
      if (!isStringArray(when.anyFile) || when.anyFile.length === 0) errors.push(`${where}.when.anyFile must list files`);
      else {
        for (const file of when.anyFile.filter((entry) => hasWildcard(path.posix.dirname(entry)))) {
          errors.push(`${where}.when.anyFile may use a wildcard only in the file name: ${file}`);
        }
      }
    } else if (key === "jsonKey") {
      const { file, path: keyPath } = when.jsonKey || {};
      if (typeof file !== "string" || !isStringArray(keyPath) || keyPath.length === 0) {
        errors.push(`${where}.when.jsonKey needs file and path`);
      }
    } else {
      errors.push(`${where}.when.${key} is not a known condition`);
    }
  }
  return errors;
}

function regexError(source, flags) {
  try {
    new RegExp(source, flags || "");
    return null;
  } catch (err) {
    return err.message;
  }
}

function patternErrors(pattern, where) {
  if (!isObject(pattern)) return [`${where} must be an object`];
  const errors = [];
  for (const key of ["id", "checklist", "message", "regex"]) if (typeof pattern[key] !== "string") errors.push(`${where}.${key} must be a string`);
  if (!SEVERITIES.has(pattern.severity)) errors.push(`${where}.severity must be error or warning`);
  if (!isStringArray(pattern.extensions)) errors.push(`${where}.extensions must be a list`);
  if (typeof pattern.regex === "string") {
    const problem = regexError(pattern.regex, pattern.flags);
    if (problem) errors.push(`${where}.regex: ${problem}`);
  }
  if (!isObject(pattern.examples) || typeof pattern.examples.detect !== "string" || typeof pattern.examples.ignore !== "string") {
    errors.push(`${where}.examples needs detect and ignore`);
  } else if (pattern.examples.file !== undefined && typeof pattern.examples.file !== "string") {
    errors.push(`${where}.examples.file must be a string`);
  }
  if (pattern.class !== undefined && !FILE_CLASSES.includes(pattern.class)) {
    errors.push(`${where}.class must be one of ${FILE_CLASSES.join(", ")}`);
  }
  if (pattern.lines !== undefined && !LINE_SIDES.includes(pattern.lines)) errors.push(`${where}.lines must be added or removed`);
  if (pattern.paths !== undefined && !isStringArray(pattern.paths)) errors.push(`${where}.paths must be a list of globs`);
  return errors;
}

const patternListErrors = (patterns, where) =>
  Array.isArray(patterns) ? patterns.flatMap((pattern, index) => patternErrors(pattern, `${where}[${index}]`)) : [`${where} must be a list`];

/**
 * The optional `review` section: which files are docs, tests or data, which
 * extensions are code, the checklist blocks to review, the high-risk signals
 * and the review-only line patterns.
 */
function reviewErrors(review) {
  if (review === undefined) return [];
  if (!isObject(review)) return ["review must be an object"];
  const errors = [];
  if (!isObject(review.files)) errors.push("review.files must be an object");
  else for (const name of REVIEW_CLASSES) if (!isStringArray(review.files[name])) errors.push(`review.files.${name} must be a list of globs`);
  if (!isStringArray(review.codeExtensions)) errors.push("review.codeExtensions must be a list");
  if (!isStringArray(review.blocks) || !review.blocks.every((block) => /^\d+$/.test(block))) errors.push("review.blocks must list checklist block numbers");
  if (!Array.isArray(review.highRisk)) errors.push("review.highRisk must be a list");
  else {
    review.highRisk.forEach((signal, index) => {
      const where = `review.highRisk[${index}]`;
      if (!isObject(signal) || typeof signal.id !== "string" || typeof signal.reason !== "string") {
        errors.push(`${where} needs id and reason`);
        return;
      }
      if (signal.checklist !== undefined && typeof signal.checklist !== "string") errors.push(`${where}.checklist must be a string`);
      if (signal.globs !== undefined && !isStringArray(signal.globs)) errors.push(`${where}.globs must be a list of globs`);
      if (signal.fileClass !== undefined && !FILE_CLASSES.includes(signal.fileClass)) errors.push(`${where}.fileClass must be one of ${FILE_CLASSES.join(", ")}`);
      if (signal.globs === undefined && signal.fileClass === undefined) errors.push(`${where} needs globs or fileClass`);
    });
  }
  errors.push(...patternListErrors(review.patterns, "review.patterns"));
  return errors;
}

const isStringMap = (value) => isObject(value) && Object.values(value).every((item) => typeof item === "string");

/**
 * The optional `dependencies` section: the sections of a manifest that declare
 * dependencies (JSON keys, or XML elements whose `attributes` name the
 * dependency and its version), whether its lockfile is `optional`, and where
 * the license of an installed one is read (a JSON `key` path or an XML
 * `element`, under `dirs` or next to the manifest).
 */
function dependencyErrors(dependencies) {
  if (dependencies === undefined) return [];
  if (!isObject(dependencies)) return ["dependencies must be an object"];
  const errors = [];
  if (!isStringArray(dependencies.sections) || dependencies.sections.length === 0) errors.push("dependencies.sections must list manifest sections");
  if (![undefined, "json", "xml"].includes(dependencies.format)) errors.push("dependencies.format must be json or xml");
  const names = dependencies.attributes;
  if (dependencies.format === "xml" && (!isObject(names) || typeof names.name !== "string" || !isStringArray(names.version)))
    errors.push("dependencies.attributes needs name and a version list for an xml manifest");
  if (![undefined, "optional"].includes(dependencies.lockfile)) errors.push("dependencies.lockfile must be optional when present");
  const rule = dependencies.license;
  const reads = isObject(rule) && (isStringArray(rule.key) && rule.key.length > 0 ? rule.element === undefined : typeof rule.element === "string");
  if (!isObject(rule) || typeof rule.file !== "string" || !/\{(name|lower)\}/.test(rule.file) || !reads || typeof rule.name !== "string") {
    errors.push("dependencies.license needs file with {name} or {lower}, key or element, and name");
  } else {
    const problem = regexError(rule.name);
    if (problem) errors.push(`dependencies.license.name: ${problem}`);
    if (rule.attributes !== undefined && !isStringMap(rule.attributes)) errors.push("dependencies.license.attributes must map names to values");
    if (rule.dirs !== undefined && !isStringArray(rule.dirs)) errors.push("dependencies.license.dirs must be a list");
  }
  return errors;
}

/**
 * The optional `adr` section: globs whose change shows a decision that may
 * need an ADR (`schema`, beyond `files.migrations`) and new config formats
 * (`config`, counted only when the file is added).
 */
function adrErrors(adr) {
  if (adr === undefined) return [];
  if (!isObject(adr)) return ["adr must be an object"];
  return ["schema", "config"].filter((name) => !isStringArray(adr[name])).map((name) => `adr.${name} must be a list of globs`);
}

/** Returns the list of problems of a pack; an empty list means valid. */
export function validatePack(pack) {
  if (!isObject(pack)) return ["pack must be an object"];
  const errors = [];
  if (pack.schema !== PACK_SCHEMA) errors.push(`schema must be ${PACK_SCHEMA}`);
  if (typeof pack.id !== "string" || !/^[a-z0-9-]+$/.test(pack.id)) errors.push("id must be lowercase letters, digits or -");
  if (!isObject(pack.detect)) errors.push("detect must be an object");
  else errors.push(...conditionErrors(pack.detect, "detect"));
  if (!isObject(pack.files)) errors.push("files must be an object");
  else for (const name of FILE_CLASSES) if (!isStringArray(pack.files[name])) errors.push(`files.${name} must be a list of globs`);
  if (!isObject(pack.variables)) errors.push("variables must be an object");
  else {
    for (const [name, options] of Object.entries(pack.variables)) {
      if (!Array.isArray(options) || options.length === 0) {
        errors.push(`variables.${name} must list options`);
        continue;
      }
      options.forEach((option, index) => {
        const where = `variables.${name}[${index}]`;
        if (!isObject(option) || !(typeof option.value === "string" || option.value === null)) errors.push(`${where}.value must be a string or null`);
        else errors.push(...conditionErrors(option.when, where));
      });
    }
  }
  if (!Array.isArray(pack.proposals)) errors.push("proposals must be a list");
  else {
    pack.proposals.forEach((proposal, index) => {
      const where = `proposals[${index}]`;
      if (!isObject(proposal) || typeof proposal.id !== "string" || typeof proposal.command !== "string") {
        errors.push(`${where} needs id and command`);
        return;
      }
      if (proposal.extensions !== undefined && !isStringArray(proposal.extensions)) errors.push(`${where}.extensions must be a list`);
      errors.push(...conditionErrors(proposal.when, where));
    });
  }
  errors.push(...patternListErrors(pack.patterns, "patterns"));
  errors.push(...reviewErrors(pack.review));
  errors.push(...dependencyErrors(pack.dependencies));
  errors.push(...adrErrors(pack.adr));
  return errors;
}

/** Loads and validates every pack; an invalid pack throws, it never runs half-read. */
export function loadPacks(dir = DEFAULT_PACKS_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const pack = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      const errors = validatePack(pack);
      if (errors.length) throw new Error(`invalid pack ${name}: ${errors.join("; ")}`);
      return pack;
    });
}

function readJsonKey(cwd, file, keyPath) {
  try {
    let value = JSON.parse(fs.readFileSync(path.join(cwd, file), "utf8"));
    for (const key of keyPath) {
      if (!isObject(value) || !(key in value)) return undefined;
      value = value[key];
    }
    return value;
  } catch {
    return undefined;
  }
}

// A wildcard in the file name matches any entry of that directory (a project
// file named after the project); the directory itself is always literal.
function fileExists(cwd, file) {
  const name = path.posix.basename(file);
  if (!hasWildcard(name)) return fs.existsSync(path.join(cwd, file));
  const dir = path.join(cwd, path.posix.dirname(file));
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false;
  const pattern = globToRegExp(name);
  return fs.readdirSync(dir, { withFileTypes: true }).some((entry) => entry.isFile() && pattern.test(entry.name));
}

/** Every condition of `when` must hold; a missing `when` always holds. */
export function conditionHolds(when, cwd) {
  if (!when) return true;
  if (when.anyFile && !when.anyFile.some((file) => fileExists(cwd, file))) return false;
  if (when.jsonKey && readJsonKey(cwd, when.jsonKey.file, when.jsonKey.path) === undefined) return false;
  return true;
}

export function detectPacks(packs, cwd) {
  return packs.filter((pack) => conditionHolds(pack.detect, cwd));
}

function resolveVariables(pack, cwd) {
  const values = {};
  for (const [name, options] of Object.entries(pack.variables)) {
    const chosen = options.find((option) => conditionHolds(option.when, cwd));
    values[name] = chosen ? chosen.value : null;
  }
  return values;
}

/**
 * Proposes `.flow/checks.json` content from the detected packs: for each check
 * id the first proposal whose condition holds and whose variables resolve.
 */
export function proposeChecks(packs, cwd) {
  const checks = [];
  const sources = {};
  for (const pack of packs) {
    const variables = resolveVariables(pack, cwd);
    for (const proposal of pack.proposals) {
      if (sources[proposal.id] || !conditionHolds(proposal.when, cwd)) continue;
      let unresolved = false;
      const command = proposal.command.replace(/\{([a-z][a-z0-9-]*)\}/g, (match, name) => {
        if (name === "files") return match;
        const value = variables[name];
        if (typeof value !== "string") unresolved = true;
        return value ?? "";
      });
      if (unresolved) continue;
      const check = { id: proposal.id, command };
      if (proposal.extensions) check.extensions = [...proposal.extensions];
      checks.push(check);
      sources[proposal.id] = pack.id;
    }
  }
  return { checks, sources };
}

/** Converts a glob to a RegExp; a glob without `/` matches the file name at any depth. */
export function globToRegExp(glob) {
  const anchored = glob.includes("/");
  let source = "";
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") {
        source += "(?:.*/)?";
        i += 2;
      } else {
        source += ".*";
        i += 1;
      }
    } else if (char === "*") source += "[^/]*";
    else if (char === "?") source += "[^/]";
    else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(anchored ? `^${source}$` : `(?:^|/)${source}$`);
}

export const matchesAny = (globs, file) => globs.some((glob) => globToRegExp(glob).test(file));

/** Groups files into the pack file classes; a file can belong to several classes. */
export function classifyFiles(packs, files) {
  const classes = Object.fromEntries(FILE_CLASSES.map((name) => [name, []]));
  for (const file of files) {
    for (const name of FILE_CLASSES) {
      if (packs.some((pack) => matchesAny(pack.files[name], file))) classes[name].push(file);
    }
  }
  return classes;
}

/**
 * Applies the pack patterns of one side (`added`, the default of a pattern, or
 * `removed`) to the lines of that side (`{ file: [[line, text], ...] }`),
 * skipping generated files, files outside each pattern's extensions and, for a
 * pattern with a `class` or `paths`, files outside that class of its own pack
 * or outside those paths.
 */
function scanLines(packs, linesByFile, side) {
  const findings = [];
  for (const [file, lines] of Object.entries(linesByFile)) {
    if (packs.some((pack) => matchesAny(pack.files.generated, file))) continue;
    for (const pack of packs) {
      for (const pattern of pack.patterns) {
        if ((pattern.lines ?? "added") !== side) continue;
        if (!pattern.extensions.some((extension) => file.endsWith(extension))) continue;
        if (pattern.class && !matchesAny(pack.files[pattern.class], file)) continue;
        if (pattern.paths && !matchesAny(pattern.paths, file)) continue;
        const regex = new RegExp(pattern.regex, pattern.flags || "");
        for (const [line, text] of lines) {
          if (!regex.test(text)) continue;
          findings.push({
            pack: pack.id,
            pattern: pattern.id,
            checklist: pattern.checklist,
            severity: pattern.severity,
            message: pattern.message,
            file,
            line,
          });
        }
      }
    }
  }
  return findings;
}

export const scanAddedLines = (packs, linesByFile) => scanLines(packs, linesByFile, "added");
// A removed or changed line of a contract breaks whoever consumes it; an added one does not.
export const scanRemovedLines = (packs, linesByFile) => scanLines(packs, linesByFile, "removed");
