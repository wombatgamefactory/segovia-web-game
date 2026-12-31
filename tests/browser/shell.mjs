// The screens around the table, in a real browser: first screen, How to play,
// saving, end screen, problem report. Needs Playwright.
//
//   node tests/browser/shell.mjs [--part <name>]... [--shots <folder>] [--real-table]
//
// The parts are landing, phone, howto, game, end and picture. Each stands alone, so they
// can run side by side; with no --part they all run. Without --real-table the
// bare table in stand-in-table.js is used (the end part needs it).

import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? resolve(process.argv[shotsAt + 1]) : null;
const real = process.argv.includes('--real-table');
if (shots) await mkdir(shots, { recursive: true });

// Served from a sub-folder, as the published site is.
const server = createServer(async (request, response) => {
  let path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (!path.startsWith('/segovia-web-game/')) return response.writeHead(404).end();
  path = path.slice('/segovia-web-game'.length);
  if (!real && path === '/src/ui/table/index.js') path = '/tests/browser/stand-in-table.js';
  const file = resolve(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
  try {
    if (!file.startsWith(ROOT + sep)) throw new Error('outside');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
  return undefined;
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const address = `${origin}/segovia-web-game/`;

const browser = await chromium.launch();
const problems = [];
const outside = [];
const requestsOf = new WeakMap();

function check(truth, what) {
  if (!truth) throw new Error(what);
  console.log(`ok  ${what}`);
}

// A key or a click may take a few milliseconds to show, so every check on its
// result waits for it, with a limit.
async function until(page, what, test, arg) {
  try {
    await page.waitForFunction(test, arg, { timeout: 8000 });
  } catch {
    throw new Error(what);
  }
  console.log(`ok  ${what}`);
}
const there = (selector) => Boolean(document.querySelector(selector)?.checkVisibility());
const absent = (selector) => !document.querySelector(selector);
const appears = (page, selector, what) => until(page, what, there, selector);
const goes = (page, selector, what) => until(page, what, absent, selector);

async function open(width, height, prepare) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  await context.route((url) => url.origin !== origin, (route) => {
    outside.push(route.request().url());
    route.abort();
  });
  if (prepare) await prepare(context);
  const page = await context.newPage();
  const requests = [];
  requestsOf.set(page, requests);
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on('request', (r) => requests.push(r.url()));
  const waiting = new Set();
  page.on('request', (r) => waiting.add(r.url()));
  page.on('requestfinished', (r) => waiting.delete(r.url()));
  page.on('requestfailed', (r) => waiting.delete(r.url()));
  await page.goto(address);
  try {
    await page.waitForSelector('.sh-land');
  } catch {
    const links = await page.evaluate(() => [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => `${l.href} ${l.sheet ? 'loaded' : 'not loaded'}`));
    throw new Error(`the first screen did not appear. Unanswered: ${[...waiting].join(' ') || 'nothing'}. Style sheets: ${links.join(', ') || 'none'}`);
  }
  return page;
}

const shot = async (page, name, fullPage = false) => {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage });
};
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Waits for the pictures of the How to play panel on show, and fails if any is missing. */
async function panelPictures(page, label) {
  await page.waitForSelector('.sh-howto .sh-picture:not(.sh-loading)', { timeout: 8000 });
  const seen = await page.evaluate(async () => {
    const box = document.querySelector('.sh-howto .sh-picture');
    const urls = [...box.querySelectorAll('image, img')].map((n) => n.getAttribute('href') ?? n.getAttribute('src'));
    const broken = [];
    for (const url of urls) {
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } catch {
        broken.push(url);
      }
    }
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return { count: urls.length, broken, missing: box.querySelectorAll('.sh-missing').length };
  });
  check(seen.count > 0 && !seen.broken.length && !seen.missing, `${label}: all ${seen.count} pictures are there ${seen.broken.join(' ')}`);
}

