import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DEFAULT_EXCLUDE, TEST_PATTERNS } from "./diff-size.mjs";
import { detectPacks, loadPacks, matchesAny, scanAddedLines, scanRemovedLines } from "./flow-check-packs.mjs";
import { hasBreakingFooter, parseConventionalSubject } from "./flow-pr-drafting.mjs";

// Rules of /flow-pr over the diff of the branch: a `fix` brings a new test, and
// every new dependency brings the person's reason. Manifests, lockfiles and the
// dependency sections come from the packs as data; a project no pack covers is
// UNCOVERED for dependencies, never a pass. Two more rules only warn: a `feat`
// or `fix` that changes code without docs, and a breaking change without a
// `## Migración` section in the body.

const START = "<!-- flow-pr:rules -->";
const END = "<!-- /flow-pr:rules -->";
const MAX_OUTPUT = 64 * 1024 * 1024;
const CONTROL = /[\u0000-\u001f\u007f]/;
// Docs for every project; the packs add their own `review.files.docs`.
const DOC_PATTERNS = ["*.md", "docs/**"];
const MIGRATION = /^##[ \t]+Migración[ \t]*$/m;
const ROLLBACK = /^##[ \t]+Migración y rollback[ \t]*$/m;
const MAX_LISTED = 20;
const ADR = "docs/adr/*.md";
// A numbered ADR; the template (docs/adr/0000-plantilla.md) is not a decision.
const isAdr = (file) => /^docs\/adr\/\d{4}-[^/]+\.md$/.test(file) && !file.startsWith("docs/adr/0000-");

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

// Subject and body of every commit of the branch.
function commits(root, baseOid, headOid) {
  return must(root, ["log", "--format=%s%x1f%b%x00", `${baseOid}..${headOid}`])
    .split("\0")
    .map((entry) => entry.replace(/^\n+/, ""))
    .filter(Boolean)
    .map((entry) => {
      const [subject, ...body] = entry.split("\x1f");
      return { subject: subject.trim(), body: body.join("\x1f") };
    });
}
// The parsed Conventional title and commit subjects; the rest are ignored.
const subjects = (title, log) => [title, ...log.map((entry) => entry.subject)].map(parseConventionalSubject).filter(Boolean);

