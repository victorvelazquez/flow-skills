#!/usr/bin/env node
// Renders the `JIRA COMMENT` block of /flow-pr from a verified `flow-pr/result-v1` result and the fields the agent drafts.
// The script owns the mechanics (render gate, profile shell, evidence, fence); the agent only writes the prose fields.
// `--init` creates the fields file in the OS temp folder (the agent fills it with `edit`); `--render <path>` prints the block.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { loadPacks, matchesAny } from "./lib/flow-check-packs.mjs";
import { resolveTempRoot } from "./lib/flow-pr-temp.mjs";

const SCHEMA = "flow-pr-jira/v1";
const FIELDS_SCHEMA = "flow-pr-jira/fields-v1";
const USAGE = "Usage: flow-pr-jira --init | flow-pr-jira --render <path>";
const FILE_PATTERN = /^flow-pr-jira-[0-9a-f]{32}\.json$/;
const KINDS = ["FEATURE", "FIX", "REFACTOR", "CHORE", "DOCS"];
const PROFILES = ["compact", "detailed"];
const SUBTASK_NOTES = {
  tasks: null,
  commits: "_Subtareas derivadas de commits (sin SDD tasks detectadas)_",
  files: "_Subtareas derivadas de archivos cambiados (sin commits significativos)_",
};
const COMMON_LISTS = ["changes", "validation", "howToValidate", "subtasks"];
const DETAILED_LISTS = ["scope", "rules", "migration", "bugs", "risks", "outOfScope"];
// Text that only says nothing was checked; the historical rule forbids it as the content of «Cómo validar».
const GENERIC_STEPS = ["not run", "not provided", "n/a", "no se ejecutaron validaciones automatizadas"];
const GIT_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const MIGRATION_SUBJECT = /\bmigra(?:tions?|ci[oó]n|ciones)\b/i;
const NO_VALIDATION = "No se ejecutaron validaciones automatizadas";
const MAX_TEXT = 500;
const MAX_SUBTASKS = 10;
const MAX_SUBTASK_WORDS = 14;

const TEMPLATE = {
  schema: FIELDS_SCHEMA,
  result: null,
  kind: null,
  title: null,
  summary: null,
  profile: null,
  changes: [],
  validation: [],
  howToValidate: [],
  subtasks: [],
  subtasksSource: null,
  impact: null,
  scope: [],
  rules: [],
  migration: [],
  bugs: [],
  risks: [],
  outOfScope: [],
};

function emit(value, exitCode) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
  process.exitCode = exitCode;
}

function tempRoot() {
  return resolveTempRoot({ tmpdir: os.tmpdir(), localAppData: process.env.LOCALAPPDATA || "", platform: process.platform });
}

function createFieldsFile() {
  const file = path.join(tempRoot(), `flow-pr-jira-${randomBytes(16).toString("hex")}.json`);
  fs.writeFileSync(file, `${JSON.stringify(TEMPLATE, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  return file;
}

// Only a file --init created is read: same temp root, same name shape, never a path elsewhere on the machine.
function readFieldsFile(file) {
  const resolved = path.resolve(file);
  if (path.dirname(resolved) !== tempRoot() || !FILE_PATTERN.test(path.basename(resolved)))
    throw new Error(`'${file}' is not a fields file created by --init; run --init and fill the path it returns.`);
  const document = JSON.parse(fs.readFileSync(resolved, "utf8"));
  if (document?.schema !== FIELDS_SCHEMA) throw new Error(`The fields file must keep schema '${FIELDS_SCHEMA}'.`);
  return { resolved, document };
}

function isText(value) {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.length <= MAX_TEXT &&
    !/[\r\n]/.test(value) &&
    !value.includes("```") &&
    // A leading `#` would open a heading inside the block, such as a fake `### Evidencia`.
    !/^\s*#/.test(value) &&
    !/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3\uFE0F]/u.test(value)
  );
}

function verifiedResultReason(result) {
  if (result?.schema !== "flow-pr/result-v1" || !["success", "noop"].includes(result.status) || result.phase !== "verify")
    return "result-not-verified";
  if (typeof result.pr?.url !== "string" || result.pr.url === "") return "pr-missing";
  const { publication } = result;
  const candidate = publication?.candidate;
  const sameRange =
    candidate &&
    GIT_OID.test(publication.baseOid) &&
    GIT_OID.test(publication.headOid) &&
    candidate.baseOid === publication.baseOid &&
    candidate.headOid === publication.headOid;
  if (!sameRange) return "candidate-mismatch";
  return null;
}

// The evidence lines print these result values verbatim, so they get the same checks as the drafted fields.
function resultValuesValid(result) {
  const { publication, pr } = result;
  const count = publication.candidate.commitCount;
  return (
    isText(publication.branch) &&
    isText(publication.base) &&
    isText(pr.url) &&
    /^https:\/\/\S+$/.test(pr.url) &&
    Number.isInteger(count) &&
    count >= 0
  );
}

function unknownKeys(document) {
  return Object.keys(document)
    .filter((key) => !Object.hasOwn(TEMPLATE, key))
    .map((key) => `field-unknown:${key}`);
}

