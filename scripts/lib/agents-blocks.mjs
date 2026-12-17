/**
 * agents-blocks.mjs — compare and apply the versioned AGENTS.md blocks of templates/agents/.
 * A block runs from its own line `<!-- name vX.Y -->` to its own line `<!-- /name -->`.
 * Inside a template, a region runs from its own line `<!-- NAME -->` to `<!-- /NAME -->` and is
 * installed only for a profile that declares it (or when the installed block already has it).
 * templates/agents/profiles.json declares the block order and the profiles; `base` is always on.
 * Pure text functions apart from loading the catalog: the caller reads and writes AGENTS.md.
 */

import fs from "node:fs";
import path from "node:path";

const NAME = "[a-z][a-z0-9-]*:[a-z][a-z0-9-]*";
const OPEN = new RegExp(`^<!-- (${NAME}) v(\\d+(?:\\.\\d+)*) -->[ \\t]*$`);
const CLOSE = new RegExp(`^<!-- /(${NAME}) -->[ \\t]*$`);
const REGION = /^<!-- (\/?)([A-Z][A-Z0-9_]*) -->[ \t]*$/;
const OFFERED = new Set(["missing", "outdated"]);
const BASE_PROFILE = "base";

/** Lines with their character offsets; `end` includes the line terminator. */
function splitLines(text) {
  const lines = [];
  const pattern = /([^\r\n]*)(\r\n|\n|$)/g;
  let match;
  while ((match = pattern.exec(text)) && match.index < text.length) {
    lines.push({ text: match[1], start: match.index, end: match.index + match[0].length });
  }
  return lines;
}

function markers(text) {
  return splitLines(text).flatMap((line, index) => {
    const open = OPEN.exec(line.text);
    if (open) return [{ kind: "open", name: open[1], version: open[2], index, line }];
    const close = CLOSE.exec(line.text);
    return close ? [{ kind: "close", name: close[1], index, line }] : [];
  });
}

function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

function normalize(text) {
  const lf = text.replace(/\r\n/g, "\n");
  return lf.endsWith("\n") ? lf : lf + "\n";
}

/** Locate one block; malformed when duplicated, unclosed, inverted or wrapping another marker. */
function locate(text, name, all = markers(text)) {
  const opens = all.filter((m) => m.kind === "open" && m.name === name);
  const closes = all.filter((m) => m.kind === "close" && m.name === name);
  if (opens.length === 0 && closes.length === 0) return { found: false };
  if (opens.length !== 1 || closes.length !== 1) return { found: true, malformed: true };
  const [open] = opens;
  const [close] = closes;
  const between = all.filter((m) => m.index > open.index && m.index < close.index);
  if (close.index < open.index || between.length > 0) return { found: true, malformed: true };
  return {
    found: true,
    malformed: false,
    version: open.version,
    start: open.line.start,
    end: close.line.end,
  };
}

/** Region names opened in a text (a template, or a block already installed). */
function regionsIn(text) {
  return new Set(splitLines(text).flatMap((line) => {
    const match = REGION.exec(line.text);
    return match && !match[1] ? [match[2]] : [];
  }));
}

/** Drop every region whose name is not kept, markers included; kept regions keep their markers. */
function keepRegions(text, kept) {
  let dropping = null;
  return splitLines(text)
    .filter((line) => {
      const match = REGION.exec(line.text);
      if (dropping) {
        if (match && match[1] && match[2] === dropping) dropping = null;
        return false;
      }
      if (match && !match[1] && !kept.has(match[2])) {
        dropping = match[2];
        return false;
      }
      return true;
    })
    .map((line) => text.slice(line.start, line.end))
    .join("");
}

/** Validate a template's regions: each one opened and closed on its own lines, never nested. */
function checkRegions(text, file) {
  let open = null;
  for (const line of splitLines(text)) {
    const match = REGION.exec(line.text);
    if (!match) continue;
    if (!match[1] && open === null) open = match[2];
    else if (match[1] && match[2] === open) open = null;
    else throw new Error(`Template ${file} has a misplaced region marker: ${line.text}`);
  }
  if (open !== null) throw new Error(`Template ${file} does not close its region ${open}`);
}

/**
 * Load the catalog for the requested profiles (`base` is always included).
 * Returns every template of the catalog, in its order, marked with whether a requested
 * profile holds it, plus the region names those profiles keep.
 * Throws when a profile is unknown or a template is not exactly one well-formed block.
 */
