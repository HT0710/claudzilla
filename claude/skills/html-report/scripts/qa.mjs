// Run qa.js on a report in every layout it must pass, printing one JSON line per
// layout. Exits 0 only when every layout is ok, 1 when a check fails, 2 when it cannot run.
// A doc is checked at 1280 and 390 wide, plus dark mode when its theme has dark
// tokens. A deck is checked on its 1280x720 canvas: it stays light and scales as one unit.
// Playwright is found the way claudzilla's taster finds it: the project's own, else
// the copy in ~/.cache/claudzilla/taster/.
// Usage: node qa.mjs <report.html> [screenshot-dir]
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TASTER = join(homedir(), '.cache', 'claudzilla', 'taster');
const fail = (msg) => { console.error(msg); process.exit(2); };

const [arg, shots] = process.argv.slice(2);
if (!arg) fail('usage: node qa.mjs <report.html> [screenshot-dir]');
if (!existsSync(arg)) fail(`no such file: ${arg}`);
const report = realpathSync(arg);

function findPlaywright() {
  for (const dir of [process.cwd(), TASTER]) {
    const require = createRequire(join(dir, 'noop.js'));
    for (const name of ['playwright', '@playwright/test']) {
      try { return require(name); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
    }
  }
  return null;
}

const pw = findPlaywright();
if (!pw) fail(`NEEDS_TOOL playwright: none in ${process.cwd()} or ${TASTER}. Install one there with npm, then re-run.`);

const html = readFileSync(report, 'utf8');
const layouts = /class="slide[ "]/.test(html)
  ? [[1280, 720, 'light']]
  : [[1280, 800, 'light'], [390, 844, 'light'], ...(html.includes('prefers-color-scheme: dark') ? [[1280, 800, 'dark']] : [])];
const qa = readFileSync(new URL('qa.js', import.meta.url), 'utf8');

let browser;
try {
  browser = await pw.chromium.launch();
} catch (e) {
  fail(`NEEDS_TOOL browser: ${e.message.split('\n')[0]}\nInstall it with: npx playwright install chromium`);
}

let failed = 0;
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(report).href);
  for (const [width, height, scheme] of layouts) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: scheme });
    const r = JSON.parse(await page.evaluate(qa));
    const layout = `${width}x${height} ${scheme}`;
    console.log(JSON.stringify({ layout, ok: r.ok, counts: r.counts, findings: r.findings, warnings: r.warnings }));
    if (!r.ok) failed = 1;
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: join(shots, `${basename(report, '.html')}-${width}x${height}-${scheme}.png`), fullPage: true });
    }
  }
} finally {
  await browser.close();
}
process.exit(failed);