function invalidFields(fields) {
  const invalid = [];
  if (!KINDS.includes(fields.kind)) invalid.push("kind");
  if (!PROFILES.includes(fields.profile)) invalid.push("profile");
  if (!Object.hasOwn(SUBTASK_NOTES, fields.subtasksSource ?? "")) invalid.push("subtasksSource");
  for (const name of ["title", "summary"]) if (!isText(fields[name])) invalid.push(name);
  if (fields.impact != null && !isText(fields.impact)) invalid.push("impact");
  for (const name of [...COMMON_LISTS, ...DETAILED_LISTS]) {
    const list = fields[name];
    if (!Array.isArray(list) || !list.every(isText)) invalid.push(name);
  }
  const subtasks = Array.isArray(fields.subtasks) ? fields.subtasks : [];
  const subtasksFit =
    subtasks.length >= 1 &&
    subtasks.length <= MAX_SUBTASKS &&
    subtasks.every((item) => typeof item === "string" && item.trim().split(/\s+/).length <= MAX_SUBTASK_WORDS);
  if (!subtasksFit && !invalid.includes("subtasks")) invalid.push("subtasks");
  return invalid.map((name) => `field-invalid:${name}`);
}

// Detected from the changed paths or from the commit facts, as the historical rule says.
function migrationDetected(candidate) {
  const globs = loadPacks().flatMap((pack) => pack.files?.migrations ?? []);
  const inPaths = (candidate.changedPaths ?? []).some((file) => matchesAny(globs, file));
  const inSubjects = (candidate.commitSubjects ?? []).some((subject) => typeof subject === "string" && MIGRATION_SUBJECT.test(subject));
  return inPaths || inSubjects;
}

function isGenericStep(step) {
  return GENERIC_STEPS.includes(step.trim().toLowerCase().replace(/[\s.!?;:,]+$/u, ""));
}

function suppressionReasons(result, fields, unknown) {
  const resultReason = verifiedResultReason(result);
  if (resultReason) return [resultReason];
  if (!resultValuesValid(result)) return ["result-invalid"];
  const reasons = [...unknown, ...invalidFields(fields)];
  if (reasons.length) return reasons;
  if (fields.changes.length === 0) reasons.push("change-missing");
  const concreteSteps = fields.howToValidate.filter((step) => !isGenericStep(step));
  if (concreteSteps.length === 0 || concreteSteps.length !== fields.howToValidate.length) reasons.push("manual-step-missing");
  const detailedContent = DETAILED_LISTS.some((name) => fields[name].length > 0);
  if (fields.profile === "compact" && (detailedContent || migrationDetected(result.publication.candidate)))
    reasons.push("profile-needs-detailed");
  return reasons;
}

function section(heading, items) {
  return [`### ${heading}`, ...items.map((item) => `- ${item}`), ""];
}

function optionalSection(heading, items) {
  return items?.length ? section(heading, items) : [];
}

function jiraMarkdown(result, fields) {
  const { publication } = result;
  const { candidate } = publication;
  const detailed = fields.profile === "detailed";
  const note = SUBTASK_NOTES[fields.subtasksSource];
  const lines = [
    `### ${fields.kind}: ${fields.title}`,
    "",
    fields.summary,
    "",
    ...(detailed ? optionalSection("Alcance funcional", fields.scope) : []),
    ...section("Cambios técnicos", fields.changes),
    ...(detailed ? optionalSection("Reglas de negocio", fields.rules) : []),
    ...(detailed ? optionalSection("Migración y despliegue", fields.migration) : []),
    ...(detailed ? optionalSection("Bugs resueltos", fields.bugs) : []),
    ...section("Validación ejecutada", fields.validation.length ? fields.validation : [NO_VALIDATION]),
    ...section("Cómo validar", fields.howToValidate),
    ...(detailed ? optionalSection("Riesgos / compatibilidad", fields.risks) : []),
    "### Evidencia",
    `- **Rama:** \`${publication.branch}\``,
    `- **Destino:** \`${publication.base}\``,
    `- **PR:** ${result.pr.url}`,
    `- **Commits:** ${candidate.commitCount}`,
    `- **Migraciones:** ${migrationDetected(candidate) ? "Detectado" : "No detectado"}`,
    `- **Impacto:** ${fields.impact ?? "No detectado"}`,
    "",
    ...section("Subtareas", fields.subtasks),
    ...(note ? [note, ""] : []),
    ...(detailed ? optionalSection("Fuera de alcance", fields.outOfScope) : []),
  ];
  while (lines.at(-1) === "") lines.pop();
  return lines.join("\n");
}

function render(file) {
  const { resolved, document } = readFieldsFile(file);
  const { result, ...filled } = document;
  // A missing key keeps its template default (an empty list); an explicit null stays and is rejected as invalid.
  const fields = { ...TEMPLATE, ...filled };
  const reasons = suppressionReasons(result, fields, unknownKeys(document));
  if (reasons.length) return emit({ schema: SCHEMA, outcome: "suppressed", reasons }, 1);
  process.stdout.write(`JIRA COMMENT\n\`\`\`markdown\n${jiraMarkdown(result, fields)}\n\`\`\`\n`);
  process.exitCode = 0;
  fs.rmSync(resolved, { force: true });
}

function main(argv) {
  if (argv.length === 1 && argv[0] === "--init")
    return emit({ schema: SCHEMA, outcome: "template", path: createFieldsFile() }, 0);
  if (argv.length === 2 && argv[0] === "--render") return render(argv[1]);
  throw new Error(USAGE);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  emit({ schema: SCHEMA, outcome: "error", error: error.message }, 2);
}