export function loadCatalog(dir, requested = []) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "profiles.json"), "utf8"));
  const known = Object.keys(manifest.profiles);
  const unknown = requested.filter((name) => !known.includes(name));
  if (unknown.length > 0)
    throw new Error(`Unknown profile ${unknown.join(", ")}; known profiles: ${known.join(", ")}`);
  const profiles = known.filter((name) => name === BASE_PROFILE || requested.includes(name));
  const inProfiles = new Set(profiles.flatMap((name) => manifest.profiles[name].blocks));
  const regions = new Set(profiles.flatMap((name) => manifest.profiles[name].regions ?? []));
  const templates = manifest.order.map((name) => {
    const file = path.join(dir, `${name.replace(":", "-")}.md`);
    const text = fs.readFileSync(file, "utf8");
    const block = locate(text, name);
    if (!block.found || block.malformed || block.start !== 0 || block.end !== text.length)
      throw new Error(`Template ${file} is not exactly one ${name} block`);
    checkRegions(text, file);
    const profile = known.find((key) => manifest.profiles[key].blocks.includes(name));
    return { name, version: block.version, text: normalize(text), profile, inProfiles: inProfiles.has(name) };
  });
  return { profiles, regions, templates };
}

/**
 * Status of each catalog block in the AGENTS.md text (null when the file does not exist).
 * A block outside the requested profiles is reported only when it is already installed.
 * Each entry carries the text to install: the template with the requested regions, plus
 * the regions the installed block already has, so an update never drops them.
 */
export function compareBlocks(agentsText, catalog) {
  const text = agentsText ?? "";
  const all = markers(text);
  return catalog.templates.flatMap((template) => {
    const block = locate(text, template.name, all);
    if (!block.found && !template.inProfiles) return [];
    const installed = block.found && !block.malformed ? text.slice(block.start, block.end) : "";
    const target = keepRegions(template.text, new Set([...catalog.regions, ...regionsIn(installed)]));
    let status;
    if (!block.found) status = "missing";
    else if (block.malformed) status = "malformed";
    else {
      const order = compareVersions(block.version, template.version);
      if (order < 0) status = "outdated";
      else if (order > 0) status = "newer";
      else status = normalize(installed) === target ? "current" : "modified";
    }
    return [{
      name: template.name,
      status,
      local: block.found && !block.malformed ? block.version : null,
      template: template.version,
      target,
    }];
  });
}

/** The report as the runtime prints it: without the text to install. */
export function publicReport(report) {
  return report.map(({ target, ...entry }) => entry);
}

/** Names that can be applied: missing or outdated. */
export function offeredBlocks(report) {
  return report.filter((block) => OFFERED.has(block.status)).map((block) => block.name);
}

/**
 * Apply the requested blocks: replace outdated ones between their markers and append missing ones.
 * Throws, without producing text, when a name is unknown or not offered.
 */
export function applyBlocks(agentsText, catalog, requested) {
  const report = compareBlocks(agentsText, catalog);
  const names = [...new Set(requested)];
  if (names.length === 0) throw new Error("--apply needs --block <name[,name]>");
  for (const name of names) {
    const entry = report.find((block) => block.name === name);
    const template = catalog.templates.find((candidate) => candidate.name === name);
    if (!entry && template)
      throw new Error(
        `Block ${name} is not in the profiles ${catalog.profiles.join(", ")}; request it with --profile ${template.profile}`,
      );
    if (!entry)
      throw new Error(`Unknown block ${name}; known blocks: ${catalog.templates.map((t) => t.name).join(", ")}`);
    if (!OFFERED.has(entry.status))
      throw new Error(`Block ${name} is ${entry.status}; only missing or outdated blocks can be applied`);
  }

  let text = agentsText ?? "# AGENTS.md\n";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const chosen = report.filter((entry) => names.includes(entry.name));
  const toEol = (entry) => entry.target.replace(/\n/g, eol);

  const replacements = chosen
    .filter((entry) => entry.status === "outdated")
    .map((entry) => ({ entry, ...locate(text, entry.name) }))
    .sort((a, b) => b.start - a.start);
  for (const { entry, start, end } of replacements) {
    text = text.slice(0, start) + toEol(entry) + text.slice(end);
  }

  const missing = chosen.filter((entry) => entry.status === "missing");
  if (missing.length > 0) {
    if (text.length > 0 && !text.endsWith("\n")) text += eol;
    if (text.length > 0) text += eol;
    text += missing.map(toEol).join(eol);
  }
  return { text, applied: chosen.map((entry) => entry.name) };
}

/** Region names inside one installed block of the AGENTS.md text; null when the block is absent or malformed. */
export function blockRegions(agentsText, name) {
  const block = locate(agentsText ?? "", name);
  return block.found && !block.malformed ? regionsIn(agentsText.slice(block.start, block.end)) : null;
}
