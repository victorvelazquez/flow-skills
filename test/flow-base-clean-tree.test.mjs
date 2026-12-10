import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "scripts",
  "flow-base.mjs",
);

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function repo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fb-clean-")));
  git(root, "init", "-q", "-b", "work");
  fs.writeFileSync(path.join(root, "a.txt"), "one\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  git(root, "branch", "main");
  return root;
}

function snapshot(root) {
  return {
    refs: git(root, "for-each-ref", "--format=%(refname) %(objectname)"),
    head: git(root, "symbolic-ref", "HEAD"),
    index: git(root, "diff", "--cached", "--name-only"),
    status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
    stash: git(root, "stash", "list"),
  };
}

const dirtiers = {
  "a modified tracked file": (root) => fs.writeFileSync(path.join(root, "a.txt"), "changed\n"),
  "an untracked file": (root) => fs.writeFileSync(path.join(root, "new.txt"), "new\n"),
  "a staged file": (root) => {
    fs.writeFileSync(path.join(root, "a.txt"), "staged\n");
    git(root, "add", "a.txt");
  },
};

for (const [label, dirty] of Object.entries(dirtiers)) {
  for (const args of [["main"], ["--exact-branch", "main"]]) {
    test(`flow-base ${args.join(" ")} refuses with ${label} and discards nothing`, () => {
      const root = repo();
      dirty(root);
      const contents = Object.fromEntries(
        fs.readdirSync(root).filter((name) => name !== ".git")
          .map((name) => [name, fs.readFileSync(path.join(root, name), "utf8")]),
      );
      const before = snapshot(root);
      const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
      assert.equal(result.status, 1);
      const json = JSON.parse(result.stdout);
      assert.equal(json.success, false);
      assert.equal(json.mode, "direct");
      assert.equal(json.requestedBranch, "main");
      assert.equal(json.dirty, true);
      assert.equal(json.hint, "/flow-base --stash");
      assert.equal(json.nextAction, "error");
      assert.match(json.error, /^Direct branch switching requires a clean worktree; no changes were discarded\./);
      assert.deepEqual(snapshot(root), before);
      for (const [name, text] of Object.entries(contents))
        assert.equal(fs.readFileSync(path.join(root, name), "utf8"), text);
    });
  }
}
