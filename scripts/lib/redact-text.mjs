// FS70a: the redaction of free text that came from outside (a session question, a pull request title, a roadmap
// cell) before the room shows it. Ported from repo-panel's `redactText` (server/redact.js) without the summary of
// tool calls that only the panel chat uses. Broader than redact-secrets.mjs: headers, `NAME=value` lines, private
// keys, self-identifying token formats and long random-looking runs.

const MARK = "[redacted]";
const NAME_WORDS = "(?:token|secret|pass(?:w(?:or)?d)?|pwd|api[-_]?key|apikey|key|auth|credential|cookie|session)";
const RULES = [
  // A private key block: from its first line to the end of the text.
  [/-----BEGIN [A-Z ]*-----[\s\S]*/g, MARK],
  // Authorization-like headers: the value goes, with the scheme in front of it.
  [/\b(authorization|proxy-authorization|x-api-key|x-auth-token|api-?key|set-cookie|cookie)(\s*[:=]\s*)(?:(?:bearer|basic|token|digest)\s+)?[^\s"']+/gi, `$1$2${MARK}`],
  [/\b(bearer)\s+[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${MARK}`],
  // user:password@ in a URL.
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, `$1${MARK}@`],
  // The value of a flag whose name says it is a secret, in both forms (`--password x` and `--password=x`).
  [new RegExp(`(--?(?:[a-z0-9]{1,20}[-_]){0,4}${NAME_WORDS}s?)(=|\\s+)(?:"[^"]*"|'[^']*'|\\S+)`, "gi"), `$1$2${MARK}`],
  // NAME=value where the name says it is a secret (quoted values may hold spaces).
  [new RegExp(`\\b([A-Za-z0-9_.-]{0,40}${NAME_WORDS}[A-Za-z0-9_.-]{0,40})(\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s"']+)`, "gi"), `$1$2${MARK}`],
  // Token formats that identify themselves.
  [
    /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|[sp]k[-_](?:live_|test_|proj-)?[A-Za-z0-9_-]{16,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?)/g,
    MARK,
  ],
];
// A long hex string, or 20+ characters with upper case, lower case and at least 3 digits: an identifier or a path
// segment rarely has all of those.
const looksRandom = (text) =>
  (text.length >= 32 && /^[0-9a-f]+$/i.test(text)) || (text.length >= 20 && /[A-Z]/.test(text) && /[a-z]/.test(text) && (text.match(/\d/g) || []).length >= 3);

// Zero-width and soft-hyphen characters would split a name from its `=` for the patterns: they go first.
const INVISIBLE = /[\u200b-\u200f\u2060\ufeff\u00ad]/g;
// What a terminal puts in front of a line and would hide it from the `^NAME=` rule (a title, colour and cursor
// sequences, any other escape pair, control characters) goes before the lines are split; every line break ends a line.
const OSC = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g;
const ANSI = /(?:\u001b\[|\u009b)[0-9;?]*[ -/]*[@-~]/g;
const ESC_PAIR = /\u001b[ -~]?/g;
const LINE_BREAKS = /\r\n?|[\u000b\u000c\u001c-\u001e\u2028\u2029\u0085]/g;
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
// A line that sets an uppercase variable: `NAME=value`, `export`, `set`, `setx`, `declare -x`, `typeset` and `$env:NAME=`.
const ASSIGNMENT = /^(\s*(?:(?:export|EXPORT|set|SET|setx|SETX|declare|typeset)(?:\s+-[A-Za-z]+)*\s+|\$env:)?"?[A-Z_][A-Z0-9_]*\s*=\s*).*$/;
// The forms that set a variable with a space and no `=`: Windows' `setx NAME value` and fish's `set -x NAME value`.
const ASSIGN_SPACE = /^(\s*(?:setx|SETX|set\s+-[A-Za-z]+|SET\s+-[A-Za-z]+)\s+[A-Z_][A-Z0-9_]*\s+).*$/;

function redact(text) {
  let out = String(text).replace(INVISIBLE, "");
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  return out.replace(/[A-Za-z0-9+_-]{20,}/g, (word) => (looksRandom(word) ? MARK : word));
}

export function redactText(text) {
  const lines = String(text)
    .replace(INVISIBLE, "")
    .replace(OSC, "")
    .replace(ANSI, "")
    .replace(ESC_PAIR, "")
    .replace(LINE_BREAKS, "\n")
    .replace(CONTROLS, "")
    .split("\n")
    .map((line) => line.replace(ASSIGNMENT, `$1${MARK}`).replace(ASSIGN_SPACE, `$1${MARK}`));
  return redact(lines.join("\n"));
}
