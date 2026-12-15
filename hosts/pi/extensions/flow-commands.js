import path from "node:path";
import { fileURLToPath } from "node:url";

// Commands that need no judgment run their script directly, without a model
// turn. The scripts are resolved from this file, so `hosts/` and `scripts/`
// must stay siblings, as they are for the skills.
const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts");

// Splits the raw argument string like a shell would for plain words and
// double or single quotes, so `--reason "two words"` stays one value.
export function splitArgs(raw) {
  const words = [];
  for (const match of String(raw ?? "").matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) {
    words.push(match[1] ?? match[2] ?? match[3]);
  }
  return words;
}

async function runScript(pi, ctx, name, args) {
  const result = await pi.exec(process.execPath, [path.join(SCRIPTS, `${name}.mjs`), ...args], { cwd: ctx.cwd });
  return { ...result, label: `/${name} ${args.join(" ")}`.trim() };
}

function prettyOutput(stdout) {
  try {
    return JSON.stringify(JSON.parse(stdout), null, 2);
  } catch {
    return stdout.trim();
  }
}

// display without triggerTurn: the person sees the result and no model turn
// starts; the message stays in the context so the model can be asked about it.
function showResult(pi, result) {
  const lines = [`\`${result.label}\` (exit ${result.code})`, "", "```json", prettyOutput(result.stdout), "```"];
  if (result.stderr.trim()) lines.push("", "stderr:", "```", result.stderr.trim(), "```");
  pi.sendMessage({ customType: "flow-command", content: lines.join("\n"), display: true });
}

async function flowCheck(pi, args, ctx) {
  // --init and --except are the only writes of /flow-check, and the skill lets
  // them run only after the person confirms; everything else is read-only.
  if (args.includes("--init")) {
    showResult(pi, await runScript(pi, ctx, "flow-check", ["--detect"]));
    if (!(await ctx.ui.confirm("/flow-check --init", "Write .flow/checks.json with the --detect proposal shown above?"))) return;
  } else if (args.includes("--except")) {
    if (!(await ctx.ui.confirm("/flow-check --except", `Append this exception to .flow/exceptions.json?\n${args.join(" ")}`))) return;
  }
  showResult(pi, await runScript(pi, ctx, "flow-check", args.length > 0 ? args : ["--auto"]));
}

async function flowDebt(pi, args, ctx) {
  const listArgs = args.length > 0 ? args : ["list"];
  if (listArgs[0] !== "list") {
    ctx.ui.notify(`/flow-debt runs only \`list\` directly; for "${args[0]}" ask the agent to use the flow-debt skill.`, "error");
    return;
  }
  showResult(pi, await runScript(pi, ctx, "flow-debt", listArgs));
}

export default function registerFlowCommands(pi) {
  pi.registerCommand("flow-check", {
    description: "Run the declared checks on the git scope (default --auto); --init and --except ask first",
    handler: (raw, ctx) => flowCheck(pi, splitArgs(raw), ctx),
  });
  pi.registerCommand("flow-debt", {
    description: "List deferred technical debt (list [--status pending|done|promoted|all])",
    handler: (raw, ctx) => flowDebt(pi, splitArgs(raw), ctx),
  });
}