/** Text under 13px, and controls that are partly off the window. */
const faults = (page) => page.evaluate(() => {
  const small = [];
  for (const node of document.querySelectorAll('#app *, dialog *')) {
    if (node.closest('.sh-table') || node instanceof SVGElement || !node.checkVisibility()) continue;
    const own = [...node.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (own && parseFloat(getComputedStyle(node).fontSize) < 13) small.push(node.textContent);
  }
  const off = [...document.querySelectorAll('.sh-land button, .sh-end button')]
    .filter((b) => b.checkVisibility())
    .filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1; })
    .map((b) => b.textContent);
  return { small, off };
});

/** Whether any two of the landing page's blocks cover each other. */
const overlaps = (page) => page.evaluate(() => {
  const boxes = ['.sh-sign', '.sh-pitch h1', '.sh-lead', '.sh-points', '.sh-setup', '.sh-foot']
    .map((s) => [s, document.querySelector(s).getBoundingClientRect()]);
  const hits = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, p] = boxes[i];
      const [b, q] = boxes[j];
      // The heading is as wide as its column; only real overlap of both directions counts.
      if (p.left < q.right - 2 && q.left < p.right - 2 && p.top < q.bottom - 2 && q.top < p.bottom - 2) hits.push(`${a} / ${b}`);
    }
  }
  return hits;
});

const fits = (page) => page.evaluate(() => {
  const d = document.querySelector('.sh-howto');
  return d.scrollHeight <= d.clientHeight + 1;
});

async function landing() {
  for (const [width, height] of [[1440, 900], [1280, 800], [1280, 720], [1024, 768]]) {
    const page = await open(width, height);
    await shot(page, `landing-${width}x${height}`);
    check(await noSideScroll(page), `${width}x${height}: no sideways scroll`);
    const hits = await overlaps(page);
    check(!hits.length, `${width}x${height}: nothing on the first screen overlaps ${hits.join(', ')}`);
    const bad = await faults(page);
    check(!bad.small.length && !bad.off.length, `${width}x${height}: no text under 13px or control off the edge ${JSON.stringify(bad)}`);
    const pictures = requestsOf.get(page).filter((u) => /\.(webp|jpg|png)/.test(u) && u.startsWith(origin)).map((u) => u.split('/segovia-web-game/')[1]);
    check(pictures.every((p) => /^(assets\/(hero-v3|logo|landing-build-v3|landing-beacons-v3|landing-buried-v3)\.webp|src\/ui\/shared\/textures\/)/.test(p)), `${width}x${height}: pictures loaded: ${pictures.join(' ')}`);
    check(await page.evaluate(() => document.querySelector('[data-action=start]').getBoundingClientRect().bottom <= innerHeight), `${width}x${height}: Start is in view without scrolling`);
    if (width === 1024) await shot(page, `landing-${width}x${height}-full`, true);
    await page.context().close();
  }
}

async function phone() {
  const page = await open(390, 844);
  await appears(page, '.sh-phone', '390: the phone note shows');
  await shot(page, 'phone-note-390');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('[data-action=copy]');
  await until(page, '390: the link can be copied', () => document.querySelector('.sh-status')?.textContent.includes('copied'));
  await page.click('[data-action=continue]');
  await goes(page, '.sh-phone', '390: may continue');
  await shot(page, 'landing-390', true);
  check(await noSideScroll(page), '390: no sideways scroll');
  await page.getByRole('button', { name: 'How to play' }).click();
  await panelPictures(page, '390 How to play');
  await shot(page, 'howto-390');
  await page.click('.sh-howto [data-action=close]');
  await goes(page, '.sh-howto', '390: How to play closes');
  await page.click('[data-action=start]');
  await page.waitForSelector('.sh-table > *');
  if (!real) {
    await page.click('#st-finish');
    await page.waitForSelector('.sh-result');
    await shot(page, 'end-390', true);
    check(await noSideScroll(page), '390: the end screen fits across');
  }
  await page.context().close();
}

