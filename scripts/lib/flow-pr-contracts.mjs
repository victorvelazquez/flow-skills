import { createHash } from "node:crypto";

const CONTROL = /[\u0000-\u001f\u007f]/;
const BODY_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REF =
  /^(?!-|.*\.\.|.*\/$|.*@\{|.*\\)(?!.*(?:^|\/)\.)(?!.*(?:^|\/)\.\.)([A-Za-z0-9][A-Za-z0-9._/-]*)$/;
const OID = /^[0-9a-f]{40}$/;

export class ContractError extends Error {
  constructor(message, code = "invalid-contract") {
    super(message);
    this.code = code;
  }
}

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

export function identity(value) {
  return createHash("sha256").update(canonical(value)).digest("hex");
}
export function blankEffect() {
  return { state: "not-attempted", before: null, after: null };
}
export function blankEffects() {
  return {
    push: blankEffect(),
    upstream: blankEffect(),
    prCreate: blankEffect(),
    prUpdate: blankEffect(),
    labels: blankEffect(),
    commitStatus: blankEffect(),
  };
}
export function hasControl(value) {
  return typeof value !== "string" || value.length === 0 || CONTROL.test(value);
}

function exact(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ContractError(`${label} must be an object.`);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  )
    throw new ContractError(`${label} has unsupported or missing properties.`);
  return value;
}
function text(value, label) {
  if (hasControl(value))
    throw new ContractError(`${label} must be non-empty single-line text.`);
  return value;
}
function multiline(value, label) {
  if (typeof value !== "string" || BODY_CONTROL.test(value))
    throw new ContractError(`${label} contains control characters.`);
  return value;
}
function orderedList(value, label) {
  if (!Array.isArray(value) || value.some((item) => hasControl(item)))
    throw new ContractError(`${label} must be a text array.`);
  return value;
}
function list(value, label) {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || hasControl(item)) ||
    new Set(value).size !== value.length
  )
    throw new ContractError(`${label} must be a unique text array.`);
  return value;
}

export function validateRepo(value, label = "repository") {
  exact(value, ["host", "owner", "name"], label);
  if (
    value.host !== "github.com" ||
    !NAME.test(value.owner) ||
    !NAME.test(value.name)
  )
    throw new ContractError(
      `${label} is not a canonical github.com repository.`,
    );
  return { host: "github.com", owner: value.owner, name: value.name };
}
export function repoIdentity(repo) {
  return `${repo.host}/${repo.owner}/${repo.name}`.toLowerCase();
}
export function validateRef(value, label = "ref") {
  if (typeof value !== "string" || hasControl(value) || !REF.test(value))
    throw new ContractError(`${label} is not a safe Git ref.`);
  return value;
}
export function validateOid(value, label = "OID") {
  if (typeof value !== "string" || !OID.test(value))
    throw new ContractError(`${label} is not a full commit OID.`);
  return value;
}

export function validatePr(value, label = "PR") {
  exact(
    value,
    [
      "base",
      "body",
      "draft",
      "head",
      "labels",
      "number",
      "repository",
      "state",
      "title",
      "url",
    ],
    label,
  );
  if (
    !Number.isSafeInteger(value.number) ||
    value.number < 1 ||
    !["open", "closed", "merged"].includes(value.state) ||
    typeof value.draft !== "boolean"
  )
    throw new ContractError(`${label} has invalid state.`);
  validateRepo(value.repository, `${label}.repository`);
  exact(value.head, ["oid", "owner", "ref"], `${label}.head`);
  text(value.head.owner, `${label}.head.owner`);
  validateRef(value.head.ref, `${label}.head.ref`);
  validateOid(value.head.oid, `${label}.head.oid`);
  exact(value.base, ["oid", "ref"], `${label}.base`);
  validateRef(value.base.ref, `${label}.base.ref`);
  validateOid(value.base.oid, `${label}.base.oid`);
  text(value.title, `${label}.title`);
  multiline(value.body, `${label}.body`);
  list(value.labels, `${label}.labels`);
  let url;
  try {
    url = new URL(value.url);
  } catch {
    throw new ContractError(`${label}.url is invalid.`);
  }
  const parts = url.pathname.split("/");
  if (
    url.protocol !== "https:" ||
    url.hostname.toLowerCase() !== "github.com" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    parts.length !== 5 ||
    parts[0] !== "" ||
    parts[3] !== "pull" ||
    parts[4] !== String(value.number) ||
    parts[1].toLowerCase() !== value.repository.owner.toLowerCase() ||
    parts[2].toLowerCase() !== value.repository.name.toLowerCase() ||
    CONTROL.test(value.url)
  )
    throw new ContractError(
      `${label}.url is inconsistent with its repository or number.`,
    );
  return { ...value, labels: [...value.labels].sort() };
}

