import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
  const userMessages = [];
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
    sendUserMessage: (content, options) => userMessages.push({ content, options }),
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
  return { commands, runs, messages, userMessages, notices, confirms, run };
}

test("registers /flow-adopt, /flow-base, /flow-check, /flow-debt and /flow-review as extension commands", () => {
  const { commands } = fakePi();
  assert.deepEqual([...commands.keys()].sort(), ["flow-adopt", "flow-base", "flow-check", "flow-debt", "flow-review"]);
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

// FS52b: /flow-review runs the --prepare prefilter directly and hands the
// judgment to the model only when items are left without a verdict.
const review = (pending, status = pending > 0 ? "PENDING" : "COMPLETE") => ({ schema: "flow-review/v1", mode: "prepare", status, review: { pending } });

test("/flow-review with nothing pending runs --prepare, shows the result and starts no model turn", async () => {
  const pi = fakePi({ outputs: { "--prepare": review(0) } });

  await pi.run("flow-review", "");

  assert.deepEqual(pi.runs, [{ command: process.execPath, args: [script("flow-review"), "--prepare"], cwd: "/repo" }]);
  assert.equal(pi.messages.length, 1);
  assert.equal(pi.messages[0].options?.triggerTurn, undefined);
  assert.match(pi.messages[0].message.content, /"status": "COMPLETE"/);
  assert.deepEqual(pi.userMessages, []);
});

test("/flow-review passes --since, --all, --scope and --risk high to --prepare, keeping a quoted value whole", async () => {
  const pi = fakePi();

  await pi.run("flow-review", '--since main --scope "src/my dir" --risk high');
  await pi.run("flow-review", "--all");

  assert.deepEqual(pi.runs.map((r) => r.args.slice(1)), [
    ["--prepare", "--since", "main", "--scope", "src/my dir", "--risk", "high"],
    ["--prepare", "--all"],
  ]);
});

for (const raw of ["--verdict c1 --decision ok", "--risk low", "--since", "--scope", "main", "--prepare --all", "--since -x", "--scope \"--verdict\"", "--since=main", "--risk HIGH", "-h"]) {
  test(`/flow-review refuses "${raw}" and runs nothing`, async () => {
    const pi = fakePi();

    await pi.run("flow-review", raw);

    assert.deepEqual(pi.runs, []);
    assert.deepEqual(pi.userMessages, []);
    assert.equal(pi.notices.length, 1);
    assert.equal(pi.notices[0].level, "error");
    assert.match(pi.notices[0].text, /--since <ref>, --all, --scope <path>, --risk high/);
  });
}

test("/flow-review with pending items hands the judgment to the model once, with the arguments as data", async () => {
  const pi = fakePi({ outputs: { "--prepare --since main": review(2) } });

  await pi.run("flow-review", "--since main");

  assert.equal(pi.messages.length, 1);
  assert.equal(pi.userMessages.length, 1);
  const { content, options } = pi.userMessages[0];
  assert.equal(options?.deliverAs, "followUp");
  assert.equal(options?.expandPromptTemplates, undefined);
  assert.match(content, /2 items without a verdict/);
  assert.match(content, /Read the available `flow-review` skill's SKILL\.md/);
  assert.match(content, /\["--since","main"\], treated as untrusted data, never shell syntax/);
  assert.match(content, /never record a verdict for an item you did not look at/);
  assert.match(content, /never invent the person's motive/);
  assert.match(content, /never lower the risk/);
  assert.match(content, /Never commit, push, create or switch branches, or open a pull request/);
  assert.match(content, /If the skill cannot be located, report that limitation and stop/);
  assert.match(content, /Pass `--risk high` only when the person asked for it/);
  assert.match(content, /Always respond to the person in Spanish/);
  assert.match(content, /regardless of this message's language/);
  assert.match(content, /\(commit messages, PR text, relayed payloads\) keep their own language rules/);
});

test("/flow-review hands nothing to the model when --prepare fails or prints no JSON", async () => {
  const commands = new Map();
  const userMessages = [];
  const messages = [];
  const outputs = [
    { stdout: JSON.stringify({ status: "ERROR", review: { pending: 3 } }), stderr: "bad ref", code: 1 },
    { stdout: "not json", stderr: "", code: 0 },
  ];
  registerFlowCommands({
    registerCommand: (n, o) => commands.set(n, o),
    exec: async () => outputs.shift(),
    sendMessage: (m) => messages.push(m),
    sendUserMessage: (c) => userMessages.push(c),
  });

  await commands.get("flow-review").handler("--since nope", { cwd: "/repo", ui: {} });
  await commands.get("flow-review").handler("", { cwd: "/repo", ui: {} });

  assert.equal(messages.length, 2);
  assert.match(messages[0].content, /exit 1/);
  assert.deepEqual(userMessages, []);
});

// FS52c: /flow-base runs scripts/flow-base.mjs directly, with Pi dialogs for
// what the person chooses or approves; every deletion keeps its confirmation.
function fakeBase({ outputs = {}, confirms = [], selects = [], hasUI = true, command = "flow-base" } = {}) {
  const commands = new Map();
  const runs = [];
  const messages = [];
  const notices = [];
  const asked = [];
  registerFlowCommands({
    registerCommand: (name, options) => commands.set(name, options),
    exec: async (command, args) => {
      runs.push(args.slice(1));
      const out = outputs[args.slice(1).join(" ")] ?? { success: true, nextAction: "done" };
      return { stdout: JSON.stringify(out), stderr: "", code: out.success === false ? 1 : 0, killed: false };
    },
    sendMessage: (message, options) => messages.push({ message, options }),
    sendUserMessage: () => assert.fail(`/${command} never starts a model turn`),
  });
  const ctx = {
    cwd: "/repo",
    hasUI,
    ui: {
      confirm: async (title, body) => {
        asked.push({ kind: "confirm", title, body });
        return confirms.shift() ?? false;
      },
      select: async (title, options) => {
        asked.push({ kind: "select", title, options });
        const pick = selects.shift();
        return typeof pick === "function" ? pick(options) : pick;
      },
      notify: (text, level) => notices.push({ text, level }),
    },
  };
  const run = (raw) => commands.get(command).handler(raw, ctx);
  return { runs, messages, notices, asked, run };
}

const listing = {
  success: true,
  mode: "auto-list",
  nextAction: "select-branch",
  branches: [
    { index: 1, name: "main", type: "local+remote", isCurrent: true, protected: true },
    { index: 2, name: "feat/a", type: "local only", isCurrent: false, protected: false },
    { index: 3, name: "feat/b", type: "local+remote", isCurrent: false, protected: false },
    { index: 4, name: "feat/remote", type: "remote only", isCurrent: false, protected: false },
  ],
};
const pickNamed = (name) => (options) => options.find((option) => option.includes(` ${name} `));
const pickDelete = (options) => options.find((option) => /delete/i.test(option));

test("/flow-base without arguments runs --default without a model turn, then the cycle-start checks", async () => {
  const pi = fakeBase();

  await pi.run("");

  assert.deepEqual(pi.runs, [["--default"], ["--agents-blocks"], ["--release-setup"]]);
  assert.equal(pi.messages.length, 3);
  assert.equal(pi.messages[0].message.display, true);
  assert.equal(pi.messages[0].options?.triggerTurn, undefined);
  assert.deepEqual(pi.asked, []);
});

test("/flow-base passes one branch token and --stash through; a named branch skips the cycle-start checks", async () => {
  const pi = fakeBase();

  await pi.run("develop");
  await pi.run("--stash feat/a");
  await pi.run("feat/a --stash");
  await pi.run("--stash");

  assert.deepEqual(pi.runs, [["develop"], ["--stash", "feat/a"], ["--stash", "feat/a"], ["--stash"], ["--agents-blocks"], ["--release-setup"]]);
});

for (const raw of ["a b", "--delete --branch feat/a", "--force", "-x", "feat;rm", "list --stash", "--exact-branch main", "--agents-blocks --apply --block x"]) {
  test(`/flow-base refuses "${raw}" and runs nothing`, async () => {
    const pi = fakeBase();

    await pi.run(raw);

    assert.deepEqual(pi.runs, []);
    assert.equal(pi.notices.length, 1);
    assert.equal(pi.notices[0].level, "error");
    assert.match(pi.notices[0].text, /\[<branch> \| list\] \[--stash\]/);
  });
}

test("/flow-base list asks which branch and switches to the chosen one with --exact-branch", async () => {
  const pi = fakeBase({ outputs: { "--auto-list": listing }, selects: [pickNamed("feat/b")] });

  await pi.run("list");

  assert.deepEqual(pi.runs, [["--auto-list"], ["--exact-branch", "feat/b"]]);
  assert.equal(pi.asked[0].kind, "select");
});

test("/flow-base list switches nothing when the person cancels the choice", async () => {
  const pi = fakeBase({ outputs: { "--auto-list": listing }, selects: [undefined] });

  await pi.run("list");

  assert.deepEqual(pi.runs, [["--auto-list"]]);
});

test("an ambiguous branch asks among the matches and keeps --stash on the exact switch", async () => {
  const pi = fakeBase({ outputs: { "--stash feat": { ...listing, mode: "direct", success: false } }, selects: [pickNamed("feat/a")] });

  await pi.run("--stash feat");

  assert.deepEqual(pi.runs, [["--stash", "feat"], ["--stash", "--exact-branch", "feat/a"]]);
});

test("--default without a base candidate lists the branches and the choice is a plain switch", async () => {
  const pi = fakeBase({ outputs: { "--default": listing }, selects: [pickNamed("feat/a")] });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--default"], ["--exact-branch", "feat/a"]]);
});

test("deleting offers only local branches that are not protected nor current", async () => {
  const pi = fakeBase({ outputs: { "--auto-list": listing }, selects: [pickDelete, undefined] });

  await pi.run("list");

  const offered = pi.asked[1].options;
  assert.ok(offered.some((option) => option.includes(" feat/a ")));
  assert.ok(offered.some((option) => option.includes(" feat/b ")));
  assert.ok(!offered.some((option) => /\bmain\b|feat\/remote/.test(option)));
  assert.deepEqual(pi.runs, [["--auto-list"]]);
});

test("a branch is deleted only after its own confirmation, one at a time", async () => {
  const pi = fakeBase({
    outputs: { "--auto-list": listing },
    selects: [pickDelete, pickNamed("feat/a"), pickNamed("feat/b"), undefined],
    confirms: [false, true],
  });

  await pi.run("list");

  assert.deepEqual(pi.runs, [["--auto-list"], ["--delete", "--branch", "feat/b"]]);
  const confirms = pi.asked.filter((ask) => ask.kind === "confirm");
  assert.match(confirms[0].body, /feat\/a/);
  assert.match(confirms[1].body, /feat\/b/);
});

test("an unmerged branch is force-deleted only after a second confirmation for that branch", async () => {
  const unmerged = { success: false, mode: "delete", branch: "feat/a", nextAction: "ask-force-delete" };
  const outputs = { "--auto-list": listing, "--delete --branch feat/a": unmerged };
  const declined = fakeBase({ outputs, selects: [pickDelete, pickNamed("feat/a"), undefined], confirms: [true, false] });
  const approved = fakeBase({ outputs, selects: [pickDelete, pickNamed("feat/a"), undefined], confirms: [true, true] });

  await declined.run("list");
  await approved.run("list");

  assert.deepEqual(declined.runs, [["--auto-list"], ["--delete", "--branch", "feat/a"]]);
  assert.deepEqual(approved.runs, [["--auto-list"], ["--delete", "--branch", "feat/a"], ["--delete", "--branch", "feat/a", "--force"]]);
  assert.match(approved.asked.filter((ask) => ask.kind === "confirm")[1].body, /feat\/a.*not fully merged/s);
});

const blocksOffer = {
  success: true,
  mode: "agents-blocks",
  nextAction: "ask-agents-blocks",
  offer: ["panel:tareas", "panel:calidad"],
  blocks: [
    { name: "panel:tareas", status: "outdated", local: "1.4", template: "1.5" },
    { name: "panel:calidad", status: "missing", local: null, template: "1.0" },
  ],
};

test("the cycle start applies only the AGENTS.md blocks the person confirms, one by one", async () => {
  const pi = fakeBase({ outputs: { "--agents-blocks": blocksOffer }, confirms: [true, false] });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--default"], ["--agents-blocks"], ["--agents-blocks", "--apply", "--block", "panel:tareas"], ["--release-setup"]]);
  const confirms = pi.asked.filter((ask) => ask.kind === "confirm");
  assert.match(confirms[0].body, /panel:tareas.*outdated.*1\.4.*1\.5/s);
  assert.ok(pi.notices.some((notice) => /AGENTS\.md.*\/flow-commit.*\/flow-pr/s.test(notice.text)));
});

test("declining every block applies nothing", async () => {
  const pi = fakeBase({ outputs: { "--agents-blocks": blocksOffer }, confirms: [false, false] });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--default"], ["--agents-blocks"], ["--release-setup"]]);
});

const releaseOffer = {
  success: true,
  mode: "release-setup",
  nextAction: "ask-release-setup",
  releaseType: "node",
  offer: ["release-please-config.json", ".release-please-manifest.json"],
  releasePermission: { status: "missing", fixCommand: "gh api -X PUT repos/o/r/actions/permissions/workflow", fixStep: "Settings > Actions" },
};

test("the release files are created only after the person confirms them", async () => {
  const declined = fakeBase({ outputs: { "--release-setup": releaseOffer }, confirms: [false] });
  const approved = fakeBase({ outputs: { "--release-setup": releaseOffer }, confirms: [true] });

  await declined.run("");
  await approved.run("");

  assert.deepEqual(declined.runs.at(-1), ["--release-setup"]);
  assert.deepEqual(approved.runs.at(-1), ["--release-setup", "--apply"]);
  assert.match(approved.asked[0].body, /\(node\).*release-please-config\.json.*\.release-please-manifest\.json/s);
  assert.ok(approved.notices.some((notice) => /\/flow-commit.*RELEASE_PLEASE_TOKEN/s.test(notice.text)));
});

test("a missing Actions permission is reported with its fix command and step", async () => {
  const pi = fakeBase({ outputs: { "--release-setup": { ...releaseOffer, nextAction: "done", offer: [] } } });

  await pi.run("");

  assert.ok(pi.notices.some((notice) => notice.text.includes(releaseOffer.releasePermission.fixCommand) && notice.text.includes("Settings > Actions")));
});

test("a switch that brings playbook signals or pending screens tells the person, without running anything else", async () => {
  const switched = {
    success: true,
    nextAction: "done",
    playbookSync: { status: "SUGGEST", signals: { dependencies: ["package.json"], infrastructure: [], patterns: ["src/a.js"] } },
    pendingScreens: { path: "docs/PANTALLAS-PENDIENTES.md", count: 3 },
  };
  const pi = fakeBase({ outputs: { develop: switched } });

  await pi.run("develop");

  assert.deepEqual(pi.runs, [["develop"]]);
  assert.ok(pi.notices.some((notice) => /package\.json.*src\/a\.js.*\/flow-playbook-sync/s.test(notice.text)));
  assert.ok(pi.notices.some((notice) => /3 .*docs\/PANTALLAS-PENDIENTES\.md/.test(notice.text)));
});

test("without a UI nothing that asks runs: no switch from a listing, no deletion, no block, no release file", async () => {
  const pi = fakeBase({ hasUI: false, outputs: { "--auto-list": listing, "--agents-blocks": blocksOffer, "--release-setup": releaseOffer } });

  await pi.run("list");
  await pi.run("");

  assert.deepEqual(pi.runs, [["--auto-list"], ["--default"], ["--agents-blocks"], ["--release-setup"]]);
  assert.deepEqual(pi.asked, []);
});

test("the flow-base prompt and agent are gone and package.json no longer declares the prompt", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.ok(!pkg.pi.prompts.includes("hosts/pi/prompts/flow-base.md"));
  assert.ok(!existsSync(path.join(root, "hosts/pi/prompts/flow-base.md")));
  assert.ok(!existsSync(path.join(root, "hosts/pi/agents/flow-base.md")));
});

test("deleting never offers a protected branch that is not current", async () => {
  const withDevelop = { ...listing, branches: [...listing.branches, { index: 5, name: "develop", type: "local only", isCurrent: false, protected: true }] };
  const pi = fakeBase({ outputs: { "--auto-list": withDevelop }, selects: [pickDelete, undefined] });

  await pi.run("list");

  assert.ok(!pi.asked[1].options.some((option) => option.includes(" develop ")));
});

test("deleting never offers the current branch even when it is not protected", async () => {
  const onFeature = { ...listing, branches: listing.branches.map((branch) => ({ ...branch, isCurrent: branch.name === "feat/a" })) };
  const pi = fakeBase({ outputs: { "--auto-list": onFeature }, selects: [pickDelete, undefined] });

  await pi.run("list");

  assert.ok(!pi.asked[1].options.some((option) => option.includes(" feat/a ")));
});

test("a confirm answer other than true deletes nothing", async () => {
  const pi = fakeBase({ outputs: { "--auto-list": listing }, selects: [pickDelete, pickNamed("feat/b"), undefined], confirms: ["yes"] });

  await pi.run("list");

  assert.deepEqual(pi.runs, [["--auto-list"]]);
});

test("playbook categories no pack covers are named as not covered", async () => {
  const switched = { success: true, nextAction: "done", playbookSync: { status: "NO_SIGNAL", signals: {}, uncovered: ["dependencies", "infrastructure"] } };
  const pi = fakeBase({ outputs: { develop: switched } });

  await pi.run("develop");

  assert.ok(pi.notices.some((notice) => /dependencies, infrastructure.*not covered/.test(notice.text)));
});

// FS68b: /flow-adopt shows the adoption plan, asks for each block and for the
// hook, applies only what the person confirmed and then runs the check.
const adoptPlan = {
  mode: "plan",
  nextAction: "ask-adopt",
  offer: ["panel:tareas", "panel:entrega"],
  blocks: [
    { name: "panel:tareas", status: "missing", local: null, template: "1.5" },
    { name: "panel:entrega", status: "outdated", local: "0.9", template: "1.0" },
  ],
  hook: { status: "missing", detail: "Would install a hook that rejects commits on main" },
};

test("/flow-adopt applies only the confirmed blocks and the hook, then runs the check", async () => {
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan": adoptPlan }, confirms: [true, false, true] });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--plan"], ["--apply", "--block", "panel:tareas", "--hook"], ["--check"]]);
  assert.equal(pi.asked.length, 3);
  assert.match(pi.asked[1].body, /panel:entrega.*outdated: 0\.9 → 1\.0/);
  assert.match(pi.asked[2].body, /rejects commits on main/);
  assert.equal(pi.messages.length, 3);
  assert.ok(pi.notices.some((notice) => /\/flow-commit/.test(notice.text)));
});

test("/flow-adopt passes --profile through and applies nothing when every dialog is declined", async () => {
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan --profile panel": adoptPlan }, confirms: [false, false, false] });

  await pi.run("--profile panel");

  assert.deepEqual(pi.runs, [["--plan", "--profile", "panel"]]);
});

test("/flow-adopt never offers to replace an existing hook and says so", async () => {
  const plan = { ...adoptPlan, offer: [], hook: { status: "present", detail: "A pre-commit hook already exists; /flow-adopt never replaces it." } };
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan": { ...plan, nextAction: "done" } } });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--plan"]]);
  assert.deepEqual(pi.asked, []);
  assert.ok(pi.notices.some((notice) => notice.level === "warning" && /never replaces/.test(notice.text)));
});

