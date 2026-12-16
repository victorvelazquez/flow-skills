import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "flow-base.mjs");
const templatesDir = path.join(root, "templates", "agents");

const BASE = [
  "orquestacion:registro",
  "panel:tareas",
  "panel:entrega",
  "orquestacion:ciclo",
  "panel:calidad",
];

function template(name) {
  return fs.readFileSync(path.join(templatesDir, `${name.replace(":", "-")}.md`), "utf8");
}

/** The template without its SALA regions: what a repository outside a sala installs. */
function withoutSala(text) {
  return text.replace(/^<!-- SALA -->\n[\s\S]*?^<!-- \/SALA -->\n/gm, "");
}

function installed(name) {
  return withoutSala(template(name));
}

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function repo(agents) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fb-agents-")));
  git(dir, "init", "-q", "-b", "main");
  if (agents !== undefined) fs.writeFileSync(path.join(dir, "AGENTS.md"), agents);
  return dir;
}

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [script, "--agents-blocks", ...args], {
    cwd,
    encoding: "utf8",
  });
  return { ...result, json: result.stdout ? JSON.parse(result.stdout) : null };
}

function statusOf(json, name) {
  return json.blocks.find((block) => block.name === name)?.status;
}

function readAgents(dir) {
  return fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
}

function oldTareas() {
  return "<!-- panel:tareas v1.0 -->\n## Panel: viejo\n\nTexto viejo.\n<!-- /panel:tareas -->\n";
}

test("this repository's AGENTS.md matches the base profile and keeps its installed panel:estado", () => {
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.json.profiles, ["base"]);
  assert.deepEqual(
    result.json.blocks.map((block) => [block.name, block.status]),
    [...BASE.slice(0, 4), "panel:estado", "panel:calidad"].map((name) => [name, "current"]),
  );
  assert.deepEqual(result.json.offer, []);
  assert.equal(result.json.nextAction, "done");
});

test("panel:calidad has about twelve numbered rules and names Dependabot or Renovate", () => {
  const body = template("panel:calidad");
  assert.match(body, /^<!-- panel:calidad v1\.0 -->\n/);
  assert.match(body, /\n<!-- \/panel:calidad -->\n$/);
  const rules = body.split("\n").filter((line) => /^\d+\. /.test(line));
  assert.ok(rules.length >= 12 && rules.length <= 14, `rules: ${rules.length}`);
  assert.match(body, /Dependabot o Renovate/);
});

test("without AGENTS.md and without --profile only the base blocks are missing and offered, and nothing is written", () => {
  const dir = repo();
  const result = run(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.success, true);
  assert.equal(result.json.mode, "agents-blocks");
  assert.equal(result.json.dryRun, true);
  assert.equal(result.json.exists, false);
  assert.deepEqual(result.json.profiles, ["base"]);
  assert.deepEqual(result.json.blocks.map((block) => block.name), BASE);
  assert.deepEqual(result.json.offer, BASE);
  assert.equal(result.json.nextAction, "ask-agents-blocks");
  assert.ok(result.json.blocks.every((block) => block.status === "missing" && block.local === null));
  assert.equal(fs.existsSync(path.join(dir, "AGENTS.md")), false);
});

test("an older block is outdated and apply replaces only the text between its markers", () => {
  const before = "# Proyecto\n\nRegla propia.\n\n";
  const after = "\n## Cierre propio\n\nNo tocar.\n";
  const dir = repo(before + oldTareas() + after);
  fs.mkdirSync(path.join(dir, "sub"));

  const report = run(path.join(dir, "sub"));
  assert.equal(report.status, 0, report.stderr);
  assert.equal(report.json.exists, true);
  const tareas = report.json.blocks.find((block) => block.name === "panel:tareas");
  assert.deepEqual(
    { status: tareas.status, local: tareas.local, template: tareas.template },
    { status: "outdated", local: "1.0", template: "1.5" },
  );
  assert.ok(report.json.offer.includes("panel:tareas"));

  const applied = run(path.join(dir, "sub"), "--apply", "--block", "panel:tareas");
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(applied.json.mode, "agents-blocks-apply");
  assert.equal(applied.json.dryRun, false);
  assert.deepEqual(applied.json.applied, ["panel:tareas"]);
  assert.equal(statusOf(applied.json, "panel:tareas"), "current");
  assert.equal(readAgents(dir), before + template("panel:tareas") + after);
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "");
});

