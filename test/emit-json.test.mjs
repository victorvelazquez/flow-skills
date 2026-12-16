import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand } from "../scripts/lib/run-command.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const emitJsonUrl = new URL("../scripts/lib/emit-json.mjs", import.meta.url).href;

// FS57c: these scripts used to carry their own copy of the JSON writer.
const FORMER_COPIES = ["scripts/flow-check.mjs", "scripts/flow-review.mjs", "scripts/flow-debt.mjs"];

function emitInChild(call) {
  const script = `import(${JSON.stringify(emitJsonUrl)}).then(({ emitJson }) => { ${call} })`;
  return runCommand(process.execPath, ["--input-type=module", "-e", script]);
}

test("the former copies write JSON only through emitJson", () => {
  for (const file of FORMER_COPIES) {
    const source = fs.readFileSync(path.join(root, file), "utf8");

    assert.doesNotMatch(source, /process\.stdout\.write/, `${file} still writes its own output`);
    assert.match(source, /from "\.\/lib\/emit-json\.mjs"/, `${file} does not import emitJson`);
  }
});

test("emitJson writes one compact JSON line by default", () => {
  const result = emitInChild(`emitJson({ ok: true, list: [1, 2] })`);

  assert.equal(result.stdout, '{"ok":true,"list":[1,2]}\n');
  assert.equal(result.stderr, "");
  assert.equal(result.status, 0);
});

test("emitJson indents with two spaces when asked to", () => {
  const result = emitInChild(`emitJson({ ok: true, list: [1] }, { pretty: true })`);

  assert.equal(result.stdout, '{\n  "ok": true,\n  "list": [\n    1\n  ]\n}\n');
  assert.equal(result.status, 0);
});