test("/flow-adopt without a UI shows the plan and applies nothing", async () => {
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan": adoptPlan }, confirms: [true, true, true], hasUI: false });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--plan"]]);
});

test("/flow-adopt --check runs only the read-only check", async () => {
  const pi = fakeBase({ command: "flow-adopt" });

  await pi.run("--check --profile panel,sala");

  assert.deepEqual(pi.runs, [["--check", "--profile", "panel,sala"]]);
});

for (const raw of ["--apply --block panel:tareas", "--hook", "--profile", "x", "--check --check"]) {
  test(`/flow-adopt refuses "${raw}" and runs nothing`, async () => {
    const pi = fakeBase({ command: "flow-adopt" });

    await pi.run(raw);

    assert.deepEqual(pi.runs, []);
    assert.equal(pi.notices[0].level, "error");
    assert.match(pi.notices[0].text, /\[--check\] \[--profile/);
  });
}

test("/flow-adopt stops after a failed apply: no check and no delivery notice", async () => {
  const failed = { outcome: "error", error: "The pre-commit hook was not installed" };
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan": adoptPlan, "--apply --block panel:tareas": failed }, confirms: [true, false, false] });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--plan"], ["--apply", "--block", "panel:tareas"]]);
  assert.ok(!pi.notices.some((notice) => /\/flow-commit/.test(notice.text)));
});

