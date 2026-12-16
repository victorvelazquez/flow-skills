import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS58: scripts/flow-request.mjs previews a contract request and delivers it to a configured local repository;
// delivery to another repository needs the host approval.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-request.mjs");
const REQUEST = JSON.stringify({ title: "Add field", body: "Expose `total`." });

function gitRepo(t, prefix) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const init = spawnSync("git", ["init", "-q"], { cwd: root, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  return root;
}

function requesterWithTarget(t, targetPath) {
  const requester = gitRepo(t, "flow-request-from-");
  fs.mkdirSync(path.join(requester, ".flow"));
  fs.writeFileSync(
    path.join(requester, ".flow", "contract-targets.json"),
    JSON.stringify({ schema: "flow-contract-targets/v1", targets: { api: { path: targetPath } } }),
  );
  return requester;
}

function run(cwd, args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

function inbox(root) {
  const directory = path.join(root, ".flow", "inbox");
  return fs.existsSync(directory) ? fs.readdirSync(directory) : [];
}

test("execute to another repository without approval is refused and writes nothing", (t) => {
  const target = gitRepo(t, "flow-request-to-");
  const requester = requesterWithTarget(t, target);

  const result = run(requester, ["execute", "--target", "api", "--request-json", REQUEST]);

  assert.equal(result.status, 1);
  assert.deepEqual(result.json, {
    schema: "flow-contract-request/v1",
    ok: false,
    operation: "execute",
    reason: "approval-required",
    target: "api",
  });
  assert.deepEqual(inbox(target), []);
});

test("preview reports a cross-repository delivery and writes nothing", (t) => {
  const target = gitRepo(t, "flow-request-to-");
  const requester = requesterWithTarget(t, target);

  const result = run(requester, ["preview", "--target", "api", "--request-json", REQUEST]);

  assert.equal(result.status, 0);
  assert.equal(result.json.delivery, "target");
  assert.equal(result.json.crossRepository, true);
  assert.deepEqual(result.json.record.request, JSON.parse(REQUEST));
  assert.deepEqual(inbox(target), []);
});

test("approved execute writes the record once into the target inbox", (t) => {
  const target = gitRepo(t, "flow-request-to-");
  const requester = requesterWithTarget(t, target);
  const args = ["execute", "--target", "api", "--request-json", REQUEST, "--host-approval", "approved"];

  const first = run(requester, args);
  const second = run(requester, args);

  assert.equal(first.status, 0);
  assert.equal(first.json.written, true);
  assert.equal(second.json.written, false);
  assert.equal(second.json.recordId, first.json.recordId);
  assert.deepEqual(inbox(target), [`contract-request-${first.json.recordId}.json`]);
  const record = JSON.parse(fs.readFileSync(path.join(target, ".flow", "inbox", inbox(target)[0]), "utf8"));
  assert.deepEqual(record, { schema: "flow-contract-request-record/v1", target: "api", request: JSON.parse(REQUEST) });
});

test("a target that is not a repository goes to the requester outbox without approval", (t) => {
  const requester = requesterWithTarget(t, "missing-repo");

  const result = run(requester, ["execute", "--target", "api", "--request-json", REQUEST]);

  assert.equal(result.status, 0);
  assert.equal(result.json.delivery, "outbox");
  assert.equal(result.json.crossRepository, false);
  assert.deepEqual(fs.readdirSync(path.join(requester, ".flow", "outbox")), [
    `contract-request-${result.json.recordId}.json`,
  ]);
});

test("unknown targets, invalid requests and bad arguments fail with their reason", (t) => {
  const requester = requesterWithTarget(t, "missing-repo");

  const unknown = run(requester, ["preview", "--target", "web", "--request-json", REQUEST]);
  const invalidJson = run(requester, ["preview", "--target", "api", "--request-json", "[1]"]);
  const badApproval = run(requester, ["execute", "--target", "api", "--request-json", REQUEST, "--host-approval", "yes"]);

  assert.deepEqual([unknown.status, unknown.json.reason], [1, "target-unavailable"]);
  assert.deepEqual([invalidJson.status, invalidJson.json.reason], [1, "request-json-invalid"]);
  assert.deepEqual([badApproval.status, badApproval.json.reason], [1, "invalid-arguments"]);
  assert.equal(fs.existsSync(path.join(requester, ".flow", "outbox")), false);
});
