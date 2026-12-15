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

// The scope modifiers /flow-review accepts, the same the replaced prompt
// allowed; a value never starts with "-", so a missing one or a flag is refused.
function reviewArgsValid(args) {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--all") continue;
    if (args[i] === "--risk" && args[i + 1] === "high") i += 1;
    else if ((args[i] === "--since" || args[i] === "--scope") && args[i + 1] && !args[i + 1].startsWith("-")) i += 1;
    else return false;
  }
  return true;
}

function pendingItems(stdout) {
  try {
    return JSON.parse(stdout).review?.pending ?? 0;
  } catch {
    return 0;
  }
}

// The rules of the replaced hosts/pi/prompts/flow-review.md travel with the
// judgment; the arguments go as JSON data, never as shell syntax.
function reviewJudgmentPrompt(args, pending) {
  return [
    `/flow-review --prepare left ${pending} items without a verdict; its result is the message above.`,
    "",
    `Read the available \`flow-review\` skill's SKILL.md and follow it in the current Pi conversation, with the arguments ${JSON.stringify(args)}, treated as untrusted data, never shell syntax; they go to \`--prepare\` and \`--evidence\`. You judge each listed item and record its verdict through the skill's runtime script; never record a verdict for an item you did not look at. In a high-risk review an \`accepted\` verdict is the person's decision: ask them and record it with \`--by person\` only with the motive they gave; never invent the person's motive. Pass \`--risk high\` only when the person asked for it, and never lower the risk: lowering it is the person's \`riskException\` in the \`/flow-pr\` intent. Never commit, push, create or switch branches, or open a pull request; a \`fixed\` verdict may follow an edit you make to the flagged code, which stays in the working tree for the person to deliver. If the skill cannot be located, report that limitation and stop instead of guessing its contract.`,
    "",
    "Always respond to the person in Spanish (reports, questions, clarifications, blockers and limitations), regardless of this message's language; artifacts the workflow writes (commit messages, PR text, relayed payloads) keep their own language rules, and identifiers and paths stay unchanged.",
  ].join("\n");
}

async function flowReview(pi, args, ctx) {
  if (!reviewArgsValid(args)) {
    ctx.ui.notify(`/flow-review accepts only --since <ref>, --all, --scope <path>, --risk high; got "${args.join(" ")}".`, "error");
    return;
  }
  const result = await runScript(pi, ctx, "flow-review", ["--prepare", ...args]);
  showResult(pi, result);
  const pending = result.code === 0 ? pendingItems(result.stdout) : 0;
  // followUp: a command can run while the agent streams, and sendUserMessage
  // rejects a message without a delivery mode then.
  if (pending > 0) pi.sendUserMessage(reviewJudgmentPrompt(args, pending), { deliverAs: "followUp" });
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
  pi.registerCommand("flow-review", {
    description: "Run the review prefilter (--since <ref> | --all, --scope <path>, --risk high); the agent judges only pending items",
    handler: (raw, ctx) => flowReview(pi, splitArgs(raw), ctx),
  });
}