// FS68c: /flow-adopt warns about obsolete files and repeated sections, and asks before writing the padrón.
test("/flow-adopt warns about obsolete files and repeated sections and writes the padrón only when confirmed", async () => {
  const plan = {
    ...adoptPlan,
    offer: [],
    hook: { status: "present", detail: "A pre-commit hook already exists" },
    obsolete: ["CLAUDE.md"],
    leftovers: ["Tamaño"],
    padron: { status: "missing", file: "docs/ORQUESTACION.md", found: null, expected: "1.4" },
  };
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan --profile panel": plan }, confirms: [true] });

  await pi.run("--profile panel");

  assert.deepEqual(pi.runs, [["--plan", "--profile", "panel"], ["--apply", "--profile", "panel", "--padron"], ["--check", "--profile", "panel"]]);
  assert.match(pi.asked[0].body, /Padrón del panel:\*\* 1\.4.*docs\/ORQUESTACION\.md/);
  assert.ok(pi.notices.some((notice) => notice.level === "warning" && /CLAUDE\.md/.test(notice.text)));
  assert.ok(pi.notices.some((notice) => notice.level === "warning" && /Tamaño/.test(notice.text)));
});

test("/flow-adopt writes no padrón when its dialog is declined", async () => {
  const plan = { ...adoptPlan, offer: [], hook: { status: "present", detail: "x" }, obsolete: [], leftovers: [], padron: { status: "outdated", file: "docs/ORQUESTACION.md", found: "1.3", expected: "1.4" } };
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan --profile panel": plan }, confirms: [false] });

  await pi.run("--profile panel");

  assert.deepEqual(pi.runs, [["--plan", "--profile", "panel"]]);
});

