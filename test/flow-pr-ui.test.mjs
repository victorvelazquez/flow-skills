import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ContractError, validateIntent, validateRequest } from "../scripts/lib/flow-pr-contracts.mjs";
import { withoutUi, withUi } from "../scripts/lib/flow-pr-ui.mjs";
import { installFakePlaywright } from "./helpers/fake-playwright.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const flowPr = path.join(root, "scripts", "flow-pr.mjs");

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
function write(dir, file, content) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}
const temp = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
const pathToFileUrl = (dir) => `file:///${dir.replace(/\\/g, "/").replace(/^\/+/, "")}`;

const SCREEN = "export default function Ventas() { return <main>Ventas</main>; }\n";
const UI_CONFIG = { baseUrl: "http://localhost:5173", screens: [{ file: "src/pages/Ventas.tsx", path: "/ventas" }] };

// main, then branch feat/fx1 with `files`; a github.com remote rewritten to a
// local bare repo, a fake `gh` with no open PR, and the fake Playwright.
function cliRepo(files, pages = { "/ventas": { overflow: true } }) {
  const dir = temp("fpru-");
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# x\n");
  write(dir, ".gitignore", "node_modules/\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "switch", "-q", "-c", "feat/fx1");
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "feat: ventas");
  installFakePlaywright(dir, pages);
  const bare = temp("fpru-bare-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(dir, "remote", "add", "origin", "https://github.com/acme/demo.git");
  git(dir, "config", `url.${pathToFileUrl(bare)}.insteadOf`, "https://github.com/acme/demo.git");
  git(dir, "push", "-q", "origin", "main");
  const ghScript = path.join(temp("fpru-gh-"), "gh.mjs");
  fs.writeFileSync(
    ghScript,
    `const a = process.argv.slice(2);
if (a[0] === "pr" && a[1] === "list") { console.log("[]"); process.exit(0); }
if (a[0] === "repo" && a[1] === "view") { console.log(JSON.stringify({ defaultBranchRef: { name: "main" } })); process.exit(0); }
console.error("unexpected gh " + a.join(" ")); process.exit(1);
`,
  );
  return { dir, bare, env: { ...process.env, FLOW_PR_GH_SCRIPT: ghScript } };
}
const screenRepo = (config = UI_CONFIG) =>
  cliRepo({ ...(config ? { ".flow/ui.json": JSON.stringify(config, null, 2) } : {}), "src/pages/Ventas.tsx": SCREEN });

function cli(repo, ...args) {
  const result = spawnSync(process.execPath, [flowPr, ...args], { cwd: repo.dir, encoding: "utf8", env: repo.env });
  return { code: result.status, json: JSON.parse(result.stdout) };
}
function finalize(repo, edit = {}) {
  const prepared = cli(repo, "--prepare");
  assert.equal(prepared.code, 0, JSON.stringify(prepared.json));
  const template = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  assert.equal(template.uiPilot, null);
  assert.equal(template.uiReviewed, false);
  fs.writeFileSync(prepared.json.intentPath, JSON.stringify({ ...template, title: "feat: ventas", body: "## Resumen\n\nVentas.", ...edit }));
  return cli(repo, "--prepare", "--handle", prepared.json.handle, "--verbose");
}
const pushedBranches = (repo) => git(repo.bare, "for-each-ref", "--format=%(refname)", "refs/heads/feat");
function assertBlocked(out, repo, blocker, recovery) {
  assert.equal(out.code, 2, JSON.stringify(out.json));
  assert.equal(out.json.status, "blocked");
  assert.equal(out.json.blocker.code, blocker);
  assert.equal(out.json.recovery.code, recovery);
  assert.match(out.json.recovery.message, /nothing was pushed or published/);
  assert.equal(pushedBranches(repo), "");
}
const uiSection = (body) => /<!-- flow-pr:ui -->[\s\S]*<!-- \/flow-pr:ui -->/.exec(body)?.[0] ?? null;

// ─── CLI: finalize runs the visual review ────────────────────────────────────

test("changed screens without a pilot or the person's review block with ui-review-pending, pushing nothing", () => {
  const repo = screenRepo();

  const out = finalize(repo);

  assertBlocked(out, repo, "ui-review-pending", "review-screens");
  assert.match(out.json.blocker.message, /src\/pages\/Ventas\.tsx/);
  assert.match(out.json.blocker.message, /capturas\/feat-fx1\//);
  assert.match(out.json.blocker.message, /uiReviewed/);
  assert.match(out.json.blocker.message, /auto-nowait/);
  assert.match(out.json.recovery.message, /intent\.uiReviewed to true/);
  assert.ok(fs.existsSync(path.join(repo.dir, "capturas/feat-fx1/ventas-mobile-light.png")));
  assert.equal(git(repo.dir, "status", "--porcelain", "--untracked-files=all"), "");
});

test("uiReviewed seals a REVIEWED ## Pantallas section with the captures and findings, and strips a forged one", () => {
  const repo = screenRepo();
  const forged = "## Resumen\n\nVentas.\n<!-- flow-pr:ui -->\n## Pantallas\nfake\n<!-- /flow-pr:ui -->\n";

  const out = finalize(repo, { uiReviewed: true, body: forged });

  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.ui.status, "REVIEWED");
  assert.equal(out.json.approval.ui.unit, "feat-fx1");
  assert.deepEqual(out.json.approval.ui.screens, ["src/pages/Ventas.tsx"]);
  assert.equal(out.json.approval.ui.visual.status, "COVERED");
  const body = out.json.diagnostics.request.pr.body;
  assert.equal(body.split("<!-- flow-pr:ui -->").length, 2);
  assert.ok(!body.includes("fake"));
  const section = uiSection(body);
  assert.match(section, /^<!-- flow-pr:ui -->\n## Pantallas\n/);
  assert.match(section, /revisadas por la persona/);
  assert.match(section, /cubierta: 2 capturas en `capturas\/feat-fx1\/`/);
  assert.match(section, /- `src\/pages\/Ventas\.tsx`: `\/ventas`/);
  assert.match(section, /ui-overflow/);
  assert.ok(body.trimEnd().endsWith("<!-- /flow-pr:ui -->"), "the ## Pantallas section goes last");
});

test("uiPilot auto-nowait publishes with the screens PENDING in ## Pantallas", () => {
  const repo = screenRepo();

  const out = finalize(repo, { uiPilot: "auto-nowait" });

  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.ui.status, "PENDING");
  assert.equal(out.json.approval.ui.pilot, "auto-nowait");
  assert.match(uiSection(out.json.diagnostics.request.pr.body), /pendientes de revisión, piloto `auto-nowait`/);
});

test("a branch without screen changes is NONE: no section and no block, as before", () => {
  const repo = cliRepo({ ".flow/ui.json": JSON.stringify(UI_CONFIG), "src/lib/util.ts": "export const x = 1;\n" });

  const out = finalize(repo);

  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.deepEqual(out.json.approval.ui, { status: "NONE", pilot: null, unit: "feat-fx1", screens: [], visual: null });
  assert.ok(!out.json.diagnostics.request.pr.body.includes("flow-pr:ui"));
});

test("a changed screen without .flow/ui.json is UNCOVERED and never blocks", () => {
  const repo = screenRepo(null);

  const out = finalize(repo);

  assert.equal(out.code, 0, JSON.stringify(out.json));
  assert.equal(out.json.approval.ui.status, "UNCOVERED");
  assert.equal(out.json.approval.ui.visual.reason, "no-config");
  const section = uiSection(out.json.diagnostics.request.pr.body);
  assert.match(section, /no cubierta: sin `\.flow\/ui\.json`/);
  assert.match(section, /- `src\/pages\/Ventas\.tsx`: sin ruta, no cubierta/);
});

test("an invalid .flow/ui.json blocks with ui-config-invalid naming the wrong key, pushing nothing", () => {
  const repo = screenRepo({ ...UI_CONFIG, themes: ["sepia"] });

  const out = finalize(repo, { uiReviewed: true });

  assertBlocked(out, repo, "ui-config-invalid", "fix-ui-config");
  assert.match(out.json.blocker.message, /themes/);
});

test("validateIntent and validateRequest reject a bad ui pilot, review flag or status", () => {
  const repo = screenRepo();
  const out = finalize(repo, { uiPilot: "auto-nowait" });
  assert.equal(out.code, 0, JSON.stringify(out.json));
  const intent = {
    schema: "flow-pr/intent-v2",
    title: "feat: x",
    body: "",
    draft: false,
    labels: { add: [], remove: [] },
    updateExisting: [],
    deliveryMode: "same-repo",
    push: "publish",
  };

  assert.doesNotThrow(() => validateIntent({ ...intent, uiPilot: null, uiReviewed: false }));
  assert.doesNotThrow(() => validateIntent({ ...intent, uiPilot: "auto-nowait", uiReviewed: true }));
  assert.throws(() => validateIntent({ ...intent, uiPilot: "x" }), ContractError);
  assert.throws(() => validateIntent({ ...intent, uiReviewed: "yes" }), ContractError);
  for (const mutate of [
    (ui) => (ui.status = "BOGUS"),
    (ui) => (ui.pilot = "x"),
    (ui) => (ui.visual = null),
    (ui) => (ui.visual.findings[0].extra = "x"),
    (ui) => (ui.screens = ["a", "a"]),
    (ui) => delete ui.unit,
    (ui) => delete ui.visual.comparison,
    (ui) => (ui.visual.comparison.same = "capturas/FX1/a.png"),
  ]) {
    const request = structuredClone(out.json.diagnostics.request);
    mutate(request.ui);
    assert.throws(() => validateRequest(request), ContractError, mutate.toString());
  }
});

// ─── Section ─────────────────────────────────────────────────────────────────

test("the ## Pantallas section escapes free text, caps findings at 20 and never survives forged", () => {
  const finding = (index) => ({ rule: "ui-axe", file: "src/pages/Ventas.tsx", route: "/ventas", viewport: "mobile", theme: "light", message: `<!-- x${index} -->` });
  const result = {
    status: "REVIEWED",
    pilot: null,
    unit: "FX1",
    screens: ["src/pages/Ventas.tsx"],
    visual: { status: "COVERED", reason: null, message: "1 captures", captures: ["capturas/FX1/a.png"], findings: Array.from({ length: 23 }, (_, index) => finding(index)), unmapped: [],
      comparison: { same: [], changed: [], noReference: ["capturas/FX1/a.png"] } },
  };

  const body = withUi("Intro\n<!-- flow-pr:ui -->\nfake", result);

  assert.match(body, /^Intro\n\n<!-- flow-pr:ui -->\n## Pantallas\n/);
  assert.match(body, /&lt;!-- x19 --&gt;/);
  assert.ok(!body.includes("x20"));
  assert.match(body, /y 3 más/);
  assert.equal(withoutUi("a <!-- flow-pr:ui --> rest"), "a ");
  assert.equal(withUi("Body", { ...result, status: "NONE", screens: [], visual: null }), "Body");
});