async function howto() {
  for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768], [390, 844]]) {
    const page = await open(width, height);
    if (width < 700) await page.click('[data-action=continue]');
    const early = requestsOf.get(page).filter((u) => /assets\/(building|tower|beacon|token|action)/.test(u));
    check(!early.length, `${width}: no How to play picture is fetched before it opens`);
    const book = await page.locator('a[data-action=rulebook]').evaluateAll((links) => links.map((a) => [a.href, a.target]));
    check(book.length === 1 && book[0][0].endsWith('/files/segovia-rulebook.pdf') && book[0][1] === '_blank', `${width}: the first screen links to the rule book in a new tab`);
    await page.getByRole('button', { name: 'How to play' }).click();
    check(await page.locator('.sh-howto footer a[data-action=rulebook]').isVisible(), `${width}: How to play links to the rule book`);
    const count = await page.locator('.sh-tabs button').count();
    check(count > 0 && count <= 8, `${width}: ${count} panels`);
    for (let i = 1; i <= count; i += 1) {
      await until(page, `${width} panel ${i} is shown`,
        (n) => document.querySelectorAll('.sh-tabs button')[n]?.getAttribute('aria-current') === 'true', i - 1);
      await panelPictures(page, `${width} panel ${i}`);
      await shot(page, `howto-${i}-${width}`);
      const bad = await faults(page);
      check(!bad.small.length, `${width} panel ${i}: no text under 13px`);
      const size = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.sh-words p')].map((p) => parseFloat(getComputedStyle(p).fontSize))));
      check(size >= 17, `${width} panel ${i}: body text is ${size}px`);
      // A phone may scroll down, never sideways.
      if (width >= 1000) check(await fits(page), `${width} panel ${i} fits without scrolling`);
      check(await page.evaluate(() => {
        const d = document.querySelector('.sh-howto');
        const box = d.querySelector('.sh-picture').getBoundingClientRect();
        return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('.sh-picture *')]
          .every((n) => { const r = n.getBoundingClientRect(); return !r.width || (r.left >= box.left - 1 && r.right <= box.right + 1); });
      }), `${width} panel ${i}: nothing is cut off across`);
      if (i < count) await page.click('[data-action=next]');
    }
    await page.keyboard.press('ArrowLeft');
    await until(page, `${width}: the arrow key goes back a panel`,
      (n) => document.querySelectorAll('.sh-tabs button')[n]?.getAttribute('aria-current') === 'true', count - 2);
    await page.keyboard.press('Escape');
    await goes(page, '.sh-howto', `${width}: How to play closes with Escape`);
    await page.context().close();
  }

  // On a slow connection the drawing stays unseen until its pictures are in.
  let release;
  const held = new Promise((done) => { release = done; });
  const page = await open(1440, 900, (context) => context.route(/assets\/(building|tower|beacon|token|action)[^/]*\.webp/, async (route) => {
    await held;
    await route.continue();
  }));
  await page.getByRole('button', { name: 'How to play' }).click();
  await appears(page, '.sh-howto .sh-picture.sh-loading', 'slow connection: the drawing area waits');
  check(await page.evaluate(() => [...document.querySelectorAll('.sh-picture *')].every((n) => !n.checkVisibility({ visibilityProperty: true }))),
    'slow connection: nothing half-drawn is shown');
  if (shots) await page.screenshot({ path: join(shots, 'howto-slow-1440.png') });
  release();
  await panelPictures(page, 'slow connection, once loaded');
  await page.context().close();
}

