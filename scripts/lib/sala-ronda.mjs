// FS70a: the round of a room, without a model and without sending anything. For each member of `sala.json` it reads
// its live sessions in the Gentle Shell feed, its branch and whether its tree is clean, its open pull requests with
// their CI and the next row of its roadmap on `origin/<base>`. Ported from repo-panel's `ronda` (server/ronda.js) so
// it runs without the panel. It only reads: nothing is fetched and nothing is written. A member that cannot be read
// is reported with its problems and never hides the others. Every text from outside is redacted and cut.
import { runFileSafe } from "./helpers.mjs";
import { redactText } from "./redact-text.mjs";
import { openPullRequests, originBase } from "./roadmap-states.mjs";
import { readFeed } from "./sala-feed.mjs";
import { ROADMAP_PATH, openDependencies, roadmapRows } from "./task-ficha-gate.mjs";

const TEXT_MAX = 200;
const PR_FIELDS = "number,title,headRefName,isDraft,statusCheckRollup";
const OK_CONCLUSIONS = ["SUCCESS", "NEUTRAL", "SKIPPED"];

const clip = (text) => redactText(String(text ?? "")).replace(/\s+/g, " ").trim().slice(0, TEXT_MAX);

// A check run (`status`/`conclusion`) or a commit status context (`state`), as repo-panel's summarizeChecks reads them.
function checkState(check) {
  if (check.__typename === "StatusContext" || (check.status === undefined && check.state !== undefined)) {
    if (check.state === "SUCCESS") return "success";
    return check.state === "PENDING" || check.state === "EXPECTED" ? "pending" : "failed";
  }
  if (check.status !== "COMPLETED") return "pending";
  return OK_CONCLUSIONS.includes(check.conclusion) ? "success" : "failed";
}

// The CI of a pull request: none, failed, pending or success.
function ciState(rollup) {
  const states = (Array.isArray(rollup) ? rollup : []).map(checkState);
  if (!states.length) return "none";
  if (states.includes("failed")) return "failed";
  return states.includes("pending") ? "pending" : "success";
}

function nextRow(ruta, base) {
  if (!base) return undefined;
  const show = runFileSafe("git", ["show", `refs/remotes/origin/${base}:${ROADMAP_PATH}`], { cwd: ruta });
  const rows = show.ok ? roadmapRows(show.stdout) : [];
  if (!rows.length) return undefined;
  return rows.find((row) => row.estado === "Pendiente" && openDependencies(row, rows).length === 0) ?? null;
}

function readMember(member, sesiones) {
  const out = { nombre: member.nombre, carril: member.carril, ruta: member.ruta, sesiones, rama: null, base: null, limpio: null, prs: [], siguiente: null, problemas: [] };
  const git = (...args) => runFileSafe("git", args, { cwd: member.ruta });
  const head = git("rev-parse", "--abbrev-ref", "HEAD");
  if (!head.ok) {
    out.problemas.push("no-repo");
    return out;
  }
  out.rama = clip(head.stdout);
  const status = git("status", "--porcelain");
  if (status.ok) out.limpio = status.stdout.trim() === "";
  else out.problemas.push("no-status");
  const base = originBase(member.ruta);
  out.base = base ? clip(base) : null;
  const next = nextRow(member.ruta, base);
  if (next === undefined) out.problemas.push("no-roadmap");
  else if (next) out.siguiente = { id: clip(next.id), entrega: clip(next.fields.Entrega) };
  const host = openPullRequests(member.ruta, PR_FIELDS);
  if (host.ok) {
    out.prs = host.prs
      .filter((pr) => pr && Number.isInteger(pr.number))
      .map((pr) => ({ number: pr.number, title: clip(pr.title), rama: clip(pr.headRefName), draft: pr.isDraft === true, ci: ciState(pr.statusCheckRollup) }));
  } else out.problemas.push("gh-failed");
  return out;
}

// { sala, at, miembros, avisos }. The feed is read from SALA_FEED_ROOTS or the default agent dirs.
export function ronda(sala) {
  const repos = sala.miembros.map((member, index) => ({ id: String(index), path: member.ruta }));
  const feed = readFeed({ repos });
  const miembros = sala.miembros.map((member, index) => {
    const sesiones = feed.sessions[String(index)].map((session) => ({
      id: session.id,
      state: session.state,
      mode: session.mode,
      label: session.label,
      question: session.question ? { text: session.question.text, options: session.question.options, terminalOnly: session.question.terminalOnly } : null,
    }));
    return readMember(member, sesiones);
  });
  return { sala: sala.nombre, at: new Date().toISOString(), miembros, avisos: feed.warnings };
}
