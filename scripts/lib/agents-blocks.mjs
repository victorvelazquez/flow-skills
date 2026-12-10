/**
 * agents-blocks.mjs — compare and apply the versioned AGENTS.md blocks of templates/agents/.
 * A block runs from its own line `<!-- name vX.Y -->` to its own line `<!-- /name -->`.
 * Pure text functions: the caller reads and writes the files.
 */

import fs from "node:fs";
import path from "node:path";

/** Template order: also the order in which missing blocks are appended. */
export const BLOCK_ORDER = [
  "orquestacion:registro",
  "panel:tareas",
  "panel:entrega",
  "orquestacion:ciclo",
  "panel:estado",
  "panel:calidad",
];

const NAME = "[a-z][a-z0-9-]*:[a-z][a-z0-9-]*";
const OPEN = new RegExp(`^<!-- (${NAME}) v(\\d+(?:\\.\\d+)*) -->[ \\t]*$`);
const CLOSE = new RegExp(`^<!-- /(${NAME}) -->[ \\t]*$`);
const OFFERED = new Set(["missing", "outdated"]);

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

/** Read every template; a template must be exactly one well-formed block. */
export function loadTemplates(dir) {
  return BLOCK_ORDER.map((name) => {
    const file = path.join(dir, `${name.replace(":", "-")}.md`);
    const text = fs.readFileSync(file, "utf8");
    const block = locate(text, name);
    if (!block.found || block.malformed || block.start !== 0 || block.end !== text.length)
      throw new Error(`Template ${file} is not exactly one ${name} block`);
    return { name, version: block.version, text: normalize(text) };
  });
}

/** Status of each template block in the AGENTS.md text (null when the file does not exist). */
export function compareBlocks(agentsText, templates) {
  const text = agentsText ?? "";
  const all = markers(text);
  return templates.map((template) => {
    const block = locate(text, template.name, all);
    let status;
    if (!block.found) status = "missing";
    else if (block.malformed) status = "malformed";
    else {
      const order = compareVersions(block.version, template.version);
      if (order < 0) status = "outdated";
      else if (order > 0) status = "newer";
      else status = normalize(text.slice(block.start, block.end)) === template.text ? "current" : "modified";
    }
    return {
      name: template.name,
      status,
      local: block.found && !block.malformed ? block.version : null,
      template: template.version,
    };
  });
}

/** Names that can be applied: missing or outdated. */
export function offeredBlocks(report) {
  return report.filter((block) => OFFERED.has(block.status)).map((block) => block.name);
}

/**
 * Apply the requested blocks: replace outdated ones between their markers and append missing ones.
 * Throws, without producing text, when a name is unknown or not offered.
 */
export function applyBlocks(agentsText, templates, requested) {
  const report = compareBlocks(agentsText, templates);
  const names = [...new Set(requested)];
  if (names.length === 0) throw new Error("--apply needs --block <name[,name]>");
  for (const name of names) {
    const entry = report.find((block) => block.name === name);
    if (!entry) throw new Error(`Unknown block ${name}; known blocks: ${BLOCK_ORDER.join(", ")}`);
    if (!OFFERED.has(entry.status))
      throw new Error(`Block ${name} is ${entry.status}; only missing or outdated blocks can be applied`);
  }

  let text = agentsText ?? "# AGENTS.md\n";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const chosen = templates.filter((template) => names.includes(template.name));
  const toEol = (template) => template.text.replace(/\n/g, eol);

  const replacements = chosen
    .filter((template) => report.find((block) => block.name === template.name).status === "outdated")
    .map((template) => ({ template, ...locate(text, template.name) }))
    .sort((a, b) => b.start - a.start);
  for (const { template, start, end } of replacements) {
    text = text.slice(0, start) + toEol(template) + text.slice(end);
  }

  const missing = chosen.filter(
    (template) => report.find((block) => block.name === template.name).status === "missing",
  );
  if (missing.length > 0) {
    if (text.length > 0 && !text.endsWith("\n")) text += eol;
    if (text.length > 0) text += eol;
    text += missing.map(toEol).join(eol);
  }
  return { text, applied: chosen.map((template) => template.name) };
}
