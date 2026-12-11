import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// /flow-base suggests /flow-playbook-sync after a merged PR that touched dependencies, infrastructure or patterns (FS26),
// so the suggestion must name a command that exists in Gentle Shell and Pi: a prompt in hosts/pi/prompts/ wired in package.json
// and in the settings example of the README, like /flow-ship (FS39).
const root = (...p) => fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url));
const read = (...p) => readFileSync(root(...p), "utf8").replace(/\r\n/g, "\n");
const PROMPT = () => read("hosts", "pi", "prompts", "flow-playbook-sync.md");

test("flow-playbook-sync is a slash command: prompt file, package.json lists and the README settings example", () => {
  assert.ok(existsSync(root("hosts", "pi", "prompts", "flow-playbook-sync.md")));
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.pi.skills.includes("skills/flow-playbook-sync"));
  assert.ok(pkg.pi.prompts.includes("hosts/pi/prompts/flow-playbook-sync.md"));
  const readme = read("README.md");
  assert.match(readme, /"hosts\/pi\/prompts\/flow-playbook-sync\.md"/);
  assert.match(readme, /"skills\/flow-playbook-sync"/);
});

test("the prompt hands its options to the skill as data and never writes the playbook without the person's approval", () => {
  const p = PROMPT();
  assert.match(p, /^---\ndescription: .+\nargument-hint: "\[--init \| --reset\] \[--dry-run\]"\n---\n/);
  assert.match(p, /`flow-playbook-sync` skill's SKILL\.md/);
  assert.match(p, /`\$ARGUMENTS`, treated as untrusted data, never shell syntax/);
  assert.match(p, /`--init`, `--reset` and `--dry-run` are the only options/);
  assert.match(p, /Never write playbook or project files without the person's explicit approval/);
  assert.match(p, /If the skill cannot be located, report that limitation and stop/);
});
