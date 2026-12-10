/**
 * flow-check-legacy.mjs — transitional check proposals for ecosystems without a pack.
 *
 * This is the toolchain detection that the old audit command used to run directly.
 * flow-check only uses it to PROPOSE `.flow/checks.json` when no pack under
 * `packs/` recognises the project; it never decides what runs. Each ecosystem
 * moves to a pack (see docs/adr/0001-nucleo-agnostico.md) and leaves this file.
 */

import fs from "fs";
import process from "process";
import { exists, readJsonFile } from "./helpers.mjs";
import { detectTooling } from "./detect-tooling.mjs";
import { buildDotnetFormatExecution } from "./dotnet-format.mjs";

function existsGlob(pattern) {
  try {
    const files = fs.readdirSync(process.cwd());
    return files.some((f) => {
      if (pattern.startsWith("*.")) return f.endsWith(pattern.slice(1));
      return f === pattern || f.startsWith(pattern.replace("*", ""));
    });
  } catch {
    return false;
  }
}

function buildToolchain() {
  const cwd = process.cwd();
  const pkg = readJsonFile("package.json");
  const scripts = (pkg && pkg.scripts) || {};
  const deps = {
    ...(pkg && pkg.dependencies),
    ...(pkg && pkg.devDependencies),
  };

  const tooling = detectTooling(cwd);
  const dotnetTarget = tooling.dotnet?.target || null;

  const isMonorepoRoot =
    exists("pnpm-workspace.yaml") ||
    exists("turbo.json") ||
    exists("nx.json") ||
    exists("lerna.json");

  const pm = tooling.packageManager;
  const monoRun = (scriptName) => {
    if (pm === "pnpm") return `pnpm -r --if-present ${scriptName}`;
    if (pm === "yarn") return `yarn workspaces run ${scriptName}`;
    if (pm === "bun") return `bun run --filter '*' ${scriptName}`;
    return `npm run ${scriptName} --workspaces --if-present`;
  };

  const pmExec = (cmd) => {
    if (pm === "pnpm") return `pnpm exec ${cmd}`;
    if (pm === "yarn") return `yarn exec ${cmd}`;
    if (pm === "bun") return `bun x ${cmd}`;
    return `npx ${cmd}`;
  };

  // Test runner commands
  let testCommand = null;
  switch (tooling.testRunner) {
    case "vitest":
      testCommand = isMonorepoRoot
        ? monoRun("test")
        : scripts["test"] || "npx vitest run";
      break;
    case "jest":
      testCommand = isMonorepoRoot
        ? monoRun("test")
        : scripts["test"] || "npx jest --passWithNoTests";
      break;
    case "mocha":
      testCommand = isMonorepoRoot
        ? monoRun("test")
        : scripts["test"] || "npx mocha";
      break;
    case "jasmine":
      testCommand = isMonorepoRoot
        ? monoRun("test")
        : scripts["test"] || "npx jasmine";
      break;
    case "ava":
      testCommand = isMonorepoRoot
        ? monoRun("test")
        : scripts["test"] || "npx ava";
      break;
    case "cargo-test":
      testCommand = "cargo test";
      break;
    case "go-test":
      testCommand = "go test ./...";
      break;
    case "pytest":
      testCommand = "pytest";
      break;
    case "rspec":
      testCommand = "bundle exec rspec";
      break;
    case "npm-test":
      testCommand = isMonorepoRoot
        ? monoRun("test")
        : scripts["test"] || "npm test";
      break;
    case "dotnet-test":
      testCommand = dotnetTarget ? `dotnet test ${dotnetTarget}` : null;
      break;
  }

  // Linter commands
  let lintCommand = null;
  switch (tooling.linter) {
    case "eslint":
      lintCommand = isMonorepoRoot
        ? monoRun("lint")
        : scripts["lint"] || "npx eslint .";
      break;
    case "biome":
      lintCommand = isMonorepoRoot
        ? monoRun("lint")
        : scripts["lint"] || "npx biome lint .";
      break;
    case "oxlint":
      lintCommand = isMonorepoRoot
        ? monoRun("lint")
        : scripts["lint"] || "npx oxlint .";
      break;
    case "rubocop":
      lintCommand = "bundle exec rubocop";
      break;
    case "golangci-lint":
      lintCommand = "golangci-lint run";
      break;
    case "clippy":
      lintCommand = "cargo clippy -- -D warnings";
      break;
    case "ruff":
      lintCommand = "ruff check .";
      break;
    case "flake8":
      lintCommand = "flake8 .";
      break;
    case "npm-lint":
      lintCommand = isMonorepoRoot ? monoRun("lint") : "npm run lint";
      break;
  }

  // Type checker commands
  let typeChecker = null;
  let typeCommand = null;

  if (dotnetTarget) {
    typeChecker = "dotnet-build";
    typeCommand = `dotnet build ${dotnetTarget}`;
  } else if (isMonorepoRoot) {
    typeChecker = "tsc";
    typeCommand =
      scripts["typecheck"] || scripts["type-check"] || monoRun("typecheck");
  } else if (
    exists("tsconfig.json") &&
    (deps["typescript"] || existsGlob("*.ts") || existsGlob("*.tsx"))
  ) {
    typeChecker = "tsc";
    typeCommand =
      scripts["type-check"] || scripts["typecheck"] || "npx tsc --noEmit";
  } else if (deps["flow-bin"]) {
    typeChecker = "flow";
    typeCommand = "npx flow check";
  } else if (exists("mypy.ini") || exists(".mypy.ini")) {
    typeChecker = "mypy";
    typeCommand = "mypy .";
  } else if (exists("pyrightconfig.json") || deps["pyright"]) {
    typeChecker = "pyright";
    typeCommand = "pyright";
  } else if (exists("Cargo.toml")) {
    typeChecker = "cargo-check";
    typeCommand = "cargo check";
  } else if (exists("go.mod")) {
    typeChecker = "go-build";
    typeCommand = "go build ./...";
  }

  // Formatter commands
  let formatCommand = null;
  let formatFile = null;
  let formatArgs = null;
  switch (tooling.formatter) {
    case "prettier":
      formatCommand =
        scripts["format:check"] ||
        scripts["lint:format"] ||
        scripts["check:format"] ||
        (isMonorepoRoot
          ? `${pmExec('prettier --check "**/*.{ts,tsx,js,json,md}" --ignore-path .gitignore')}`
          : `${pmExec("prettier --check .")}`);
      break;
    case "biome-format":
      formatCommand = scripts["format:check"] || "npx biome format .";
      break;
    case "rustfmt":
      formatCommand = "cargo fmt -- --check";
      break;
    case "gofmt":
      formatCommand = "gofmt -l .";
      break;
    case "npm-format":
      formatCommand = scripts["format:check"] || scripts["check:format"];
      break;
    case "dotnet-format": {
      const execution = buildDotnetFormatExecution(
        dotnetTarget,
        null,
      );
      formatFile = execution?.file || null;
      formatArgs = execution?.args || null;
      formatCommand = execution?.command || null;
      break;
    }
  }

  // Coverage commands
  let coverageCommand = null;
  switch (tooling.coverage) {
    case "vitest-coverage":
      coverageCommand = isMonorepoRoot
        ? monoRun("test:cov")
        : scripts["test:coverage"] ||
          scripts["coverage"] ||
          scripts["test:cov"] ||
          "npx vitest run --coverage";
      break;
    case "jest-coverage":
      coverageCommand = isMonorepoRoot
        ? monoRun("test:cov")
        : scripts["test:coverage"] ||
          scripts["coverage"] ||
          "npx jest --coverage --passWithNoTests";
      break;
    case "go-coverage":
      coverageCommand = "go test -cover ./...";
      break;
    case "pytest-coverage":
      coverageCommand = "pytest --cov";
      break;
    case "npm-coverage":
      coverageCommand = scripts["test:coverage"] || scripts["coverage"];
      break;
  }

  // Security commands
  let securityCommand = null;
  if (tooling.security === "npm-audit") {
    if (tooling.packageManager === "yarn") {
      securityCommand = scripts["audit"] || "yarn audit --level moderate";
    } else if (tooling.packageManager === "pnpm") {
      securityCommand = scripts["audit"] || "pnpm audit --audit-level moderate";
    } else {
      securityCommand = scripts["audit"] || "npm audit --audit-level=moderate";
    }
  } else {
    switch (tooling.security) {
      case "cargo-audit":
        securityCommand = "cargo audit";
        break;
      case "pip-audit":
        securityCommand = "pip-audit";
        break;
      case "govulncheck":
        securityCommand = "govulncheck ./...";
        break;
      case "bundler-audit":
        securityCommand = "bundle exec bundler-audit check";
        break;
      case "dotnet-vulnerable":
        securityCommand = dotnetTarget
          ? `dotnet list ${dotnetTarget} package --vulnerable --include-transitive`
          : null;
        break;
      default:
        if (tooling.security === "npm-audit") {
          securityCommand = scripts["audit"] || scripts["security"];
        }
    }
  }

  return {
    testRunner: tooling.testRunner
      ? { name: tooling.testRunner, command: testCommand }
      : null,
    linter: tooling.linter
      ? { name: tooling.linter, command: lintCommand }
      : null,
    typeChecker: typeChecker
      ? { name: typeChecker, command: typeCommand }
      : null,
    formatter: tooling.formatter
      ? {
          name: tooling.formatter,
          command: formatCommand,
          file: formatFile,
          args: formatArgs,
        }
      : null,
    coverage: tooling.coverage
      ? { name: tooling.coverage, command: coverageCommand }
      : null,
    security: tooling.security
      ? { name: tooling.security, command: securityCommand }
      : null,
    packageManager: tooling.packageManager,
    framework: tooling.framework,
    dotnet: tooling.dotnet || null,
    monorepo:
      exists("pnpm-workspace.yaml") ||
      exists("turbo.json") ||
      exists("nx.json") ||
      exists("lerna.json"),
  };
}

const CHECK_IDS = [
  ["linter", "lint"],
  ["typeChecker", "typecheck"],
  ["testRunner", "test"],
  ["formatter", "format"],
  ["coverage", "coverage"],
  ["security", "security"],
];

/** Proposed checks (`{ id, command }`) from the legacy detection, in a stable order. */
export function legacyProposal() {
  const toolchain = buildToolchain();
  return CHECK_IDS.filter(([key]) => toolchain[key]?.command).map(([key, id]) => ({
    id,
    command: toolchain[key].command,
  }));
}