function validatePrFacts(value) {
  exact(
    value,
    ["availability", "candidates", "exact", "reason"],
    "snapshot.pr",
  );
  if (
    !["none", "exact", "ambiguous", "unavailable"].includes(
      value.availability,
    ) ||
    !Array.isArray(value.candidates)
  )
    throw new ContractError("snapshot.pr is invalid.");
  const candidates = value.candidates.map((entry) => validatePr(entry));
  const exactPr = value.exact === null ? null : validatePr(value.exact);
  const reasonValid =
    value.reason === null ||
    (typeof value.reason === "string" &&
      value.reason.length > 0 &&
      !CONTROL.test(value.reason));
  if (!reasonValid) throw new ContractError("snapshot.pr reason is invalid.");
  const consistent =
    value.availability === "none"
      ? exactPr === null && candidates.length === 0 && value.reason === null
      : value.availability === "exact"
        ? exactPr !== null &&
          candidates.length === 1 &&
          canonical(exactPr) === canonical(candidates[0]) &&
          value.reason === null
        : value.availability === "ambiguous"
          ? exactPr === null && candidates.length > 1 && value.reason !== null
          : exactPr === null &&
            candidates.length === 0 &&
            value.reason !== null;
  if (!consistent)
    throw new ContractError(
      "snapshot.pr availability and exact facts are inconsistent.",
    );
  return {
    availability: value.availability,
    exact: exactPr,
    candidates: candidates.sort((a, b) => a.number - b.number),
    reason: value.reason,
  };
}

export function snapshotWithIdentity(snapshot) {
  const copy = structuredClone(snapshot);
  delete copy.identity;
  const normalized = {
    ...copy,
    remotes: [...copy.remotes].sort((a, b) => a.name.localeCompare(b.name)),
  };
  normalized.pr = validatePrFacts(normalized.pr);
  return { ...normalized, identity: identity(normalized) };
}

export function validateWorkingTree(value) {
  exact(
    value,
    ["version", "statusSha256", "indexSha256", "normalizationSha256", "files"],
    "snapshot.workingTree",
  );
  const digest = (entry) =>
    typeof entry === "string" && /^[0-9a-f]{64}$/.test(entry);
  if (
    value.version !== 1 ||
    !digest(value.statusSha256) ||
    !digest(value.normalizationSha256) ||
    (value.indexSha256 !== null && !digest(value.indexSha256)) ||
    !Array.isArray(value.files)
  )
    throw new ContractError(
      "Working tree authority version or evidence is invalid.",
    );
  let previous = "";
  for (const file of value.files) {
    exact(
      file,
      ["path", "mode", "sha256", "indexSha256", "attributesSha256"],
      "working tree file",
    );
    text(file.path, "working tree path");
    if (
      file.path <= previous ||
      file.path.includes("\\") ||
      file.path.startsWith("/") ||
      /^[A-Za-z]:/.test(file.path) ||
      file.path
        .split("/")
        .some((part) => !part || [".", "..", ".git"].includes(part)) ||
      !digest(file.indexSha256) ||
      !digest(file.attributesSha256) ||
      (file.sha256 !== null && !digest(file.sha256)) ||
      (file.mode !== null &&
        (!Number.isSafeInteger(file.mode) || file.mode < 0)) ||
      (file.mode === null) !== (file.sha256 === null)
    )
      throw new ContractError("Working tree file authority is invalid.");
    previous = file.path;
  }
  return value;
}