test("apply appends missing blocks after the existing text and keeps CRLF line endings", () => {
  const original = "# Proyecto\r\n\r\nSin bloques.";
  const dir = repo(original);
  const applied = run(dir, "--profile", "panel", "--apply", "--block", "panel:calidad,panel:estado");
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(applied.json.applied, ["panel:estado", "panel:calidad"]);
  const expected =
    original +
    "\r\n\r\n" +
    template("panel:estado").replace(/\n/g, "\r\n") +
    "\r\n" +
    template("panel:calidad").replace(/\n/g, "\r\n");
  assert.equal(readAgents(dir), expected);
  assert.equal(statusOf(run(dir).json, "panel:calidad"), "current");
});

test("apply without --profile creates AGENTS.md with only the base blocks and no SALA region", () => {
  const dir = repo();
  const applied = run(dir, "--apply", "--block", BASE.join(","));
  assert.equal(applied.status, 0, applied.stderr);
  const agents = readAgents(dir);
  assert.equal(agents, "# AGENTS.md\n\n" + BASE.map(installed).join("\n"));
  assert.doesNotMatch(agents, /SALA|Dirección|panel:estado|panel:piloto/);
  const report = run(dir);
  assert.ok(report.json.blocks.every((block) => block.status === "current"));
  assert.equal(report.json.nextAction, "done");
});

test("the catalog holds panel:estado, panel:piloto and orquestacion:ciclo v1.1 with its two SALA regions", () => {
  assert.match(template("panel:estado"), /^<!-- panel:estado v1\.0 -->\n/);
  assert.match(template("panel:piloto"), /^<!-- panel:piloto v1\.0 -->\n[\s\S]*\(Recomendada\)[\s\S]*\n<!-- \/panel:piloto -->\n$/);
  const ciclo = template("orquestacion:ciclo");
  assert.match(ciclo, /^<!-- orquestacion:ciclo v1\.1 -->\n/);
  assert.equal(ciclo.match(/^<!-- SALA -->$/gm).length, 2);
  assert.equal(ciclo.match(/^<!-- \/SALA -->$/gm).length, 2);
  assert.match(ciclo, /### Avisos a Dirección/);
  const profiles = JSON.parse(fs.readFileSync(path.join(templatesDir, "profiles.json"), "utf8")).profiles;
  assert.deepEqual(profiles.base.blocks, BASE);
  assert.deepEqual(profiles.panel.blocks, ["panel:estado"]);
  assert.deepEqual(profiles.sala, { blocks: [], regions: ["SALA"] });
  assert.deepEqual(profiles.piloto.blocks, ["panel:piloto"]);
});

test("requested profiles add their blocks and the SALA regions, always on top of base", () => {
  const dir = repo();
  const report = run(dir, "--profile", "piloto,sala,panel");
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(report.json.profiles, ["base", "panel", "sala", "piloto"]);
  const all = [...BASE.slice(0, 4), "panel:estado", "panel:calidad", "panel:piloto"];
  assert.deepEqual(report.json.offer, all);

  const applied = run(dir, "--profile", "piloto,sala,panel", "--apply", "--block", all.join(","));
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readAgents(dir), "# AGENTS.md\n\n" + all.map(template).join("\n"));
  assert.ok(run(dir, "--profile", "panel,sala,piloto").json.blocks.every((block) => block.status === "current"));
});

test("requesting sala on an installed v1.0 ciclo without SALA offers the v1.1 update with its regions", () => {
  const old = installed("orquestacion:ciclo").replace("orquestacion:ciclo v1.1", "orquestacion:ciclo v1.0");
  const dir = repo("# P\n\n" + old);
  assert.equal(statusOf(run(dir, "--profile", "sala").json, "orquestacion:ciclo"), "outdated");
  const applied = run(dir, "--profile", "sala", "--apply", "--block", "orquestacion:ciclo");
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readAgents(dir), "# P\n\n" + template("orquestacion:ciclo"));
});

