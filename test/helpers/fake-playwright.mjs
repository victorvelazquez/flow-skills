import fs from "node:fs";
import path from "node:path";

// A fake `playwright` and `@axe-core/playwright` installed in a test repo's
// node_modules, where /flow-ui loads the real ones from. Each page is scripted
// by `pages` (route → { overflow, smallTargets, violations, png }); a route
// that is not listed fails to load, like a server that does not answer. With
// `png` (base64) the screenshot is that image; without it, a line of text.

const PLAYWRIGHT = `
const fs = require("node:fs");
const pages = () => JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "pages.json"), "utf8"));
function newPage(options) {
  let route = null;
  return {
    async goto(url) {
      const pathname = new URL(url).pathname;
      if (!pages()[pathname]) throw new Error("page.goto: net::ERR_CONNECTION_REFUSED at " + url);
      route = pathname;
    },
    async screenshot({ path }) {
      const png = pages()[route].png;
      fs.writeFileSync(path, png ? Buffer.from(png, "base64") : "png " + route + " " + options.viewport.width + " " + options.colorScheme);
    },
    async evaluate() { const page = pages()[route]; return { overflow: page.overflow === true, smallTargets: page.smallTargets || [] }; },
    get route() { return route; },
  };
}
exports.chromium = {
  async launch() {
    if (process.env.FAKE_PLAYWRIGHT_NO_BROWSER) throw new Error("Executable doesn't exist; run npx playwright install");
    return {
      async newContext(options) { return { async newPage() { return newPage(options); }, async close() {} }; },
      async close() {},
    };
  },
};
`;

const AXE = `
const fs = require("node:fs");
class AxeBuilder {
  constructor({ page }) { this.page = page; this.tags = []; }
  withTags(tags) { this.tags = tags; return this; }
  async analyze() {
    const pages = JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "..", "..", "playwright", "pages.json"), "utf8"));
    return { violations: this.tags.includes("wcag2aa") ? pages[this.page.route].violations || [] : [] };
  }
}
module.exports = AxeBuilder;
module.exports.default = AxeBuilder;
`;

function put(dir, file, content) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/** Installs the fakes in `dir/node_modules`; `axe: false` leaves axe out. */
export function installFakePlaywright(dir, pages, { axe = true } = {}) {
  put(dir, "node_modules/playwright/package.json", JSON.stringify({ name: "playwright", main: "index.js" }));
  put(dir, "node_modules/playwright/index.js", PLAYWRIGHT);
  put(dir, "node_modules/playwright/pages.json", JSON.stringify(pages));
  if (axe) {
    put(dir, "node_modules/@axe-core/playwright/package.json", JSON.stringify({ name: "@axe-core/playwright", main: "index.js" }));
    put(dir, "node_modules/@axe-core/playwright/index.js", AXE);
  }
}