export function validateSnapshot(value) {
  exact(
    value,
    [
      "base",
      "branch",
      "candidate",
      "clean",
      "committed",
      "commonDir",
      "detached",
      "head",
      "headOid",
      "identity",
      "mergeState",
      "pr",
      "push",
      "relation",
      "remotes",
      "root",
      "target",
      "upstream",
      "workingTree",
    ],
    "snapshot",
  );
  if (
    typeof value.root !== "string" ||
    typeof value.commonDir !== "string" ||
    hasControl(value.root) ||
    hasControl(value.commonDir)
  )
    throw new ContractError("snapshot paths are invalid.");
  if (value.branch !== null) validateRef(value.branch, "snapshot.branch");
  if (value.headOid !== null) validateOid(value.headOid, "snapshot.headOid");
  if (
    typeof value.clean !== "boolean" ||
    typeof value.detached !== "boolean" ||
    typeof value.committed !== "boolean" ||
    ![
      "none",
      "merge",
      "rebase",
      "cherry-pick",
      "revert",
      "bisect",
      "unknown",
    ].includes(value.mergeState)
  )
    throw new ContractError("snapshot state is invalid.");
  validateWorkingTree(value.workingTree);
  if (
    value.clean &&
    (value.workingTree.indexSha256 === null ||
      value.workingTree.files.some((file) => file.sha256 === null))
  )
    throw new ContractError("Clean working tree authority is incomplete.");
  validateRepo(value.target, "snapshot.target");
  exact(value.push, ["remote", "remoteHeadOid", "repository"], "snapshot.push");
  text(value.push.remote, "snapshot.push.remote");
  validateRepo(value.push.repository, "snapshot.push.repository");
  if (value.push.remoteHeadOid !== null)
    validateOid(value.push.remoteHeadOid, "snapshot.push.remoteHeadOid");
  exact(value.head, ["oid", "owner", "ref", "repository"], "snapshot.head");
  validateRepo(value.head.repository, "snapshot.head.repository");
  text(value.head.owner, "snapshot.head.owner");
  if (value.head.ref !== null) validateRef(value.head.ref, "snapshot.head.ref");
  if (value.head.oid !== null) validateOid(value.head.oid, "snapshot.head.oid");
  if (
    value.committed !== (value.headOid !== null) ||
    value.head.oid !== value.headOid ||
    value.detached !== (value.branch === null && value.committed) ||
    value.head.ref !== value.branch
  )
    throw new ContractError("snapshot head state is inconsistent.");
  exact(
    value.base,
    ["evidence", "oid", "ref", "repository", "source"],
    "snapshot.base",
  );
  validateRepo(value.base.repository, "snapshot.base.repository");
  validateRef(value.base.ref, "snapshot.base.ref");
  validateOid(value.base.oid, "snapshot.base.oid");
  if (
    ![
      "explicit",
      "branch-config",
      "existing-pr",
      "github-default",
      "origin-head",
    ].includes(value.base.source) ||
    hasControl(value.base.evidence)
  )
    throw new ContractError("snapshot.base authority is invalid.");
  if (value.candidate !== null) {
    exact(
      value.candidate,
      [
        "baseOid",
        "changedPaths",
        "commitCount",
        "commitSubjects",
        "headOid",
        "truncated",
      ],
      "snapshot.candidate",
    );
    validateOid(value.candidate.baseOid, "snapshot.candidate.baseOid");
    validateOid(value.candidate.headOid, "snapshot.candidate.headOid");
    if (
      value.candidate.baseOid !== value.base.oid ||
      value.candidate.headOid !== value.headOid ||
      !Number.isSafeInteger(value.candidate.commitCount) ||
      value.candidate.commitCount < 0 ||
      typeof value.candidate.truncated !== "boolean"
    )
      throw new ContractError("snapshot candidate is invalid.");
    orderedList(
      value.candidate.commitSubjects,
      "snapshot.candidate.commitSubjects",
    );
    list(value.candidate.changedPaths, "snapshot.candidate.changedPaths");
  }
  if (value.upstream !== null) {
    exact(value.upstream, ["ref", "remote"], "snapshot.upstream");
    text(value.upstream.remote, "snapshot.upstream.remote");
    validateRef(value.upstream.ref, "snapshot.upstream.ref");
  }
  if (!Array.isArray(value.remotes))
    throw new ContractError("snapshot.remotes must be an array.");
  for (const remote of value.remotes) {
    exact(remote, ["fetch", "name", "push"], "remote");
    text(remote.name, "remote.name");
    validateRepo(remote.fetch, "remote.fetch");
    validateRepo(remote.push, "remote.push");
  }
  exact(value.relation, ["ahead", "behind", "divergence"], "snapshot.relation");
  const count = (entry) =>
    entry === null || (Number.isSafeInteger(entry) && entry >= 0);
  if (
    !count(value.relation.ahead) ||
    !count(value.relation.behind) ||
    !["equal", "ahead", "behind", "diverged", "unborn", "unknown"].includes(
      value.relation.divergence,
    )
  )
    throw new ContractError("snapshot.relation is invalid.");
  validatePrFacts(value.pr);
  if (
    !/^[0-9a-f]{64}$/.test(value.identity) ||
    snapshotWithIdentity(value).identity !== value.identity
  )
    throw new ContractError("snapshot identity is invalid.");
  return value;
}

