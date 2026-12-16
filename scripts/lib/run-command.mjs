import { spawnSync } from "node:child_process";

// The one place that spawns a program synchronously. Callers adapt the result
// to the shape they need; output is never trimmed here because some callers
// parse NUL-separated or byte-exact output.
export function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    input: options.input,
    encoding: "utf8",
    shell: false,
    env: options.env || process.env,
    ...(options.maxBuffer === undefined ? {} : { maxBuffer: options.maxBuffer }),
  });
  return {
    ok: result.status === 0 && !result.error,
    stdout: result.stdout || "",
    stderr: result.stderr || result.error?.message || "",
    status: result.status,
    signal: result.signal,
    error: result.error || null,
  };
}
