/**
 * ui-visual.mjs — the visual review of /flow-ui --run (ADR 0003): every changed
 * screen with a route in .flow/ui.json, opened with the project's own Playwright
 * in every size and theme, checked with axe (WCAG AA), for horizontal overflow
 * and for touch targets, with one screenshot each in capturas/<unit>/.
 *
 * Nothing here is a dependency of flow-skills: Playwright and axe come from the
 * project's node_modules. Whatever cannot run is UNCOVERED with its reason,
 * never a pass, and findings are warnings.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const CAPTURES_DIR = "capturas";
export const DEFAULT_VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "desktop", width: 1280, height: 800 },
];
export const DEFAULT_THEMES = ["light"];
const THEMES = new Set(["light", "dark"]);
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// WCAG 2.2, success criterion 2.5.8 (AA): targets of at least 24 by 24 CSS pixels.
const MIN_TARGET = 24;
const NAME = /^[A-Za-z0-9._-]+$/;

const invalid = (key, rule) => new Error(`.flow/ui.json ${key} ${rule}: fix it or delete the key`);

/** The visual keys of the configuration with their defaults; throws naming the key that is wrong. */
export function visualConfig(config) {
  const { baseUrl = null, screens = [], viewports = DEFAULT_VIEWPORTS, themes = DEFAULT_THEMES } = config;
  if (baseUrl !== null && (typeof baseUrl !== "string" || !/^https?:\/\//.test(baseUrl)))
    throw invalid("baseUrl", "must be an http(s) URL");
  if (!Array.isArray(screens) || !screens.every((s) => s && typeof s.file === "string" && typeof s.path === "string" && s.path.startsWith("/")))
    throw invalid("screens", 'must be a list of { "file": "<path or glob>", "path": "/<route>" }');
  if (
    !Array.isArray(viewports) || !viewports.length ||
    !viewports.every((v) => v && NAME.test(v.name) && [v.width, v.height].every((n) => Number.isInteger(n) && n > 0))
  )
    throw invalid("viewports", 'must be a non-empty list of { "name", "width", "height" } with positive whole sizes');
  if (!Array.isArray(themes) || !themes.length || !themes.every((theme) => THEMES.has(theme)))
    throw invalid("themes", 'must be a non-empty list of "light" and "dark"');
  return { baseUrl, screens, viewports, themes };
}

// `*` stays inside one folder, `**` crosses folders.
function globToRegExp(glob) {
  const source = glob
    .split(/(\*\*\/?|\*)/)
    .map((part) => (part.startsWith("**") ? "(?:.*/)?" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${source}$`);
}

/** The route of a screen file: the first entry of `screens` that matches it, or null. */
export function routeFor(screens, file) {
  return screens.find((screen) => globToRegExp(screen.file).test(file))?.path ?? null;
}

// Only "not installed under this name" moves on to the next name; a package
// that is installed but fails to load is rethrown, never taken as missing.
const loadFrom = (require, names) => {
  for (const name of names) {
    try {
      return require(name);
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND" || !error.message.includes(`'${name}'`)) throw error;
    }
  }
  return null;
};

/** Playwright's chromium and axe's builder from the project, the names of what is missing, or why they did not load. */
export function loadBrowserTools(cwd) {
  const require = createRequire(path.join(cwd, "package.json"));
  let playwright;
  let axe;
  try {
    playwright = loadFrom(require, ["playwright", "@playwright/test"]);
    axe = loadFrom(require, ["@axe-core/playwright"]);
  } catch (error) {
    return { broken: String(error?.message ?? error).split("\n")[0] };
  }
  const missing = [...(playwright?.chromium ? [] : ["playwright"]), ...(axe ? [] : ["@axe-core/playwright"])];
  if (missing.length) return { missing };
  return { chromium: playwright.chromium, AxeBuilder: axe.AxeBuilder ?? axe.default ?? axe };
}

// Keeps the screenshots out of Git without touching the shared .gitignore.
function excludeCaptures(cwd) {
  const ignored = spawnSync("git", ["check-ignore", "-q", `${CAPTURES_DIR}/x.png`], { cwd });
  if (ignored.status !== 1) return;
  const exclude = spawnSync("git", ["rev-parse", "--git-path", "info/exclude"], { cwd, encoding: "utf8" });
  if (exclude.status !== 0) return;
  const file = path.resolve(cwd, exclude.stdout.trim());
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${current}${current && !current.endsWith("\n") ? "\n" : ""}${CAPTURES_DIR}/\n`);
}

// Runs in the page: horizontal overflow and the interactive elements under the
// minimum size. Inline links inside text are exempt, as WCAG 2.5.8 says.
function measurePage(minTarget) {
  const root = document.documentElement;
  const selector = "a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=checkbox],[role=tab]";
  const smallTargets = [];
  for (const element of document.querySelectorAll(selector)) {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(element).display === "inline") continue;
    if (box.width < minTarget || box.height < minTarget) {
      const name = element.tagName.toLowerCase() + (element.id ? `#${element.id}` : "");
      smallTargets.push({ element: name, width: Math.round(box.width), height: Math.round(box.height) });
    }
  }
  return { overflow: root.scrollWidth > root.clientWidth, smallTargets };
}

const slug = (route) => route.replace(/^\/+|\/+$/g, "").replace(/[^A-Za-z0-9._-]+/g, "-") || "inicio";

function pageFindings(where, axe, metrics) {
  const findings = axe.violations.map((violation) => ({
    rule: "ui-axe",
    ...where,
    message: `${violation.id} (${violation.impact ?? "unknown"}, ${violation.nodes?.length ?? 0} elements): ${violation.help}`,
  }));
  if (metrics.overflow)
    findings.push({ rule: "ui-overflow", ...where, message: "the page scrolls horizontally: something is wider than the screen" });
  for (const target of metrics.smallTargets)
    findings.push({
      rule: "ui-touch-target",
      ...where,
      message: `${target.element} is ${target.width}x${target.height} px, under ${MIN_TARGET}x${MIN_TARGET}`,
    });
  return findings;
}

const uncovered = (reason, message, unmapped = []) => ({ status: "UNCOVERED", reason, message, captures: [], findings: [], unmapped });

/**
 * The visual review of `screens` (changed screen files) for `unit`. Returns
 * { status: COVERED | UNCOVERED, reason, message, captures, findings, unmapped }.
 */
export async function runVisualReview({ cwd, unit, config, screens }) {
  const visual = visualConfig(config);
  const routed = screens.map((file) => ({ file, route: routeFor(visual.screens, file) }));
  const unmapped = routed.filter((item) => item.route === null).map((item) => item.file);
  const targets = routed.filter((item) => item.route !== null);
  if (!visual.baseUrl) return uncovered("no-base-url", "declare baseUrl in .flow/ui.json (for example http://localhost:5173)", unmapped);
  if (!targets.length) return uncovered("no-routes", 'no changed screen has a route: add it to "screens" in .flow/ui.json', unmapped);
  const tools = loadBrowserTools(cwd);
  if (tools.broken) return uncovered("playwright-broken", `Playwright or axe is installed but did not load (${tools.broken}): reinstall them in the project`, unmapped);
  if (tools.missing) return uncovered("playwright-missing", `install ${tools.missing.join(" and ")} in the project (npm i -D playwright @axe-core/playwright)`, unmapped);
  let browser;
  try {
    browser = await tools.chromium.launch();
  } catch (error) {
    return uncovered("browser-unavailable", `the browser did not start (${error.message.split("\n")[0]}): run npx playwright install chromium`, unmapped);
  }
  const directory = path.posix.join(CAPTURES_DIR, unit);
  const captures = [];
  const findings = [];
  try {
    excludeCaptures(cwd);
    fs.mkdirSync(path.join(cwd, directory), { recursive: true });
    for (const { file, route } of targets) {
      for (const viewport of visual.viewports) {
        for (const theme of visual.themes) {
          const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, colorScheme: theme });
          try {
            const page = await context.newPage();
            const url = new URL(route, visual.baseUrl).href;
            try {
              await page.goto(url);
            } catch (error) {
              return uncovered("server-unreachable", `${url} did not load (${error.message.split("\n")[0]}): start the dev server and run again`, unmapped);
            }
            const capture = path.posix.join(directory, `${slug(route)}-${viewport.name}-${theme}.png`);
            await page.screenshot({ path: path.join(cwd, capture), fullPage: true });
            captures.push(capture);
            const axe = await new tools.AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
            const metrics = await page.evaluate(measurePage, MIN_TARGET);
            findings.push(...pageFindings({ file, route, viewport: viewport.name, theme }, axe, metrics));
          } finally {
            await context.close();
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
  return { status: "COVERED", reason: null, message: `${captures.length} captures in ${directory}/`, captures, findings, unmapped };
}