function validateChecks(value, headOid) {
  exact(
    value,
    ["checks", "commitStatus", "head", "reason", "refreshed", "status", "tree"],
    "request.checks",
  );
  if (
    !["PASS", "UNCOVERED"].includes(value.status) ||
    typeof value.refreshed !== "boolean" ||
    typeof value.commitStatus !== "boolean" ||
    value.head !== headOid ||
    !/^[0-9a-f]{64}$/.test(value.tree) ||
    (value.status === "PASS" ? value.reason !== null : hasControl(value.reason)) ||
    !Array.isArray(value.checks) ||
    value.checks.some(
      (check) =>
        !check ||
        typeof check !== "object" ||
        Object.keys(check).sort().join() !== "id,status" ||
        hasControl(check.id) ||
        !["passed", "skipped"].includes(check.status),
    )
  )
    throw new ContractError("request.checks is invalid.");
}

function validateReview(value, headOid) {
  const complete = value?.status === "COMPLETE";
  exact(
    value,
    complete
      ? ["accepted", "counts", "head", "judges", "level", "risk", "status", "tree", "uncovered"]
      : ["head", "status", "tree", "uncovered"],
    "request.review",
  );
  if (
    !["COMPLETE", "UNCOVERED"].includes(value.status) ||
    value.head !== headOid ||
    !/^[0-9a-f]{64}$/.test(value.tree)
  )
    throw new ContractError("request.review is invalid.");
  list(value.uncovered, "request.review.uncovered");
  if (!complete) return;
  exact(value.risk, ["exception", "inferred", "level", "requested", "signals"], "request.review.risk");
  exact(value.counts, ["accepted", "fixed", "ok"], "request.review.counts");
  exact(value.judges, ["agent", "person", "reviewer"], "request.review.judges");
  const total = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (
    !["light", "full"].includes(value.level) ||
    !["normal", "high"].includes(value.risk.level) ||
    !["normal", "high"].includes(value.risk.inferred) ||
    ![null, "high"].includes(value.risk.requested) ||
    (value.risk.exception !== null && hasControl(value.risk.exception)) ||
    [...Object.values(value.counts), ...Object.values(value.judges)].some((count) => !Number.isInteger(count) || count < 0) ||
    total(value.judges) !== total(value.counts) ||
    !Array.isArray(value.accepted) ||
    value.accepted.length !== value.counts.accepted
  )
    throw new ContractError("request.review is invalid.");
  list(value.risk.signals, "request.review.risk.signals");
  for (const item of value.accepted) {
    exact(item, ["by", "id", "reason", "where"], "request.review.accepted");
    text(item.id, "request.review.accepted.id");
    text(item.where, "request.review.accepted.where");
    multiline(item.reason, "request.review.accepted.reason");
    if (!["agent", "person"].includes(item.by))
      throw new ContractError("request.review.accepted.by is invalid.");
  }
}

