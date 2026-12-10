import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { TEST_PATTERNS } from "./diff-size.mjs";
import { detectPacks, loadPacks, matchesAny } from "./flow-check-packs.mjs";
import { parseConventionalSubject } from "./flow-pr-drafting.mjs";

// Rules of /flow-pr over the diff of the branch: a `fix` brings a new test, and
// every new dependency brings the person's reason. Manifests, lockfiles and the
// dependency sections come from the packs as data; a project no pack covers is
// UNCOVERED for dependencies, never a pass.

const START = "<!-- flow-pr:rules -->";
const END = "<!-- /flow-pr:rules -->";
const MAX_OUTPUT = 64 * 1024 * 1024;
const CONTROL = /[\u0000-\u001f\u007f]/;

const gateError = (message, code) => Object.assign(new Error(message), { code });

function git(root, args) {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", shell: false, maxBuffer: MAX_OUTPUT });
  return { ok: result.status === 0 && !result.error, stdout: result.stdout || "" };
}
function must(root, args) {
  const result = git(root, args);
  if (!result.ok) throw gateError("Could not read the diff of the branch; run /flow-pr again.", "rules-unreadable");
  return result.stdout;
}

// `git diff --name-status -z -M100%` from the merge base: `status\0path\0`, or
// `R100\0old\0new\0` for a file moved without changes. The merge base keeps
// the base's own later changes out of the branch's diff.
function changedFiles(root, mergeBase, headOid) {
  const fields = must(root, ["diff", "--name-status", "-z", "-M100%", mergeBase, headOid]).split("\0");
  const files = [];
  for (let index = 0; index + 1 < fields.length; ) {
    const status = fields[index];
    if (status.startsWith("R")) {
      files.push({ status: "R", old: fields[index + 1], path: fields[index + 2] });
      index += 3;
    } else {
      files.push({ status, old: fields[index + 1], path: fields[index + 1] });
      index += 2;
    }
  }
  return files;
}

function isFix(root, baseOid, headOid, title) {
  const subjects = must(root, ["log", "--format=%s%x00", `${baseOid}..${headOid}`])
    .split("\0")
    .map((subject) => subject.trim())
    .filter(Boolean);
  return [title, ...subjects].some((subject) => parseConventionalSubject(subject)?.type === "fix");
}

function regression({ root, baseOid, headOid, title, files, exception }) {
  const fix = isFix(root, baseOid, headOid, title);
  const tests = files
    // A deleted test, or one only moved, is not a new test.
    .filter((file) => !["D", "R"].includes(file.status) && matchesAny(TEST_PATTERNS, file.path))
    .map((file) => file.path)
    .sort();
  if (!fix) return { status: "NOT_FIX", fix, tests, exception: null };
  if (tests.length) return { status: "TESTED", fix, tests, exception: null };
  if (exception === null)
    throw gateError(
      "The branch is a fix but adds or changes no test. Add a regression test, or set intent.regressionException " +
        "with the person's own motive and run /flow-pr again.",
      "regression-test-missing",
    );
  return { status: "EXCEPTION", fix, tests, exception };
}

function readJson(root, oid, file) {
  const shown = git(root, ["show", `${oid}:${file}`]);
  if (!shown.ok) return { missing: true };
  try {
    const value = JSON.parse(shown.stdout);
    return value && typeof value === "object" && !Array.isArray(value) ? { value } : { invalid: true };
  } catch {
    return { invalid: true };
  }
}

// name -> { section, version } over the declared sections; null when a section is not an object.
function declared(value, sections) {
  const found = new Map();
  for (const section of sections) {
    const entries = value[section];
    if (entries === undefined) continue;
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) return null;
    for (const [name, version] of Object.entries(entries))
      if (!found.has(name)) found.set(name, { section, version: typeof version === "string" ? version : JSON.stringify(version) });
  }
  return found;
}

// The license read offline next to the manifest, then at the root; null when not installed.
function license(root, manifest, name, rule) {
  if (!new RegExp(rule.name).test(name)) return null;
  const relative = rule.file.replace("{name}", name);
  for (const dir of [...new Set([path.posix.dirname(manifest), "."])]) {
    try {
      let value = JSON.parse(fs.readFileSync(path.join(root, dir, relative), "utf8"));
      for (const key of rule.key) value = value?.[key];
      if (typeof value === "string" && value.trim() && !CONTROL.test(value)) return value.trim();
    } catch {
      // Not installed or unreadable: try the next place.
      continue;
    }
  }
  return null;
}

