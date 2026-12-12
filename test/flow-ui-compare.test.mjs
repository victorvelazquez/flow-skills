import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { installFakePlaywright } from "./helpers/fake-playwright.mjs";
import { encodePng, flatPng } from "./helpers/png.mjs";
import { comparePngs, decodePng } from "../scripts/lib/ui-compare.mjs";
import { withUi } from "../scripts/lib/flow-pr-ui.mjs";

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

const WHITE = [255, 255, 255, 255];
const RED = [255, 0, 0, 255];
const white = flatPng(4, 4, WHITE);
// One pixel of sixteen changed: 6.25% of the image.
const onePixelRed = encodePng(4, 4, (x, y) => (x === 0 && y === 0 ? RED : WHITE));
const base64 = (png) => png.toString("base64");

// main with .flow/ui.json for /ventas and /clientes (one size, light), then
// branch feat/fx1 that changes only the /ventas screen.
function branchRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fuic-")));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "package.json", JSON.stringify({ dependencies: { react: "^19.0.0" } }));
  write(dir, ".gitignore", "node_modules/\n");
  write(dir, ".flow/ui.json", JSON.stringify({
    baseUrl: "http://localhost:5173",
    screens: [{ file: "src/pages/Ventas.tsx", path: "/ventas" }, { file: "src/pages/clientes/*.tsx", path: "/clientes" }],
    viewports: [{ name: "mobile", width: 375, height: 812 }],
  }));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "switch", "-q", "-c", "feat/fx1");
  write(dir, "src/pages/Ventas.tsx", "export default function Ventas() { return <main>Ventas</main>; }\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: ventas");
  return dir;
}

const approve = (dir, file, png) => write(dir, path.join("capturas", "aprobadas", file), png);

function flowUi(dir, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" });
  return { status: result.status, json: JSON.parse(result.stdout), stderr: result.stderr };
}

const run = (dir) => flowUi(dir, "--run", "--since", "main", "--unit", "FX1");
const visualFindings = (json) => json.visual.findings.filter((item) => item.rule.startsWith("ui-visual"));

test("decodePng reads 8-bit RGBA and RGB images written with every row filter", () => {
  const pixel = (x, y) => [x * 40, y * 50, (x + y) * 20, 200 + x];
  for (const alpha of [true, false]) {
    for (const filter of [0, 1, 2, 3, 4]) {
      const image = decodePng(encodePng(5, 3, pixel, { filter, alpha }));

      assert.equal(image.width, 5);
      assert.equal(image.height, 3);
      const at = (x, y) => Array.from(image.rgba.subarray((y * 5 + x) * 4, (y * 5 + x) * 4 + 4));
      assert.deepEqual(at(4, 2), [160, 100, 120, alpha ? 204 : 255], `filter ${filter}, alpha ${alpha}`);
      assert.deepEqual(at(0, 1), [0, 50, 20, alpha ? 200 : 255], `filter ${filter}, alpha ${alpha}`);
    }
  }
});

test("comparePngs ignores small color shifts and reports changed pixels and sizes", () => {
  const shifted = flatPng(4, 4, [247, 250, 255, 255]);

  assert.deepEqual(comparePngs(white, shifted), { same: true, changedShare: 0 });
  assert.deepEqual(comparePngs(white, onePixelRed), { same: false, changedShare: 0.0625 });
  assert.deepEqual(comparePngs(white, flatPng(4, 6, WHITE)), { same: false, sizeChanged: "4x4 to 4x6" });
});

test("--run marks a changed screen that differs from its approved capture, with its route, size and theme", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(onePixelRed) } });
  approve(dir, "ventas-mobile-light.png", white);

  const result = run(dir);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(visualFindings(result.json), [{
    rule: "ui-visual-change",
    file: "src/pages/Ventas.tsx",
    route: "/ventas",
    viewport: "mobile",
    theme: "light",
    message: "differs from capturas/aprobadas/ventas-mobile-light.png in 6.25% of pixels: approve it with --approve if it is the change you asked for",
  }]);
  assert.deepEqual(result.json.visual.comparison, { same: [], changed: ["capturas/FX1/ventas-mobile-light.png"], noReference: [] });
});

test("--run marks a changed size against the approved capture", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(flatPng(4, 6, WHITE)) } });
  approve(dir, "ventas-mobile-light.png", white);

  const result = run(dir);

  assert.equal(visualFindings(result.json)[0].message,
    "changed size from 4x4 to 4x6 against capturas/aprobadas/ventas-mobile-light.png: approve it with --approve if it is the change you asked for");
});

test("--run reports no visual change when the capture matches its approved one", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(white) } });
  approve(dir, "ventas-mobile-light.png", white);

  const result = run(dir);

  assert.deepEqual(visualFindings(result.json), []);
  assert.deepEqual(result.json.visual.comparison, { same: ["capturas/FX1/ventas-mobile-light.png"], changed: [], noReference: [] });
});

