import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// npm publishes only what `files` lists, while the tests run from the checkout, so a module missing from `files`
// passes every other test and only breaks the installed package.
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const SOURCE_DIRS = ["scripts", "core", "hosts"];
const RELATIVE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

function moduleFilesUnder(dir) {
  return readdirSync(path.join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(mjs|js)$/.test(entry.name))
    .map((entry) => path.relative(repoRoot, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep).join("/"));
}

function relativeImportsOf(file) {
  const source = readFileSync(path.join(repoRoot, file), "utf8");
  return [...source.matchAll(RELATIVE_IMPORT)].map(([, specifier]) =>
    path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)),
  );
}

function isPublished(file, filesEntries) {
  return filesEntries.some((entry) => (entry.endsWith("/**") ? file.startsWith(entry.slice(0, -2)) : file === entry));
}

test("every relative import of scripts/, core/ and hosts/ points at a file package.json publishes", () => {
  const { files } = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  const imports = SOURCE_DIRS.flatMap(moduleFilesUnder).flatMap((importer) =>
    relativeImportsOf(importer).map((target) => ({ importer, target })),
  );

  const unpublished = imports.filter(({ target }) => !isPublished(target, files));

  assert.ok(imports.length > 0, "no relative import was found; the scan is broken");
  assert.deepEqual(
    unpublished.map(({ importer, target }) => `${importer} -> ${target}`),
    [],
    "add these targets to `files` in package.json",
  );
});

test("the published scripts include the temp-root module /flow-pr imports", () => {
  const { files } = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));

  assert.ok(files.includes("scripts/lib/flow-pr-temp.mjs"));
});
