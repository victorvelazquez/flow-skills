import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/flow-learn-path.mjs", import.meta.url));
const SKILL = fileURLToPath(new URL("../skills/flow-learn/SKILL.md", import.meta.url));

// A temporary home with a learn.json that points at a temporary vault, so the script reads its config like in real use.
function setup(t, { writeConfig = true } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "flow-learn-path-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const vault = path.join(home, "vault");
  fs.mkdirSync(path.join(vault, "Seguridad"), { recursive: true });
  if (writeConfig) writeLearnConfig(home, { vault, language: "es" });
  return { home, vault };
}

function writeLearnConfig(home, value) {
  const dir = path.join(home, ".config", "flow-skills");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "learn.json"), typeof value === "string" ? value : JSON.stringify(value));
}

function run(home, ...args) {
  const out = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  return { code: out.status, json: out.stdout ? JSON.parse(out.stdout) : null, stderr: out.stderr };
}

test("C1: a kebab-case slug is accepted", (t) => {
  const { home } = setup(t);
  const { code, json } = run(home, "--slug", "oauth2-pkce");
  assert.equal(code, 0);
  assert.deepEqual(json, { schema: "flow-learn-path/v1", ok: true, slug: "oauth2-pkce" });
});

test("C1: slugs with separators, dots, uppercase, accents or a leading hyphen are rejected", (t) => {
  const { home } = setup(t);
  for (const slug of ["../etc", "a/b", "a\\b", "..", "OAuth", "sesión", "-x", "", "c:x", "x.md"]) {
    const { code, json } = run(home, "--slug", slug);
    assert.equal(code, 1, slug);
    assert.equal(json.ok, false, slug);
    assert.equal(json.error.code, "invalid-slug", slug);
  }
});

test("C1: reserved Windows device names are rejected as slugs", (t) => {
  const { home } = setup(t);
  for (const slug of ["con", "nul", "aux", "prn", "com1", "lpt9"]) {
    const { code, json } = run(home, "--slug", slug);
    assert.equal(code, 1, slug);
    assert.equal(json.error.code, "reserved-name", slug);
  }
});

test("C2: a relative .md path inside the vault returns its canonical absolute path", (t) => {
  const { home, vault } = setup(t);
  for (const rel of ["Seguridad/oauth2-pkce.md", "Seguridad\\oauth2-pkce.md"]) {
    const { code, json } = run(home, "--path", rel);
    assert.equal(code, 0, rel);
    assert.equal(json.ok, true, rel);
    assert.equal(json.path, path.join(fs.realpathSync(vault), "Seguridad", "oauth2-pkce.md"), rel);
  }
});

test("C2: a path whose folders do not exist yet is still accepted inside the vault", (t) => {
  const { home, vault } = setup(t);
  const { code, json } = run(home, "--path", "_publicar/oauth2-pkce-blog.md");
  assert.equal(code, 0);
  assert.equal(json.path, path.join(fs.realpathSync(vault), "_publicar", "oauth2-pkce-blog.md"));
  assert.equal(fs.existsSync(path.join(vault, "_publicar")), false, "the script never creates anything");
});

test("C3: parent segments, absolute paths and drive letters are rejected", (t) => {
  const { home } = setup(t);
  const cases = ["../fuera.md", "Seguridad/../../fuera.md", "./_index.md", "/etc/x.md", "\\\\server\\share\\x.md", "C:/x.md", "C:x.md", "Seguridad//x.md"];
  for (const rel of cases) {
    const { code, json } = run(home, "--path", rel);
    assert.equal(code, 1, rel);
    assert.equal(json.error.code, "invalid-path", rel);
  }
});

test("C3: reserved device names, hidden folders and non-Markdown targets are rejected", (t) => {
  const { home } = setup(t);
  for (const [rel, code] of [
    ["Seguridad/nul.md", "reserved-name"],
    ["CON/x.md", "reserved-name"],
    [".obsidian/plugins/x/main.md", "invalid-path"],
    [".obsidian/plugins/x/main.js", "invalid-path"],
    ["Seguridad/x.js", "not-markdown"],
    ["Seguridad/x", "not-markdown"],
  ]) {
    const out = run(home, "--path", rel);
    assert.equal(out.code, 1, rel);
    assert.equal(out.json.error.code, code, rel);
  }
});

test("C3: a link inside the vault that points outside it is rejected", (t) => {
  const { home, vault } = setup(t);
  const outside = path.join(home, "outside");
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(vault, "Fuga"), "junction");
  const { code, json } = run(home, "--path", "Fuga/nota.md");
  assert.equal(code, 1);
  assert.equal(json.error.code, "outside-vault");
  assert.deepEqual(fs.readdirSync(outside), [], "nothing is written outside the vault");
});