test("outside a sala, updating a ciclo that already has SALA regions keeps them", () => {
  const old = template("orquestacion:ciclo").replace("orquestacion:ciclo v1.1", "orquestacion:ciclo v1.0");
  const dir = repo("# P\n\n" + old);
  const applied = run(dir, "--apply", "--block", "orquestacion:ciclo");
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readAgents(dir), "# P\n\n" + template("orquestacion:ciclo"));
  assert.equal(statusOf(run(dir).json, "orquestacion:ciclo"), "current");
});

test("a newer installed ciclo is never downgraded, even when sala is requested", () => {
  const content = "# P\n\n" + installed("orquestacion:ciclo").replace("orquestacion:ciclo v1.1", "orquestacion:ciclo v2.0");
  const dir = repo(content);
  const report = run(dir, "--profile", "sala");
  assert.equal(statusOf(report.json, "orquestacion:ciclo"), "newer");
  assert.equal(report.json.offer.includes("orquestacion:ciclo"), false);
  const applied = run(dir, "--profile", "sala", "--apply", "--block", "orquestacion:ciclo");
  assert.equal(applied.status, 1);
  assert.match(applied.json.error, /orquestacion:ciclo is newer/);
  assert.equal(readAgents(dir), content);
});

test("an installed block outside the requested profiles is still offered when outdated", () => {
  const old = template("panel:estado").replace("panel:estado v1.0", "panel:estado v0.9");
  const dir = repo("# P\n\n" + old);
  const report = run(dir);
  assert.equal(statusOf(report.json, "panel:estado"), "outdated");
  assert.ok(report.json.offer.includes("panel:estado"));
  assert.equal(statusOf(report.json, "panel:piloto"), undefined);
  const applied = run(dir, "--apply", "--block", "panel:estado");
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(readAgents(dir), "# P\n\n" + template("panel:estado"));
});

test("apply refuses a missing block whose profile was not requested and names the profile to ask for", () => {
  const dir = repo("# P\n");
  const applied = run(dir, "--apply", "--block", "panel:piloto");
  assert.equal(applied.status, 1);
  assert.equal(applied.json.success, false);
  assert.match(applied.json.error, /panel:piloto is not in the profiles base; request it with --profile piloto/);
  assert.equal(readAgents(dir), "# P\n");
});

test("an unknown profile is refused by report and apply, and nothing is written", () => {
  const dir = repo("# P\n");
  for (const args of [
    ["--profile", "panel,otro"],
    ["--profile", "otro", "--apply", "--block", "panel:tareas"],
    ["--profile"],
    ["--profile", " "],
    ["--profile", ",", "--apply", "--block", "panel:tareas"],
  ]) {
    const result = run(dir, ...args);
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.json.success, false);
    assert.match(result.json.error, /profile/, args.join(" "));
    assert.equal(readAgents(dir), "# P\n");
  }
});

const unchanged = {
  "a hand-edited block with the template's version is modified": [
    template("panel:estado").replace("Valores de `state`", "Valores locales"),
    "panel:estado",
    "modified",
  ],
  "a block with a higher version is newer": [
    template("panel:estado").replace("panel:estado v1.0", "panel:estado v9.0"),
    "panel:estado",
    "newer",
  ],
  "an opening marker without its closing marker is malformed": [
    "# P\n\n<!-- panel:tareas v1.0 -->\nTexto.\n",
    "panel:tareas",
    "malformed",
  ],
  "a closing marker before the opening one is malformed": [
    "# P\n\n<!-- /panel:tareas -->\nMío.\n<!-- panel:tareas v1.0 -->\nViejo.\n",
    "panel:tareas",
    "malformed",
  ],
  "a duplicated block is malformed": [
    oldTareas() + "\nEntre medio.\n\n" + oldTareas(),
    "panel:tareas",
    "malformed",
  ],
  "a block that wraps another block's marker is malformed": [
    "<!-- panel:tareas v1.0 -->\nViejo.\n<!-- panel:estado v1.0 -->\nMío.\n<!-- /panel:tareas -->\n",
    "panel:tareas",
    "malformed",
  ],
};

