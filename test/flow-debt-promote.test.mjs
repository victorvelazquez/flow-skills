import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Black-box tests for `flow-debt prepare-promote`: the agent writes the roadmap row, the script only checks it and
// moves the debt item to `promoted` with that row ID. Every rejection must leave .flow/debt/backlog.json byte-identical.
const script = fileURLToPath(new URL("../scripts/flow-debt.mjs", import.meta.url));
const SCHEMA = "flow-debt-cli/v1";

const draft = (title) => ({
  schema: "flow-debt-draft/v1",
  title,
  problem: "The current behavior is unclear when a retry is requested.",
  priority: "p2",
  severity: "medium",
  scope: ["scripts/example.mjs"],
  acceptanceCriteria: ["Document the retry outcome."],
  verification: ["Read the documented retry outcome."],
  producer: { kind: "manual", reference: "local-observation" },
  evidence: [{ reference: "manual:local-observation", summary: "Observed behavior needs documentation." }],
});

function run(root, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8", shell: false });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, json: JSON.parse(result.stdout) };
}

const ROW = (id) => `| ${id} | Something | Visible | — | Pendiente | Notes | — |`;
const roadmap = (root, ...ids) => {
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "docs", "ROADMAP.md"),
    ["# Roadmap", "", "| ID | Entrega | Resultado visible | Depende de | Estado | Notas | Ficha |", "|---|---|---|---|---|---|---|", ...ids.map(ROW), ""].join("\n"),
  );
};
const backlogPath = (root) => path.join(root, ".flow", "debt", "backlog.json");
const backlogBytes = (root) => fs.readFileSync(backlogPath(root));
const items = (root) => JSON.parse(backlogBytes(root).toString("utf8")).items;

function apply(root, ...prepareArgs) {
  const prepared = run(root, ...prepareArgs);
  assert.equal(prepared.status, 0, prepared.stdout);
  return run(root, "execute", "--handle", prepared.json.preparation, "--host-approval", "approved");
}