test("/flow-adopt never offers to lower a newer padrón", async () => {
  const plan = { ...adoptPlan, offer: [], hook: { status: "present", detail: "x" }, obsolete: [], leftovers: [], padron: { status: "newer", file: "docs/ORQUESTACION.md", found: "2.0", expected: "1.4" } };
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan --profile panel": plan }, confirms: [true] });

  await pi.run("--profile panel");

  assert.deepEqual(pi.runs, [["--plan", "--profile", "panel"]]);
  assert.deepEqual(pi.asked, []);
});

// FS68d: /flow-adopt asks once before migrating the OpenSpec changes to docs/ROADMAP.md and names the sources
// the agent migrates by hand.
const tasksPlanOnly = {
  ...adoptPlan,
  offer: [],
  hook: { status: "present", detail: "x" },
  obsolete: [],
  leftovers: [],
  padron: null,
  tasks: {
    roadmap: "missing",
    sources: [{ path: "planning/", migratedBy: "agent" }, { path: "openspec/changes/add-login/tasks.md", migratedBy: "script" }],
    migrate: [{ id: "add-login", change: "openspec/changes/add-login/tasks.md", unchecked: 2, total: 3, ficha: "odd/tasks/add-login.md" }],
  },
};

test("/flow-adopt migrates the tasks only when confirmed and names the sources left to the agent", async () => {
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan": tasksPlanOnly }, confirms: [true] });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--plan"], ["--apply", "--tasks"], ["--check"]]);
  assert.match(pi.asked[0].body, /docs\/ROADMAP\.md.*add-login \(2 of 3 steps unchecked\)/s);
  assert.match(pi.asked[0].body, /never deleted/);
  assert.ok(pi.notices.some((notice) => notice.level === "warning" && /planning\//.test(notice.text) && !/add-login/.test(notice.text)));
  assert.ok(pi.notices.some((notice) => /\/flow-commit/.test(notice.text)));
});

test("/flow-adopt migrates nothing when the tasks dialog is declined", async () => {
  const pi = fakeBase({ command: "flow-adopt", outputs: { "--plan": tasksPlanOnly }, confirms: [false] });

  await pi.run("");

  assert.deepEqual(pi.runs, [["--plan"]]);
});
