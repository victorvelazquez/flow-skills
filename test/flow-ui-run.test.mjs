import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { installFakePlaywright } from "./helpers/fake-playwright.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "flow-ui.mjs");

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function write(dir, file, content) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

const SCREEN = "export default function Ventas() { return <main>Ventas</main>; }\n";
const config = (extra = {}) => ({
  baseUrl: "http://localhost:5173",
  screens: [{ file: "src/pages/Ventas.tsx", path: "/ventas" }, { file: "src/pages/clientes/*.tsx", path: "/clientes" }],
  ...extra,
});

// main with .flow/ui.json (when given), then branch feat/fx1 that changes `screens`.
function branchRepo(uiConfig, screens = ["src/pages/Ventas.tsx"]) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fuir-")));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "package.json", JSON.stringify({ dependencies: { react: "^19.0.0" } }));
  write(dir, ".gitignore", "node_modules/\n");
  if (uiConfig) write(dir, ".flow/ui.json", JSON.stringify(uiConfig, null, 2));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "switch", "-q", "-c", "feat/fx1");
  for (const screen of screens) write(dir, screen, SCREEN);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: screens");
  return dir;
}

function run(dir, env = {}) {
  const result = spawnSync(process.execPath, [script, "--run", "--since", "main", "--unit", "FX1"], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: result.status, json: JSON.parse(result.stdout), stderr: result.stderr };
}

test("--run captures every changed screen in every size and theme of the configuration, ignored by Git", () => {
  const dir = branchRepo(config({ viewports: [{ name: "mobile", width: 375, height: 812 }], themes: ["light", "dark"] }));
  installFakePlaywright(dir, { "/ventas": {} });

  const result = run(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.visual.status, "COVERED");
  assert.equal(result.json.unit, "FX1");
  assert.deepEqual(result.json.visual.captures, [
    "capturas/FX1/ventas-mobile-light.png",
    "capturas/FX1/ventas-mobile-dark.png",
  ]);
  assert.equal(fs.readFileSync(path.join(dir, "capturas/FX1/ventas-mobile-dark.png"), "utf8"), "png /ventas 375 dark");
  assert.equal(git(dir, "status", "--porcelain", "--untracked-files=all"), "");
});

test("--run uses the default sizes and the light theme when the configuration declares none", () => {
  const dir = branchRepo(config());
  installFakePlaywright(dir, { "/ventas": {} });

  const result = run(dir);

  assert.deepEqual(result.json.visual.captures, ["capturas/FX1/ventas-mobile-light.png", "capturas/FX1/ventas-desktop-light.png"]);
});

test("--run reports axe WCAG AA violations, horizontal overflow and small touch targets as findings", () => {
  const dir = branchRepo(config({ viewports: [{ name: "mobile", width: 375, height: 812 }] }));
  installFakePlaywright(dir, {
    "/ventas": {
      overflow: true,
      smallTargets: [{ element: "button#cerrar", width: 16, height: 16 }],
      violations: [{ id: "color-contrast", impact: "serious", help: "Elements must meet minimum color contrast ratio thresholds", nodes: [{}, {}] }],
    },
  });

  const result = run(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    result.json.visual.findings.map((f) => `${f.rule} ${f.file} ${f.route} ${f.viewport} ${f.theme}`),
    [
      "ui-axe src/pages/Ventas.tsx /ventas mobile light",
      "ui-overflow src/pages/Ventas.tsx /ventas mobile light",
      "ui-touch-target src/pages/Ventas.tsx /ventas mobile light",
    ],
  );
  assert.match(result.json.visual.findings[0].message, /color-contrast \(serious, 2 elements\)/);
  assert.match(result.json.visual.findings[2].message, /button#cerrar is 16x16 px, under 24x24/);
});

test("--run lists a changed screen without a route as unmapped and still captures the rest", () => {
  const dir = branchRepo(config({ viewports: [{ name: "mobile", width: 375, height: 812 }] }), [
    "src/pages/Ventas.tsx",
    "src/pages/clientes/Lista.tsx",
    "src/pages/Stock.tsx",
  ]);
  installFakePlaywright(dir, { "/ventas": {}, "/clientes": {} });

  const result = run(dir);

  assert.equal(result.json.visual.status, "COVERED");
  assert.deepEqual(result.json.visual.unmapped, ["src/pages/Stock.tsx"]);
  assert.deepEqual(result.json.visual.captures, ["capturas/FX1/ventas-mobile-light.png", "capturas/FX1/clientes-mobile-light.png"]);
});

test("--run is uncovered, never a pass, without Playwright, without baseUrl, without a browser or without a server", () => {
  const cases = [
    ["playwright-missing", branchRepo(config()), null, {}],
    ["no-base-url", branchRepo(config({ baseUrl: undefined })), { "/ventas": {} }, {}],
    ["browser-unavailable", branchRepo(config()), { "/ventas": {} }, { FAKE_PLAYWRIGHT_NO_BROWSER: "1" }],
    ["server-unreachable", branchRepo(config()), {}, {}],
  ];
  for (const [reason, dir, pages, env] of cases) {
    if (pages) installFakePlaywright(dir, pages);

    const result = run(dir, env);

    assert.equal(result.status, 0, `${reason}: ${result.stderr}`);
    assert.equal(result.json.visual.status, "UNCOVERED", reason);
    assert.equal(result.json.visual.reason, reason);
    assert.ok(result.json.visual.message.length > 0, reason);
    assert.deepEqual(result.json.visual.captures, [], reason);
  }
});

test("--run is uncovered with the load error when Playwright is installed but fails to load", () => {
  const dir = branchRepo(config());
  installFakePlaywright(dir, { "/ventas": {} });
  write(dir, "node_modules/playwright/index.js", 'throw new Error("broken install");\n');

  const result = run(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.visual.status, "UNCOVERED");
  assert.equal(result.json.visual.reason, "playwright-broken");
  assert.match(result.json.visual.message, /broken install/);
  assert.deepEqual(result.json.visual.captures, []);
});

test("--run without .flow/ui.json is uncovered and writes nothing", () => {
  const dir = branchRepo(null);

  const result = run(dir);

  assert.equal(result.json.visual.status, "UNCOVERED");
  assert.equal(result.json.visual.reason, "no-config");
  assert.deepEqual(result.json.screens, ["src/pages/Ventas.tsx"]);
  assert.equal(fs.existsSync(path.join(dir, "capturas")), false);
});

test("--run rejects a configuration with an invalid viewport or theme, naming the key", () => {
  for (const [extra, key] of [
    [{ viewports: [{ name: "x", width: 0, height: 800 }] }, "viewports"],
    [{ themes: ["sepia"] }, "themes"],
    [{ screens: [{ file: "src/pages/Ventas.tsx" }] }, "screens"],
  ]) {
    const dir = branchRepo(config(extra));

    const result = run(dir);

    assert.equal(result.status, 1);
    assert.equal(result.json.success, false);
    assert.match(result.json.error, new RegExp(`\\.flow/ui\\.json ${key}`));
  }
});
