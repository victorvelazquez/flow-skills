import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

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

// A committed React repo with `files`; `uiConfig` becomes .flow/ui.json when given.
function repo(files = {}, uiConfig) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fui-")));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "package.json", JSON.stringify({ dependencies: { react: "^19.0.0", "lucide-react": "^1.0.0" } }));
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  if (uiConfig) write(dir, ".flow/ui.json", JSON.stringify(uiConfig, null, 2));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

function ui(dir, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { status: result.status, json, stdout: result.stdout, stderr: result.stderr };
}

const findingsOf = (json) => json.findings.map((f) => `${f.rule} ${f.file}:${f.line}`);

test("--init proposes the detected configuration without writing it", () => {
  const dir = repo({ "src/styles/tokens.css": ":root { --brand: #0055ff; }\n", "src/locales/es.json": "{}\n" });

  const result = ui(dir, "--init");

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.written, false);
  assert.equal(result.json.nextAction, "confirm-ui-config");
  assert.deepEqual(result.json.config, {
    tokens: ["src/styles/tokens.css"],
    icons: "lucide-react",
    i18n: "src/locales",
    pendingScreens: "docs/PANTALLAS-PENDIENTES.md",
    guide: null,
  });
  assert.equal(fs.existsSync(path.join(dir, ".flow/ui.json")), false);
});

test("--init --confirm writes the configuration once and refuses to overwrite it", () => {
  const dir = repo({ "src/styles/tokens.css": ":root { --brand: #0055ff; }\n" });

  const first = ui(dir, "--init", "--confirm");
  const before = fs.readFileSync(path.join(dir, ".flow/ui.json"), "utf8");
  const second = ui(dir, "--init", "--confirm");

  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.json.written, true);
  assert.deepEqual(JSON.parse(before), first.json.config);
  assert.equal(second.status, 1);
  assert.equal(second.json.success, false);
  assert.match(second.json.error, /\.flow\/ui\.json already exists/);
  assert.equal(fs.readFileSync(path.join(dir, ".flow/ui.json"), "utf8"), before);
});

test("a raw color on a changed line is reported with file and line; a token is not", () => {
  const dir = repo(
    { "src/components/Badge.tsx": "export const Badge = () => (\n  <span />\n);\n" },
    { tokens: ["src/styles/tokens.css"] },
  );
  write(
    dir,
    "src/components/Badge.tsx",
    'export const Badge = () => (\n  <span style={{ color: "#ff0000" }} />\n  <span className="text-primary bg-[rgb(1,2,3)]" />\n);\n',
  );
  write(dir, "src/styles/tokens.css", ":root { --brand: #0055ff; }\n");

  const result = ui(dir, "--auto");

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(findingsOf(result.json), [
    "ui-raw-color src/components/Badge.tsx:2",
    "ui-raw-color src/components/Badge.tsx:3",
  ]);
});

test("without declared tokens the color rule stays off", () => {
  const dir = repo({}, { icons: "lucide-react" });
  write(dir, "src/components/Badge.tsx", 'export const Badge = () => <span style={{ color: "#ff0000" }} />;\n');

  const result = ui(dir, "--auto");

  assert.deepEqual(result.json.findings, []);
});

test("an icon from another library is reported; the configured one is not", () => {
  const dir = repo({}, { icons: "lucide-react" });
  write(
    dir,
    "src/components/Toolbar.tsx",
    'import { Save } from "lucide-react";\nimport { FaTrash } from "react-icons/fa";\nexport const Toolbar = () => null;\n',
  );

  const result = ui(dir, "--auto");

  assert.deepEqual(findingsOf(result.json), ["ui-foreign-icon src/components/Toolbar.tsx:2"]);
});

test("hand-written visible text is reported when a language file is declared; translated text is not", () => {
  const dir = repo({}, { i18n: "src/locales" });
  write(
    dir,
    "src/components/Form.tsx",
    [
      "export const Form = () => (",
      "  <form>",
      '    <input placeholder="Buscar" />',
      "    <button>Guardar</button>",
      '    <button aria-label={t("close")}>{t("save")}</button>',
      "  </form>",
      ");",
      "",
    ].join("\n"),
  );

  const result = ui(dir, "--auto");

  assert.deepEqual(findingsOf(result.json), [
    "ui-hardcoded-text src/components/Form.tsx:3",
    "ui-hardcoded-text src/components/Form.tsx:4",
  ]);
});

test("changed screens are listed once in the default pending-screens file", () => {
  const dir = repo({}, { icons: "lucide-react" });
  write(dir, "src/pages/Clients.tsx", "export default function Clients() { return null; }\n");

  const first = ui(dir, "--auto");
  const second = ui(dir, "--auto");
  const pending = fs.readFileSync(path.join(dir, "docs/PANTALLAS-PENDIENTES.md"), "utf8");

  assert.deepEqual(first.json.pendingScreens, { path: "docs/PANTALLAS-PENDIENTES.md", added: ["src/pages/Clients.tsx"] });
  assert.deepEqual(second.json.pendingScreens.added, []);
  assert.equal(pending.split("`src/pages/Clients.tsx`").length - 1, 1);
});

