import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS70a: `scripts/sala.mjs ronda` reads the members of `sala.json` and, without writing anything, reports for each
// one its live sessions in the Gentle Shell feed, its branch, base and clean tree, its open pull requests with CI and
// its next roadmap row. Ported from repo-panel's `scripts/sala.js ronda` (RP287a) so it runs without the panel.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "sala.mjs");
// Built at runtime so the source never holds a whole token (the commit secret scan would stop it).
const TOKEN = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_");
const ROADMAP =
  "# R\n\n| ID | Entrega | Depende de | Estado | Notas |\n| --- | --- | --- | --- | --- |\n" +
  "| A1 | Primera | — | Completada | |\n| A2 | Segunda cosa | A1 | Pendiente | |\n";

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

function scratch(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-ronda-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

// A member: a clone of a bare origin whose `main` carries `files`, checked out on `branch`.
function member(dir, name, files = { "docs/ROADMAP.md": ROADMAP }, branch = "feat/a2") {
  const origin = path.join(dir, `${name}.git`);
  const root = path.join(dir, name);
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, root);
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test");
  git(root, "checkout", "-q", "-b", "main");
  fs.writeFileSync(path.join(root, "README.md"), "x\n");
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  git(root, "push", "-q", "origin", "main");
  if (branch !== "main") git(root, "checkout", "-q", "-b", branch);
  return root;
}

function room(dir, content) {
  const salaDir = path.join(dir, "sala");
  fs.mkdirSync(salaDir, { recursive: true });
  if (content !== undefined) fs.writeFileSync(path.join(salaDir, "sala.json"), typeof content === "string" ? content : JSON.stringify(content));
  return salaDir;
}

// An agent dir with one live session (this test's pid) working in `cwd`, and an empty inbox.
function agent(dir, cwd, extra = {}) {
  const root = path.join(dir, "agent");
  fs.mkdirSync(path.join(root, "desktop", "sessions"), { recursive: true });
  fs.mkdirSync(path.join(root, "desktop", "inbox", "s1"), { recursive: true });
  const snap = { schema: "gentle-shell.desktop-feed/v1", identity: { sessionId: "sid-1", cwd, realCwd: cwd, pid: process.pid, mode: "tui" }, activity: { state: "idle", label: "Idle" }, ...extra };
  fs.writeFileSync(path.join(root, "desktop", "sessions", "s1.json"), JSON.stringify(snap));
  return root;
}

// Stands in for `gh`: it logs every call and answers the pull requests of the member folder it runs in; `null` fails.
function fakeGh(dir, prsByMember) {
  const file = path.join(dir, "fake-gh.mjs");
  const log = path.join(dir, "gh-calls.log");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";\nimport path from "node:path";\nconst all = ${JSON.stringify(prsByMember)};\n` +
      `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify([process.cwd(), ...process.argv.slice(2)]) + "\\n");\n` +
      `const name = path.basename(process.cwd());\nconst prs = name in all ? all[name] : [];\n` +
      `if (prs === null) { process.stderr.write("gh: not logged in\\n"); process.exit(1); }\n` +
      `process.stdout.write(JSON.stringify(prs));\n`,
  );
  return { file, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []) };
}

function run(args, { cwd, gh, feed }) {
  const env = { ...process.env, FLOW_STATES_GH_SCRIPT: gh, SALA_FEED_ROOTS: feed };
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", env });
}

test("C1: the round reports each member's session and question, branch, base, clean tree, open PR with CI and next row", (t) => {
  const dir = scratch(t);
  const api = member(dir, "api");
  fs.writeFileSync(path.join(api, "README.md"), "changed\n");
  const feed = agent(dir, api, { pendingQuestion: { toolCallId: "q1", question: `¿Sigo? ${TOKEN}`, options: [{ label: "Sí" }] } });
  const gh = fakeGh(dir, { api: [{ number: 7, title: `Fix ${TOKEN}`, headRefName: "feat/a2", isDraft: false, statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "FAILURE" }] }] });
  const salaDir = room(dir, { nombre: "erp", miembros: [{ nombre: "api", ruta: "../api", carril: "backend" }] });

  const result = run(["ronda", "--dir", salaDir, "--json"], { cwd: dir, gh: gh.file, feed });

  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout);
  assert.equal(json.sala, "erp");
  assert.deepEqual(json.avisos, []);
  const [api0] = json.miembros;
  assert.equal(api0.nombre, "api");
  assert.equal(api0.carril, "backend");
  assert.equal(api0.ruta, api);
  assert.equal(api0.sesiones.length, 1);
  assert.equal(api0.sesiones[0].id, "sid-1");
  assert.equal(api0.sesiones[0].state, "needs-you");
  assert.match(api0.sesiones[0].question.text, /^¿Sigo\? \[redacted\]$/);
  assert.deepEqual(api0.sesiones[0].question.options, ["Sí"]);
  assert.equal(api0.rama, "feat/a2");
  assert.equal(api0.base, "main");
  assert.equal(api0.limpio, false);
  assert.deepEqual(api0.prs, [{ number: 7, title: "Fix [redacted]", rama: "feat/a2", draft: false, ci: "failed" }]);
  assert.deepEqual(api0.siguiente, { id: "A2", entrega: "Segunda cosa" });
  assert.deepEqual(api0.problemas, []);
  assert.ok(!result.stdout.includes(TOKEN), "a token in a PR title or a question never gets out");
});