function validateSize(value, headOid) {
  exact(
    value,
    ["added", "deleted", "exception", "excluded", "head", "limits", "status", "total", "uncovered"],
    "request.size",
  );
  exact(value.limits, ["block", "warn"], "request.size.limits");
  const counts = [value.added, value.deleted, value.total, value.limits.warn, value.limits.block];
  if (
    !["OK", "WARN", "EXCEPTION"].includes(value.status) ||
    value.head !== headOid ||
    counts.some((count) => !Number.isInteger(count) || count < 0) ||
    value.total !== value.added + value.deleted ||
    (value.status === "EXCEPTION") !== (value.exception !== null) ||
    (value.status === "EXCEPTION" && value.total <= value.limits.block)
  )
    throw new ContractError("request.size is invalid.");
  if (value.exception !== null) text(value.exception, "request.size.exception");
  list(value.excluded, "request.size.excluded");
  list(value.uncovered, "request.size.uncovered");
}

function validateRules(value, headOid) {
  exact(value, ["adr", "dependencies", "docs", "head", "migration", "regression", "rollback"], "request.rules");
  const { regression, dependencies, docs, migration, adr, rollback } = value;
  validateRollback(rollback);
  exact(docs, ["code", "docs", "status"], "request.rules.docs");
  exact(migration, ["status"], "request.rules.migration");
  exact(adr, ["adrs", "signals", "status", "uncovered"], "request.rules.adr");
  if (
    !Array.isArray(adr.signals) ||
    !Array.isArray(adr.adrs) ||
    !Array.isArray(adr.uncovered) ||
    !adr.uncovered.every((kind) => ["config", "dependency", "schema"].includes(kind)) ||
    new Set(adr.uncovered).size !== adr.uncovered.length ||
    !adr.signals.every((signal) => signal === "breaking" || /^(config|dependency|folder|schema):./s.test(signal)) ||
    (adr.status === "NO_SIGNAL") !== (adr.signals.length === 0) ||
    (adr.status === "DOCUMENTED" && !adr.adrs.length) ||
    (adr.status === "WARN" && adr.adrs.length > 0) ||
    !["NO_SIGNAL", "DOCUMENTED", "WARN"].includes(adr.status)
  )
    throw new ContractError("request.rules is invalid.");
  list(adr.signals, "request.rules.adr.signals");
  list(adr.adrs, "request.rules.adr.adrs");
  if (
    !["NOT_APPLICABLE", "NO_CODE", "DOCUMENTED", "WARN"].includes(docs.status) ||
    !Number.isSafeInteger(docs.code) ||
    docs.code < 0 ||
    (docs.status === "NO_CODE") !== (docs.status !== "NOT_APPLICABLE" && docs.code === 0) ||
    !Array.isArray(docs.docs) ||
    (docs.status === "DOCUMENTED" && !docs.docs.length) ||
    (docs.status === "WARN" && docs.docs.length > 0) ||
    !["NOT_BREAKING", "DOCUMENTED", "WARN"].includes(migration.status)
  )
    throw new ContractError("request.rules is invalid.");
  list(docs.docs, "request.rules.docs.docs");
  exact(regression, ["exception", "fix", "status", "tests"], "request.rules.regression");
  exact(dependencies, ["added", "lockfile", "status", "uncovered"], "request.rules.dependencies");
  if (
    value.head !== headOid ||
    !["NOT_FIX", "TESTED", "EXCEPTION", "UNCOVERED"].includes(regression.status) ||
    typeof regression.fix !== "boolean" ||
    (regression.status === "NOT_FIX") === regression.fix ||
    (regression.status === "EXCEPTION") !== (regression.exception !== null) ||
    !Array.isArray(regression.tests) ||
    (regression.status === "TESTED") !== (regression.fix && regression.tests.length > 0) ||
    !["COVERED", "UNCOVERED"].includes(dependencies.status) ||
    !Array.isArray(dependencies.added)
  )
    throw new ContractError("request.rules is invalid.");
  if (regression.exception !== null) text(regression.exception, "request.rules.regression.exception");
  list(regression.tests, "request.rules.regression.tests");
  list(dependencies.lockfile, "request.rules.dependencies.lockfile");
  list(dependencies.uncovered, "request.rules.dependencies.uncovered");
  for (const item of dependencies.added) {
    exact(item, ["license", "manifest", "name", "reason", "section", "version"], "request.rules.dependencies.added");
    for (const key of ["manifest", "name", "reason", "section", "version"])
      text(item[key], `request.rules.dependencies.added.${key}`);
    if (item.license !== null) text(item.license, "request.rules.dependencies.added.license");
  }
  if (
    dependencies.status === "UNCOVERED" &&
    (dependencies.added.length || dependencies.lockfile.length || dependencies.uncovered.length)
  )
    throw new ContractError("request.rules is invalid.");
}

