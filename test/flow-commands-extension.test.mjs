import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import registerFlowCommands from "../hosts/pi/extensions/flow-commands.js";

// FS52a: /flow-check and /flow-debt list run their script directly from a Pi
// extension, without a model turn; what asks the person today still asks.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = (name) => path.join(root, "scripts", `${name}.mjs`);

function fakePi({ outputs = {}, confirm = true } = {}) {
  const commands = new Map();
  const runs = [];
  const messages = [];
  const notices = [];
  const confirms = [];
  const pi = {
    registerCommand: (name, options) => commands.set(name, options),
    exec: async (command, args, options) => {
      runs.push({ command, args, cwd: options?.cwd });
      const key = args.slice(1).join(" ");
      const out = outputs[key] ?? { status: "PASS" };
      return { stdout: JSON.stringify(out), stderr: "", code: 0, killed: false };
    },
    sendMessage: (message, options) => messages.push({ message, options }),
  };
  const ctx = {
    cwd: "/repo",
    ui: {
      confirm: async (title, body) => {
        confirms.push({ title, body });
        return confirm;
      },
      notify: (text, level) => notices.push({ text, level }),
    },
  };
  registerFlowCommands(pi);
  const run = (name, args) => commands.get(name).handler(args, ctx);
  return { commands, runs, messages, notices, confirms, run };
}

test("registers /flow-check and /flow-debt as extension commands", () => {
  const { commands } = fakePi();
  assert.deepEqual([...commands.keys()].sort(), ["flow-check", "flow-debt"]);
  for (const options of commands.values()) assert.match(options.description, /\S/);
});

test("/flow-check without arguments runs --auto in the session cwd and shows the result without a model turn", async () => {
  const pi = fakePi({ outputs: { "--auto": { schema: "flow-check/v1", status: "FAIL" } } });

  await pi.run("flow-check", "");

  assert.deepEqual(pi.runs, [{ command: process.execPath, args: [script("flow-check"), "--auto"], cwd: "/repo" }]);
  assert.equal(pi.messages.length, 1);
  const { message, options } = pi.messages[0];
  assert.equal(message.display, true);
  assert.equal(options?.triggerTurn, undefined);
  assert.match(message.content, /\/flow-check --auto/);
  assert.match(message.content, /"status": "FAIL"/);
});

test("/flow-check passes the read-only modifiers through, keeping a quoted value whole", async () => {
  const pi = fakePi();

  await pi.run("flow-check", '--auto --scope "src/my dir"');

  assert.deepEqual(pi.runs[0].args, [script("flow-check"), "--auto", "--scope", "src/my dir"]);
});

test("/flow-check --init shows the --detect proposal and writes nothing when the person declines", async () => {
  const pi = fakePi({ confirm: false, outputs: { "--detect": { proposal: "x" } } });

  await pi.run("flow-check", "--init");

  assert.deepEqual(pi.runs.map((r) => r.args.slice(1)), [["--detect"]]);
  assert.equal(pi.confirms.length, 1);
  assert.match(pi.messages[0].message.content, /"proposal": "x"/);
});

test("/flow-check --init runs only after the person confirms the --detect proposal", async () => {
  const pi = fakePi({ confirm: true });

  await pi.run("flow-check", "--init");

  assert.deepEqual(pi.runs.map((r) => r.args.slice(1)), [["--detect"], ["--init"]]);
});

test("/flow-check --except asks the person and appends nothing when declined", async () => {
  const pi = fakePi({ confirm: false });

  await pi.run("flow-check", '--except a.js:2 --rule debugger-statement --reason "kept for the demo"');

  assert.deepEqual(pi.runs, []);
  assert.equal(pi.confirms.length, 1);
  assert.match(pi.confirms[0].body, /a\.js:2/);
  assert.match(pi.confirms[0].body, /kept for the demo/);
});

test("/flow-check --except runs with the exact arguments once the person confirms", async () => {
  const pi = fakePi({ confirm: true });

  await pi.run("flow-check", '--except a.js:2 --rule debugger-statement --reason "kept for the demo" --days 10');

  assert.deepEqual(pi.runs[0].args.slice(1), ["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "kept for the demo", "--days", "10"]);
});

test("/flow-debt and /flow-debt list run the read-only list, with its --status filter", async () => {
  const pi = fakePi();

  await pi.run("flow-debt", "");
  await pi.run("flow-debt", "list --status all");

  assert.deepEqual(pi.runs.map((r) => r.args), [[script("flow-debt"), "list"], [script("flow-debt"), "list", "--status", "all"]]);
  assert.equal(pi.messages.length, 2);
});

test("/flow-debt refuses any operation other than list and runs nothing", async () => {
  const pi = fakePi();

  await pi.run("flow-debt", "execute --handle h --host-approval approved");

  assert.deepEqual(pi.runs, []);
  assert.equal(pi.notices.length, 1);
  assert.equal(pi.notices[0].level, "error");
  assert.match(pi.notices[0].text, /flow-debt/);
});

test("a script that exits nonzero is shown with its exit code and stderr", async () => {
  const pi = fakePi();
  const exec = async () => ({ stdout: "", stderr: "boom", code: 2, killed: false });
  const commands = new Map();
  registerFlowCommands({ ...pi, registerCommand: (n, o) => commands.set(n, o), exec, sendMessage: (m) => pi.messages.push({ message: m }) });

  await commands.get("flow-check").handler("", { cwd: "/repo", ui: {} });

  assert.match(pi.messages[0].message.content, /exit 2/);
  assert.match(pi.messages[0].message.content, /boom/);
});

test("package.json declares and publishes the extension", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(pkg.pi.extensions, ["hosts/pi/extensions/flow-commands.js"]);
  assert.ok(pkg.files.includes("hosts/pi/extensions/**"));
});
