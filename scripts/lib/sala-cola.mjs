// FS69b: the queue of a room. Every open task of every member of `sala.json`, in the order the room runs them,
// grouped in waves that can run in parallel (one task per member and per wave), and for each task that gets no
// wave, why it waits. Ported from repo-panel (`loadSala`, `buildCola`, `findDep`, `readMember`) so it runs without
// the panel. It reads the roadmap of `origin/<base>` and the open pull requests of each member from local refs:
// nothing is fetched, stored or written. A member that cannot be read never hides the others.
import fs from "node:fs";
import path from "node:path";

import { runFileSafe } from "./helpers.mjs";
import { redactSecrets } from "./redact-secrets.mjs";
import { matchesUnitId, NOT_COVERED, openPullRequests, originBase } from "./roadmap-states.mjs";
import { ROADMAP_PATH, roadmapRows, rowDependencies } from "./task-ficha-gate.mjs";

export const SALA_FILE = "sala.json";
const HISTORY_PATH = ROADMAP_PATH.replace(/\.md$/, "-historial.md");
const MAX_SALA = 256 * 1024;
const NAME_MAX = 64;
const TEXT_MAX = 200;
const PREFIJO = /^[A-Z][A-Z0-9]{0,31}$/;
// A dependency on another member: its prefijo, a dash and the row ID (CORE-E09).
const CROSS = /^([A-Z][A-Z0-9]*)-(\S+)$/;

const clip = (text) => redactSecrets(String(text ?? "")).replace(/\s+/g, " ").trim().slice(0, TEXT_MAX);
const fail = (code, message) => ({ ok: false, error: { code, message } });

// The room of `dir`: { ok: true, sala: { nombre, miembros } } or { ok: false, error: { code: no_sala | bad_sala, message } }.
// A relative `ruta` is resolved against `dir`; `prefijo` names the member in a dependency of another member.
export function loadSala(dir) {
  const file = path.join(dir, SALA_FILE);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) return fail("no_sala", `no ${SALA_FILE} in ${dir}`);
  if (stat.size > MAX_SALA) return fail("bad_sala", `${SALA_FILE} is larger than 256 KiB`);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fail("bad_sala", `${SALA_FILE} is not valid JSON`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return fail("bad_sala", `${SALA_FILE} must hold an object`);
  if (!Array.isArray(data.miembros) || !data.miembros.length) return fail("bad_sala", "miembros must be a non-empty list");
  const names = new Set();
  const prefijos = new Set();
  const miembros = [];
  for (const [index, entry] of data.miembros.entries()) {
    const at = `miembros[${index}]`;
    if (!entry || typeof entry !== "object") return fail("bad_sala", `${at} must be an object`);
    const nombre = typeof entry.nombre === "string" ? entry.nombre.trim() : "";
    if (!nombre || nombre.length > NAME_MAX) return fail("bad_sala", `${at}.nombre must be a name of 1 to ${NAME_MAX} characters`);
    if (names.has(nombre.toLowerCase())) return fail("bad_sala", `${at}.nombre is repeated: ${nombre}`);
    names.add(nombre.toLowerCase());
    if (typeof entry.ruta !== "string" || !entry.ruta.trim()) return fail("bad_sala", `${at}.ruta must be a folder`);
    // FS70a: the round shows the member's lane; the queue ignores it.
    if (entry.carril !== undefined && entry.carril !== null && typeof entry.carril !== "string") return fail("bad_sala", `${at}.carril must be text`);
    const prefijo = entry.prefijo ?? null;
    if (prefijo !== null && (typeof prefijo !== "string" || !PREFIJO.test(prefijo))) return fail("bad_sala", `${at}.prefijo must be capitals and digits, for example CORE`);
    if (prefijo !== null && prefijos.has(prefijo)) return fail("bad_sala", `${at}.prefijo is repeated: ${prefijo}`);
    if (prefijo !== null) prefijos.add(prefijo);
    miembros.push({ nombre, ruta: path.resolve(dir, entry.ruta.trim()), carril: entry.carril ? entry.carril.trim() || null : null, prefijo });
  }
  const nombre = typeof data.nombre === "string" && data.nombre.trim() ? data.nombre.trim().slice(0, NAME_MAX) : path.basename(path.resolve(dir));
  return { ok: true, sala: { nombre, miembros } };
}

// A member as the queue reads it: its rows on `origin/<base>` (the history file continues its table), and its open
// pull requests. `read.error` is `no-base` or `no-roadmap`; `prsError` says why `En revisión` is not covered.
export function readMember({ nombre, ruta, prefijo }) {
  const out = { nombre, prefijo, read: { error: "no-base" }, prs: [] };
  const base = fs.existsSync(ruta) ? originBase(ruta) : undefined;
  if (!base) return out;
  const show = (file) => runFileSafe("git", ["show", `refs/remotes/origin/${base}:${file}`], { cwd: ruta });
  const roadmap = show(ROADMAP_PATH);
  const history = show(HISTORY_PATH);
  const rows = roadmap.ok ? [...roadmapRows(roadmap.stdout), ...(history.ok ? roadmapRows(history.stdout) : [])] : [];
  out.read = rows.length ? { rows } : { error: "no-roadmap" };
  const host = openPullRequests(ruta);
  if (host.ok) out.prs = host.prs;
  else out.prsError = host.reason;
  return out;
}

