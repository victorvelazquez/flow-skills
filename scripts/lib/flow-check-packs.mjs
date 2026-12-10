/**
 * flow-check-packs.mjs — the single engine that reads knowledge packs.
 *
 * A pack (`packs/<id>.json`, schema `flow-check-pack/v1`) is data only: how to
 * recognise an ecosystem, which files are manifests, lockfiles, migrations or
 * generated, which check commands to propose, and which line patterns to flag.
 * Nothing here knows any ecosystem by name; every decision comes from the data.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PACK_SCHEMA = "flow-check-pack/v1";
export const FILE_CLASSES = ["manifests", "lockfiles", "migrations", "generated"];
export const DEFAULT_PACKS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "packs");

const SEVERITIES = new Set(["error", "warning"]);
const isStringArray = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function conditionErrors(when, where) {
  if (when === undefined) return [];
  if (!isObject(when)) return [`${where}.when must be an object`];
  const errors = [];
  for (const key of Object.keys(when)) {
    if (key === "anyFile") {
      if (!isStringArray(when.anyFile) || when.anyFile.length === 0) errors.push(`${where}.when.anyFile must list files`);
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
  if (!Array.isArray(pack.patterns)) errors.push("patterns must be a list");
  else {
    pack.patterns.forEach((pattern, index) => {
      const where = `patterns[${index}]`;
      if (!isObject(pattern)) {
        errors.push(`${where} must be an object`);
        return;
      }
      for (const key of ["id", "checklist", "message", "regex"]) if (typeof pattern[key] !== "string") errors.push(`${where}.${key} must be a string`);
      if (!SEVERITIES.has(pattern.severity)) errors.push(`${where}.severity must be error or warning`);
      if (!isStringArray(pattern.extensions)) errors.push(`${where}.extensions must be a list`);
      if (typeof pattern.regex === "string") {
        const problem = regexError(pattern.regex, pattern.flags);
        if (problem) errors.push(`${where}.regex: ${problem}`);
      }
      if (!isObject(pattern.examples) || typeof pattern.examples.detect !== "string" || typeof pattern.examples.ignore !== "string") {
        errors.push(`${where}.examples needs detect and ignore`);
      }
    });
  }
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

/** Every condition of `when` must hold; a missing `when` always holds. */
export function conditionHolds(when, cwd) {
  if (!when) return true;
  if (when.anyFile && !when.anyFile.some((file) => fs.existsSync(path.join(cwd, file)))) return false;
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

const matchesAny = (globs, file) => globs.some((glob) => globToRegExp(glob).test(file));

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
 * Applies the pack patterns to added lines (`{ file: [[line, text], ...] }`),
 * skipping generated files and files outside each pattern's extensions.
 */
export function scanAddedLines(packs, linesByFile) {
  const findings = [];
  for (const [file, lines] of Object.entries(linesByFile)) {
    if (packs.some((pack) => matchesAny(pack.files.generated, file))) continue;
    for (const pack of packs) {
      for (const pattern of pack.patterns) {
        if (!pattern.extensions.some((extension) => file.endsWith(extension))) continue;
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