// A sealed rollback is never a block: only DOCUMENTED carries findings.
function validateRollback(value) {
  exact(value, ["findings", "status"], "request.rules.rollback");
  if (
    !Array.isArray(value.findings) ||
    !["UNCOVERED", "NO_RISK", "DOCUMENTED"].includes(value.status) ||
    (value.status === "DOCUMENTED") !== (value.findings.length > 0)
  )
    throw new ContractError("request.rules is invalid.");
  for (const item of value.findings) {
    exact(item, ["file", "line", "pattern"], "request.rules.rollback.findings");
    text(item.file, "request.rules.rollback.findings.file");
    text(item.pattern, "request.rules.rollback.findings.pattern");
    if (!Number.isSafeInteger(item.line) || item.line < 1) throw new ContractError("request.rules is invalid.");
  }
}

const CRITERION_ID = /^[CS][1-9]\d{0,3}$/;

function validateCriteria(value) {
  exact(value, ["criteria", "ficha", "reason", "status", "task"], "request.criteria");
  if (!Array.isArray(value.criteria)) throw new ContractError("request.criteria is invalid.");
  for (const item of value.criteria) {
    exact(item, ["id", "kind", "ref"], "request.criteria.criteria");
    if (!CRITERION_ID.test(item.id) || !["test", "manual"].includes(item.kind)) throw new ContractError("request.criteria is invalid.");
    text(item.ref, "request.criteria.criteria.ref");
  }
  for (const field of ["task", "ficha", "reason"]) if (value[field] !== null) text(value[field], `request.criteria.${field}`);
  const covered = value.status === "COVERED";
  if (
    !["COVERED", "UNCOVERED"].includes(value.status) ||
    covered !== (value.reason === null) ||
    covered !== (value.criteria.length > 0) ||
    (covered && (value.task === null || value.ficha === null)) ||
    new Set(value.criteria.map((item) => item.id)).size !== value.criteria.length
  )
    throw new ContractError("request.criteria is invalid.");
}

function validateUi(value) {
  exact(value, ["pilot", "screens", "status", "unit", "visual"], "request.ui");
  text(value.unit, "request.ui.unit");
  list(value.screens, "request.ui.screens");
  const none = value.status === "NONE";
  if (
    !["NONE", "UNCOVERED", "PENDING", "REVIEWED"].includes(value.status) ||
    ![null, "auto-nowait"].includes(value.pilot) ||
    none !== (value.visual === null) ||
    none !== (value.screens.length === 0)
  )
    throw new ContractError("request.ui is invalid.");
  if (none) return;
  const { visual } = value;
  exact(visual, ["captures", "comparison", "findings", "message", "reason", "status", "unmapped"], "request.ui.visual");
  if (
    !["COVERED", "UNCOVERED"].includes(visual.status) ||
    (visual.status === "COVERED") !== (visual.reason === null) ||
    !Array.isArray(visual.findings)
  )
    throw new ContractError("request.ui.visual is invalid.");
  if (visual.reason !== null) text(visual.reason, "request.ui.visual.reason");
  text(visual.message, "request.ui.visual.message");
  list(visual.captures, "request.ui.visual.captures");
  list(visual.unmapped, "request.ui.visual.unmapped");
  // ADR 0004: the captures by outcome of the comparison with the approved ones.
  exact(visual.comparison, ["changed", "noReference", "same"], "request.ui.visual.comparison");
  for (const key of ["changed", "noReference", "same"]) list(visual.comparison[key], `request.ui.visual.comparison.${key}`);
  for (const item of visual.findings) {
    exact(item, ["file", "message", "route", "rule", "theme", "viewport"], "request.ui.visual.findings");
    for (const key of ["file", "message", "route", "rule", "theme", "viewport"]) text(item[key], `request.ui.visual.findings.${key}`);
  }
}