// A row of the member, a row of the member with that prefijo (cross), unresolved, or informative (another project, a decision).
function findDep(dep, own, byPrefijo) {
  const row = own.read.rows.find((candidate) => candidate.id === dep);
  if (row) return { row };
  const match = CROSS.exec(dep);
  const target = match && byPrefijo.get(match[1]);
  if (!target) return { informative: true };
  if (target.read.error) return { unresolved: true };
  const found = target.read.rows.find((candidate) => candidate.id === match[2] || candidate.id === dep);
  return found ? { row: found } : { unresolved: true };
}

// The `En revisión` rule of FS69a: the ID as a whole token of the title or the branch. `PREFIJO-ID` matches too,
// because the dash ends a token.
const inReview = (row, member) => member.prs.some((pr) => matchesUnitId(pr.title, row.id) || matchesUnitId(pr.headRefName, row.id));

// A task waits only on rows that are not `Completada` on the remote base.
function openTasks(member, byPrefijo) {
  const rows = member.read.rows;
  return rows
    .filter((row) => row.estado !== "Completada")
    .map((row) => {
      const task = { member, row, deps: [], unresolved: [], status: null };
      if (row.estado !== "Bloqueada") {
        if (inReview(row, member)) task.status = "en revisión";
        else if (row.estado === "En curso") task.status = "en curso";
      }
      const { table, informative } = rowDependencies(row, rows);
      for (const dep of [...table, ...informative]) {
        const found = findDep(dep, member, byPrefijo);
        if (found.unresolved) task.unresolved.push(dep);
        else if (found.row && found.row.estado !== "Completada") task.deps.push({ label: dep, row: found.row });
      }
      return task;
    });
}

// The path back to `start` through tasks that never got a wave, or null.
function findCycle(start) {
  const seen = new Set();
  const walk = (task, trail) => {
    for (const { task: next } of task.deps) {
      if (!next || next.wave) continue;
      if (next === start) return [...trail, start];
      if (seen.has(next)) continue;
      seen.add(next);
      const found = walk(next, [...trail, next]);
      if (found) return found;
    }
    return null;
  };
  return walk(start, [start]);
}

const label = (task, from) => (task.member === from || !task.member.prefijo ? task.row.id : `${task.member.prefijo}-${task.row.id}`);

function waitReasons(task) {
  if (task.row.estado === "Bloqueada") return [{ tipo: "bloqueada", notas: clip(task.row.notas) }];
  const reasons = task.unresolved.map((dep) => ({ tipo: "sin-resolver", dep: clip(dep) }));
  const cycle = findCycle(task);
  if (cycle) return [...reasons, { tipo: "ciclo", ruta: cycle.map((step) => clip(label(step, task.member))) }];
  for (const dep of task.deps.filter((candidate) => !candidate.task || !candidate.task.wave)) {
    reasons.push(dep.row.estado === "Bloqueada" ? { tipo: "espera", dep: clip(dep.label), bloqueada: true } : { tipo: "espera", dep: clip(dep.label) });
  }
  return reasons;
}

// Each wave takes, per member, the first task whose dependencies ran in an earlier wave; in-flight tasks first,
// then row order. Returns { olas, esperan, avisos }.
export function buildCola(members) {
  const byPrefijo = new Map(members.filter((member) => member.prefijo).map((member) => [member.prefijo, member]));
  const readable = members.filter((member) => !member.read.error);
  const tasks = new Map(readable.map((member) => [member, openTasks(member, byPrefijo)]));
  const byRow = new Map([...tasks.values()].flat().map((task) => [task.row, task]));
  for (const task of byRow.values()) for (const dep of task.deps) dep.task = byRow.get(dep.row);

  const lists = readable.map((member) =>
    tasks
      .get(member)
      .filter((task) => task.row.estado !== "Bloqueada")
      .map((task, index) => ({ task, index }))
      .sort((a, b) => (a.task.status ? 0 : 1) - (b.task.status ? 0 : 1) || a.index - b.index)
      .map(({ task }) => task),
  );
  const olas = [];
  for (let wave = 1; ; wave += 1) {
    const ready = (task) => task.status || (task.unresolved.length === 0 && task.deps.every((dep) => dep.task?.wave && dep.task.wave < wave));
    const picked = [];
    for (const list of lists) {
      const at = list.findIndex(ready);
      if (at !== -1) picked.push(list.splice(at, 1)[0]);
    }
    if (!picked.length) break;
    for (const task of picked) task.wave = wave;
    olas.push(
      picked.map((task) => ({
        miembro: task.member.nombre,
        id: clip(task.row.id),
        entrega: clip(task.row.fields.Entrega),
        esperaA: task.deps.map((dep) => clip(dep.label)),
        ...(task.status && { estado: task.status }),
      })),
    );
  }

  const esperan = [];
  const avisos = [];
  for (const member of members) {
    if (member.read.error) {
      esperan.push({ miembro: member.nombre, motivos: [{ tipo: "ilegible", error: member.read.error }] });
      continue;
    }
    if (member.prsError) avisos.push({ miembro: member.nombre, codigo: "gh-failed", motivo: clip(`«En revisión» ${NOT_COVERED}: ${member.prsError}`) });
    for (const task of tasks.get(member).filter((candidate) => !candidate.wave)) {
      esperan.push({ miembro: member.nombre, id: clip(task.row.id), entrega: clip(task.row.fields.Entrega), motivos: waitReasons(task) });
    }
  }
  return { olas, esperan, avisos };
}

export function cola(sala) {
  return { sala: sala.nombre, ...buildCola(sala.miembros.map(readMember)) };
}