test("--run leaves a capture without an approved one as without reference, never the same", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(white) } });

  const result = run(dir);

  assert.deepEqual(visualFindings(result.json), []);
  assert.deepEqual(result.json.visual.comparison, { same: [], changed: [], noReference: ["capturas/FX1/ventas-mobile-light.png"] });
});

test("--run captures an untouched screen that has an approved capture and marks its change as unrequested", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(white) }, "/clientes": { png: base64(onePixelRed), overflow: true } });
  approve(dir, "ventas-mobile-light.png", white);
  approve(dir, "clientes-mobile-light.png", white);

  const result = run(dir);

  assert.deepEqual(result.json.visual.captures, ["capturas/FX1/ventas-mobile-light.png", "capturas/FX1/clientes-mobile-light.png"]);
  // The untouched screen is only compared: its overflow is not this branch's finding.
  assert.deepEqual(result.json.visual.findings, [{
    rule: "ui-visual-unrequested",
    file: "src/pages/clientes/*.tsx",
    route: "/clientes",
    viewport: "mobile",
    theme: "light",
    message: "the branch does not touch this screen, but it differs from capturas/aprobadas/clientes-mobile-light.png in 6.25% of pixels",
  }]);
});

test("--run does not open an untouched screen without an approved capture", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(white) } });

  const result = run(dir);

  assert.equal(result.json.visual.status, "COVERED");
  assert.deepEqual(result.json.visual.captures, ["capturas/FX1/ventas-mobile-light.png"]);
});

test("--approve copies the unit's captures to capturas/aprobadas/ and the next run matches them", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(onePixelRed) } });
  run(dir);

  const approved = flowUi(dir, "--approve", "--unit", "FX1");

  assert.equal(approved.status, 0, approved.stderr);
  assert.deepEqual(approved.json, { success: true, mode: "approve", unit: "FX1", approved: ["capturas/aprobadas/ventas-mobile-light.png"] });
  assert.deepEqual(fs.readFileSync(path.join(dir, "capturas/aprobadas/ventas-mobile-light.png")), onePixelRed);
  assert.deepEqual(visualFindings(run(dir).json), []);
  assert.equal(git(dir, "status", "--porcelain", "--untracked-files=all"), "");
});

test("--approve without captures fails and says how to make them", () => {
  const dir = branchRepo();

  const result = flowUi(dir, "--approve", "--unit", "FX1");

  assert.equal(result.status, 1);
  assert.deepEqual(result.json, { success: false, error: "no captures in capturas/FX1/: run /flow-ui --run first" });
  assert.equal(fs.existsSync(path.join(dir, "capturas", "aprobadas")), false);
});

test("--run and --approve refuse the unit name of the approved folder", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(white) } });

  for (const args of [["--run", "--since", "main", "--unit", "aprobadas"], ["--approve", "--unit", "aprobadas"]]) {
    const result = flowUi(dir, ...args);

    assert.equal(result.status, 1);
    assert.deepEqual(result.json, { success: false, error: 'the unit cannot be named "aprobadas": that folder holds the approved captures; pass another --unit' });
  }
});

// Windows and macOS file systems ignore case: capturas/Aprobadas is the approved folder.
test("--run and --approve refuse the approved folder name in any letter case", () => {
  const dir = branchRepo();
  installFakePlaywright(dir, { "/ventas": { png: base64(onePixelRed) } });
  approve(dir, "ventas-mobile-light.png", white);

  for (const args of [["--run", "--since", "main", "--unit", "Aprobadas"], ["--approve", "--unit", "APROBADAS"]]) {
    const result = flowUi(dir, ...args);

    assert.equal(result.status, 1);
    assert.match(result.json.error, /cannot be named "aprobadas"/);
  }
  assert.deepEqual(fs.readFileSync(path.join(dir, "capturas/aprobadas/ventas-mobile-light.png")), white);
});

test("the screens section of /flow-pr says how the captures compared with the approved ones", () => {
  const result = {
    status: "PENDING",
    unit: "FX1",
    screens: ["src/pages/Ventas.tsx"],
    visual: {
      status: "COVERED",
      captures: ["capturas/FX1/a.png", "capturas/FX1/b.png", "capturas/FX1/c.png"],
      findings: [],
      unmapped: [],
      comparison: { same: ["capturas/FX1/a.png"], changed: ["capturas/FX1/b.png"], noReference: ["capturas/FX1/c.png"] },
    },
  };

  const body = withUi("Cuerpo", result);

  assert.match(body, /\nComparación con las aprobadas: 1 iguales, 1 con cambios, 1 sin referencia\.\n/);
});