async function game() {
  const page = await open(1440, 900);
  await page.click('[data-key=players-2]');
  await until(page, 'fewer players removes rival rows', () => document.querySelectorAll('.sh-rival').length === 1);
  await page.click('[data-key=players-3]');
  await page.click('[data-key=colour-blue]');
  await page.click('[data-key=rival-1-sharp]');
  await until(page, 'colour and level can be chosen', () => ['colour-blue', 'rival-1-sharp']
    .every((key) => document.querySelector(`[data-key=${key}]`)?.getAttribute('aria-pressed') === 'true'));
  await page.click('[data-action=start]');
  await page.waitForSelector('.sh-table > *');
  if (real) {
    await page.waitForTimeout(4000);
    await shot(page, 'real-table-1440');
    await page.reload();
    await page.click('[data-action=resume]');
    await appears(page, '.sh-table > *', 'the real table mounts and a reload carries the game on');
  } else {
    for (let i = 0; i < 9; i += 1) await page.click('#st-move');
    await page.click('#st-help');
    await appears(page, '.sh-howto', 'How to play opens over the table');
    check(await page.locator('#st-status').count() === 1, 'and the table stays');
    await page.click('.sh-howto [data-action=close]');
    await goes(page, '.sh-howto', 'How to play closes over the table');
    const before = await page.textContent('#st-status');
    await page.reload();
    await appears(page, '[data-action=resume]', 'a saved game is offered after a reload');
    await shot(page, 'landing-saved-1440');
    await page.click('[data-action=resume]');
    await until(page, `reload carries the game on (${before})`, (text) => document.querySelector('#st-status')?.textContent === text, before);
    await page.click('#st-exit');
    await appears(page, '[data-action=resume]', 'leaving the table keeps the game');
  }
  await page.context().close();
}

