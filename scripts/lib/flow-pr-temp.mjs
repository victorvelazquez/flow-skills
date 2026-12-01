import fs from "node:fs";
import path from "node:path";

const WINDOWS_TEMP = /^[A-Za-z]:\/Users\/[^/]+\/AppData\/Local\/Temp$/i;

function isSupportedTempRoot(root, platform) {
  const portable = root.replaceAll("\\", "/");
  return platform === "win32"
    ? WINDOWS_TEMP.test(portable)
    : portable === "/tmp" || /^\/var\/folders\/[^/]+\/[^/]+\/T$/.test(portable);
}

function usableDirectory(candidate) {
  try {
    if (!fs.lstatSync(candidate).isDirectory()) return false;
    if (fs.realpathSync(candidate) !== candidate) return false;
    fs.accessSync(candidate, fs.constants.R_OK | fs.constants.W_OK);
  } catch {
    return false;
  }
  return true;
}

function standardWindowsTemp(localAppData, platform) {
  if (platform !== "win32" || !localAppData) return "";
  const candidate = path.resolve(localAppData, "Temp");
  if (!isSupportedTempRoot(candidate, platform)) return "";
  return usableDirectory(candidate) ? candidate : "";
}

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return (
    relative !== "" &&
    !relative.startsWith("..") &&
    !path.isAbsolute(relative)
  );
}

// Session-scoped hosts point os.tmpdir() at a subfolder of the standard
// Windows Temp and only grant the session access inside it. Keep that real
// subfolder so intent files never leave the session area; any other custom
// root falls back to the standard Temp itself, never to a custom directory.
export function resolveTempRoot({ tmpdir, localAppData, platform }) {
  const root = path.resolve(tmpdir);
  if (isSupportedTempRoot(root, platform)) return root;
  const standard = standardWindowsTemp(localAppData, platform);
  if (standard && isInside(root, standard) && usableDirectory(root)) return root;
  if (standard) return standard;
  throw Object.assign(
    new Error(
      `Unsupported OS temp root '${root}'. Use standard Windows LocalAppData Temp (or a session folder inside it), Linux /tmp, or macOS /var/folders/.../T so Flow PR can retain narrow intent-file permissions.`,
    ),
    { code: "temp-root-unsupported" },
  );
}
