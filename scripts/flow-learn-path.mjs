#!/usr/bin/env node
// Vault guard of /flow-learn: validates a slug, or resolves a vault-relative write target to its canonical path inside the
// configured Obsidian vault. It only reads (the config and the file system's links); the agent writes to the returned path.
// `--slug <slug>` | `--path <relative path>`; JSON on stdout; exit 0 valid, 1 rejected, 2 bad arguments.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const SCHEMA = "flow-learn-path/v1";
const USAGE = "Usage: flow-learn-path --slug <slug> | flow-learn-path --path <relative path>";
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
// Windows opens a device instead of a file for these names, with or without an extension (superscript digits included).
const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;
// Characters Windows forbids in a file name, plus control characters; `:` also covers drive letters and NTFS streams.
const FORBIDDEN_CHARS = /[<>:"|?*\u0000-\u001f]/;

class Rejection extends Error {
  constructor(code, message, exitCode = 1) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

function emit(value, exitCode) {
  process.stdout.write(`${JSON.stringify({ schema: SCHEMA, ...value })}\n`);
  process.exitCode = exitCode;
}

function parseArgs(argv) {
  if (argv.length !== 2 || !["--slug", "--path"].includes(argv[0])) throw new Rejection("usage", USAGE, 2);
  return { mode: argv[0].slice(2), value: argv[1] };
}

function checkSlug(slug) {
  if (!SLUG.test(slug)) {
    throw new Rejection("invalid-slug", `Slug ${JSON.stringify(slug)} must match ${SLUG.source}: kebab-case, accents stripped.`);
  }
  if (RESERVED.test(slug)) throw new Rejection("reserved-name", `Slug ${JSON.stringify(slug)} is a reserved device name; pick another slug.`);
  return slug;
}

function readVault() {
  const configPath = path.join(os.homedir(), ".config", "flow-skills", "learn.json");
  let raw;
  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch {
    throw new Rejection("config-missing", `No config at ${configPath}; set the vault up as references/vault-conventions.md says.`);
  }
  let vault;
  try {
    vault = JSON.parse(raw).vault;
  } catch (error) {
    throw new Rejection("config-invalid", `${configPath} is not valid JSON (${error.message}); ask before replacing it.`);
  }
  if (typeof vault !== "string" || !path.isAbsolute(vault)) {
    throw new Rejection("config-invalid", `${configPath} needs "vault" as an absolute path; got ${JSON.stringify(vault)}.`);
  }
  const missing = (why) => new Rejection("vault-missing", `Vault ${vault} from ${configPath} ${why}; fix the config.`);
  let real;
  try {
    real = fs.realpathSync(vault);
  } catch (error) {
    throw missing(`cannot be resolved (${error.code})`);
  }
  if (!fs.statSync(real).isDirectory()) throw missing("is not a directory");
  return real;
}

function splitRelative(rel) {
  const invalid = (why) => new Rejection("invalid-path", `Path ${JSON.stringify(rel)} ${why}; pass a path relative to the vault.`);
  if (rel === "" || /^[\\/]/.test(rel) || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) throw invalid("is empty or absolute");
  const segments = rel.split(/[\\/]/);
  for (const segment of segments) {
    if (segment === "" || segment.startsWith(".")) throw invalid("has an empty, parent, current or hidden segment");
    if (FORBIDDEN_CHARS.test(segment) || /[. ]$/.test(segment)) throw invalid(`has a forbidden character in ${JSON.stringify(segment)}`);
    if (RESERVED.test(segment.split(".")[0].trimEnd())) {
      throw new Rejection("reserved-name", `Path ${JSON.stringify(rel)} uses the reserved device name ${JSON.stringify(segment)}.`);
    }
  }
  if (path.extname(segments.at(-1)).toLowerCase() !== ".md") {
    throw new Rejection("not-markdown", `Path ${JSON.stringify(rel)} is not a .md file; the vault only receives Markdown notes.`);
  }
  return segments;
}

function existsAsEntry(candidate) {
  try {
    fs.lstatSync(candidate);
    return true;
  } catch {
    return false;
  }
}

function isInside(root, candidate) {
  const rel = path.relative(root, candidate);
  return rel === "" || (rel.split(path.sep)[0] !== ".." && !path.isAbsolute(rel));
}

// Resolves the deepest entry that already exists (links included, even dangling ones) and requires its real path to stay
// in the vault; the missing tail is plain segments, so it cannot leave it.
function resolveInVault(vault, rel) {
  const segments = splitRelative(rel);
  let depth = segments.length;
  while (depth > 0 && !existsAsEntry(path.join(vault, ...segments.slice(0, depth)))) depth -= 1;
  const existing = path.join(vault, ...segments.slice(0, depth));
  let real;
  try {
    real = fs.realpathSync(existing);
  } catch {
    real = null;
  }
  if (real === null || !isInside(vault, real)) {
    throw new Rejection("outside-vault", `Path ${JSON.stringify(rel)} goes through ${existing}, which leads outside the vault ${vault}.`);
  }
  const target = path.join(real, ...segments.slice(depth));
  const parentIsFile = depth < segments.length && !fs.statSync(real).isDirectory();
  const targetStat = depth === segments.length ? fs.statSync(real) : null;
  if (parentIsFile || targetStat?.isDirectory()) {
    throw new Rejection("invalid-path", `Path ${JSON.stringify(rel)} cannot be written as a file: ${real} is in the way.`);
  }
  // A hardlink's real path is itself, so only its link count shows that writing it would change a file elsewhere.
  if (targetStat && targetStat.nlink > 1) {
    throw new Rejection("outside-vault", `Path ${JSON.stringify(rel)} is a hardlink shared with another file; write a new note instead.`);
  }
  return target;
}

try {
  const { mode, value } = parseArgs(process.argv.slice(2));
  if (mode === "slug") emit({ ok: true, slug: checkSlug(value) }, 0);
  else emit({ ok: true, path: resolveInVault(readVault(), value) }, 0);
} catch (error) {
  if (!(error instanceof Rejection)) throw error;
  emit({ ok: false, error: { code: error.code, message: error.message } }, error.exitCode);
}
