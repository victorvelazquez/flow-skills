import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS58: `scripts/flow-build.mjs --context` describes the project /flow-build documents: ORM, Docker, CI,
// AI config files and directory layout, in JSON.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-build.mjs");

function project(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-build-context-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

function run(cwd, args) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
}

test("--context reports the ORM, Docker, CI, AI config and directory layout", (t) => {
  const root = project(t, {
    "package.json": JSON.stringify({ dependencies: { typeorm: "1.0.0" } }),
    Dockerfile: "FROM node\n",
    ".github/workflows/ci.yml": "on: push\n",
    "CLAUDE.md": "# rules\n",
    "src/components/.keep": "",
    "src/pages/.keep": "",
  });

  const result = run(root, ["--context"]);

  assert.equal(result.status, 0, result.stderr);
  const context = JSON.parse(result.stdout);
  assert.equal(context.orm, "typeorm");
  assert.equal(context.ormSchemaFile, null);
  assert.deepEqual([context.hasDocker, context.dockerFiles], [true, ["Dockerfile"]]);
  assert.deepEqual([context.hasCIConfig, context.ciConfigFile], [true, ".github/workflows"]);
  assert.deepEqual(context.aiConfigFiles, ["CLAUDE.md"]);
  assert.deepEqual(context.directoryStructure, {
    topLevelDirs: ["src"],
    srcDirs: ["src/components", "src/pages"],
  });
  assert.equal(context.isExistingProject, true);
  assert.deepEqual(context.auditData, { exists: false, path: null });
  assert.equal(context.cwd, root.replace(/\\/g, "/"));
});

test("--context finds a Prisma schema and reports an empty project as new", (t) => {
  const root = project(t, { "prisma/schema.prisma": "model User { id Int @id }\n" });

  const context = JSON.parse(run(root, ["--context"]).stdout);

  assert.deepEqual([context.orm, context.ormSchemaFile], ["prisma", "prisma/schema.prisma"]);
  assert.deepEqual([context.hasDocker, context.hasCIConfig, context.aiConfigFiles], [false, false, []]);
  assert.equal(context.suggestedScope, "new");
  assert.equal(context.cacheFile, null);
});

test("without a mode it prints the usage and exits 1", (t) => {
  const root = project(t, {});

  const result = run(root, []);

  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^Usage: node flow-build\.mjs --detect \| --phase-files \| --context/);
});
