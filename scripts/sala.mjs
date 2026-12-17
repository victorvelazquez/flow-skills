#!/usr/bin/env node
/**
 * scripts/sala.mjs — the room from the command line (FS70a). Only `ronda` for now: the orders (`orden`, `fusionar`)
 * arrive in FS70c.
 *
 * Usage:
 *   node sala.mjs ronda [--dir <room folder>] [--json]
 *     Reads the members of `sala.json` in the room folder (default: the current folder) and prints, for each one,
 *     its sessions in the Gentle Shell feed (SALA_FEED_ROOTS, or ~/.gentle-shell/agent and ~/.pi/agent), its branch,
 *     base and clean tree, its open pull requests with CI and its next roadmap row. It only reads.
 *
 * Exit 0 done, 2 bad usage (usage on stderr) or no usable sala.json (one JSON line { ok: false, error } on stdout).
 */
import path from "node:path";
import process from "node:process";

import { loadSala } from "./lib/sala-cola.mjs";
import { ronda } from "./lib/sala-ronda.mjs";

const USAGE =
  "usage: node scripts/sala.mjs ronda [--dir <room folder>] [--json]\n" +
  "  ronda   read the state of every member of sala.json; sends nothing\n" +
  "  --dir   folder of the room (default: the current folder)\n" +
  "  --json  print the round as one JSON line\n";

function parse(argv) {
  const [command, ...rest] = argv;
  if (command !== "ronda") return null;
  const args = { dir: process.cwd(), json: false };
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg === "--json") args.json = true;
    else if (arg === "--dir" && index + 1 < rest.length && !rest[index + 1].startsWith("--")) args.dir = path.resolve(rest[(index += 1)]);
    else return null;
  }
  return args;
}

function memberLines(member) {
  const lines = [`${member.nombre}${member.carril ? ` [${member.carril}]` : ""}`];
  if (member.rama) lines.push(`  rama ${member.rama}${member.limpio === false ? " (con cambios)" : ""}`);
  for (const session of member.sesiones) lines.push(`  sesión ${session.id}: ${session.state}${session.question ? ` — pregunta: ${session.question.text}` : ""}`);
  if (!member.sesiones.length) lines.push("  sin sesión viva");
  for (const pr of member.prs) lines.push(`  PR #${pr.number} ${pr.title} — CI ${pr.ci}${pr.draft ? " (borrador)" : ""}`);
  if (member.siguiente) lines.push(`  siguiente ${member.siguiente.id}: ${member.siguiente.entrega}`);
  if (member.problemas.length) lines.push(`  problemas: ${member.problemas.join(", ")}`);
  return lines;
}

function main() {
  const args = parse(process.argv.slice(2));
  if (!args) {
    process.stderr.write(USAGE);
    process.exitCode = 2;
    return;
  }
  const loaded = loadSala(args.dir);
  if (!loaded.ok) {
    process.stdout.write(`${JSON.stringify(loaded)}\n`);
    process.exitCode = 2;
    return;
  }
  const round = ronda(loaded.sala);
  if (args.json) {
    process.stdout.write(`${JSON.stringify(round)}\n`);
    return;
  }
  const lines = [`Sala ${round.sala} — ${round.at}`, ...round.miembros.flatMap(memberLines), ...round.avisos.map((warning) => `aviso: ${warning}`)];
  process.stdout.write(`${lines.join("\n")}\n`);
}

main();