for (const [label, [content, name, status]] of Object.entries(unchanged)) {
  test(`${label}: it is reported, not offered, and apply refuses without writing`, () => {
    const dir = repo(content);
    const report = run(dir);
    assert.equal(report.status, 0, report.stderr);
    assert.equal(statusOf(report.json, name), status);
    assert.equal(report.json.offer.includes(name), false);

    const applied = run(dir, "--apply", "--block", name);
    assert.equal(applied.status, 1);
    assert.equal(applied.json.success, false);
    assert.equal(applied.json.mode, "agents-blocks-apply");
    assert.match(applied.json.error, new RegExp(`${name}.*${status}`));
    assert.equal(readAgents(dir), content);
  });
}

test("apply refuses a current block, an unknown name or no --block, and writes nothing", () => {
  const content = template("panel:tareas");
  const dir = repo(content);
  for (const args of [
    ["--apply", "--block", "panel:tareas"],
    ["--apply", "--block", "panel:otro"],
    ["--apply", "--block", "panel:estado,panel:otro"],
    ["--apply"],
  ]) {
    const applied = run(dir, ...args);
    assert.equal(applied.status, 1, args.join(" "));
    assert.equal(applied.json.success, false);
    assert.equal(applied.json.nextAction, "error");
    assert.equal(readAgents(dir), content, args.join(" "));
  }
});

test("apply refuses an AGENTS.md that is a symbolic link and leaves its target unchanged", (t) => {
  const dir = repo();
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fb-target-")));
  const target = path.join(outside, "AGENTS.md");
  fs.writeFileSync(target, "# Fuera\n");
  try {
    fs.symlinkSync(target, path.join(dir, "AGENTS.md"), "file");
  } catch {
    t.skip("symbolic links are not available");
    return;
  }
  const applied = run(dir, "--apply", "--block", "panel:calidad");
  assert.equal(applied.status, 1);
  assert.match(applied.json.error, /symbolic link/);
  assert.equal(fs.readFileSync(target, "utf8"), "# Fuera\n");
  assert.ok(fs.lstatSync(path.join(dir, "AGENTS.md")).isSymbolicLink());
});

test("an AGENTS.md that is not valid UTF-8 is refused by report and apply, and its bytes stay unchanged", () => {
  const dir = repo();
  const file = path.join(dir, "AGENTS.md");
  const before = Buffer.concat([Buffer.from("# Mine caf"), Buffer.from([0xe9]), Buffer.from("\n\n" + oldTareas())]);
  fs.writeFileSync(file, before);
  for (const [args, mode] of [
    [[], "agents-blocks"],
    [["--apply", "--block", "panel:tareas"], "agents-blocks-apply"],
  ]) {
    const result = run(dir, ...args);
    assert.equal(result.status, 1, mode);
    assert.equal(result.json.success, false);
    assert.equal(result.json.mode, mode);
    assert.match(result.json.error, /not valid UTF-8/);
    assert.ok(fs.readFileSync(file).equals(before), mode);
  }
});

test("apply keeps a UTF-8 byte order mark and non-ASCII text outside the markers", () => {
  const before = "\uFEFF# Mine café\n\n";
  const after = "keep Z ü\n";
  const dir = repo(before + oldTareas() + after);
  const result = run(dir, "--apply", "--block", "panel:tareas");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readAgents(dir), before + template("panel:tareas") + after);
});

test("outside a Git repository the report fails with exit 1", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fb-nogit-")));
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.equal(result.json.success, false);
  assert.equal(result.json.mode, "agents-blocks");
});

test("the help text lists the agents-blocks modes", () => {
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--agents-blocks \[--profile <panel,sala,piloto>\] +\(profile base always/);
  assert.match(result.stderr, /--agents-blocks \[--profile <panel,sala,piloto>\] --apply --block <name\[,name\]>/);
});

test("the flow-base skill checks the blocks at cycle start and applies only confirmed names", () => {
  const skill = fs.readFileSync(path.join(root, "skills", "flow-base", "SKILL.md"), "utf8");
  assert.match(skill, /run the runtime with `--agents-blocks` \(read-only\)/);
  assert.match(skill, /`ask-agents-blocks`/);
  assert.match(skill, /the answer must name the exact blocks/);
  assert.match(skill, /`--agents-blocks --apply --block <a,b>`/);
  assert.match(skill, /never apply on your own/);
  assert.match(skill, /`\/flow-commit` and `\/flow-pr`/);
});