function fixture(t, titles = ["Debt one"]) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-debt-promote-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const init = spawnSync("git", ["init", "-q"], { cwd: root, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  const created = apply(root, "prepare-create", "--draft-json", JSON.stringify(titles.map(draft)));
  assert.equal(created.json.status, "completed");
  const ids = items(root).map((item) => item.id);
  return { root, ids, id: ids[0] };
}

const failure = (code, message) => ({ schema: SCHEMA, ok: false, code, message });

function assertRejected(root, args, code, message) {
  const before = backlogBytes(root);
  const result = run(root, ...args);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.deepEqual(result.json, failure(code, message));
  assert.ok(backlogBytes(root).equals(before), "backlog.json must stay byte-identical");
}

test("prepare-promote + execute moves a pending item to promoted with the roadmap row ID", (t) => {
  const { root, id } = fixture(t);
  roadmap(root, "FS1", "FS99");
  const prepared = run(root, "prepare-promote", "--id", id, "--row", "FS99");
  assert.equal(prepared.status, 0);
  assert.equal(prepared.stderr, "");
  assert.deepEqual(Object.keys(prepared.json), ["schema", "ok", "operation", "transition", "preparation"]);
  assert.deepEqual({ ...prepared.json, preparation: "x" }, { schema: SCHEMA, ok: true, operation: "prepare", transition: "promote", preparation: "x" });

  const executed = run(root, "execute", "--handle", prepared.json.preparation, "--host-approval", "approved");
  assert.equal(executed.status, 0);
  assert.deepEqual(executed.json, { schema: SCHEMA, ok: true, operation: "execute", transition: "promote", status: "completed" });
  const [item] = items(root);
  assert.deepEqual(Object.keys(item).sort(), ["draft", "id", "roadmapId", "status"]);
  assert.equal(item.status, "promoted");
  assert.equal(item.roadmapId, "FS99");

  const replay = run(root, "execute", "--handle", prepared.json.preparation, "--host-approval", "approved");
  assert.deepEqual(replay.json, { schema: SCHEMA, ok: true, operation: "execute", transition: "promote", status: "already-applied" });
  const recovered = run(root, "recover", "--handle", prepared.json.preparation);
  assert.deepEqual(recovered.json, { schema: SCHEMA, ok: true, operation: "recover", transition: "promote", status: "already-applied" });

  const shown = run(root, "show", "--id", id);
  assert.equal(shown.json.item.roadmapId, "FS99");
  assert.equal(shown.json.item.status, "promoted");
});

test("list --status promoted selects only promoted items; the default pending list excludes them", (t) => {
  const { root, ids } = fixture(t, ["Debt one", "Debt two"]);
  roadmap(root, "FS99");
  assert.equal(apply(root, "prepare-promote", "--id", ids[0], "--row", "FS99").json.status, "completed");

  const promoted = run(root, "list", "--status", "promoted");
  assert.equal(promoted.status, 0);
  assert.equal(promoted.json.status, "promoted");
  assert.equal(promoted.json.totalCount, 2);
  assert.equal(promoted.json.selectedCount, 1);
  assert.deepEqual(promoted.json.items.map((item) => [item.id, item.status, item.roadmapId]), [[ids[0], "promoted", "FS99"]]);

  const pending = run(root, "list");
  assert.deepEqual(pending.json.items.map((item) => item.id), [ids[1]]);
  assert.equal(run(root, "list", "--status", "all").json.selectedCount, 2);
});

test("promoting again to the same row is already-applied; to another row it is rejected without a write", (t) => {
  const { root, id } = fixture(t);
  roadmap(root, "FS99", "FS100");
  assert.equal(apply(root, "prepare-promote", "--id", id, "--row", "FS99").json.status, "completed");
  const before = backlogBytes(root);
  assert.equal(apply(root, "prepare-promote", "--id", id, "--row", "FS99").json.status, "already-applied");
  assert.ok(backlogBytes(root).equals(before));
  assertRejected(root, ["prepare-promote", "--id", id, "--row", "FS100"], "invalid_promotion", "debt item cannot be promoted");
});

test("done and archived items cannot be promoted", (t) => {
  const { root, ids } = fixture(t, ["Debt one", "Debt two"]);
  roadmap(root, "FS99");
  assert.equal(apply(root, "prepare-done", "--id", ids[0]).json.status, "completed");
  assert.equal(apply(root, "prepare-done", "--id", ids[1]).json.status, "completed");
  assert.equal(apply(root, "prepare-archive", "--id", ids[1]).json.status, "completed");
  assertRejected(root, ["prepare-promote", "--id", ids[0], "--row", "FS99"], "invalid_promotion", "debt item cannot be promoted");
  assertRejected(root, ["prepare-promote", "--id", ids[1], "--row", "FS99"], "invalid_promotion", "debt item cannot be promoted");
});

test("a missing docs/ROADMAP.md or a missing row is roadmap_row_not_found and writes nothing", (t) => {
  const { root, id } = fixture(t);
  const args = ["prepare-promote", "--id", id, "--row", "FS99"];
  assertRejected(root, args, "roadmap_row_not_found", "roadmap row not found");

  roadmap(root, "FS9", "FS990", "FS99x");
  fs.appendFileSync(path.join(root, "docs", "ROADMAP.md"), "Text | FS99 | not a row start\n  | FS99 | indented\n");
  assertRejected(root, args, "roadmap_row_not_found", "roadmap row not found");
});

test("an unknown debt id is not_found and writes nothing", (t) => {
  const { root } = fixture(t);
  roadmap(root, "FS99");
  assertRejected(root, ["prepare-promote", "--id", "debt-missing-0123456789abcdef", "--row", "FS99"], "not_found", "debt item not found");
});

test("a row removed between prepare and execute is not promoted: execute reports stale and writes nothing", (t) => {
  const { root, id } = fixture(t);
  roadmap(root, "FS99");
  const prepared = run(root, "prepare-promote", "--id", id, "--row", "FS99");
  assert.equal(prepared.status, 0);
  roadmap(root, "FS1");
  const before = backlogBytes(root);
  const executed = run(root, "execute", "--handle", prepared.json.preparation, "--host-approval", "approved");
  assert.deepEqual(executed.json, { schema: SCHEMA, ok: true, operation: "execute", transition: "promote", status: "stale" });
  assert.ok(backlogBytes(root).equals(before));
  const recovered = run(root, "recover", "--handle", prepared.json.preparation);
  assert.deepEqual(recovered.json, { schema: SCHEMA, ok: true, operation: "recover", transition: "promote", status: "unknown" });
});

test("invalid row IDs and malformed prepare-promote arguments are invalid_arguments and write nothing", (t) => {
  const { root, id } = fixture(t);
  roadmap(root, "FS99");
  for (const args of [
    ["prepare-promote", "--id", id, "--row", "9FS"],
    ["prepare-promote", "--id", id, "--row", "FS 99"],
    ["prepare-promote", "--id", id, "--row", "FS|99"],
    ["prepare-promote", "--id", id, "--row", ""],
    ["prepare-promote", "--id", id, "--row", "--x"],
    ["prepare-promote", "--id", id],
    ["prepare-promote", "--row", "FS99", "--id", id],
    ["prepare-promote", "--id", "not-an-id", "--row", "FS99"],
    ["prepare-promote", "--id", id, "--row", "FS99", "extra"],
  ]) {
    assertRejected(root, args, "invalid_arguments", "invalid arguments");
  }
  for (const valid of ["F", "FS22b", "a.b_c-1"]) {
    roadmap(root, valid);
    assert.equal(run(root, "prepare-promote", "--id", id, "--row", valid).status, 0, valid);
  }
});

test("a hand-edited backlog with roadmapId on a non-promoted item, or promoted without it, is rejected", (t) => {
  const { root } = fixture(t);
  const original = JSON.parse(backlogBytes(root).toString("utf8"));
  const [item] = original.items;
  for (const bad of [
    { ...item, roadmapId: "FS99" },
    { ...item, status: "promoted" },
    { ...item, status: "promoted", roadmapId: "9bad" },
  ]) {
    fs.writeFileSync(backlogPath(root), `${JSON.stringify({ ...original, items: [bad] }, null, 2)}\n`);
    const listed = run(root, "list");
    assert.equal(listed.status, 1);
    assert.deepEqual(listed.json, failure("store_unavailable", "debt store unavailable"));
  }
});

test("preserved: list --status done|all and prepare-done/archive keep working without a roadmap", (t) => {
  const { root, id } = fixture(t);
  assert.equal(apply(root, "prepare-done", "--id", id).json.status, "completed");
  assert.deepEqual(Object.keys(items(root)[0]).sort(), ["draft", "id", "status"]);
  assert.equal(run(root, "list", "--status", "done").json.selectedCount, 1);
  assert.equal(apply(root, "prepare-archive", "--id", id).json.status, "completed");
  assert.equal(run(root, "list", "--status", "all").json.items[0].status, "archived");
  assertRejected(root, ["list", "--status", "bogus"], "invalid_arguments", "invalid arguments");
  // Unchanged base output for an illegal done transition (promote has its own code).
  assertRejected(root, ["prepare-done", "--id", id], "store_unavailable", "debt store unavailable");
});

test("a row ID never matches a longer ID or regex-like text", (t) => {
  const { root, id } = fixture(t);
  roadmap(root, "FS22", "FS2a1");
  for (const row of ["FS2", "FS2.1", "FS."])
    assertRejected(root, ["prepare-promote", "--id", id, "--row", row], "roadmap_row_not_found", "roadmap row not found");
});
