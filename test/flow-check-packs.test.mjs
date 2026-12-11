import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { classifyFiles, loadPacks, scanAddedLines, scanRemovedLines, validatePack } from "../scripts/lib/flow-check-packs.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const packsDir = path.join(root, "packs");

test("every pack is valid data and each pattern detects its example and ignores the other", () => {
  const files = fs.readdirSync(packsDir).filter((name) => name.endsWith(".json"));
  assert.ok(files.includes("node.json"));
  for (const file of files) {
    const pack = JSON.parse(fs.readFileSync(path.join(packsDir, file), "utf8"));
    assert.deepEqual(validatePack(pack), [], file);
    assert.equal(`${pack.id}.json`, file);
    assert.ok(pack.patterns.length > 0, `${file} has no patterns`);
    for (const pattern of pack.patterns) {
      assert.match(pattern.checklist, /^\d+\.\d+$/, `${pack.id}/${pattern.id} checklist`);
      const file = pattern.examples.file ?? "x.js";
      const scan = pattern.lines === "removed" ? scanRemovedLines : scanAddedLines;
      const detected = scan([pack], { [file]: [[1, pattern.examples.detect]] });
      assert.ok(detected.some((finding) => finding.pattern === pattern.id), `${pack.id}/${pattern.id} misses its detect example`);
      const ignored = scan([pack], { [file]: [[1, pattern.examples.ignore]] });
      assert.equal(ignored.some((finding) => finding.pattern === pattern.id), false, `${pack.id}/${pattern.id} flags its ignore example`);
    }
    for (const pattern of pack.review?.patterns ?? []) {
      assert.match(pattern.checklist, /^\d+\.\d+$/, `${pack.id}/review/${pattern.id} checklist`);
      const reviewPack = { ...pack, patterns: pack.review.patterns };
      const detected = scanAddedLines([reviewPack], { "x.js": [[1, pattern.examples.detect]] });
      assert.ok(detected.some((finding) => finding.pattern === pattern.id), `${pack.id}/review/${pattern.id} misses its detect example`);
      const ignored = scanAddedLines([reviewPack], { "x.js": [[1, pattern.examples.ignore]] });
      assert.equal(ignored.some((finding) => finding.pattern === pattern.id), false, `${pack.id}/review/${pattern.id} flags its ignore example`);
    }
  }
});

// FS30a: risky SQL in the files the pack declares as migrations.
const MIGRATION_RULES = [
  ["migration-drop", 'ALTER TABLE "User" DROP COLUMN "email";'],
  ["migration-rename", 'ALTER TABLE "User" RENAME COLUMN "name" TO "fullName";'],
  ["migration-type-change", 'ALTER TABLE "User" ALTER COLUMN "age" SET DATA TYPE BIGINT;'],
  ["migration-not-null-without-default", 'ALTER TABLE "User" ADD COLUMN "name" TEXT NOT NULL;'],
  ["migration-delete-without-where", 'DELETE FROM "Session";'],
  ["migration-update-without-where", 'UPDATE "User" SET "active" = false;'],
];
const nodePack = () => loadPacks().find((pack) => pack.id === "node");
const migrationFile = "prisma/migrations/20261211_init/migration.sql";

test("the node pack flags each risky statement in a migration as a 7.1 warning", () => {
  for (const [id, line] of MIGRATION_RULES) {
    const findings = scanAddedLines([nodePack()], { [migrationFile]: [[3, line]] });
    assert.deepEqual(
      findings.map(({ pattern, checklist, severity, file, line: at }) => ({ pattern, checklist, severity, file, line: at })),
      [{ pattern: id, checklist: "7.1", severity: "warning", file: migrationFile, line: 3 }],
      id,
    );
  }
});

test("safe migration statements, SQL comments and SQL outside the migrations are not flagged", () => {
  const safe = [
    'ALTER TABLE "User" ADD COLUMN "name" TEXT NOT NULL DEFAULT \'\';',
    'ALTER TABLE "Post" DROP CONSTRAINT "Post_authorId_fkey";',
    'DROP INDEX "User_email_key";',
    'DELETE FROM "Session" WHERE "expiresAt" < now();',
    'UPDATE "User" SET "active" = false WHERE "id" = 1;',
    '"id" TEXT NOT NULL,',
    'CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE',
    "-- DROP TABLE \"User\";",
  ];
  const lines = safe.map((text, index) => [index + 1, text]);
  assert.deepEqual(scanAddedLines([nodePack()], { [migrationFile]: lines }), []);
  const outside = MIGRATION_RULES.map(([, text], index) => [index + 1, text]);
  assert.deepEqual(scanAddedLines([nodePack()], { "scripts/reset.sql": outside, "src/db.js": outside }), []);
});