export function validateRequest(value) {
  exact(
    value,
    ["checks", "criteria", "delivery", "expected", "pr", "review", "rules", "schema", "size", "ui"],
    "request",
  );
  if (value.schema !== "flow-pr/request-v2")
    throw new ContractError(
      "request must be a runtime-owned flow-pr/request-v2.",
    );
  exact(value.expected, ["intent", "snapshot"], "request.expected");
  validateSnapshot(value.expected.snapshot);
  exact(value.expected.intent, ["push", "upstream"], "request.expected.intent");
  if (
    !["publish", "verify-existing"].includes(value.expected.intent.push) ||
    !["set", "verify"].includes(value.expected.intent.upstream)
  )
    throw new ContractError("request intent is invalid.");
  exact(value.delivery, ["head", "mode", "push", "target"], "request.delivery");
  if (!["same-repo", "fork"].includes(value.delivery.mode))
    throw new ContractError("request delivery mode is invalid.");
  validateRepo(value.delivery.target, "request.delivery.target");
  exact(value.delivery.push, ["remote", "repository"], "request.delivery.push");
  text(value.delivery.push.remote, "request.delivery.push.remote");
  validateRepo(
    value.delivery.push.repository,
    "request.delivery.push.repository",
  );
  exact(
    value.delivery.head,
    ["owner", "ref", "repository"],
    "request.delivery.head",
  );
  text(value.delivery.head.owner, "request.delivery.head.owner");
  validateRef(value.delivery.head.ref, "request.delivery.head.ref");
  validateRepo(
    value.delivery.head.repository,
    "request.delivery.head.repository",
  );
  exact(
    value.pr,
    ["body", "draft", "labels", "title", "updateExisting"],
    "request.pr",
  );
  text(value.pr.title, "request.pr.title");
  multiline(value.pr.body, "request.pr.body");
  if (typeof value.pr.draft !== "boolean")
    throw new ContractError("request.pr.draft is invalid.");
  exact(value.pr.labels, ["add", "remove"], "request.pr.labels");
  list(value.pr.labels.add, "request.pr.labels.add");
  list(value.pr.labels.remove, "request.pr.labels.remove");
  if (
    value.pr.labels.add.some((label) => value.pr.labels.remove.includes(label))
  )
    throw new ContractError("request labels add/remove overlap.");
  if (
    !Array.isArray(value.pr.updateExisting) ||
    value.pr.updateExisting.some(
      (field) => !["title", "body", "draft", "labels"].includes(field),
    ) ||
    new Set(value.pr.updateExisting).size !== value.pr.updateExisting.length
  )
    throw new ContractError("request.pr.updateExisting is invalid.");
  validateSize(value.size, value.expected.snapshot.headOid);
  validateChecks(value.checks, value.expected.snapshot.headOid);
  validateReview(value.review, value.expected.snapshot.headOid);
  validateRules(value.rules, value.expected.snapshot.headOid);
  validateCriteria(value.criteria);
  validateUi(value.ui);
  return value;
}

// The person's one-line motive: at most 500 characters, never blank.
function motive(value, label) {
  if (typeof value !== "string" || value.length > 500)
    throw new ContractError(`${label} is invalid.`);
  text(value, label);
  if (!value.trim()) throw new ContractError(`${label} needs the person's motive.`);
}

