// Deterministic secret detection for /flow-commit. Rules match known token
// formats only (no entropy guessing); findings carry the rule and line, and
// the matched value stays internal so callers never print it.

const BINARY_PROBE_BYTES = 8000;

const TOKEN_RULES = [
  {
    rule: "private-key",
    pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g,
  },
  { rule: "aws-access-key-id", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    rule: "github-token",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/g,
  },
  {
    rule: "anthropic-api-key",
    pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
    needsDigit: true,
  },
  {
    rule: "openai-api-key",
    pattern: /\bsk-(?!ant-)(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g,
    needsDigit: true,
  },
  {
    rule: "slack-token",
    pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
    needsDigit: true,
  },
];

const PRIVATE_KEY_END = /-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/;
const ENV_FILE = /^\.env(?:\..+)?$/;
const ENV_TEMPLATE = /\.(?:example|sample|template|dist)$/;
const ENV_ASSIGNMENT = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY/;

export const isBinary = (bytes) =>
  bytes.subarray(0, BINARY_PROBE_BYTES).includes(0);

const isEnvFile = (filePath) => {
  const name = filePath.split("/").pop();
  return ENV_FILE.test(name) && !ENV_TEMPLATE.test(name);
};

function envValue(raw) {
  let value = raw.trim();
  const quote = value[0];
  if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length > 1)
    value = value.slice(1, -1).trim();
  else value = value.replace(/\s+#.*$/, "");
  if (!value || value.startsWith("$") || value.startsWith("#")) return null;
  return value;
}

// Returns every finding as { rule, line, value } with 1-based lines.
export function findSecrets(text, filePath) {
  const findings = [];
  const envFile = isEnvFile(filePath);
  const lines = text.split(/\r?\n/);
  lines.forEach((content, index) => {
    const line = index + 1;
    for (const { rule, pattern, needsDigit } of TOKEN_RULES) {
      for (const match of content.matchAll(pattern)) {
        if (needsDigit && !/[0-9]/.test(match[0])) continue;
        // A key's identity is its material, not its shared header line.
        const value =
          rule === "private-key" ? privateKeyBlock(lines, index) : match[0];
        findings.push({ rule, line, value });
      }
    }
    if (!envFile) return;
    const assignment = ENV_ASSIGNMENT.exec(content);
    if (!assignment || !SECRET_NAME.test(assignment[1].toUpperCase())) return;
    const value = envValue(assignment[2]);
    if (value)
      findings.push({ rule: "env-secret-assignment", line, value: content.trim() });
  });
  return findings;
}

function privateKeyBlock(lines, start) {
  const end = lines.findIndex(
    (content, index) => index >= start && PRIVATE_KEY_END.test(content),
  );
  // A bare header with no END line is a mention, not key material.
  return lines.slice(start, end === -1 ? start + 1 : end + 1).join("\n");
}

// Keeps only the findings the change adds: a value already present in the
// base text is dropped as many times as it appears there.
export function addedSecrets(text, baseText, filePath) {
  const baseCounts = new Map();
  for (const { rule, value } of findSecrets(baseText, filePath)) {
    const key = `${rule}\0${value}`;
    baseCounts.set(key, (baseCounts.get(key) || 0) + 1);
  }
  return findSecrets(text, filePath).filter(({ rule, value }) => {
    const key = `${rule}\0${value}`;
    const remaining = baseCounts.get(key) || 0;
    if (remaining === 0) return true;
    baseCounts.set(key, remaining - 1);
    return false;
  });
}