test("C3: chained and dangling junctions are rejected, and a vault reached through a junction resolves to its real path", (t) => {
  const { home, vault } = setup(t);
  fs.mkdirSync(path.join(home, "outside"));
  fs.symlinkSync(path.join(home, "outside"), path.join(vault, "Fuga"), "junction");
  fs.symlinkSync(path.join(vault, "Fuga"), path.join(vault, "Chain"), "junction");
  fs.symlinkSync(path.join(home, "nope"), path.join(vault, "Dang"), "junction");
  // A differently-cased name only reaches the junction on a case-insensitive file system (Windows, macOS); on Linux `FUGA` is another folder inside the vault.
  const caseInsensitive = fs.existsSync(path.join(vault, "FUGA"));
  const escapes = caseInsensitive ? ["Chain/x.md", "Dang/x.md", "FUGA/x.md"] : ["Chain/x.md", "Dang/x.md"];
  for (const rel of escapes) assert.equal(run(home, "--path", rel).json.error.code, "outside-vault", rel);
  fs.symlinkSync(vault, path.join(home, "vlink"), "junction");
  writeLearnConfig(home, { vault: path.join(home, "vlink") });
  assert.equal(run(home, "--path", "Seguridad/n.md").json.path, path.join(fs.realpathSync(vault), "Seguridad", "n.md"));
});

test("C3: a hardlinked note that shares its data with a file outside the vault is rejected", (t) => {
  const { home, vault } = setup(t);
  const outside = path.join(home, "outside.md");
  fs.writeFileSync(outside, "x");
  fs.linkSync(outside, path.join(vault, "Seguridad", "hard.md"));
  const { code, json } = run(home, "--path", "Seguridad/hard.md");
  assert.equal(code, 1);
  assert.equal(json.error.code, "outside-vault");
  assert.equal(fs.readFileSync(outside, "utf8"), "x");
});

test("C3: superscript, console and space-padded device names are rejected", (t) => {
  const { home } = setup(t);
  for (const rel of ["COM\u00b9.md", "LPT\u00b2.md", "conin$.md", "CONOUT$.md", "nul .md"]) {
    const { code, json } = run(home, "--path", rel);
    assert.equal(code, 1, rel);
    assert.equal(json.error.code, "reserved-name", rel);
  }
});

test("C3: NTFS streams, trailing dots or spaces and device-namespace paths are rejected", (t) => {
  const { home } = setup(t);
  for (const rel of ["x.md::$DATA", "x.md:ads", "x.md.", "x.md ", "Seguridad. /x.md", "\\\\?\\C:\\x.md", "//?/C:/x.md", "\\x.md"]) {
    assert.equal(run(home, "--path", rel).json.error.code, "invalid-path", rel);
  }
});

test("C3: an existing directory is not a write target", (t) => {
  const { home } = setup(t);
  fs.mkdirSync(path.join(home, "vault", "Seguridad", "dir.md"));
  const { code, json } = run(home, "--path", "Seguridad/dir.md");
  assert.equal(code, 1);
  assert.equal(json.error.code, "invalid-path");
});

test("a missing or invalid config, or a vault that is not a directory, stops with its own code", (t) => {
  const { home } = setup(t, { writeConfig: false });
  assert.equal(run(home, "--path", "a.md").json.error.code, "config-missing");
  writeLearnConfig(home, "{not json");
  assert.equal(run(home, "--path", "a.md").json.error.code, "config-invalid");
  writeLearnConfig(home, { vault: path.join(home, "nope") });
  assert.equal(run(home, "--path", "a.md").json.error.code, "vault-missing");
});

test("bad arguments exit 2 with a usage error", (t) => {
  const { home } = setup(t);
  for (const args of [[], ["--slug"], ["--path"], ["--other", "x"], ["--slug", "a", "--path", "a.md"]]) {
    const { code, json } = run(home, ...args);
    assert.equal(code, 2, args.join(" "));
    assert.equal(json.error.code, "usage", args.join(" "));
  }
});

test("C4: the flow-learn skill runs the guard before every vault write", () => {
  const skill = fs.readFileSync(SKILL, "utf8");
  assert.ok(skill.includes("`node ../../scripts/flow-learn-path.mjs --slug <slug>`"));
  assert.ok(skill.includes("`node ../../scripts/flow-learn-path.mjs --path <relative path>`"));
  assert.match(skill, /write only to the `path` it returns/);
  assert.doesNotMatch(skill, /no runtime script/);
});