test("realistic Prisma, MySQL and SQL Server migration lines are flagged and safe ones are not", () => {
  const lines = [
    "-- DropForeignKey",
    'ALTER TABLE "Post" DROP CONSTRAINT "Post_authorId_fkey";',
    'DROP COLUMN "x",',
    'ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL,',
    '"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,',
    'alter table "user" drop column "email";',
    'ALTER TABLE "new_User" RENAME TO "User";',
    'ALTER TABLE "User" ALTER COLUMN "name" SET NOT NULL;',
    "ALTER TABLE `User` MODIFY `age` BIGINT NOT NULL DEFAULT 0;",
    "ALTER TABLE [User] ALTER COLUMN [age] BIGINT NOT NULL;",
    "ALTER TABLE `User` CHANGE `age` `years` INTEGER NOT NULL DEFAULT 0;",
    'ALTER TABLE "User" ALTER COLUMN "age" DROP DEFAULT;',
  ].map((text, index) => [index + 1, text]);
  const hits = scanAddedLines([nodePack()], { [migrationFile]: lines })
    .map((finding) => [finding.line, finding.pattern])
    .sort(([a], [b]) => a - b);
  assert.deepEqual(hits, [
    [3, "migration-drop"],
    [4, "migration-not-null-without-default"],
    [6, "migration-drop"],
    [7, "migration-rename"],
    [8, "migration-not-null-without-default"],
    [9, "migration-type-change"],
    [10, "migration-type-change"],
    [11, "migration-type-change"],
  ]);
});

// FS30b: lines a branch removes or changes in the files the pack declares as contracts.
const CONTRACT_RULES = [
  ["contract-schema-field", "packages/schemas/src/user.ts", "  email: z.string().email(),"],
  ["contract-schema-field", "apps/api/src/users/user.schema.ts", "  \"name\"?: z.string(),"],
  ["contract-route", "apps/api/src/users/users.controller.ts", "  @Get(\":id\")"],
  ["contract-route", "apps/api/src/users/users.controller.ts", "@Controller(\"users\")"],
  ["contract-export", "packages/schemas/src/index.ts", "export * from \"./user\";"],
  ["contract-export", "packages/ui/index.ts", "export { Button } from \"./button\";"],
  ["contract-package-exports", "packages/schemas/package.json", "    \"./user\": \"./dist/user.js\","],
  ["contract-package-exports", "package.json", "  \"exports\": {"],
  ["contract-openapi", "docs/openapi.yaml", "  /users/{id}:"],
  ["contract-openapi", "apps/api/swagger.json", "        \"required\": [\"email\"],"],
];

test("the node pack flags each removed or changed contract line as a warning", () => {
  for (const [id, file, text] of CONTRACT_RULES) {
    const findings = scanRemovedLines([nodePack()], { [file]: [[7, text]] });
    assert.deepEqual(
      findings.map(({ pattern, severity, file: at, line }) => ({ pattern, severity, file: at, line })),
      [{ pattern: id, severity: "warning", file, line: 7 }],
      `${id} in ${file}`,
    );
  }
});

test("added contract lines, removed lines outside the contracts and unrelated removed lines are not flagged", () => {
  for (const [, file, text] of CONTRACT_RULES) assert.deepEqual(scanAddedLines([nodePack()], { [file]: [[1, text]] }), [], file);
  const outside = CONTRACT_RULES.map(([, , text], index) => [index + 1, text]);
  assert.deepEqual(scanRemovedLines([nodePack()], { "apps/web/src/form.ts": outside, "src/users.service.ts": outside }), []);
  assert.deepEqual(
    scanRemovedLines([nodePack()], {
      "packages/schemas/src/user.ts": [[1, "// the user schema"], [2, "const max = 3;"]],
      "apps/api/src/users/users.controller.ts": [[1, "  constructor(private readonly users: UsersService) {}"]],
      "packages/schemas/package.json": [[1, "  \"version\": \"1.2.0\","]],
      "apps/api/package.json": [[1, "    \"zod\": \"^3.0.0\","]],
    }),
    [],
  );
  assert.deepEqual(scanRemovedLines([nodePack()], { [migrationFile]: MIGRATION_RULES.map(([, text], index) => [index + 1, text]) }), []);
});