async function end() {
  if (real) {
    console.log('--  end: skipped, it needs the bare table');
    return;
  }
  const page = await open(1440, 900);
  await page.click('[data-key=players-3]');
  await page.click('[data-action=start]');
  await page.click('#st-finish');
  await appears(page, '.sh-result', 'a finished game shows the end screen');

  const rows = await page.locator('.sh-result tbody tr').evaluateAll((all) => all.map((r) => [...r.querySelectorAll('td')].map((td) => Number(td.textContent))));
  check(rows.length === 3 && rows.every(([b, t, c, total]) => b + t + c === total), `the sources add up: ${JSON.stringify(rows)}`);
  for (const [width, height] of [[1440, 900], [1280, 720], [1280, 800], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    await shot(page, `end-${width}x${height}`);
    const bad = await faults(page);
    check(await noSideScroll(page) && !bad.small.length && !bad.off.length, `end screen at ${width}x${height} ${JSON.stringify(bad)}`);
    if (width >= 1280) {
      // The board picture takes a frame or two to follow a change of window size.
      const fits = await page.waitForFunction(() => document.documentElement.scrollHeight <= innerHeight + 1, null, { timeout: 2000 }).then(() => true, () => false);
      check(fits, `end screen at ${width}x${height} does not scroll`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('[data-action=history]');
  await until(page, 'move history opens', () => document.querySelectorAll('.sh-history[open] li').length > 10);
  await page.keyboard.press('Escape');
  await goes(page, '.sh-history', 'move history closes with Escape');
  await page.click('[data-action=look]');
  await appears(page, '#st-status', 'the finished board can be looked at');
  await until(page, 'with the result out of the way', () => !document.querySelector('.sh-result').checkVisibility());
  await page.click('[data-action=result]');
  await appears(page, '.sh-result', 'and back to the result');

  await page.click('[data-action=report]');
  await page.fill('.sh-report textarea >> nth=0', 'A test report');
  await shot(page, 'report-1440');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('.sh-report button[type=submit]')]);
  const report = JSON.parse(await readFile(await download.path(), 'utf8'));
  check(report.words.happened === 'A test report' && report.game.state.gameOver, `problem report downloads (${download.suggestedFilename()})`);
  await page.waitForSelector('.sh-report a');
  check((await page.getAttribute('.sh-report a', 'href')).startsWith('mailto:info@wombatgamefactory.com?'), 'it goes to the studio address');
  await page.click('.sh-report button:has-text("Close")');
  await goes(page, '.sh-report', 'the report closes');
  await page.keyboard.press('Control+Shift+B');
  await appears(page, '.sh-report[open]', 'Ctrl+Shift+B opens the report');
  await page.keyboard.press('Escape');
  await goes(page, '.sh-report', 'and Escape closes it');
  await page.click('[data-action=again]');
  await until(page, 'Play again starts a new game', () => document.querySelector('#st-status')?.textContent.startsWith('draft'));
  await page.click('#st-finish');
  await page.click('[data-action=setup]');
  await appears(page, '[data-action=start]', 'Change set-up returns to the first screen');
  check(!(await page.locator('[data-action=resume]').count()), 'with no saved game to carry on');
  await page.context().close();
}

// The picture beside the result is the finished board itself.
async function picture() {
  if (real) {
    console.log('--  picture: skipped, it needs the bare table');
    return;
  }
  for (const players of [2, 3, 4]) {
    const page = await open(1440, 900);
    await page.click(`[data-key=players-${players}]`);
    await page.click('[data-action=start]');
    await page.click('#st-finish');
    await appears(page, '.sh-shot.tb-picture .tb-board', `${players} players: the end screen shows the finished board`);
    for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      await shot(page, `picture-${players}p-${width}x${height}`, width < 1180);
      const seen = await page.evaluate(() => {
        const shown = document.querySelector('.sh-shot');
        const pieces = [...shown.querySelectorAll('.tb-piece')].map((n) => n.getBoundingClientRect());
        const frame = shown.querySelector('.tb-board').getBoundingClientRect();
        const result = document.querySelector('.sh-result').getBoundingClientRect();
        const words = document.querySelector('.sh-caption p').getBoundingClientRect();
        const all = [frame, ...pieces];
        return {
          pieces: pieces.length,
          towers: shown.querySelectorAll('.tb-piece-round, .tb-piece-square').length,
          off: all.filter((r) => r.left < 0 || r.right > innerWidth + 0.5 || r.top < words.bottom - 1).length,
          covered: all.filter((r) => r.left < result.right && r.right > result.left && r.top < result.bottom && r.bottom > result.top).length,
          broken: [...shown.querySelectorAll('img')].filter((i) => i.complete && !i.naturalWidth).length,
          painting: Boolean(document.querySelector('.sh-frame-art')),
          wide: Math.round(frame.width),
        };
      });
      check(seen.towers > 0 && !seen.off && !seen.covered && !seen.broken && !seen.painting,
        `${players} players, ${width}x${height}: ${seen.pieces} standing pieces, board ${seen.wide}px wide, none clipped or covered ${JSON.stringify(seen)}`);
      check(await noSideScroll(page), `${players} players, ${width}x${height}: no sideways scroll`);
    }
    await page.context().close();
  }
  // If the board code cannot be had, the painting stands in.
  const page = await open(1440, 900, (context) => context.route('**/src/ui/table/picture.js', (route) => route.abort()));
  await page.click('[data-action=start]');
  await page.click('#st-finish');
  await appears(page, '.sh-frame-art', 'without the board code the painting is shown instead');
  await page.context().close();
}

const PARTS = { landing, phone, howto, game, end, picture };
const asked = process.argv.flatMap((word, i) => (process.argv[i - 1] === '--part' ? word.split(',') : []));

try {
  const unknown = asked.filter((name) => !PARTS[name]);
  if (unknown.length) throw new Error(`no such part: ${unknown.join(', ')}. Parts: ${Object.keys(PARTS).join(', ')}`);
  for (const name of asked.length ? asked : Object.keys(PARTS)) {
    console.log(`part: ${name}`);
    await PARTS[name]();
  }
  const scripts = outside.filter((u) => !u.startsWith('https://www.wombatgamefactory.com/'));
  check(!scripts.length, `no analytics or consent request (other outside requests: ${new Set(outside).size})`);
  check(!problems.length, `no console errors or missing files ${problems.join('; ')}`);
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  if (problems.length) console.error(problems.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
