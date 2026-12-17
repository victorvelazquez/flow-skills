// Text that came from outside (an exception, a roadmap cell, a pull request title) before it is relayed:
// GitHub tokens and the `user:secret@` credentials of remote URLs are replaced with `[redacted]`.
const GITHUB_TOKEN = /gh[opsur]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/g;
// Git and gh echo remote URLs, which may carry `user:secret@` credentials.
const URL_CREDENTIALS = /(:\/\/)[^\s/@]+@/g;

export function redactSecrets(text) {
  return String(text).replace(URL_CREDENTIALS, "$1[redacted]@").replace(GITHUB_TOKEN, "[redacted]");
}