function dependencies({ root, mergeBase, headOid, files, reasons }) {
  const packs = detectPacks(loadPacks(), root).filter((pack) => pack.dependencies);
  if (!packs.length) return { status: "UNCOVERED", added: [], lockfile: [], uncovered: [] };
  const changed = files.filter((file) => file.status !== "D");
  // A manifest's lockfile sits next to it, or at the root for workspaces.
  const lockDirs = new Set(
    files.filter((file) => packs.some((pack) => matchesAny(pack.files.lockfiles, file.path))).map((file) => path.posix.dirname(file.path)),
  );
  const lockfileChanged = (manifest) => lockDirs.has(path.posix.dirname(manifest)) || lockDirs.has(".");
  const added = [];
  const lockfile = [];
  const uncovered = [];
  for (const { old: oldPath, path: file } of changed) {
    const pack = packs.find((candidate) => matchesAny(candidate.files.manifests, file));
    if (!pack) continue;
    const { sections } = pack.dependencies;
    const before = readJson(root, mergeBase, oldPath);
    const after = readJson(root, headOid, file);
    const old = before.missing ? new Map() : before.value ? declared(before.value, sections) : null;
    const now = after.value ? declared(after.value, sections) : null;
    if (!old || !now) {
      uncovered.push(file);
      continue;
    }
    const sameDeps =
      old.size === now.size && [...now].every(([name, entry]) => old.get(name)?.version === entry.version && old.get(name)?.section === entry.section);
    if (!sameDeps && !lockfileChanged(file)) lockfile.push(file);
    for (const [name, entry] of now) {
      if (old.has(name)) continue;
      if (CONTROL.test(name) || !name) {
        uncovered.push(file);
        continue;
      }
      added.push({
        manifest: file,
        section: entry.section,
        name,
        version: entry.version.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim() || "*",
        license: license(root, file, name, pack.dependencies.license),
        reason: reasons.get(name) ?? null,
      });
    }
  }
  const missing = [...new Set(added.filter((item) => item.reason === null).map((item) => item.name))];
  if (missing.length)
    throw gateError(
      `New dependencies without the person's reason: ${missing.slice(0, 20).join(", ")}` +
        `${missing.length > 20 ? ` and ${missing.length - 20} more` : ""}. Set intent.dependencyReasons ` +
        "with the person's own reason for each one and run /flow-pr again.",
      "dependency-unjustified",
    );
  return { status: "COVERED", added, lockfile: [...new Set(lockfile)].sort(), uncovered: [...new Set(uncovered)].sort() };
}

/**
 * The rules gate of /flow-pr over `baseOid..headOid`: throws
 * `regression-test-missing` for a fix without a new test (unless the person's
 * `regressionException`) and `dependency-unjustified` for a new dependency
 * without the person's reason in `dependencyReasons`.
 */
export function rulesGate({ root, baseOid, headOid, title, regressionException = null, dependencyReasons = null }) {
  const mergeBase = must(root, ["merge-base", baseOid, headOid]).trim();
  const files = changedFiles(root, mergeBase, headOid);
  const reasons = new Map((dependencyReasons ?? []).map((item) => [item.name, item.reason]));
  return {
    head: headOid,
    regression: regression({ root, baseOid, headOid, title, files, exception: regressionException }),
    dependencies: dependencies({ root, mergeBase, headOid, files, reasons }),
  };
}

// Same escaping as the size and review sections: free text never breaks out of its line.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
const plain = (text) => oneLine(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const code = (text) => `\`${oneLine(text).replace(/`/g, "'").replace(/</g, "‹").replace(/>/g, "›")}\``;

function section(rules) {
  const lines = [START];
  if (rules.regression.status === "EXCEPTION")
    lines.push(
      "## Regresión",
      "",
      `Estado: \`fix\` sin prueba nueva en \`${rules.head.slice(0, 7)}\`.`,
      `Motivo de la persona: ${plain(rules.regression.exception)}.`,
    );
  const deps = rules.dependencies;
  if (deps.added.length || deps.lockfile.length || deps.uncovered.length) {
    if (lines.length > 1) lines.push("");
    lines.push("## Dependencias", "");
    for (const item of deps.added)
      lines.push(
        `- ${code(item.name)} ${code(item.version)} (${plain(item.section)} de ${code(item.manifest)}): ` +
          `${item.license === null ? "licencia no cubierta" : `licencia ${code(item.license)}`}; motivo: ${plain(item.reason)}.`,
      );
    for (const file of deps.lockfile) lines.push(`Aviso: ${code(file)} cambió sus dependencias sin su lockfile.`);
    if (deps.uncovered.length) lines.push(`No cubierto: ${deps.uncovered.map(code).join(", ")}.`);
  }
  if (lines.length === 1) return null;
  lines.push(END);
  return lines.join("\n");
}

/** The body without any rules section or stray rules marker. */
export function withoutRules(body) {
  let kept = body;
  // A start marker without its end drops the rest: no forged section survives.
  for (let start = kept.indexOf(START); start >= 0; start = kept.indexOf(START)) {
    const end = kept.indexOf(END, start);
    kept = kept.slice(0, start) + (end < 0 ? "" : kept.slice(end + END.length));
  }
  return kept.split(END).join("");
}

/** The PR body with one rules section when there is something to say, none otherwise. */
export function withRules(body, rules) {
  const kept = withoutRules(body);
  const text = section(rules);
  if (text === null) return kept;
  const trimmed = kept.replace(/\s+$/, "");
  return `${trimmed ? `${trimmed}\n\n` : ""}${text}`;
}