test("the pending-screens file is the one the configuration names", () => {
  const dir = repo({}, { pendingScreens: "docs/ui/pending.md" });
  write(dir, "src/pages/Clients.tsx", "export default function Clients() { return null; }\n");

  const result = ui(dir, "--auto");

  assert.equal(result.json.pendingScreens.path, "docs/ui/pending.md");
  assert.match(fs.readFileSync(path.join(dir, "docs/ui/pending.md"), "utf8"), /`src\/pages\/Clients\.tsx`/);
  assert.equal(fs.existsSync(path.join(dir, "docs/PANTALLAS-PENDIENTES.md")), false);
});

test("a guide that is not a path is ignored, like any mistyped key", () => {
  const dir = repo({}, { guide: 5 });
  write(dir, "src/pages/Clients.tsx", "export default function Clients() { return null; }\n");

  const result = ui(dir, "--auto");

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.mode, "baseline");
  assert.equal(result.json.uiGuidePath, null);
});

test("without .flow/ui.json --auto keeps its previous result and writes nothing", () => {
  const dir = repo();
  write(dir, "src/pages/Clients.tsx", "export default function Clients() { return <b>Hola</b>; }\n");

  const result = ui(dir, "--auto");

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.json.nextAction, "llm-review");
  assert.deepEqual(result.json.screens, ["src/pages/Clients.tsx"]);
  assert.deepEqual(result.json.uiConfig, { path: ".flow/ui.json", present: false });
  assert.deepEqual(result.json.findings, []);
  assert.equal(result.json.pendingScreens, null);
  assert.equal(fs.existsSync(path.join(dir, "docs/PANTALLAS-PENDIENTES.md")), false);
});

test("the skills name /flow-ui, not /flow-refactor, as the design-system drift detector", () => {
  const flowUi = fs.readFileSync(path.join(root, "skills/flow-ui/SKILL.md"), "utf8");
  const designSystem = fs.readFileSync(path.join(root, "skills/ui-design-system/SKILL.md"), "utf8");
  const skills = fs.readdirSync(path.join(root, "skills")).map((name) =>
    fs.readFileSync(path.join(root, "skills", name, "SKILL.md"), "utf8"),
  );

  assert.match(flowUi, /\.flow\/ui\.json/);
  assert.match(flowUi, /--init --confirm/);
  assert.match(flowUi, /ui-raw-color/);
  assert.match(designSystem, /\| `\/flow-ui` \|[^\n]*design-system drift/);
  for (const text of skills) assert.doesNotMatch(text, /flow-refactor(?![^\n.]*\bnot\b)[^\n.]*\bdetects?\b[^\n.]*design-system drift/i);
});

test("flow-ui points to ui-design-system for the base rules instead of repeating them", () => {
  const flowUi = fs.readFileSync(path.join(root, "skills/flow-ui/SKILL.md"), "utf8");
  const repeatedBaseRules = [
    "- focus visibility",
    "- keyboard usability in critical flows",
    "- no color-only meaning",
    "- layout remains usable at supported widths",
    "- visible labels\n",
    "- visible labels for fields",
    "- required states must exist where applicable",
    "- responsive usability is mandatory",
    "- accessibility minimums are mandatory",
  ];
  const ownRules = [
    "never approve on your own",
    "never a pass",
    "- restricted/no-permission",
    "- no placeholder-as-label misuse",
    "- one clear primary action per view",
    "- destructive actions must be explicit",
  ];

  assert.match(flowUi, /`\.\.\/ui-design-system\/SKILL\.md`/);
  for (const rule of repeatedBaseRules) assert.ok(!flowUi.includes(rule), `flow-ui still repeats: ${rule.trim()}`);
  for (const rule of ownRules) assert.ok(flowUi.includes(rule), `flow-ui lost its own rule: ${rule}`);
});

test("every base UI rule flow-ui delegates is written in ui-design-system", () => {
  const designSystem = fs.readFileSync(path.join(root, "skills/ui-design-system/SKILL.md"), "utf8");
  const delegatedRules = [
    /\| \*\*Loading\*\* \|/,
    /\| \*\*Empty\*\* \|/,
    /\| \*\*Error\*\* \|/,
    /\| \*\*Success\*\* \|/,
    /reachable via `Tab`/,
    /Focus indicator always visible/,
    /Form fields have a visible `<label>` associated with them/,
    /Color never the sole indicator/,
    /No horizontal scroll/,
    /Content never overlaps or clips/,
  ];

  for (const rule of delegatedRules) assert.match(designSystem, rule, `ui-design-system lacks delegated rule ${rule}`);
});
