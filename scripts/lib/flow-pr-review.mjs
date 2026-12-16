import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The review gate of /flow-pr: it prepares the review of /flow-review for the
// branch again (stored verdicts of unchanged items carry over, so a stale
// review is never punished) and blocks while an item has no verdict.

const FLOW_REVIEW = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "flow-review.mjs",
);
const MAX_OUTPUT = 64 * 1024 * 1024;
const START = "<!-- flow-pr:review -->";
const END = "<!-- /flow-pr:review -->";
const SHOWN = 10;

function reviewMissing(message) {
  return Object.assign(new Error(message), { code: "review-missing" });
}

function flowReview(root, args) {
  const response = spawnSync(process.execPath, [FLOW_REVIEW, ...args], {
    cwd: root,
    encoding: "utf8",
    shell: false,
    maxBuffer: MAX_OUTPUT,
  });
  const missing = () =>
    reviewMissing(`flow-review ${args[0]} did not return its result; run /flow-review ${args[0]} to see why.`);
  // A failed spawn leaves no stdout, and `JSON.parse("null")` is no result either.
  if (response.error || typeof response.stdout !== "string") throw missing();
  let result;
  try {
    result = JSON.parse(response.stdout);
  } catch {
    throw missing();
  }
  if (result === null || typeof result !== "object") throw missing();
  return result;
}

const where = (item) => (item.pair ? `${item.file} (${item.block})` : `${item.file}:${item.line}`);

/**
 * Returns the review of the branch (`--since <baseOid>`) for the commit
 * `headOid`. `risk: "high"` raises it to the full review; `riskException`, the
 * person's motive, lowers an inferred high risk to the light review (one
 * verdict per candidate). Throws `review-missing` while a required item has no
 * verdict or the review cannot be bound to the commit.
 */
export function reviewGate({ root, baseOid, headOid, risk = null, riskException = null }) {
  const scope = ["--since", baseOid];
  const prepared = flowReview(root, ["--prepare", ...scope, ...(risk === "high" ? ["--risk", "high"] : [])]);
  if (prepared.status === "ERROR")
    throw reviewMissing(
      `flow-review could not prepare the review of the branch; run /flow-review --prepare --since ${baseOid} to see why.`,
    );
  if (!prepared.evidence?.stored)
    throw reviewMissing(
      "The review was prepared but could not be stored in .git/flow/; run /flow-review --prepare to see why.",
    );
  const evidence = flowReview(root, ["--evidence", ...scope]);
  const record = evidence.evidence?.stored;
  if (evidence.status !== "FRESH" || record?.head !== headOid)
    throw reviewMissing("The review does not describe the commit to publish; prepare again.");
  if (record.status === "UNCOVERED")
    return { status: "UNCOVERED", head: record.head, tree: record.tree, uncovered: record.review.coverage.uncovered };

  const { review } = record;
  const inferred = review.risk.signals.length ? "high" : "normal";
  const lowered = review.level === "full" && riskException !== null;
  const level = lowered ? "light" : review.level;
  const items = [
    ...review.candidates,
    ...(level === "full" ? review.pairs.map((pair) => ({ ...pair, pair: true })) : []),
  ];
  const pending = items.filter((item) => item.verdict === null).map((item) => item.id);
  if (pending.length) {
    const shown = pending.slice(0, SHOWN).join(", ") + (pending.length > SHOWN ? ", …" : "");
    throw reviewMissing(
      `${pending.length} item(s) without a verdict${level === "full" ? " in the high-risk (full) review" : ""}: ${shown}. ` +
        `Run /flow-review --prepare --since ${baseOid}, record each verdict with /flow-review --verdict, and run /flow-pr again.`,
    );
  }
  const counts = { ok: 0, fixed: 0, accepted: 0 };
  const judges = { agent: 0, person: 0, reviewer: 0 };
  for (const item of items) {
    if (!Object.hasOwn(judges, item.verdict.by))
      throw reviewMissing(
        `${item.id} has a verdict with an unknown signature; record it again with /flow-review --verdict and run /flow-pr again.`,
      );
    counts[item.verdict.value] += 1;
    judges[item.verdict.by] += 1;
  }
  return {
    status: "COMPLETE",
    head: record.head,
    tree: record.tree,
    level,
    risk: {
      level: lowered ? "normal" : review.risk.level,
      inferred,
      requested: review.risk.requested,
      exception: lowered ? riskException : null,
      signals: review.risk.signals.map((signal) => signal.id),
    },
    counts,
    judges,
    accepted: items
      .filter((item) => item.verdict.value === "accepted")
      .map((item) => ({ id: item.id, where: where(item), reason: item.verdict.reason, by: item.verdict.by })),
    uncovered: review.coverage.uncovered,
  };
}

// Person and agent text never breaks out of its line. Free text is escaped, so
// it never opens an HTML comment, forges a marker or injects raw HTML;
// identifiers and paths go in code spans, where HTML is literal, with `<` and
// `>` swapped for look-alikes so a path never carries a marker either.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
const plain = (text) =>
  oneLine(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const code = (text) =>
  `\`${oneLine(text).replace(/`/g, "'").replace(/</g, "‹").replace(/>/g, "›")}\``;

const JUDGES = [
  ["reviewer", "revisor"],
  ["agent", "agente"],
  ["person", "persona"],
];

function section(review) {
  const lines = [START, "## Revisión", ""];
  const head = review.head.slice(0, 7);
  if (review.status === "UNCOVERED") {
    lines.push(`Estado: no cubierto (ningún paquete de revisión cubre el proyecto): no se revisó \`${head}\`.`);
  } else {
    const signals = review.risk.signals.length ? ` (señales: ${review.risk.signals.join(", ")})` : "";
    lines.push(
      `Estado: completa en \`${head}\`: revisión ${review.level === "full" ? "completa" : "liviana"}, riesgo ${review.risk.level === "high" ? "alto" : "normal"}${signals}.`,
    );
    if (review.risk.exception) lines.push(`Riesgo bajado a normal por la persona: ${plain(review.risk.exception)}.`);
    if (review.risk.requested === "high") lines.push("Riesgo subido a alto por la persona.");
    const { ok, fixed, accepted } = review.counts;
    lines.push(`Veredictos: ${ok} ok, ${fixed} fixed, ${accepted} accepted.`);
    const judged = JUDGES.filter(([by]) => review.judges[by]).map(([by, label]) => `${review.judges[by]} ${label}`);
    if (judged.length) lines.push(`Juzgaron: ${judged.join(", ")}.`);
    for (const item of review.accepted)
      lines.push(`- ${code(item.id)} ${code(item.where)} accepted (${item.by === "person" ? "persona" : "agente"}): ${plain(item.reason)}`);
  }
  if (review.uncovered.length) lines.push(`No cubierto: ${review.uncovered.map(code).join(", ")}.`);
  lines.push(END);
  return lines.join("\n");
}

/** The body without any review section or stray review marker. */
export function withoutReview(body) {
  let kept = body;
  // A start marker without its end drops the rest: no forged section survives.
  for (let start = kept.indexOf(START); start >= 0; start = kept.indexOf(START)) {
    const end = kept.indexOf(END, start);
    kept = kept.slice(0, start) + (end < 0 ? "" : kept.slice(end + END.length));
  }
  return kept.split(END).join("");
}

/** The PR body with exactly one review section, last (only ## Criterios follows it), replacing a previous one. */
export function withReview(body, review) {
  const trimmed = withoutReview(body).replace(/\s+$/, "");
  return `${trimmed ? `${trimmed}\n\n` : ""}${section(review)}`;
}