// Without a pack the project's test files may not be recognizable (a .NET
// `FooTests.cs`): a fix with no recognized test is UNCOVERED, never a block.
function regression({ title, log, files, exception, packs }) {
  const fix = subjects(title, log).some((subject) => subject.type === "fix");
  const tests = files
    // A deleted test, or one only moved, is not a new test.
    .filter((file) => !["D", "R"].includes(file.status) && matchesAny(TEST_PATTERNS, file.path))
    .map((file) => file.path)
    .sort();
  if (!fix) return { status: "NOT_FIX", fix, tests, exception: null };
  if (tests.length) return { status: "TESTED", fix, tests, exception: null };
  if (exception === null && !packs.length) return { status: "UNCOVERED", fix, tests, exception: null };
  if (exception === null)
    throw Object.assign(
      gateError(
        "The branch is a fix but adds or changes no test. Add a regression test, or set intent.regressionException " +
          "with the motive the person chose and run /flow-pr again.",
        "regression-test-missing",
      ),
      {
        data: {
          fixes: [title, ...log.map((entry) => entry.subject)]
            .filter((text) => parseConventionalSubject(text)?.type === "fix")
            .slice(0, 20),
        },
      },
    );
  return { status: "EXCEPTION", fix, tests, exception };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The `name` elements of an XML text outside comments and CDATA sections, each
// with its decoded attributes and its inner text; null when one of them is not
// well formed, or the text is not UTF-8 (a NUL), so a manifest the reader does
// not understand is never read as empty. Element names ignore case, as MSBuild
// item types do.
function xmlElements(text, name) {
  if (text.includes("\0")) return null;
  // One pass in document order: a `<!--` inside a CDATA section opens no comment.
  const source = text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const tag = escapeRegExp(name);
  const element = new RegExp(
    `<${tag}((?:\\s+[A-Za-z_][\\w.:-]*\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(?:/>|>([\\s\\S]*?)</${tag}\\s*>)`,
    "iy",
  );
  const found = [];
  for (const opening of source.matchAll(new RegExp(`<${tag}(?=[\\s/>])`, "gi"))) {
    element.lastIndex = opening.index;
    const parsed = element.exec(source);
    if (!parsed) return null;
    const attributes = Object.fromEntries(
      [...parsed[1].matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((match) => [match[1], decode(match[2] ?? match[3])]),
    );
    found.push({ attributes, inner: parsed[2] ?? "" });
  }
  return found;
}

// name -> { section, version } of an XML manifest: each section is an element
// whose `attributes.name` names the dependency and whose first `attributes.version`
// attribute, or child element, gives its version. An element without the name
// attribute (an MSBuild `Update`) declares nothing. Null when unreadable.
function declaredXml(text, { sections, attributes: names }) {
  const found = new Map();
  for (const section of sections) {
    const elements = xmlElements(text, section);
    if (!elements) return null;
    for (const { attributes, inner } of elements) {
      const name = attributes[names.name];
      if (name === undefined || found.has(name)) continue;
      let version = names.version.map((key) => attributes[key]).find((value) => value !== undefined);
      for (const key of names.version) {
        if (version !== undefined) break;
        const child = xmlElements(inner, key);
        if (!child) return null;
        if (child.length) version = decode(child[0].inner);
      }
      found.set(name, { section, version: version ?? "" });
    }
  }
  return found;
}

// The declared dependencies of `file` at `oid`, read as the pack's format says.
function readManifest(root, oid, file, rule) {
  const shown = git(root, ["show", `${oid}:${file}`]);
  if (!shown.ok) return { missing: true };
  if (rule.format === "xml") return { deps: declaredXml(shown.stdout, rule) };
  try {
    const value = JSON.parse(shown.stdout);
    return { deps: value && typeof value === "object" && !Array.isArray(value) ? declared(value, rule.sections) : null };
  } catch {
    return { deps: null };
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

// A version that can be part of a cache path: no separator, no `..`, no range.
const PATH_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

// A license `dirs` entry with `{home}` and `{env:NAME}` resolved; null when a variable is unset.
function licenseDir(template) {
  let unset = false;
  const dir = template.replace(/\{(home|env:([A-Za-z_][A-Za-z0-9_]*))\}/g, (_, token, variable) => {
    const value = token === "home" ? os.homedir() : process.env[variable];
    if (!value) unset = true;
    return value ?? "";
  });
  return unset ? null : dir;
}

function licenseValue(text, rule) {
  if (rule.element !== undefined) {
    const wanted = Object.entries(rule.attributes ?? {});
    const element = xmlElements(text, rule.element)?.find(({ attributes }) => wanted.every(([key, value]) => attributes[key] === value));
    return element ? decode(element.inner) : null;
  }
  try {
    let value = JSON.parse(text);
    for (const key of rule.key) value = value?.[key];
    return value;
  } catch {
    return null;
  }
}

// The license read offline under the pack's `dirs` (a package cache), or next
// to the manifest and then at the root; null when not installed.
function license(root, manifest, name, version, rule) {
  if (!new RegExp(rule.name).test(name)) return null;
  if (rule.file.includes("{version}") && !PATH_VERSION.test(version)) return null;
  const relative = rule.file
    .replaceAll("{name}", () => name)
    .replaceAll("{lower}", () => name.toLowerCase())
    .replaceAll("{version}", () => version);
  const dirs = rule.dirs
    ? rule.dirs.map(licenseDir).filter(Boolean)
    : [...new Set([path.posix.dirname(manifest), "."])].map((dir) => path.join(root, dir));
  for (const dir of dirs) {
    let text;
    try {
      text = fs.readFileSync(path.join(dir, relative), "utf8");
    } catch {
      // Not installed or unreadable: try the next place.
      continue;
    }
    const value = licenseValue(text, rule);
    if (typeof value === "string" && value.trim() && !CONTROL.test(value)) return value.trim();
  }
  return null;
}

// `dir` is `parent` or inside it.
const within = (dir, parent) => parent === "." || dir === parent || dir.startsWith(`${parent}/`);

function dependencies({ root, mergeBase, headOid, files, reasons, packs: detected }) {
  const packs = detected.filter((pack) => pack.dependencies);
  if (!packs.length) return { status: "UNCOVERED", added: [], lockfile: [], uncovered: [] };
  const changed = files.filter((file) => file.status !== "D");
  // A manifest's lockfile sits next to it, or at the root for workspaces.
  const lockDirs = new Set(
    files.filter((file) => packs.some((pack) => matchesAny(pack.files.lockfiles, file.path))).map((file) => path.posix.dirname(file.path)),
  );
  const lockfileChanged = (manifest) => lockDirs.has(path.posix.dirname(manifest)) || lockDirs.has(".");
  // An `optional` lockfile (.NET) is expected only where the base already had
  // one, at the manifest or below it (a Directory.Packages.props covers the
  // projects under it), and any lockfile changed there counts.
  let baseLockDirs = null;
  const optionalLockfileMissing = (manifest, pack) => {
    const dir = path.posix.dirname(manifest);
    if (lockDirs.has(".") || [...lockDirs].some((lockDir) => within(lockDir, dir))) return false;
    baseLockDirs ??= must(root, ["ls-tree", "-r", "--name-only", "-z", mergeBase]).split("\0").filter(Boolean);
    return baseLockDirs.some((file) => matchesAny(pack.files.lockfiles, file) && within(path.posix.dirname(file), dir));
  };
  const added = [];
  const lockfile = [];
  const uncovered = [];
  for (const { old: oldPath, path: file } of changed) {
    const pack = packs.find((candidate) => matchesAny(candidate.files.manifests, file));
    if (!pack) continue;
    const before = readManifest(root, mergeBase, oldPath, pack.dependencies);
    const after = readManifest(root, headOid, file, pack.dependencies);
    const old = before.missing ? new Map() : before.deps;
    const now = after.deps ?? null;
    if (!old || !now) {
      uncovered.push(file);
      continue;
    }
    const sameDeps =
      old.size === now.size && [...now].every(([name, entry]) => old.get(name)?.version === entry.version && old.get(name)?.section === entry.section);
    const lockfileMissing = pack.dependencies.lockfile === "optional" ? optionalLockfileMissing(file, pack) : !lockfileChanged(file);
    if (!sameDeps && lockfileMissing) lockfile.push(file);
    for (const [name, entry] of now) {
      if (old.has(name)) continue;
      if (CONTROL.test(name) || !name) {
        uncovered.push(file);
        continue;
      }
      const version = entry.version.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim() || "*";
      added.push({
        manifest: file,
        section: entry.section,
        name,
        version,
        license: license(root, file, name, version, pack.dependencies.license),
        reason: reasons.get(name) ?? null,
      });
    }
  }
  const missing = [...new Set(added.filter((item) => item.reason === null).map((item) => item.name))];
  if (missing.length)
    throw Object.assign(
      gateError(
        `New dependencies without the person's reason: ${missing.slice(0, 20).join(", ")}` +
          `${missing.length > 20 ? ` and ${missing.length - 20} more` : ""}. Set intent.dependencyReasons ` +
          "with the reason the person chose for each one and run /flow-pr again.",
        "dependency-unjustified",
      ),
      {
        data: {
          missing: added
            .filter((item) => item.reason === null)
            .slice(0, 20)
            .map(({ name, manifest, section, version, license }) => ({ name, manifest, section, version, license })),
        },
      },
    );
  return { status: "COVERED", added, lockfile: [...new Set(lockfile)].sort(), uncovered: [...new Set(uncovered)].sort() };
}

// A feat or fix that changes code (any file that is not docs, a test, a
// lockfile or generated) and adds or changes no doc only warns.
function docs({ title, log, files, packs }) {
  const docGlobs = [...DOC_PATTERNS, ...packs.flatMap((pack) => pack.review?.files.docs ?? [])];
  const skip = [
    ...TEST_PATTERNS,
    ...DEFAULT_EXCLUDE,
    ...packs.flatMap((pack) => [...(pack.files?.lockfiles ?? []), ...(pack.files?.generated ?? [])]),
  ];
  const isDoc = (file) => matchesAny(docGlobs, file);
  const code = files.filter((file) => !isDoc(file.path) && !matchesAny(skip, file.path)).length;
  // A deleted doc documents nothing.
  const touched = files.filter((file) => file.status !== "D" && isDoc(file.path)).map((file) => file.path).sort();
  const applies = subjects(title, log).some((subject) => ["feat", "fix"].includes(subject.type));
  const status = !applies ? "NOT_APPLICABLE" : !code ? "NO_CODE" : touched.length ? "DOCUMENTED" : "WARN";
  return { status, code, docs: touched };
}

// A breaking change (`!` in the title or a commit, or a BREAKING CHANGE footer)
// whose intent body has no `## Migración` heading only warns.
const isBreaking = (title, log) =>
  subjects(title, log).some((subject) => subject.breaking) || log.some((entry) => hasBreakingFooter(entry.body));

function migration({ title, log, body }) {
  if (!isBreaking(title, log)) return { status: "NOT_BREAKING" };
  return { status: MIGRATION.test(String(body).replace(/\r\n/g, "\n")) ? "DOCUMENTED" : "WARN" };
}

// Lines of one side of `file` from `git diff -U0`: `+` the branch adds (numbered
// in the head), `-` it removes or changes (numbered in the base). The file name
// comes from the caller, never parsed back from a diff header. With the old name
// of a move, git pairs both and shows only what really changed. Before the first
// hunk a `+++` or `---` line is the header; inside a hunk it is content.
function diffLines(root, mergeBase, headOid, file, side) {
  const paths = file.status === "R" ? [file.old, file.path] : [file.path];
  const args = ["diff", "-U0", "-M", "--text", "--no-textconv", "--no-color", "--no-ext-diff", mergeBase, headOid, "--", ...paths];
  const start = side === "+" ? /\+(\d+)/ : /-(\d+)/;
  const lines = [];
  let next = 0;
  for (const line of must(root, args).split("\n")) {
    if (line.startsWith("@@")) next = Number(start.exec(line)?.[1] ?? 0);
    else if (next && line.startsWith(side)) lines.push([next++, line.slice(1).replace(/\r$/, "")]);
  }
  return lines;
}

// The pack patterns of the `migrations` class over the lines the branch adds to
// its migration files, and those of the `contracts` class over the lines it
// removes or changes in its contract files (a deleted contract file removes all
// of them; a deleted migration adds nothing). A detection without a
// `## Migración y rollback` heading blocks; no pack with either class is not
// covered, never safe.
function rollback({ root, mergeBase, headOid, files, packs, body }) {
  const covered = packs
    .map((pack) => ({ ...pack, patterns: pack.patterns.filter((pattern) => ["migrations", "contracts"].includes(pattern.class)) }))
    .filter((pack) => pack.patterns.length);
  if (!covered.length) return { status: "UNCOVERED", findings: [] };
  const readable = files.filter((file) => !CONTROL.test(file.path));
  const inClass = (name, file) => covered.some((pack) => matchesAny(pack.files[name], file.path));
  const migrations = readable.filter((file) => file.status !== "D" && inClass("migrations", file));
  const contracts = readable.filter((file) => inClass("contracts", file));
  const added = Object.fromEntries(migrations.map((file) => [file.path, diffLines(root, mergeBase, headOid, file, "+")]));
  const removed = Object.fromEntries(contracts.map((file) => [file.path, diffLines(root, mergeBase, headOid, file, "-")]));
  // Two packs may declare the same pattern (a Node and .NET repo shares the
  // OpenAPI one): a file line flagged by both is listed once.
  const unique = new Map();
  for (const { file, line, pattern } of [...scanAddedLines(covered, added), ...scanRemovedLines(covered, removed)]) {
    unique.set(`${file}\0${line}\0${pattern}`, { file, line, pattern });
  }
  const findings = [...unique.values()];
  if (!findings.length) return { status: "NO_RISK", findings };
  if (ROLLBACK.test(String(body).replace(/\r\n/g, "\n"))) return { status: "DOCUMENTED", findings };
  const listed = findings.slice(0, MAX_LISTED).map((item) => `${item.file}:${item.line} (${item.pattern})`);
  const more = findings.length > MAX_LISTED ? ` and ${findings.length - MAX_LISTED} more` : "";
  throw gateError(
    `Risky migration or contract change without a ## Migración y rollback section: ${listed.join(", ")}${more}. ` +
      "Ask the person how the change is applied and rolled back, add that section to the body, and run /flow-pr again.",
    "migration-rollback-missing",
  );
}

// A branch that shows a decision (a breaking change, a new dependency, a new
// top-level folder, a schema change or a new config format) and adds or
// changes no ADR only warns. The ADR files themselves never signal.
function adr({ root, mergeBase, title, log, files, packs, dependencies: deps }) {
  // A path with a control character can not be sealed as text: it never signals or documents.
  const readable = files.filter((file) => !CONTROL.test(file.path));
  // A pure rename (status R) changes no decision.
  const adrs = readable
    .filter((file) => file.status !== "D" && file.status !== "R" && isAdr(file.path))
    .map((file) => file.path)
    .sort();
  const changed = readable.filter((file) => !matchesAny([ADR], file.path));
  const topLevel = new Set(must(root, ["ls-tree", "--name-only", "-z", mergeBase]).split("\0").filter(Boolean));
  const schema = packs.flatMap((pack) => [...(pack.files?.migrations ?? []), ...(pack.adr?.schema ?? [])]);
  const config = packs.flatMap((pack) => pack.adr?.config ?? []);
  const signals = new Set(deps.added.map((item) => `dependency:${item.name}`));
  if (isBreaking(title, log)) signals.add("breaking");
  for (const file of changed) {
    const [first, ...rest] = file.path.split("/");
    if (rest.length && file.status !== "D" && !topLevel.has(first)) signals.add(`folder:${first}`);
    if (matchesAny(schema, file.path)) signals.add(`schema:${file.path}`);
    if (file.status === "A" && matchesAny(config, file.path)) signals.add(`config:${file.path}`);
  }
  const uncovered = [
    ...(packs.some((pack) => pack.adr) ? [] : ["config"]),
    ...(deps.status === "UNCOVERED" ? ["dependency"] : []),
    ...(packs.length ? [] : ["schema"]),
  ];
  const status = !signals.size ? "NO_SIGNAL" : adrs.length ? "DOCUMENTED" : "WARN";
  return { status, signals: [...signals].sort(), adrs, uncovered };
}

/**
 * The rules gate of /flow-pr over `baseOid..headOid`: throws
 * `regression-test-missing` for a fix without a new test (unless the person's
 * `regressionException`) and `dependency-unjustified` for a new dependency
 * without the person's reason in `dependencyReasons`, and
 * `migration-rollback-missing` for a risky migration or contract change whose `body` has no
 * `## Migración y rollback` heading. The `docs`, `migration` and `adr` results
 * are warnings only.
 */
export function rulesGate({ root, baseOid, headOid, title, body = "", regressionException = null, dependencyReasons = null }) {
  const mergeBase = must(root, ["merge-base", baseOid, headOid]).trim();
  const files = changedFiles(root, mergeBase, headOid);
  const log = commits(root, baseOid, headOid);
  const packs = detectPacks(loadPacks(), root);
  const reasons = new Map((dependencyReasons ?? []).map((item) => [item.name, item.reason]));
  const added = dependencies({ root, mergeBase, headOid, files, reasons, packs });
  return {
    head: headOid,
    regression: regression({ title, log, files, exception: regressionException, packs }),
    dependencies: added,
    docs: docs({ title, log, files, packs }),
    migration: migration({ title, log, body }),
    rollback: rollback({ root, mergeBase, headOid, files, packs, body }),
    adr: adr({ root, mergeBase, title, log, files, packs, dependencies: added }),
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
  const uncovered = [
    ...(rules.regression.status === "UNCOVERED" ? ["regresión"] : []),
    ...(deps.status === "UNCOVERED" ? ["dependencias"] : []),
    ...(rules.rollback?.status === "UNCOVERED" ? ["migración y rollback"] : []),
  ];
  if (uncovered.length) {
    if (lines.length > 1) lines.push("");
    lines.push("## Reglas no cubiertas", "", `No cubierto (ningún paquete cubre estas reglas en este proyecto): ${uncovered.join(", ")}.`);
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
