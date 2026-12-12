import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The screens gate of /flow-pr (ADR 0003): when the branch changes screens it
// runs the visual review of /flow-ui --run and waits for the person to look at
// the captures (intent.uiReviewed), unless the `auto-nowait` pilot publishes
// with them pending. Without .flow/ui.json the review is UNCOVERED and never
// blocks; findings are warnings and never block either.

const FLOW_UI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "flow-ui.mjs");
const MAX_OUTPUT = 16 * 1024 * 1024;
const MAX_FINDINGS = 20;
const START = "<!-- flow-pr:ui -->";
const END = "<!-- /flow-pr:ui -->";

const gateError = (message, code) => Object.assign(new Error(message), { code });

function flowUiRun(root, baseOid, unit) {
  const response = spawnSync(process.execPath, [FLOW_UI, "--run", "--since", baseOid, "--unit", unit], {
    cwd: root,
    encoding: "utf8",
    shell: false,
    maxBuffer: MAX_OUTPUT,
  });
  let result;
  try {
    result = JSON.parse(response.stdout);
  } catch {
    throw gateError("flow-ui --run did not return its result; run /flow-ui --run to see why.", "ui-config-invalid");
  }
  if (result?.success !== true)
    throw gateError(`flow-ui could not run the visual review: ${result?.error ?? "unknown error"}.`, "ui-config-invalid");
  return result;
}

/**
 * Runs the visual review over `baseOid..HEAD` for `unit` and returns
 * { status: NONE | UNCOVERED | PENDING | REVIEWED, pilot, unit, screens, visual }.
 * Throws `ui-review-pending` while changed screens wait for the person, and
 * `ui-config-invalid` when /flow-ui cannot run (an invalid .flow/ui.json).
 */
export function uiGate({ root, baseOid, unit, uiPilot = null, uiReviewed = false }) {
  const run = flowUiRun(root, baseOid, unit);
  const result = (status, visual) => ({ status, pilot: uiPilot, unit: run.unit, screens: run.screens, visual });
  if (!run.screens.length) return result("NONE", null);
  if (run.visual.reason === "no-config") return result("UNCOVERED", run.visual);
  if (uiReviewed === true) return result("REVIEWED", run.visual);
  if (uiPilot === "auto-nowait") return result("PENDING", run.visual);
  throw gateError(
    `The branch changes screens that need the person's review: ${run.screens.join(", ")}. ` +
      `Look at the captures in capturas/${run.unit}/ and the findings, then set intent.uiReviewed to true; ` +
      `or set intent.uiPilot to "auto-nowait" to publish and leave them pending.`,
    "ui-review-pending",
  );
}

// Same escaping as the other sections: free text never breaks out of its line.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
const plain = (text) => oneLine(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const code = (text) => `\`${oneLine(text).replace(/`/g, "'").replace(/</g, "‹").replace(/>/g, "›")}\``;

const STATES = {
  REVIEWED: "revisadas por la persona.",
  PENDING: "pendientes de revisión, piloto `auto-nowait`.",
  UNCOVERED: "no cubierta: sin `.flow/ui.json`.",
};

function coverage(result) {
  const { visual } = result;
  if (visual.status === "COVERED") {
    const lines = [`Revisión visual: cubierta: ${visual.captures.length} capturas en ${code(`capturas/${result.unit}/`)} (locales, no se publican).`];
    // ADR 0004: how the captures compared with the person's approved ones.
    const { same, changed, noReference } = visual.comparison;
    lines.push(`Comparación con las aprobadas: ${same.length} iguales, ${changed.length} con cambios, ${noReference.length} sin referencia.`);
    return lines.join("\n");
  }
  return `Revisión visual: no cubierta: ${code(visual.reason)}: ${plain(visual.message)}.`;
}

// The route of a screen is known only from its findings; /flow-ui reports no other mapping.
function screenLine(result, file) {
  if (result.visual.unmapped.includes(file)) return `- ${code(file)}: sin ruta, no cubierta.`;
  const route = result.visual.findings.find((item) => item.file === file)?.route;
  return `- ${code(file)}${route ? `: ${code(route)}` : ""}.`;
}

function section(result) {
  if (!STATES[result.status]) return null;
  const lines = [START, "## Pantallas", "", `Estado: ${STATES[result.status]}`, coverage(result), ""];
  for (const file of result.screens) lines.push(screenLine(result, file));
  const { findings } = result.visual;
  if (findings.length) {
    lines.push("", `Avisos (${findings.length}, no bloquean):`, "");
    for (const item of findings.slice(0, MAX_FINDINGS))
      lines.push(`- ${code(item.rule)} en ${code(item.route)} (${plain(item.viewport)}, ${plain(item.theme)}): ${plain(item.message)}`);
    if (findings.length > MAX_FINDINGS) lines.push(`- y ${findings.length - MAX_FINDINGS} más.`);
  }
  lines.push(END);
  return lines.join("\n");
}

/** The body without any screens section or stray screens marker. */
export function withoutUi(body) {
  let kept = body;
  // A start marker without its end drops the rest: no forged section survives.
  for (let start = kept.indexOf(START); start >= 0; start = kept.indexOf(START)) {
    const end = kept.indexOf(END, start);
    kept = kept.slice(0, start) + (end < 0 ? "" : kept.slice(end + END.length));
  }
  return kept.split(END).join("");
}

/** The PR body with one screens section when the branch changes screens, none for NONE. */
export function withUi(body, result) {
  const kept = withoutUi(body);
  const text = section(result);
  if (text === null) return kept;
  const trimmed = kept.replace(/\s+$/, "");
  return `${trimmed ? `${trimmed}\n\n` : ""}${text}`;
}