export function validateIntent(value) {
  // commitStatus, criteriaEvidence, risk, riskException, sizeException, regressionException,
  // dependencyReasons, uiPilot and uiReviewed are optional so an intent written before
  // they existed stays valid.
  const optional = [
    "commitStatus",
    "criteriaEvidence",
    "dependencyReasons",
    "regressionException",
    "risk",
    "riskException",
    "sizeException",
    "uiPilot",
    "uiReviewed",
  ].filter(
    (key) => value && Object.hasOwn(value, key),
  );
  exact(
    value,
    [
      "body",
      ...optional,
      "deliveryMode",
      "draft",
      "labels",
      "push",
      "schema",
      "title",
      "updateExisting",
    ],
    "intent",
  );
  if ("commitStatus" in value && typeof value.commitStatus !== "boolean")
    throw new ContractError("intent.commitStatus is invalid.");
  // Only the person confirms the screens, or chooses to publish with them pending.
  if ("uiPilot" in value && ![null, "auto-nowait"].includes(value.uiPilot))
    throw new ContractError('intent.uiPilot must be null or "auto-nowait".');
  if ("uiReviewed" in value && typeof value.uiReviewed !== "boolean")
    throw new ContractError("intent.uiReviewed must be true or false.");
  // Only the person raises the risk or lowers it, with their own motive; never both.
  if ("risk" in value && ![null, "high"].includes(value.risk))
    throw new ContractError("intent.risk must be null or high.");
  if ("riskException" in value && value.riskException !== null) {
    if (typeof value.riskException !== "string" || value.riskException.length > 500)
      throw new ContractError("intent.riskException is invalid.");
    text(value.riskException, "intent.riskException");
    if (!value.riskException.trim())
      throw new ContractError("intent.riskException needs the person's motive.");
    if (value.risk === "high")
      throw new ContractError("intent cannot raise and lower the risk at once.");
  }
  // Only the person lets an oversized diff through, with their own motive.
  if ("sizeException" in value && value.sizeException !== null) {
    if (typeof value.sizeException !== "string" || value.sizeException.length > 500)
      throw new ContractError("intent.sizeException is invalid.");
    text(value.sizeException, "intent.sizeException");
    if (!value.sizeException.trim())
      throw new ContractError("intent.sizeException needs the person's motive.");
  }
  // Only the person lets a fix without a new test through, with their own motive.
  if ("regressionException" in value && value.regressionException !== null)
    motive(value.regressionException, "intent.regressionException");
  // One reason of the person per new dependency; null means none.
  if ("dependencyReasons" in value && value.dependencyReasons !== null) {
    const reasons = value.dependencyReasons;
    if (!Array.isArray(reasons) || reasons.length === 0)
      throw new ContractError("intent.dependencyReasons must be null or a non-empty list.");
    for (const item of reasons) {
      exact(item, ["name", "reason"], "intent.dependencyReasons");
      text(item.name, "intent.dependencyReasons.name");
      motive(item.reason, "intent.dependencyReasons.reason");
    }
    if (new Set(reasons.map((item) => item.name)).size !== reasons.length)
      throw new ContractError("intent.dependencyReasons repeats a dependency.");
  }
  // One piece of evidence per acceptance criterion: a test file or the manual step and its result.
  if ("criteriaEvidence" in value && value.criteriaEvidence !== null) {
    const evidence = value.criteriaEvidence;
    if (!Array.isArray(evidence) || evidence.length === 0)
      throw new ContractError("intent.criteriaEvidence must be null or a non-empty list.");
    for (const item of evidence) {
      exact(item, ["id", "kind", "ref"], "intent.criteriaEvidence");
      if (!CRITERION_ID.test(item.id) || !["test", "manual"].includes(item.kind))
        throw new ContractError("intent.criteriaEvidence needs a C# or S# id and kind test or manual.");
      motive(item.ref, "intent.criteriaEvidence.ref");
    }
    if (new Set(evidence.map((item) => item.id)).size !== evidence.length)
      throw new ContractError("intent.criteriaEvidence repeats a criterion.");
  }
  if (value.schema !== "flow-pr/intent-v2")
    throw new ContractError("intent must be flow-pr/intent-v2.");
  text(value.title, "intent.title");
  multiline(value.body, "intent.body");
  if (typeof value.draft !== "boolean")
    throw new ContractError("intent.draft is invalid.");
  if (!["same-repo", "fork"].includes(value.deliveryMode))
    throw new ContractError("intent.deliveryMode is invalid.");
  if (!["publish", "verify-existing"].includes(value.push))
    throw new ContractError("intent.push is invalid.");
  exact(value.labels, ["add", "remove"], "intent.labels");
  list(value.labels.add, "intent.labels.add");
  list(value.labels.remove, "intent.labels.remove");
  if (value.labels.add.some((label) => value.labels.remove.includes(label)))
    throw new ContractError("intent labels add/remove overlap.");
  if (
    !Array.isArray(value.updateExisting) ||
    value.updateExisting.some(
      (field) => !["title", "body", "draft", "labels"].includes(field),
    ) ||
    new Set(value.updateExisting).size !== value.updateExisting.length
  )
    throw new ContractError("intent.updateExisting is invalid.");
  return value;
}