test("C1: a member that is not a repo is reported with its problem, gets no gh call and does not hide the others", (t) => {
  const dir = scratch(t);
  const bad = path.join(dir, "bad");
  fs.mkdirSync(bad);
  const good = member(dir, "good", undefined, "main");
  const gh = fakeGh(dir, {});
  const salaDir = room(dir, { nombre: "s", miembros: [{ nombre: "bad", ruta: bad }, { nombre: "good", ruta: good }] });

  const result = run(["ronda", "--dir", salaDir, "--json"], { cwd: dir, gh: gh.file, feed: path.join(dir, "none") });

  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout);
  assert.deepEqual(json.miembros.map((m) => m.nombre), ["bad", "good"]);
  assert.deepEqual(json.miembros[0].problemas, ["no-repo"]);
  assert.equal(json.miembros[0].rama, null);
  assert.equal(json.miembros[0].base, null);
  assert.equal(json.miembros[0].carril, null);
  assert.deepEqual(json.miembros[0].sesiones, []);
  assert.equal(json.miembros[1].rama, "main");
  assert.equal(json.miembros[1].limpio, true);
  assert.deepEqual(json.miembros[1].problemas, []);
  assert.deepEqual(gh.calls().map(([cwd]) => cwd), [good], "gh runs only for the readable member");
});

test("C1: a missing roadmap on origin and a failing gh are problems of that member, not a failure of the round", (t) => {
  const dir = scratch(t);
  const m = member(dir, "m", {});
  const gh = fakeGh(dir, { m: null });
  const salaDir = room(dir, { miembros: [{ nombre: "m", ruta: m }] });

  const result = run(["ronda", "--dir", salaDir, "--json"], { cwd: dir, gh: gh.file, feed: path.join(dir, "none") });

  assert.equal(result.status, 0, result.stderr);
  const json = JSON.parse(result.stdout);
  assert.equal(json.sala, "sala", "without `nombre` the room is named after its folder");
  assert.deepEqual(json.miembros[0].problemas, ["no-roadmap", "gh-failed"]);
  assert.equal(json.miembros[0].siguiente, null);
  assert.deepEqual(json.miembros[0].prs, []);
});

test("C1: the round only reads: the room, the member's tree and refs, and the session inbox stay as they were", (t) => {
  const dir = scratch(t);
  const api = member(dir, "api");
  const feed = agent(dir, api);
  const gh = fakeGh(dir, {});
  const salaDir = room(dir, { miembros: [{ nombre: "api", ruta: api }] });
  const before = { room: fs.readdirSync(salaDir), status: git(api, "status", "--porcelain"), refs: git(api, "for-each-ref") };

  const result = run(["ronda", "--dir", salaDir, "--json"], { cwd: dir, gh: gh.file, feed });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fs.readdirSync(salaDir), before.room);
  assert.equal(git(api, "status", "--porcelain"), before.status);
  assert.equal(git(api, "for-each-ref"), before.refs);
  assert.deepEqual(fs.readdirSync(path.join(feed, "desktop", "inbox", "s1")), []);
  assert.deepEqual(gh.calls().map((call) => call.slice(1, 4)), [["pr", "list", "--state"]], "gh is only asked to list");
});

test("the CLI: bad usage and a room without a usable sala.json exit 2; the round prints as text by default", (t) => {
  const dir = scratch(t);
  const feed = path.join(dir, "none");
  const gh = fakeGh(dir, {});

  const usage = run(["nada"], { cwd: dir, gh: gh.file, feed });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /usage: node scripts\/sala\.mjs ronda/);
  assert.equal(usage.stdout, "");

  const none = run(["ronda", "--dir", path.join(dir, "empty")], { cwd: dir, gh: gh.file, feed });
  assert.equal(none.status, 2);
  assert.equal(JSON.parse(none.stdout).error.code, "no_sala");

  const badCarril = run(["ronda", "--dir", room(dir, { miembros: [{ nombre: "a", ruta: "x", carril: 3 }] })], { cwd: dir, gh: gh.file, feed });
  assert.equal(badCarril.status, 2);
  assert.deepEqual(JSON.parse(badCarril.stdout).error, { code: "bad_sala", message: "miembros[0].carril must be text" });

  fs.mkdirSync(path.join(dir, "plain"));
  const salaDir = room(dir, { nombre: "demo", miembros: [{ nombre: "plain", ruta: "../plain", carril: "web" }] });
  const text = run(["ronda"], { cwd: salaDir, gh: gh.file, feed });
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^Sala demo — \d{4}-/);
  assert.match(text.stdout, /\nplain \[web\]\n  sin sesión viva\n  problemas: no-repo\n$/);
});
