import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import { resolveTempRoot } from "../scripts/lib/flow-pr-temp.mjs";

const windowsOnly = { skip: process.platform !== "win32" };
const localAppData = process.env.LOCALAPPDATA || "";
const standard = path.join(localAppData, "Temp");

function withSession(run) {
  const session = fs.mkdtempSync(path.join(standard, "flow-pr-session-"));
  try {
    run(session);
  } finally {
    fs.rmSync(session, { recursive: true, force: true });
  }
}

test(
  "a session-scoped subfolder of the standard Windows Temp is used as is",
  windowsOnly,
  () =>
    withSession((session) => {
      assert.equal(
        resolveTempRoot({ tmpdir: session, localAppData, platform: "win32" }),
        session,
      );
    }),
);

test(
  "a nested session folder under the standard Windows Temp is used as is",
  windowsOnly,
  () =>
    withSession((session) => {
      const nested = path.join(session, "child");
      fs.mkdirSync(nested);
      assert.equal(
        resolveTempRoot({ tmpdir: nested, localAppData, platform: "win32" }),
        nested,
      );
    }),
);

test("the standard Windows Temp itself is still accepted", windowsOnly, () => {
  assert.equal(
    resolveTempRoot({ tmpdir: standard, localAppData, platform: "win32" }),
    standard,
  );
});

test(
  "a custom temp root outside the standard Temp still falls back to it",
  windowsOnly,
  () => {
    assert.equal(
      resolveTempRoot({ tmpdir: localAppData, localAppData, platform: "win32" }),
      standard,
    );
  },
);

test(
  "a session folder without a usable standard Temp stays unsupported",
  windowsOnly,
  () =>
    withSession((session) => {
      for (const missing of ["", path.join(session, "no-local-app-data")]) {
        assert.throws(
          () =>
            resolveTempRoot({
              tmpdir: session,
              localAppData: missing,
              platform: "win32",
            }),
          { code: "temp-root-unsupported" },
        );
      }
    }),
);

test(
  "POSIX roots keep their exact rules",
  { skip: process.platform === "win32" },
  () => {
  assert.equal(
    resolveTempRoot({ tmpdir: "/tmp", localAppData: "", platform: "linux" }),
    path.resolve("/tmp"),
  );
  assert.throws(
    () =>
      resolveTempRoot({
        tmpdir: "/tmp/session-x",
        localAppData: "",
        platform: "linux",
      }),
    { code: "temp-root-unsupported" },
  );
  },
);

test(
  "a junction session folder, or a child reached through one, falls back to the standard Temp",
  windowsOnly,
  () =>
    withSession((session) => {
      const real = path.join(session, "real");
      fs.mkdirSync(path.join(real, "child"), { recursive: true });
      const link = path.join(session, "link");
      fs.symlinkSync(real, link, "junction");
      try {
        for (const tmpdir of [link, path.join(link, "child")])
          assert.equal(
            resolveTempRoot({ tmpdir, localAppData, platform: "win32" }),
            standard,
          );
      } finally {
        fs.unlinkSync(link);
      }
    }),
);

test(
  "prefix and dot-dot tricks next to the standard Temp fall back to it",
  windowsOnly,
  () => {
    for (const tmpdir of [
      `${standard}2`,
      path.join(standard, "x", "..", "..", "Temp2"),
    ])
      assert.equal(
        resolveTempRoot({ tmpdir, localAppData, platform: "win32" }),
        standard,
      );
  },
);