test("a pattern reads added or removed lines and may narrow its files with paths", () => {
  const node = nodePack();
  const [first] = node.patterns;
  assert.notDeepEqual(validatePack({ ...node, patterns: [{ ...first, lines: "changed" }] }), []);
  assert.notDeepEqual(validatePack({ ...node, patterns: [{ ...first, paths: "*.sql" }] }), []);
  assert.deepEqual(validatePack({ ...node, patterns: [{ ...first, lines: "removed", paths: ["*.sql"] }] }), []);
  const migrationDrop = node.patterns.find((pattern) => pattern.id === "migration-drop");
  const pack = { ...node, patterns: [{ ...migrationDrop, lines: "removed", paths: ["**/prisma/**"] }] };
  const drop = [[1, migrationDrop.examples.detect]];
  assert.deepEqual(scanAddedLines([pack], { [migrationFile]: drop }), []);
  assert.equal(scanRemovedLines([pack], { [migrationFile]: drop }).length, 1);
  assert.deepEqual(scanRemovedLines([pack], { "migrations/1/up.sql": drop }), []);
});

test("a pattern class must be a known file class and its examples may name their file", () => {
  const node = nodePack();
  const [first] = node.patterns;
  assert.notDeepEqual(validatePack({ ...node, patterns: [{ ...first, class: "schemas" }] }), []);
  assert.notDeepEqual(validatePack({ ...node, patterns: [{ ...first, examples: { ...first.examples, file: 3 } }] }), []);
  assert.deepEqual(validatePack({ ...node, patterns: [{ ...first, class: "migrations" }] }), []);
});

test("validatePack rejects malformed packs", () => {
  assert.notDeepEqual(validatePack({}), []);
  const [node] = loadPacks().filter((pack) => pack.id === "node");
  const broken = structuredClone(node);
  delete broken.patterns[0].examples.ignore;
  assert.notDeepEqual(validatePack(broken), []);
  const badRegex = structuredClone(node);
  badRegex.patterns[0].regex = "(";
  assert.notDeepEqual(validatePack(badRegex), []);
});

test("the review section is optional, and a malformed one is rejected", () => {
  const [node] = loadPacks().filter((pack) => pack.id === "node");
  const without = structuredClone(node);
  delete without.review;
  assert.deepEqual(validatePack(without), []);
  const breakages = [
    (review) => (review.files.docs = "*.md"),
    (review) => delete review.codeExtensions,
    (review) => (review.blocks = ["three"]),
    (review) => (review.highRisk[0] = { id: "auth" }),
    (review) => (review.highRisk[1].fileClass = "sources"),
    (review) => delete review.highRisk[0].globs,
    (review) => (review.patterns[0].regex = "("),
    (review) => delete review.patterns[0].examples.detect,
  ];
  for (const breakage of breakages) {
    const broken = structuredClone(node);
    breakage(broken.review);
    assert.notDeepEqual(validatePack(broken), [], String(breakage));
  }
  assert.notDeepEqual(validatePack({ ...node, review: [] }), []);
});

test("patterns skip generated files and files outside their extensions", () => {
  const [node] = loadPacks().filter((pack) => pack.id === "node");
  const pattern = node.patterns.find((entry) => entry.severity === "error");
  const lines = [[1, pattern.examples.detect]];
  assert.deepEqual(scanAddedLines([node], { "dist/a.js": lines, "notes.md": lines }), []);
});

test("classifyFiles uses only the pack data", () => {
  const packs = loadPacks();
  const classes = classifyFiles(packs, ["package.json", "pnpm-lock.yaml", "src/a.ts", "prisma/migrations/1/migration.sql", "dist/x.js", "a.min.js"]);
  assert.deepEqual(classes.manifests, ["package.json"]);
  assert.deepEqual(classes.lockfiles, ["pnpm-lock.yaml"]);
  assert.deepEqual(classes.migrations, ["prisma/migrations/1/migration.sql"]);
  assert.deepEqual(classes.generated, ["dist/x.js", "a.min.js"]);
});

test("the engine and the core name no language or tool", () => {
  const banned = /\b(node|npm|pnpm|yarn|bun|eslint|prettier|tsc|typescript|dotnet|python|pytest|cargo|golang|ruby)\b/i;
  for (const file of ["scripts/flow-check.mjs", "scripts/lib/flow-check-packs.mjs", "scripts/flow-review.mjs", "scripts/lib/git-scope.mjs"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const hit = source.split("\n").findIndex((line) => !line.startsWith("#!") && banned.test(line.replace(/["'`]node:[a-z_/]+["'`]/g, "").replace(/process\.execPath/g, "")));
    assert.equal(hit, -1, `${file}:${hit + 1} names a language or tool`);
  }
});
