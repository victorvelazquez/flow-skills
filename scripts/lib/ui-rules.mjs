/**
 * ui-rules.mjs — the per-repo UI configuration (.flow/ui.json), the static UI
 * rules of the catalog and the list of screens waiting for a human review.
 *
 * Every rule runs only on changed lines and only when the configuration turns it
 * on: without declared tokens there is no color rule, without an icon library no
 * icon rule, without a language file no text rule. Nothing here knows a project.
 */

import fs from "node:fs";
import path from "node:path";
import { walkDir, WALK_SKIP_DIRS } from "./helpers.mjs";

export const UI_CONFIG_PATH = ".flow/ui.json";
export const DEFAULT_PENDING_SCREENS = "docs/PANTALLAS-PENDIENTES.md";

const ICON_LIBRARIES = [
  "lucide-react", "lucide-vue-next", "react-icons", "@heroicons/react", "@tabler/icons-react",
  "@phosphor-icons/react", "phosphor-react", "@mui/icons-material", "@radix-ui/react-icons",
  "@iconify/react", "react-feather", "@ant-design/icons", "@chakra-ui/icons",
  "@fortawesome/react-fontawesome", "@fortawesome/free-solid-svg-icons",
  "@fortawesome/free-regular-svg-icons", "@fortawesome/free-brands-svg-icons",
];
const TOKEN_FILE = /(^|[._-])tokens?([._-]|$)/i;
const TOKEN_EXTS = new Set([".css", ".scss", ".less", ".json", ".ts", ".js"]);
const I18N_DIRS = new Set(["locales", "locale", "i18n", "lang", "translations", "messages"]);
const MARKUP_FILE = /\.(tsx|jsx|vue|svelte|astro|html?)$/i;

// A hex color, rgb()/hsl() not built on a CSS variable, or a Tailwind arbitrary color.
const RAW_COLOR = /(?<![\w&/])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?)\((?!\s*var\()/i;
const IMPORT_SOURCE = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)["']([^"']+)["']/g;
const TEXT_ATTRIBUTE = /\b(?:placeholder|title|aria-label|alt)\s*=\s*(["'])[^"']*\p{L}[^"']*\1/u;
const TEXT_BETWEEN_TAGS = />[^<>{}]*\p{L}[^<>{}]*</u;

/** The configuration, or `present: false`; invalid JSON is an error the person must fix. */
export function readUiConfig(cwd) {
  const file = path.join(cwd, UI_CONFIG_PATH);
  if (!fs.existsSync(file)) return { path: UI_CONFIG_PATH, present: false, config: null };
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${UI_CONFIG_PATH} is not valid JSON (${error.message}): fix it or delete it and run --init`);
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(`${UI_CONFIG_PATH} must hold a JSON object: fix it or delete it and run --init`);
  }
  return { path: UI_CONFIG_PATH, present: true, config };
}

const relative = (cwd, file) => path.relative(cwd, file).replace(/\\/g, "/");

/** What --init proposes: only what the repo already shows, never a guess. */
export function proposeUiConfig(cwd, dependencies) {
  const files = walkDir(cwd, WALK_SKIP_DIRS).map((file) => relative(cwd, file));
  const tokens = files
    .filter((file) => TOKEN_EXTS.has(path.extname(file).toLowerCase()))
    .filter((file) => TOKEN_FILE.test(path.basename(file, path.extname(file))))
    .sort();
  const i18n = files
    .filter((file) => file.endsWith(".json"))
    .map((file) => path.posix.dirname(file))
    .find((dir) => I18N_DIRS.has(path.posix.basename(dir)));
  return {
    tokens,
    icons: ICON_LIBRARIES.find((library) => dependencies[library]) ?? null,
    i18n: i18n ?? null,
    pendingScreens: DEFAULT_PENDING_SCREENS,
    guide: fs.existsSync(path.join(cwd, "docs/ui-guide.md")) ? "docs/ui-guide.md" : null,
  };
}

const packageRoot = (source) => source.split("/").slice(0, source.startsWith("@") ? 2 : 1).join("/");

function isForeignIcon(source, configured) {
  if (source === configured || source.startsWith(`${configured}/`)) return false;
  return ICON_LIBRARIES.some((library) => library === source || library === packageRoot(source));
}

/**
 * The findings of the static rules on `linesByFile` (file → [[line, text]]), in
 * file and line order, one per rule and line. Token files are never checked.
 */
export function uiFindings(linesByFile, config) {
  const tokenFiles = new Set(Array.isArray(config.tokens) ? config.tokens : []);
  const findings = [];
  for (const file of Object.keys(linesByFile).sort()) {
    if (tokenFiles.has(file)) continue;
    for (const [line, text] of linesByFile[file]) {
      if (tokenFiles.size && RAW_COLOR.test(text)) {
        findings.push({ rule: "ui-raw-color", file, line, message: "color written by hand: use a design token" });
      }
      if (typeof config.icons === "string") {
        for (const [, source] of text.matchAll(IMPORT_SOURCE)) {
          if (isForeignIcon(source, config.icons)) {
            findings.push({ rule: "ui-foreign-icon", file, line, message: `icon from ${source}: use ${config.icons}` });
            break;
          }
        }
      }
      if (typeof config.i18n === "string" && MARKUP_FILE.test(file)) {
        if (TEXT_ATTRIBUTE.test(text) || TEXT_BETWEEN_TAGS.test(text)) {
          findings.push({ rule: "ui-hardcoded-text", file, line, message: `visible text written by hand: take it from ${config.i18n}` });
        }
      }
    }
  }
  return findings;
}

const pendingScreensPath = (config) =>
  typeof config.pendingScreens === "string" ? config.pendingScreens : DEFAULT_PENDING_SCREENS;

/** How many screens still wait for a review (`- [ ] ` lines); 0 when the file does not exist. */
export function countPendingScreens(cwd, config) {
  const target = pendingScreensPath(config);
  const file = path.join(cwd, target);
  if (!fs.existsSync(file)) return { path: target, count: 0 };
  const count = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.startsWith("- [ ] ")).length;
  return { path: target, count };
}

/** Adds the screens the file does not list yet; returns the path and what it added. */
export function recordPendingScreens(cwd, config, screens) {
  const target = pendingScreensPath(config);
  const file = path.join(cwd, target);
  const current = fs.existsSync(file)
    ? fs.readFileSync(file, "utf8")
    : "# Pantallas pendientes de revisión\n\nPantallas cambiadas que una persona tiene que mirar. `/flow-ui` las agrega; quien las revisa las borra.\n\n";
  const added = screens.filter((screen) => !current.includes(`\`${screen}\``));
  if (added.length) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const separator = current.endsWith("\n") ? "" : "\n";
    fs.writeFileSync(file, `${current}${separator}${added.map((screen) => `- [ ] \`${screen}\``).join("\n")}\n`);
  }
  return { path: target, added };
}
