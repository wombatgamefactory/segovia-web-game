// Plays the game table in a headless browser with real clicks, taps and keys.
// Needs Playwright. Not part of `npm test`.
//
//   node tests/browser/table-game.mjs [games|figures|aim|pace|touch|keys|walls|clock|view|motion|frames|all]
//        [--shots <folder>] [--browser chromium|firefox|webkit]

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng, randomInt } from '../../src/engine/rng.js';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(join(process.env.NODE_PATH ?? '', 'playwright')); }
// --browser chromium|firefox|webkit
const engineAt = process.argv.indexOf('--browser');
const ENGINE = engineAt > 0 ? process.argv[engineAt + 1] : 'chromium';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const WHAT = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'all';
const SIZES = [[1440, 900], [1280, 720], [1024, 768]];

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = resolve(join(ROOT, path));
  try {
    if (!file.startsWith(ROOT + sep)) throw new Error('outside');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/tests/browser/table.html`;
// Frame times are taken with the graphics card where there is one; a headless
// browser otherwise draws in software.
const browser = await playwright[ENGINE].launch(WHAT === 'frames' ? { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } : {});

const must = (truth, message) => { if (!truth) throw new Error(message); };

async function open(query, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  page.problems = [];
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) page.problems.push(message.text()); });
  page.on('pageerror', (error) => page.problems.push(error.stack ?? error.message));
  page.on('response', (answer) => { if (answer.status() >= 400) page.problems.push(`${answer.status()} ${answer.url()}`); });
  // A press or a pointer move on a crashed page never answers, so stop at once.
  page.on('crash', () => { console.error(`FAILED: the page crashed (${query})`); process.exit(1); });
  await page.goto(`${address}?${query}`);
  await page.waitForSelector('.tb-board');
  return page;
}

async function close(page) {
  must(!page.problems.length, `browser problems: ${page.problems.join('; ')}`);
  must(await page.evaluate(() => window.ctl.botRefusals) === 0, 'a bot move was refused');
  await page.context().close();
}

const idle = (page) => page.waitForFunction(() => window.finished || document.querySelector('.tb-table')?.dataset.busy === '', null, { timeout: 20000 });
const stepOf = (page) => page.getAttribute('.tb-table', 'data-step');

async function centre(page, selector, index) {
  // A square being redrawn has no box for a moment, so look again for up to 2 s.
  let at = null;
  for (let tries = 0; !at && tries < 40; tries += 1) {
    if (tries) await page.waitForTimeout(50);
    at = await page.locator(selector).nth(index).boundingBox();
  }
  must(at, `${selector} is not on the screen`);
  return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
}

/** Nothing scrolls, leaves the window or lies over something else. */
async function checkLayout(page, where) {
  const faults = await page.evaluate(() => {
    const out = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight) out.push('the page scrolls');
    const name = (node) => node.className.toString().split(' ').filter((c) => c.startsWith('tb-')).join('.') || node.tagName;
    const panels = [...document.querySelectorAll('.tb-col > *, .tb-frame, .tb-prompt-slot')].filter((node) => node.offsetParent !== null);
    const boxes = panels.map((node) => ({ node, r: node.getBoundingClientRect() }));
    for (const { node, r } of boxes) {
      if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(`${name(node)} leaves the window (${Math.round(r.bottom)})`);
      if (!node.classList.contains('tb-log') && !node.classList.contains('tb-frame') && (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1)) {
        out.push(`${name(node)} overflows: ${node.scrollHeight}/${node.clientHeight} high, ${node.scrollWidth}/${node.clientWidth} wide`);
      }
    }
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i].r;
        const b = boxes[j].r;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
          out.push(`${name(boxes[i].node)} overlaps ${name(boxes[j].node)}`);
        }
      }
    }
    const inside = (child, parent, what) => {
      const c = child.getBoundingClientRect();
      const p = parent.getBoundingClientRect();
      if (c.left < p.left - 1 || c.right > p.right + 1 || c.top < p.top - 1 || c.bottom > p.bottom + 1) out.push(`${what} sticks out of ${name(parent)}`);
    };
    for (const card of document.querySelectorAll('.tb-card:not(.tb-flying)')) for (const part of card.querySelectorAll('.tb-cap, .tb-card-art')) inside(part, card, name(part));
    for (const card of document.querySelectorAll('.tb-bc')) for (const part of card.querySelectorAll('.tb-bc-text b, .tb-pay, .tb-fl')) inside(part, card, `${name(part)} ${part.textContent}`);
    const clock = document.querySelector('.tb-clock span');
    if (clock.offsetHeight > 20) out.push('the clock sentence takes two lines');
    inside(clock, document.querySelector('.tb-beacons'), 'the clock sentence');
    const prompt = document.querySelector('.tb-prompt');
    for (const part of prompt.querySelectorAll('.btn, .tb-act, .tb-big, .tb-trail, .tb-sub')) inside(part, prompt, `${name(part)} "${part.textContent}"`);
    for (const act of prompt.querySelectorAll('.tb-act')) {
      for (const part of act.querySelectorAll('b, span span')) inside(part, act, `"${part.textContent}"`);
    }
    for (const flag of document.querySelectorAll('.tb-flag')) inside(flag, document.querySelector('.tb-frame'), `flag "${flag.textContent}"`);
    return out;
  });
  must(!faults.length, `layout at ${where}: ${faults.slice(0, 6).join('; ')}`);
}

// Waits for everything that moves to come to rest. The strip over the foot of the
// board only waits to fade, so it does not count.
const settled = (page) => page.waitForFunction(() => document.getAnimations()
  .every((one) => one.animationName === 'tb-strip-out' || one.playState === 'finished'));

async function shoot(page, name) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    // The resize is answered before the next frame; under load that can take a while.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.waitForTimeout(120);
    await settled(page);
    await checkLayout(page, `${name} ${width} x ${height}`);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${width}x${height}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(80);
}

const badTip = async (page, what) => {
  const text = await page.locator('.tb-tip[data-kind="bad"]:visible').textContent({ timeout: 1000 }).catch(() => '');
  must(text.length > 12, `no reason shown after ${what}`);
  return text;
};

/** Presses something that is not allowed, and expects a reason. */
async function pressWrong(page, step, rng, reasons) {
  const wrong = {
    action: ['.tb-act.tb-off'],
    card: ['.tb-card.tb-wait'],
    beacon: ['.tb-bc.tb-short', '.tb-bc.tb-out'],
  }[step] ?? [];
  if (['draft', 'tower', 'first', 'second', 'squareTower', 'settlement'].includes(step)) {
    const bad = await page.evaluate(() => {
      const board = document.querySelector('.tb-board').getBoundingClientRect();
      const ctl = window.ctl;
      const { width, height } = ctl.state.board;
      const size = board.width / width;
      const taken = [];
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const step = ctl.step;
          const legal = step.kind === 'board'
            ? ctl.probe(x, y).legal || ctl.probe(x, y, { rotation: 90 }).legal || ctl.probe(x, y, { rotation: 0 }).legal
            : step.choices.some((one) => one.legal && one.cells.includes(y * width + x));
          if (!legal) taken.push({ x: board.left + (x + 0.5) * size, y: board.top + (y + 0.5) * size });
        }
      }
      return taken;
    });
    if (!bad.length) return;
    const at = bad[randomInt(rng, bad.length)];
    const flagged = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.tb-flag')), at);
    if (flagged) return;
    await page.mouse.click(at.x, at.y);
    reasons.add(`${step}: ${await badTip(page, `a wrong square at ${step}`)}`);
    must(await stepOf(page) === step, `a wrong square moved ${step} on`);
    return;
  }
  for (const selector of wrong) {
    if (!(await page.locator(selector).count())) continue;
    await page.locator(selector).first().click({ force: true });
    reasons.add(`${step}: ${await badTip(page, `${selector} at ${step}`)}`);
    must(await stepOf(page) === step, `${selector} moved ${step} on`);
    return;
  }
}

/** Marks some cards, checks the button and the line under the prompt, and restocks. */
async function restock(page, roll) {
  const cards = page.locator('.tb-card:not(.tb-flying)');
  const held = await cards.count();
  let out = 0;
  for (let i = 0; i < held; i += 1) if (roll(2)) { await cards.nth(i).click(); out += 1; }
  if (held === 3 && !out) {
    must(!(await page.locator('[data-do="restock"]').count()), 'a full hand can be restocked for nothing');
    await cards.first().click();
    out = 1;
  }
  must(await page.locator('.tb-card.tb-used').count() === out, 'the cards to discard are not marked');
  if (out) {
    // A second press takes a mark off again.
    await page.locator('.tb-card.tb-used').first().click();
    must(await page.locator('.tb-card.tb-used').count() === out - 1, 'a mark cannot be taken off');
    await page.locator('.tb-card:not(.tb-used):not(.tb-flying)').first().click();
  }
  const words = await page.textContent('.tb-sub');
  must(words.startsWith(`Discard ${out}, then draw `), `restocking says "${words}"`);
  await page.click('[data-do="restock"]');
  return { out };
}

async function playGame(players, seed, reasons) {
  const page = await open(`players=${players}&seed=${seed}&delay=0`);
  const rng = createRng(`clicks-${seed}`);
  const steps = new Set();
  const shot = new Set();
  const counts = { turns: 0, scored: 0, previews: 0 };
  const click = (selector, index = 0) => page.locator(selector).nth(index).click();
  const any = async (selector) => {
    const n = await page.locator(selector).count();
    must(n, `nothing matches ${selector} at ${await stepOf(page)}`);
    return click(selector, randomInt(rng, n));
  };
  const once = async (name) => {
    if (shot.has(name)) return;
    shot.add(name);
    await shoot(page, `${players}p-${name}`);
  };

  for (let guard = 0; guard < 3000; guard += 1) {
    await idle(page);
    if (await page.evaluate(() => window.finished)) break;
    const step = await stepOf(page);
    steps.add(step);
    if (step === 'draft') await once('draft');
    if (step === 'action' && counts.turns >= 6) await once('turn');
    if (step === 'second' && counts.turns >= 3) await once('placing');
    if (['build', 'restock'].includes(step)) await once(step);
    if (step === 'bury' && counts.turns >= 3) await once('scoring');
    if (step === 'beacon') await once('beacon');
    if (randomInt(rng, 6) === 0) await pressWrong(page, step, rng, reasons);
    else await checkLayout(page, `${step}, turn ${counts.turns}`);

    if (step === 'draft') {
      const n = await page.locator('.tb-spot').count();
      const at = await centre(page, '.tb-spot', randomInt(rng, n));
      await page.mouse.click(at.x, at.y);
    } else if (step === 'action') {
      const open = await page.locator('.tb-act:not(.tb-off)').evaluateAll((all) => all.map((one) => one.dataset.action));
      let pick = open[randomInt(rng, open.length)];
      if (open.includes('playCard') && randomInt(rng, 3)) pick = 'playCard';
      if (open.includes('scoreSettlement') && randomInt(rng, 2)) pick = 'scoreSettlement';
      await click(`.tb-act[data-action="${pick}"]`);
    } else if (step === 'card') await any('.tb-card:not(.tb-wait)');
    else if (step === 'build') await any('[data-do="build"]');
    else if (step === 'restock') {
      const promised = await restock(page, (n) => randomInt(rng, n));
      const text = await page.evaluate(() => window.ctl.history.filter((one) => one.type === 'turnEnded' && one.seat === window.ctl.humanSeat).at(-1).text);
      must(promised.out ? text.includes(`${promised.out} card`) && text.includes('discarded') : /drawn/.test(text), `the restock was told as "${text}"`);
      counts.turns += 1;
    }
    else if (step === 'discard') await any('.tb-card');
    else if (['tower', 'first', 'second', 'squareTower'].includes(step)) {
      const n = await page.locator('.tb-lit').count();
      must(n, `no lit square at ${step}`);
      const at = await centre(page, '.tb-lit', randomInt(rng, n));
      await page.mouse.click(at.x, at.y);
      must(!(await page.locator('.tb-tip[data-kind="bad"]:visible').count()), `a lit square was refused at ${step}`);
    } else if (step === 'payment') {
      if (await page.locator('.tb-card:not(.tb-wait)').count()) await any('.tb-card:not(.tb-wait)');
      else await any('.tb-card');
      if (await stepOf(page) === 'payment') await any('.tb-card:not(.tb-used)');
    } else if (step === 'settlement') {
      const n = await page.locator('.tb-flag').count();
      await page.locator('.tb-flag').nth(randomInt(rng, n)).click({ force: true });
    } else if (step === 'beacon') await any('.tb-bc.tb-open');
    else if (step === 'bury') await click('[data-do="bury"]');
    else if (step === 'confirm') {
      const total = page.locator('.tb-sum [data-total]');
      const promised = await total.count() ? Number(await total.textContent()) : null;
      const points = () => page.evaluate(() => Number(document.querySelector(`[data-score="${window.ctl.humanSeat}"]`).textContent));
      const before = await points();
      if (promised !== null) {
        const label = await page.textContent('[data-do="confirm"]');
        must(label === `Score ${promised}`, `the button says ${label} and the sheet ${promised}`);
        await once('confirm-score');
      }
      await click('[data-do="confirm"]');
      counts.turns += 1;
      if (promised !== null) {
        const after = await points();
        must(after === before + promised, `paid ${after - before}, previewed ${promised}`);
        counts.scored += 1;
        counts.previews += 1;
      }
    } else if (step !== 'over' && step !== 'wait') throw new Error(`unknown step ${step}`);
  }
  must(await page.evaluate(() => window.finished) === 1, 'onFinish was not called exactly once');
  must(await page.evaluate(() => window.ctl.phase) === 'over', 'the game is not over');
  // The result belongs to whoever called onFinish: the table offers no way out.
  must(!(await page.locator('[data-do="leave"]').count()), 'a finished game still offers to leave the table');
  await page.click('[data-tool="menu"]');
  must(!(await page.locator('[data-do="leave"]').count()), 'the menu of a finished game still offers to leave');
  await page.keyboard.press('Escape');
  await shoot(page, `${players}p-over`);
  console.log(`${players} players: finished. ${counts.turns} turns of yours, ${counts.scored} scorings paid exactly as previewed. Steps: ${[...steps].join(', ')}`);
  await close(page);
}

// Real pacing: a rival's move is captioned and its pieces stay marked.
async function pace() {
  const page = await open('players=4&seed=pace&seat=3');
  await idle(page);
  const at = await centre(page, '.tb-spot', 0);
  await page.mouse.click(at.x, at.y);
  await idle(page);
  if (await stepOf(page) !== 'action') await idle(page);
  await page.locator('.tb-act[data-action="playCard"]').click();
  await page.locator('.tb-card:not(.tb-wait)').first().click();
  if (await page.evaluate(() => window.ctl.step.piece.rotations?.length > 1)) {
    const before = await page.evaluate(() => window.ctl.rotation);
    const lit = await centre(page, '.tb-lit', 0);
    await page.mouse.click(lit.x, lit.y, { button: 'right' });
    must(await page.evaluate(() => window.ctl.rotation) !== before, 'right-click did not turn the tile');
  }
  while (['first', 'second', 'tower'].includes(await stepOf(page))) {
    const lit = await centre(page, '.tb-lit', 0);
    await page.mouse.click(lit.x, lit.y);
  }
  const turn = Date.now();
  // Every headline from here on, with how long it stayed.
  await page.evaluate(() => {
    window.heads = [];
    const note = () => {
      const text = document.querySelector('.tb-big')?.textContent;
      if (text && window.heads.at(-1)?.text !== text) window.heads.push({ text, at: performance.now() });
    };
    new MutationObserver(note).observe(document.querySelector('.tb-table'), { subtree: true, childList: true });
  });
  await page.click('[data-do="confirm"]');
  await page.waitForFunction(() => /^(Loretta|Charles|Jean|Alan) /.test(document.querySelector('.tb-big').textContent));
  must(await page.locator('.tb-recent').count() > 0, 'the rival’s pieces are not marked');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'rival-turn-1440x900.png') });
  // How to play over the table holds the rivals back.
  await page.click('[data-tool="help"]');
  const seen = await page.evaluate(() => window.ctl.state.turnCount);
  await page.waitForTimeout(2000);
  must(await page.evaluate(() => window.ctl.state.turnCount) === seen, 'a rival played behind How to play');
  await page.click('#help');
  await idle(page);
  await page.waitForFunction(() => window.ctl.waitingFor === 'human');
  console.log(`three rival turns at normal speed, plus 2 s paused: ${((Date.now() - turn) / 1000).toFixed(1)} s`);
  const heads = await page.evaluate(() => window.heads);
  must(!heads.some((one) => /is thinking/.test(one.text)), 'a headline named a player before their move was marked');
  // The last rival move is not held back by How to play, so it shows the true length.
  const rival = heads.map((one, i) => ({ ...one, ms: (heads[i + 1]?.at ?? 0) - one.at })).filter((one) => /^(Loretta|Charles|Jean|Alan) /.test(one.text));
  must(rival.length === 3, `headlines: ${heads.map((one) => one.text).join(' | ')}`);
  must(rival[2].ms > 1400, `a rival move showed for ${Math.round(rival[2].ms)} ms`);
  must(await page.locator('.tb-recent path.tb-recent-under').count() >= 6, 'not everything placed since your turn is marked');
  must((await page.textContent('.tb-sub')).length > 10, 'no summary of what the rivals did');
  // A click and the space bar each move a rival's turn on.
  await page.click('[data-action="playCard"]');
  must(await page.locator('.tb-recent').count() === 0, 'the marks stayed after you acted');
  await page.locator('.tb-card:not(.tb-wait)').first().click();
  while (['first', 'second'].includes(await stepOf(page))) {
    const lit = await centre(page, '.tb-lit', 0);
    await page.mouse.click(lit.x, lit.y);
  }
  await page.click('[data-do="confirm"]');
  const skipped = Date.now();
  for (let i = 0; i < 8 && await page.evaluate(() => window.ctl.waitingFor !== 'human' || document.querySelector('.tb-table').dataset.busy === '1'); i += 1) {
    if (i % 2) await page.keyboard.press(' ');
    else await page.mouse.click(5, 450);
    await page.waitForTimeout(40);
  }
  must(await page.evaluate(() => window.ctl.waitingFor === 'human' && !document.querySelector('.tb-table').dataset.busy) && Date.now() - skipped < 1500,
    'clicking and the space bar did not skip the rivals');
  console.log(`rival moves ${rival.map((one) => Math.round(one.ms)).join(', ')} ms; skipped a round in ${Date.now() - skipped} ms`);
  await page.click('[data-tool="menu"]');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'menu-1440x900.png') });
  await page.click('[data-speed="fast"]');
  await page.click('.tb-menu [data-tool="history"]');
  must(await page.locator('.tb-history p').count() >= 8, 'the history is short');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'history-1440x900.png') });
  await page.keyboard.press('Escape');
  must(!(await page.locator('.tb-history').count()), 'Escape did not close the history');
  await page.click('[data-tool="menu"]');
  await page.click('[data-do="leave"]');
  must(await page.evaluate(() => window.left) === 1, 'onExit was not called');
  await page.evaluate(() => window.table.destroy());
  must(await page.evaluate(() => !document.getElementById('app').children.length), 'destroy left things behind');
  await close(page);
}

async function touch() {
  const page = await open('players=2&seed=touch&delay=0', { hasTouch: true, viewport: { width: 1024, height: 768 }, reducedMotion: 'reduce' });
  await idle(page);
  let at = await centre(page, '.tb-spot', 0);
  await page.touchscreen.tap(at.x, at.y);
  must(await stepOf(page) === 'draft', 'one tap took a starting square');
  await page.touchscreen.tap(at.x, at.y);
  await idle(page);
  must(await stepOf(page) === 'action', 'the second tap did not take it');
  await page.locator('.tb-act[data-action="playCard"]').tap();
  await page.locator('.tb-card:not(.tb-wait)').first().tap();
  at = await centre(page, '.tb-lit', 0);
  await page.touchscreen.tap(at.x, at.y);
  must(await stepOf(page) === 'first' && await page.locator('.tb-ghost').count() > 0, 'the first tap should show the tile');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'touch-ghost-1024x768.png') });
  await page.touchscreen.tap(at.x, at.y);
  must(await stepOf(page) === 'second', 'the second tap did not place the tile');
  // Long press on a token says what it is, and does nothing else. Holding a
  // finger down can only be faked through Chromium's own protocol.
  if (ENGINE !== 'chromium') {
    console.log('touch: tap, then tap again to place (long press is checked in Chromium only)');
    await close(page);
    return;
  }
  const token = await centre(page, '.tb-token', 0);
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: token.x, y: token.y }] });
  await page.waitForTimeout(650);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const words = await page.locator('.tb-tip:visible').textContent();
  must(/points/.test(words), `long press said "${words}"`);
  must(await stepOf(page) === 'second', 'a long press moved the game on');
  console.log(`touch: tap, tap again to place, long press reads "${words.slice(0, 60)}..."`);
  await close(page);
}

async function keys() {
  const page = await open('players=2&seed=keys&delay=0');
  await idle(page);
  const press = async (key) => { await page.keyboard.press(key); };
  // Forwards, then back: at the end of the page a headless Firefox keeps the
  // focus where it is instead of going round to the start.
  const tabTo = async (selector) => {
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 80; i += 1) {
        if (await page.evaluate((s) => Boolean(document.activeElement?.matches(s)), selector)) return;
        await press(key);
      }
    }
    throw new Error(`Tab never reached ${selector}`);
  };
  // Walk the cursor to a lit square and press Enter.
  const onBoard = async (selector) => {
    await press('ArrowRight');
    await press('ArrowLeft');
    const goal = await page.evaluate((s) => {
      const node = document.querySelector(s);
      return { x: Number(node.dataset.x), y: Number(node.dataset.y) };
    }, selector);
    for (let i = 0; i < 40; i += 1) {
      const now = await page.evaluate(() => {
        const c = document.querySelector('.tb-cursor');
        const size = parseFloat(c.parentElement.parentElement.offsetWidth) / window.ctl.state.board.width;
        return { x: Math.round(c.offsetLeft / size), y: Math.round(c.offsetTop / size) };
      });
      if (now.x === goal.x && now.y === goal.y) break;
      if (now.x !== goal.x) await press(now.x < goal.x ? 'ArrowRight' : 'ArrowLeft');
      else await press(now.y < goal.y ? 'ArrowDown' : 'ArrowUp');
    }
    await press('Enter');
  };
  await onBoard('.tb-spot');
  await idle(page);
  await tabTo('.tb-act[data-action="playCard"]');
  await press('Enter');
  await tabTo('.tb-card:not(.tb-wait)');
  await press('Enter');
  const rotation = await page.evaluate(() => window.ctl.rotation);
  if (await page.evaluate(() => window.ctl.step.piece.rotations.length > 1)) {
    await press('r');
    must(await page.evaluate(() => window.ctl.rotation) !== rotation, 'R did not turn the tile');
  }
  await onBoard('.tb-lit');
  must(await stepOf(page) === 'second', 'Enter did not place the first building');
  await press('Backspace');
  must(await stepOf(page) === 'first', 'Backspace did not step back');
  await press('Escape');
  must(await stepOf(page) === 'action', 'Escape did not cancel');
  await tabTo('.tb-act[data-action="playCard"]');
  await press('Enter');
  await tabTo('.tb-card:not(.tb-wait)');
  await press('Enter');
  await onBoard('.tb-lit');
  await onBoard('.tb-lit');
  must(await stepOf(page) === 'confirm', 'the keyboard did not reach the confirm step');
  await tabTo('[data-do="confirm"]');
  await press('Enter');
  await idle(page);
  must(await page.evaluate(() => window.ctl.state.turnCount) >= 2, 'the turn was not played');
  console.log('keyboard: draft, a whole building turn, rotate, step back and cancel work without a pointer');
  await close(page);
}

// Walls already standing must not blink when the board is drawn again, after a
// move or when the table is hidden and shown.
async function walls() {
  const page = await open('players=4&seed=walls&delay=0');
  // Play through the controller until two settlements are scored; the table draws each turn.
  const scoredSoFar = () => page.evaluate(() => window.ctl.state.settlements.filter((one) => one.locked).length);
  const playTurn = () => page.evaluate(() => {
    const { ctl } = window;
    for (let guard = 0; guard < 30; guard += 1) {
      const { step } = ctl;
      if (step.name === 'confirm') { ctl.confirm(); return; }
      const legal = step.choices.filter((one) => one.legal);
      const best = legal.find((one) => one.id === 'scoreSettlement') ?? legal.find((one) => one.id === 'playCard') ?? legal[0];
      ctl.choose(best.id);
      if (ctl.waitingFor !== 'human') return;
    }
  });
  const myTurn = () => page.waitForFunction(() => window.ctl.phase === 'over'
    || (window.ctl.waitingFor === 'human' && document.querySelector('.tb-table').dataset.busy === ''));
  for (let guard = 0; guard < 40; guard += 1) {
    await myTurn();
    if (await scoredSoFar() >= 2) break;
    await playTurn();
  }
  must(await scoredSoFar() >= 2 && await page.evaluate(() => window.ctl.phase !== 'over'), 'no position with two scored settlements');
  await page.waitForTimeout(1200);
  const older = await page.evaluate(() => window.ctl.state.settlements.filter((one) => one.locked).map((one) => one.id));

  // The faintest each older wall gets, sampled every frame for a second.
  const watch = (move) => page.evaluate(([ids, what]) => new Promise((done) => {
    const faintest = Object.fromEntries(ids.map((id) => [id, 1]));
    let frames = 0;
    const app = document.getElementById('app');
    if (what === 'move') {
      const { ctl } = window;
      while (ctl.step.name !== 'confirm') {
        const legal = ctl.step.choices.filter((one) => one.legal);
        ctl.choose((legal.find((one) => one.id === window.wantedAction()) ?? legal.find((one) => one.id === 'playCard') ?? legal[0]).id);
      }
      ctl.confirm();
    } else {
      app.style.display = 'none';
      app.getBoundingClientRect();
      app.style.display = '';
    }
    const start = performance.now();
    const look = () => {
      frames += 1;
      for (const id of ids) {
        let node = document.querySelector(`.tb-wall[data-settlement="${id}"]`);
        let opacity = node ? 1 : 0;
        for (; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
        faintest[id] = Math.min(faintest[id], opacity);
      }
      if (performance.now() - start < 1000) requestAnimationFrame(look);
      else done({ faintest, frames });
    };
    look();
  }), [older, move]);

  for (const move of ['move', 'show again']) {
    const { faintest, frames } = await watch(move);
    const low = Object.entries(faintest).filter(([, opacity]) => opacity < 0.999);
    must(!low.length, `after "${move}" ${low.length} of ${older.length} older walls faded, to ${low.map(([, o]) => o.toFixed(2)).join(', ')}`);
    console.log(`walls: ${older.length} older walls stayed at full strength for ${frames} frames (${move})`);
  }
  await close(page);
}

// The clock keeps to one line at every count, at every width of the right column.
async function clock() {
  const page = await open('players=4&seed=clock&delay=0');
  const widths = [[1440, 900], [1280, 860], [1440, 780], [1280, 720], [1024, 768], [900, 700], [1920, 1080]];
  for (const [width, height] of widths) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(100);
    const tall = await page.evaluate(() => {
      const bad = [];
      const number = document.querySelector('.tb-n');
      const words = document.querySelector('.tb-clock span');
      const panel = document.querySelector('.tb-beacons').getBoundingClientRect();
      for (let count = 0; count <= 11; count += 1) {
        number.textContent = String(count);
        const at = words.getBoundingClientRect();
        if (at.height > 20 || at.right > panel.right - 4) bad.push(count);
      }
      return bad;
    });
    must(!tall.length, `the clock sentence does not fit at ${width} x ${height} with ${tall.join(', ')} left`);
  }
  console.log(`clock: one line for 0 to 11 beacons at ${widths.length} window sizes`);
  await close(page);
}

// ---- the table view ---------------------------------------------------------

/** Plays on through the controller until the game is nearly over, on your turn. */
const lateGame = (page, seed, spare = 2) => page.evaluate(([name, most]) => {
  const { ctl } = window;
  let state = [...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 2147483647, 7);
  const roll = (n) => { state = (state * 48271) % 2147483647; return state % n; };
  const left = () => ctl.state.beacons.tiers.reduce((sum, slot) => sum + slot.tokensRemaining, 0);
  for (let guard = 0; guard < 4000 && ctl.phase !== 'over'; guard += 1) {
    if (ctl.waitingFor === 'bot') { ctl.playBot(); continue; }
    const { step } = ctl;
    if (step.name === 'action' && (left() <= most || ctl.state.turnCount > 90)) break;
    if (step.name === 'confirm') { ctl.confirm(); continue; }
    const legal = step.choices.filter((one) => one.legal);
    let pick = legal[roll(legal.length)];
    if (step.name === 'action') {
      const score = legal.find((one) => one.id === 'scoreSettlement');
      const build = legal.find((one) => one.id === 'playCard');
      pick = score && roll(3) === 0 ? score : build && roll(6) ? build : pick;
    }
    ctl.choose(pick.id);
  }
}, [seed, spare]);

const tiltedNow = (page) => page.evaluate(() => document.querySelector('.tb-table').classList.contains('tb-tilted'));
const rest = async (page) => {
  await idle(page);
  await page.waitForTimeout(100);
  await settled(page);
};

/** Where the middle of every board square is drawn. */
const squareMiddles = (page) => page.evaluate(() => {
  const board = document.querySelector('.tb-board');
  const { width, height } = window.ctl.state.board;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;width:2px;height:2px';
  board.append(probe);
  const out = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      probe.style.left = `calc(var(--c)*${x + 0.5} - 1px)`;
      probe.style.top = `calc(var(--c)*${y + 0.5} - 1px)`;
      const rect = probe.getBoundingClientRect();
      out.push({ x, y, px: rect.left + 1, py: rect.top + 1 });
    }
  }
  probe.remove();
  return out;
});

/** The tilted picture: nothing clipped, covered or floating, and clicks land. */
async function checkTilted(page, where) {
  const squares = await squareMiddles(page);
  const faults = await page.evaluate((all) => {
    const out = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight) out.push('the page scrolls');
    const hit = document.querySelector('.tb-hit');
    for (const at of all) {
      const top = document.elementFromPoint(at.px, at.py);
      if (top !== hit && !top?.closest('.tb-flag')) out.push(`square ${at.x},${at.y} is covered by ${top?.className}`);
    }
    const panels = [...document.querySelectorAll('.tb-left > *, .tb-right > *, .tb-prompt-slot')].map((node) => node.getBoundingClientRect());
    const covers = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    const size = document.querySelector('.tb-board').offsetWidth / window.ctl.state.board.width;
    for (const node of document.querySelectorAll('.tb-pieces .tb-piece')) {
      const rect = node.getBoundingClientRect();
      const cell = Number(node.dataset.cell);
      const x = cell % window.ctl.state.board.width;
      const y = Math.floor(cell / window.ctl.state.board.width);
      if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight) out.push(`the piece at ${x},${y} leaves the window`);
      if (panels.some((panel) => covers(panel, rect))) out.push(`the piece at ${x},${y} is under a panel`);
      // A tower stands on its own square: its foot is within it.
      if (node.classList.contains('tb-piece-beacon')) continue;
      const here = all[y * window.ctl.state.board.width + x];
      if (Math.abs((rect.left + rect.right) / 2 - here.px) > size * 0.2 || Math.abs(rect.bottom - here.py - size * 0.25) > size * 0.3) {
        out.push(`the tower at ${x},${y} floats: ${Math.round((rect.left + rect.right) / 2 - here.px)}, ${Math.round(rect.bottom - here.py)}`);
      }
    }
    for (const card of document.querySelectorAll('.tb-fan .tb-card')) {
      const rect = card.getBoundingClientRect();
      if (rect.bottom > innerHeight || rect.right > innerWidth) out.push('a card leaves the window');
      for (const part of card.querySelectorAll('.tb-cap, .tb-card-art')) {
        const c = part.getBoundingClientRect();
        if (c.left < rect.left - 1 || c.right > rect.right + 1 || c.top < rect.top - 1 || c.bottom > rect.bottom + 1) out.push(`${part.textContent || 'a picture'} sticks out of its card`);
      }
    }
    for (const node of document.querySelectorAll('.tb-left > *, .tb-right > *, .tb-prompt')) {
      if (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1) out.push(`${node.className} overflows ${node.scrollHeight}/${node.clientHeight} ${node.scrollWidth}/${node.clientWidth}`);
    }
    return out;
  }, squares);
  must(!faults.length, `tilted view at ${where}: ${[...new Set(faults)].slice(0, 6).join('; ')}`);
}

// Every square picked from where it is drawn: the hit layer's own reading.
async function checkPicking(page, where) {
  const squares = await squareMiddles(page);
  await page.evaluate(() => {
    window.read = null;
    document.querySelector('.tb-hit').addEventListener('pointermove', (event) => {
      const size = event.target.offsetWidth / window.ctl.state.board.width;
      window.read = `${Math.floor(event.offsetX / size)},${Math.floor(event.offsetY / size)}`;
    });
  });
  for (const at of squares) {
    await page.mouse.move(at.px, at.py);
    const read = await page.evaluate(() => window.read);
    must(read === `${at.x},${at.y}`, `${where}: square ${at.x},${at.y} reads as ${read}`);
  }
  await page.mouse.move(1, 1);
  return squares.length;
}

// In a placement step, every lit square shows a ghost that covers it.
async function checkGhosts(page, where) {
  const squares = await squareMiddles(page);
  const lit = await page.evaluate(() => [...document.querySelectorAll('.tb-lit')].map((n) => `${n.dataset.x},${n.dataset.y}`));
  for (const at of squares.filter((one) => lit.includes(`${one.x},${one.y}`))) {
    await page.mouse.move(at.px, at.py);
    const covered = await page.evaluate(({ px, py }) => {
      const ghost = document.querySelector('.tb-hover-layer :is(.tb-tile.tb-ghost, .tb-ghost-square)');
      if (!ghost) return false;
      const r = ghost.getBoundingClientRect();
      return px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
    }, at);
    must(covered, `${where}: pointing at lit square ${at.x},${at.y} shows no tile there`);
  }
  await page.mouse.move(1, 1);
  return lit.length;
}

async function view() {
  const late = async (players) => {
    const page = await open(`players=${players}&seed=view-${players}&delay=0`);
    await idle(page);
    const first = await centre(page, '.tb-spot', 0);
    await page.mouse.click(first.x, first.y);
    await lateGame(page, `view-${players}`);
    await rest(page);
    const scored = await page.evaluate(() => window.ctl.state.settlements.filter((one) => one.locked).length);
    must(scored >= 2 && await stepOf(page) === 'action', `no late game with ${players} players: ${scored} scored, step ${await stepOf(page)}`);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `late-${players}p-flat-1440x900.png`) });
    await page.keyboard.press('v');
    await rest(page);
    must(await tiltedNow(page), 'V did not tilt the board');
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await rest(page);
      await page.mouse.move(1, 1);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `view-${players}p-${width}x${height}.png`) });
      await checkTilted(page, `${players} players, ${width} x ${height}`);
      await checkPicking(page, `${players} players, ${width} x ${height}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await rest(page);
    await page.click('.tb-head [data-tool="tilt"]');
    await rest(page);
    must(!(await tiltedNow(page)), '"Flat view" did not return');
    console.log(`view: ${players} players, ${scored} settlements scored, pieces and clicks right at ${SIZES.length} sizes`);
    await close(page);
  };
  // In turn in Firefox, for the reason given at `aim`.
  if (ENGINE === 'firefox') for (const players of [2, 3, 4]) await late(players);
  else await Promise.all([2, 3, 4].map(late));
  // Playwright's WebKit on Windows draws no perspective or depth, so nothing
  // stands in front of anything there.
  if (ENGINE !== 'webkit') await hiddenToken();
  await tiltedTouch();
  await midTurn();
  await twoCards();
}

// A tall piece in front of a token fades while the pointer is on the token.
async function hiddenToken() {
  const page = await open('players=4&seed=view-4&delay=0');
  await idle(page);
  const first = await centre(page, '.tb-spot', 0);
  await page.mouse.click(first.x, first.y);
  await lateGame(page, 'view-4');
  await page.keyboard.press('v');
  await rest(page);
  const hidden = await page.evaluate(() => {
    for (const token of document.querySelectorAll('.tb-token')) {
      const t = token.getBoundingClientRect();
      const at = { x: t.left + t.width / 2, y: t.top + t.height / 2 };
      for (const piece of document.querySelectorAll('.tb-pieces .tb-piece')) {
        const r = piece.getBoundingClientRect();
        if (at.x > r.left && at.x < r.right && at.y > r.top && at.y < r.bottom) return { ...at, token: token.dataset.token };
      }
    }
    return null;
  });
  must(hidden, 'no token is hidden in this position');
  const faded = () => page.locator('.tb-piece.tb-veiled').count();
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'token-hidden-1440x900.png') });
  await page.mouse.move(hidden.x, hidden.y);
  must(await faded() > 0, 'the piece in front of a token did not fade');
  must(/points|1 point/.test(await page.textContent('.tb-tip:visible')), 'the hidden token is not described');
  await page.waitForTimeout(250);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'token-faded-1440x900.png') });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(50);
  must(await faded() === 0, 'the piece stayed faded');
  console.log('view: a tower over a token fades while the pointer is on the token, and the token is picked');
  await close(page);
}

// Fingers in the table view: a tap shows the tile, a second places it.
async function tiltedTouch() {
  const page = await open('players=3&seed=finger&delay=0', { hasTouch: true, viewport: { width: 1024, height: 768 } });
  await idle(page);
  await page.locator('.tb-tool[data-tool="tilt"]').tap();
  await rest(page);
  must(await tiltedNow(page), 'a tap on Table view did nothing');
  let at = await centre(page, '.tb-spot', 0);
  await page.touchscreen.tap(at.x, at.y);
  await page.touchscreen.tap(at.x, at.y);
  await idle(page);
  must(await stepOf(page) === 'action', 'the starting square was not taken by two taps');
  await page.locator('.tb-act[data-action="playCard"]').tap();
  await page.locator('.tb-card:not(.tb-wait)').first().tap();
  at = await centre(page, '.tb-lit', 0);
  await page.touchscreen.tap(at.x, at.y);
  must(await stepOf(page) === 'first' && await page.locator('.tb-ghost').count() > 0, 'the first tap should show the tile');
  await page.touchscreen.tap(at.x, at.y);
  must(await stepOf(page) === 'second', 'the second tap did not place the tile');
  await page.locator('.tb-tool[data-tool="menu"]').tap();
  await page.locator('.tb-menu [data-tool="clean"]').tap();
  await page.touchscreen.tap(500, 400);
  must(await page.locator('.tb-prompt').isVisible() && await stepOf(page) === 'second', 'a tap did not just bring the panels back');
  console.log('view: by touch, the button tilts, two taps place a tile and a tap ends the clean picture');
  await close(page);
}

// No card in hand shows what is wanted: all three are on offer, two at a time.
async function twoCards() {
  const page = await open('players=2&seed=pairs-3&delay=0');
  await idle(page);
  const first = await centre(page, '.tb-spot', 0);
  await page.mouse.click(first.x, first.y);
  const found = await page.evaluate(() => {
    const { ctl } = window;
    const onlyPairs = () => ctl.step.name === 'payment' && !ctl.step.choices.some((one) => !one.pair && one.legal)
      && ctl.step.choices.some((one) => one.pair && one.legal);
    for (let turn = 0; turn < 400 && ctl.phase !== 'over'; turn += 1) {
      if (ctl.waitingFor === 'bot') { ctl.playBot(); continue; }
      if (ctl.step.name === 'action') {
        for (const own of ctl.settlements(ctl.humanSeat)) {
          if (!ctl.choose('scoreSettlement').ok) break;
          if (ctl.step.name === 'settlement') ctl.choose(own.id);
          if (onlyPairs()) return true;
          ctl.cancel();
        }
      }
      if (ctl.step.name === 'confirm') { ctl.confirm(); continue; }
      const legal = ctl.step.choices.filter((one) => one.legal);
      ctl.choose((legal.find((one) => one.id === window.wantedAction()) ?? legal.find((one) => one.id === 'playCard') ?? legal[0]).id);
    }
    return false;
  });
  must(found, 'no payment that only two cards can make came up');
  // Choices made straight on the controller are drawn at the next resize.
  await page.evaluate(() => dispatchEvent(new Event('resize')));
  await rest(page);
  for (const name of ['flat', 'tilted']) {
    if (name === 'tilted') { await page.keyboard.press('v'); await rest(page); }
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await rest(page);
      const prompt = await page.textContent('.tb-big');
      must(/^You have no .*\. Pay with any 2 cards$/.test(prompt), `the prompt says "${prompt}"`);
      must(await page.locator('.tb-card.tb-wait').count() === 0, 'cards look unavailable');
      const spills = await page.evaluate(() => {
        const box = document.querySelector('.tb-prompt').getBoundingClientRect();
        return [...document.querySelectorAll('.tb-prompt .btn, .tb-prompt .tb-big, .tb-prompt .tb-trail')]
          .filter((n) => { const r = n.getBoundingClientRect(); return r.top < box.top - 1 || r.bottom > box.bottom + 1 || r.right > box.right + 1; }).length;
      });
      must(!spills, `the two-card prompt does not fit at ${width} x ${height}`);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `two-cards-${name}-${width}x${height}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await rest(page);
  }
  await page.locator('.tb-card').nth(0).click();
  must(await stepOf(page) === 'payment' && await page.locator('.tb-card.tb-used').count() === 1, 'the first card was not marked');
  await page.locator('.tb-card:not(.tb-used)').first().click();
  must(await stepOf(page) === 'beacon', 'two cards did not pay');
  console.log(`view: with no matching card, "${await page.evaluate(() => window.ctl.selection.payment)}" paid as two cards pressed in turn`);
  await close(page);
}

// Changing the view, or cleaning the picture, loses nothing that was chosen.
async function midTurn() {
  const page = await open('players=4&seed=midturn&delay=0');
  await idle(page);
  const first = await centre(page, '.tb-spot', 0);
  await page.mouse.click(first.x, first.y);
  await idle(page);
  const chosen = () => page.evaluate(() => JSON.stringify([window.ctl.step.name, window.ctl.selection, window.ctl.rotation,
    [...document.querySelectorAll('.tb-card.tb-used')].map((n) => n.dataset.card),
    document.querySelector('.tb-flag.tb-on')?.textContent ?? '', document.querySelector('.tb-big').textContent]));
  const both = async (what) => {
    const before = await chosen();
    for (const key of ['v', 'v']) {
      await page.keyboard.press(key);
      await rest(page);
      must(await chosen() === before, `${what}: changing view lost ${before} -> ${await chosen()}`);
    }
    await page.keyboard.press('p');
    await page.keyboard.press('p');
    must(await chosen() === before, `${what}: the clean picture lost the choice`);
  };
  await page.click('[data-action="playCard"]');
  await both('choosing a card');
  await page.keyboard.press('v');
  await rest(page);
  await page.locator('.tb-card:not(.tb-wait)').first().click();
  const lit = await checkGhosts(page, 'tilted, first building');
  let at = await centre(page, '.tb-lit', 0);
  await page.mouse.click(at.x, at.y);
  must(await stepOf(page) === 'second', 'a click in the table view did not place the building');
  await both('one building down');
  const more = await checkGhosts(page, 'tilted, second building');
  at = await centre(page, '.tb-lit', 1);
  await page.mouse.click(at.x, at.y);
  must(await stepOf(page) === 'confirm', 'the second building was not placed');
  await both('both buildings down');
  console.log(`view: a building turn played while tilted; ${lit} and ${more} lit squares each showed the tile under the pointer`);

  // Play on to a scoring, and stop at choosing the building to bury.
  await page.click('[data-do="confirm"]');
  await lateGame(page, 'midturn', 6);
  const reached = await page.evaluate(() => {
    const { ctl } = window;
    for (let turn = 0; turn < 300 && ctl.phase !== 'over'; turn += 1) {
      if (ctl.waitingFor === 'bot') { ctl.playBot(); continue; }
      const open = ctl.actions().find((one) => one.id === 'scoreSettlement');
      if (ctl.step.name === 'action' && open.legal) return true;
      if (ctl.step.name === 'confirm') { ctl.confirm(); continue; }
      const legal = ctl.step.choices.filter((one) => one.legal);
      ctl.choose((legal.find((one) => one.id === window.wantedAction()) ?? legal.find((one) => one.id === 'playCard') ?? legal[0]).id);
    }
    return false;
  });
  must(reached, 'no scoring came up');
  await rest(page);
  if (!(await tiltedNow(page))) { await page.keyboard.press('v'); await rest(page); }
  const shots = async (name) => {
    if (!SHOTS) return;
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await rest(page);
      await page.screenshot({ path: join(SHOTS, `${name}-${width}x${height}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await rest(page);
  };
  await page.click('[data-action="scoreSettlement"]');
  if (await stepOf(page) === 'settlement') await page.locator('.tb-flag').first().click({ force: true });
  await shots('tilted-payment');
  if (await page.locator('.tb-card:not(.tb-wait)').count()) {
    await page.locator('.tb-card:not(.tb-wait)').first().click();
    if (await stepOf(page) === 'payment') await page.locator('.tb-card:not(.tb-used)').first().click();
  }
  await both('paid');
  await shots('tilted-beacon');
  await page.locator('.tb-bc.tb-open').first().click();
  await both('beacon taken');
  await shots('tilted-bury');
  const other = page.locator('.tb-flag:not(.tb-on)');
  if (await other.count()) await other.first().click({ force: true });
  await both('another building marked to bury');
  await page.click('[data-do="bury"]');
  await both('building buried');
  console.log('view: card, buildings, payment, beacon and burial all survive changing the view');

  // Starting a settlement brings the tracks out, and marks the one going up.
  await page.click('[data-do="cancel"]');
  if (await page.locator('.tb-act[data-action="startSettlement"]:not(.tb-off)').count()) {
    await page.click('[data-action="startSettlement"]');
    must(await page.locator('.tb-left .tb-tracks').isVisible(), 'no tracks beside a new settlement in the table view');
    await page.locator('.tb-card:not(.tb-wait)').first().click();
    await both('starting a settlement');
    if (await stepOf(page) === 'build') await page.locator('[data-do="build"]').first().click();
    must(await stepOf(page) === 'tower', 'choosing the building did not lead to the tower');
    const raise = await page.evaluate(() => window.ctl.preview().raise?.track ?? null);
    must(await page.locator('.tb-picked').count() === (raise ? 1 : 0), 'the step going up is not marked');
    await shots('tilted-settling');
    await page.click('[data-do="cancel"]');
    must(!(await page.locator('.tb-tracks').count()), 'the tracks stayed after the settlement was dropped');
  }

  // The clean picture, in both views.
  for (const name of ['tilted', 'flat']) {
    await page.keyboard.press('p');
    await rest(page);
    const seen = await page.evaluate(() => [...document.querySelectorAll('.tb-table .paper, .tb-tool, .tb-strip, .tb-flag, .tb-lit, .tb-tip, .tb-logo')]
      .filter((n) => n.checkVisibility({ visibilityProperty: true })).map((n) => n.className));
    must(!seen.length, `clean ${name} picture still shows ${seen.join(', ')}`);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `clean-${name}-1440x900.png`) });
    await page.keyboard.press(name === 'tilted' ? 'Escape' : 'p');
    must(await page.locator('.tb-prompt').isVisible(), 'the panels did not come back');
    if (name === 'tilted') { await page.click('.tb-head [data-tool="tilt"]'); await rest(page); }
  }
  await page.click('[data-tool="menu"]');
  must(/Clean picture \(P\)/.test(await page.textContent('.tb-menu')), 'the menu does not list the clean picture');
  await page.click('.tb-menu [data-tool="clean"]');
  at = await centre(page, '.tb-board', 0);
  await page.mouse.click(at.x, at.y);
  must(await page.locator('.tb-prompt').isVisible() && await stepOf(page) === 'action', 'a press did not just bring the panels back');
  console.log('view: clean picture hides every panel and message in both views; P, Escape or a press return');
  await close(page);
}

// ---- figures and squares ----------------------------------------------------

const redraw = async (page) => { await page.evaluate(() => dispatchEvent(new Event('resize'))); await rest(page); };
const number = (text) => Number(/(\d+)\D*$/.exec(text)?.[1]);

async function startLate(players, seed) {
  const page = await open(`players=${players}&seed=${seed}&delay=0`);
  await idle(page);
  const first = await centre(page, '.tb-spot', 0);
  await page.mouse.click(first.x, first.y);
  return page;
}

/** Plays on to your turn with a scoring open, late enough to have a board full. */
const toScoring = (page, turns) => page.evaluate((least) => {
  const { ctl } = window;
  for (let guard = 0; guard < 3000 && ctl.phase !== 'over'; guard += 1) {
    if (ctl.waitingFor === 'bot') { ctl.playBot(); continue; }
    const { step } = ctl;
    if (step.name === 'action' && ctl.state.turnCount >= least && ctl.worth().filter((one) => one.total !== null).length >= 2
      && ctl.cards()[0]?.legal && !ctl.cards()[0].startOnly) return true;
    if (step.name === 'confirm') { ctl.confirm(); continue; }
    const legal = step.choices.filter((one) => one.legal);
    ctl.choose((legal.find((one) => one.id === window.wantedAction()) ?? legal.find((one) => one.id === 'playCard') ?? legal[0]).id);
  }
  return false;
}, turns);

const tagsNow = (page) => page.evaluate(() => [...document.querySelectorAll('.tb-worth')]
  .map((node) => ({ id: node.dataset.settlement, total: Number(node.dataset.total), text: node.textContent })));

/** No tag lies over a token or its value. After a change of size the table redraws a moment later, so wait for that, but not for long. */
async function checkTags(page, where) {
  const hiding = () => {
    const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    const values = [...document.querySelectorAll('.tb-token b')].map((node) => node.getBoundingClientRect());
    return [...document.querySelectorAll('.tb-worth')].filter((tag) => values.some((one) => over(tag.getBoundingClientRect(), one))).map((tag) => tag.textContent);
  };
  let faults = await page.evaluate(hiding);
  for (const end = Date.now() + 2000; faults.length && Date.now() < end;) {
    await page.waitForTimeout(50);
    faults = await page.evaluate(hiding);
  }
  must(!faults.length, `${where}: a tag hides a token value: ${faults.join(', ')}`);
}

// The figure on a settlement is the one then offered and paid.
async function figures() {
  const page = await startLate(4, 'figures');
  must(await toScoring(page, 16), 'no turn with two scorings open');
  await redraw(page);
  for (const tilted of [false, true]) {
    if (tilted) { await page.keyboard.press('v'); await rest(page); }
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await rest(page);
      await checkTags(page, `${tilted ? 'tilted' : 'flat'} ${width} x ${height}`);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `tags-${tilted ? 'tilted' : 'flat'}-${width}x${height}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await rest(page);
  }
  await page.keyboard.press('v');
  await rest(page);

  // Pointing at a square says what each settlement would become.
  const before = await tagsNow(page);
  must(before.length >= 2, 'no tags on the settlements');
  await page.click('[data-action="playCard"]');
  await page.locator('.tb-card:not(.tb-wait)').first().click();
  must(await stepOf(page) === 'first', 'expected to be placing the first building');
  let changed = 0;
  for (let i = 0; i < await page.locator('.tb-lit').count() && !changed; i += 1) {
    const at = await centre(page, '.tb-lit', i);
    await page.mouse.move(at.x, at.y);
    const shown = await tagsNow(page);
    if (!shown.some((one) => /, was \d+/.test(one.text))) continue;
    await page.mouse.click(at.x, at.y);
    await page.mouse.move(1, 1);
    const after = await tagsNow(page);
    for (const one of shown.filter((tag) => /, was/.test(tag.text))) {
      must(after.find((tag) => tag.id === one.id)?.total === one.total, `pointing showed ${one.text}, placing gave something else`);
      changed += 1;
    }
  }
  must(changed, 'no square changed a worth');
  await page.click('[data-do="cancel"]');

  // The Score steps offer the same figures, and pay what they offer.
  const tags = await tagsNow(page);
  await page.click('[data-action="scoreSettlement"]');
  await rest(page);
  must(await stepOf(page) === 'settlement', 'expected a choice of settlements');
  for (const tag of tags) {
    const flag = await page.textContent(`.tb-flag[data-flag="${tag.id}"]`);
    must(number(flag) === tag.total, `the tag says ${tag.total}, the label "${flag}"`);
  }
  const best = tags.slice().sort((a, b) => b.total - a.total)[0];
  await page.click(`.tb-flag[data-flag="${best.id}"]`);
  const notes = (await page.locator('.tb-card-note').allTextContents()).map(number);
  const pairs = await page.textContent('[data-do="pairs"]');
  must(Math.max(number(pairs), ...notes) === best.total, `cards say ${notes}, "${pairs}", the tag ${best.total}`);
  await page.click('[data-do="pairs"]');
  must(/Choose 2 cards to discard \(0 of 2\)/.test(await page.textContent('.tb-big')), 'no heading for two cards');
  must(await page.locator('.tb-card.tb-wait').count() === 0, 'a usable card is not lit');
  await page.locator('.tb-card').nth(0).click();
  must(/\(1 of 2\)/.test(await page.textContent('.tb-big')), 'the count did not move');
  await page.locator('.tb-card').nth(1).click();
  const upTo = await page.locator('.tb-upto').allTextContents();
  must(Math.max(...upTo.map(number)) === number(pairs), `the pair button said ${pairs}, the beacons ${upTo}`);
  const tiers = await page.locator('.tb-bc.tb-open').count();
  let top = 0;
  for (let i = 0; i < tiers; i += 1) {
    const text = await page.locator('.tb-bc.tb-open .tb-upto').nth(i).textContent();
    if (number(text) > top) top = number(text);
  }
  await page.locator('.tb-bc.tb-open', { hasText: `up to ${top}` }).first().click();
  if (await stepOf(page) === 'bury') await page.click('[data-do="bury"]');
  await rest(page);
  const chips = await page.evaluate(() => [...document.querySelectorAll('.tb-total')].map((node) => ({ cell: Number(node.dataset.cell), total: Number(node.textContent) })));
  must(chips.length, 'no totals on the squares');
  must(Math.max(...chips.map((one) => one.total)) === number(pairs), `the best square pays ${Math.max(...chips.map((one) => one.total))}, offered ${number(pairs)}`);
  const goal = chips.sort((a, b) => b.total - a.total)[0];
  const at = await page.evaluate((cell) => {
    const rect = document.querySelector(`.tb-total[data-cell="${cell}"]`).getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, goal.cell);
  await page.mouse.click(at.x, at.y);
  must(await stepOf(page) === 'confirm', 'the square under the best total could not be pressed');
  const points = () => page.evaluate(() => window.ctl.state.players[window.ctl.humanSeat].score);
  const had = await points();
  must(await page.textContent('[data-do="confirm"]') === `Score ${goal.total}`, 'the button and the square differ');
  await page.click('[data-do="confirm"]');
  must(await points() === had + goal.total, `paid ${await points() - had}, shown ${goal.total}`);
  console.log(`figures: tags ${tags.map((one) => one.total).join(', ')} matched the labels; ${best.total} offered, ${goal.total} paid from the best square`);
  await close(page);
}

/** At a placing step: every legal square is in the clear, outlined and reachable. */
async function checkAim(page, where) {
  await page.mouse.move(1, 1);
  await rest(page);
  const squares = await squareMiddles(page);
  const offered = await page.evaluate(() => [...document.querySelectorAll('.tb-lit, .tb-spot')].map((n) => `${n.dataset.x},${n.dataset.y}`));
  must(offered.length, `${where}: nothing on offer`);
  const wanted = squares.filter((one) => offered.includes(`${one.x},${one.y}`));
  const faults = await page.evaluate((all) => {
    const out = [];
    const hit = document.querySelector('.tb-hit');
    const { width } = window.ctl.state.board;
    const pieces = [...document.querySelectorAll('.tb-pieces .tb-piece, .tb-step-layer .tb-piece')];
    for (const at of all) {
      const name = `${at.x},${at.y}`;
      if (document.elementFromPoint(at.px, at.py) !== hit) out.push(`${name} cannot be pressed`);
      const line = document.querySelector(`.tb-aim-over[data-cell="${at.y * width + at.x}"]`)?.getBoundingClientRect();
      if (!line || Math.abs((line.left + line.right) / 2 - at.px) > 4 || Math.abs((line.top + line.bottom) / 2 - at.py) > 4) out.push(`${name} has no outline over it`);
      for (const piece of pieces) {
        const r = piece.getBoundingClientRect();
        if (at.px > r.left && at.px < r.right && at.py > r.top && at.py < r.bottom && Number(getComputedStyle(piece).opacity) > 0.26) {
          out.push(`${name} is hidden by a piece at ${getComputedStyle(piece).opacity}`);
        }
      }
    }
    return out;
  }, wanted);
  must(!faults.length, `${where}: ${[...new Set(faults)].slice(0, 5).join('; ')}`);
  // Pointing at it shows the piece there, so a press would take that square.
  for (const at of wanted) {
    await page.mouse.move(at.px, at.py);
    must(await page.evaluate(({ px, py }) => {
      const r = document.querySelector('.tb-hover-layer :is(.tb-tile.tb-ghost, .tb-ghost-square)')?.getBoundingClientRect();
      return Boolean(r) && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
    }, at), `${where}: square ${at.x},${at.y} does not answer the pointer`);
  }
  await page.mouse.move(1, 1);
  return wanted.length;
}

// The tilted view, late in the game, at every placing step.
async function aim() {
  if (ENGINE === 'webkit') {
    console.log('aim: skipped. Playwright\u2019s WebKit on Windows draws no perspective or depth, so there is no tilted picture to aim at');
    return;
  }
  const one = async (players) => {
    const page = await startLate(players, `aim-${players}`);
    const seen = {};
    const check = async (name) => {
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await rest(page);
        seen[name] = (seen[name] ?? 0) + await checkAim(page, `${name}, ${players} players, ${width} x ${height}`);
        if (SHOTS && players === 4) await page.screenshot({ path: join(SHOTS, `aim-${name}-${width}x${height}.png`) });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await rest(page);
    };
    must(await toScoring(page, 14), 'no late scoring');
    await redraw(page);
    await page.keyboard.press('v');
    await rest(page);
    // A building turn: the first square and the second. Then a new settlement's tower and building.
    await page.click('[data-action="playCard"]');
    await page.locator('.tb-card:not(.tb-wait)').first().click();
    await check('first');
    let at = await centre(page, '.tb-lit', 0);
    await page.mouse.click(at.x, at.y);
    await check('second');
    await page.click('[data-do="cancel"]');
    if (await page.locator('.tb-act[data-action="startSettlement"]:not(.tb-off)').count()) {
      await page.click('[data-action="startSettlement"]');
      await page.locator('.tb-card:not(.tb-wait)').first().click();
      if (await stepOf(page) === 'build') await page.locator('[data-do="build"]').first().click();
      await check('tower');
      at = await centre(page, '.tb-lit', 0);
      await page.mouse.click(at.x, at.y);
      await check('first');
      await page.click('[data-do="cancel"]');
    }
    // A scoring, to the square tower.
    await page.evaluate(() => {
      const { ctl } = window;
      ctl.choose('scoreSettlement');
      while (ctl.step.name !== 'squareTower') {
        const legal = ctl.step.choices.filter((c) => c.legal);
        ctl.choose(legal[legal.length - 1].id);
      }
    });
    await redraw(page);
    await check('squareTower');
    await close(page);
    return `${players} players ${Object.entries(seen).map(([name, n]) => `${name} ${n}`).join(', ')}`;
  };
  const draft = async () => {
    const page = await open('players=4&seed=aim-draft&delay=0&seat=3');
    await idle(page);
    await page.keyboard.press('v');
    await rest(page);
    const n = await checkAim(page, 'draft, 4 players');
    await close(page);
    return `draft ${n}`;
  };
  // Firefox shares one pointer among pages open together (a move in one sends
  // "pointer left" to another), so there they take turns.
  const runs = [() => one(2), () => one(3), () => one(4), draft];
  const done = [];
  if (ENGINE === 'firefox') for (const run of runs) done.push(await run());
  else done.push(...await Promise.all(runs.map((run) => run())));
  console.log(`aim: legal squares clear and reachable while tilted. ${done.join('; ')}`);
}

// Sheet lines arrive, the wall draws, tokens turn over; none of it with reduced motion.
async function motion() {
  for (const still of [false, true]) {
    const page = await open('players=2&seed=motion&delay=1', { reducedMotion: still ? 'reduce' : 'no-preference' });
    await idle(page);
    const first = await centre(page, '.tb-spot', 0);
    await page.mouse.click(first.x, first.y);
    // Build until a settlement that touches an unclaimed token can be scored.
    const found = await page.evaluate(() => {
      const { ctl } = window;
      for (let turn = 0; turn < 200 && ctl.phase !== 'over'; turn += 1) {
        if (ctl.waitingFor === 'bot') { ctl.playBot(); continue; }
        const ready = ctl.turns !== 0 && ctl.actions().find((one) => one.id === 'scoreSettlement')?.legal;
        const rich = ctl.settlements(ctl.humanSeat).find((one) => !one.scored && one.size >= 2
          && ctl.state.resources.some((token) => one.tokens.includes(token.id) && !token.flipped));
        if (ctl.step.name === 'action' && ready && rich) return rich.id;
        if (ctl.step.name === 'confirm') { ctl.confirm(); continue; }
        const legal = ctl.step.choices.filter((one) => one.legal);
        ctl.choose((legal.find((one) => one.id === window.wantedAction()) ?? legal.find((one) => one.id === 'playCard') ?? legal[0]).id);
      }
      return null;
    });
    must(found, 'no settlement touching a token to score');
    await rest(page);
    await page.click('[data-action="scoreSettlement"]');
    if (await stepOf(page) === 'settlement') await page.click(`.tb-flag[data-flag="${found}"]`, { force: true });
    if (await page.locator('.tb-card:not(.tb-wait)').count()) await page.locator('.tb-card:not(.tb-wait)').first().click();
    if (await stepOf(page) === 'payment') await page.locator('.tb-card:not(.tb-used)').first().click();
    // The sum's lines, watched as they come in.
    const opacities = () => page.evaluate(() => [...document.querySelectorAll('.tb-ln, .tb-sum')]
      .map((n) => Number(Number(getComputedStyle(n).opacity).toFixed(2))));
    const early = await opacities();
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${still ? 'still' : 'moving'}-sheet-1440x900.png`) });
    must(still ? early.every((o) => o === 1) : early.at(-1) === 0 && early.length > 2, `sheet lines at first: ${early}`);
    await page.waitForTimeout(early.length * 120 + 300);
    must((await opacities()).every((o) => o === 1), 'sheet lines did not all arrive');
    await page.locator('.tb-bc.tb-open').first().click();
    if (await stepOf(page) === 'bury') await page.click('[data-do="bury"]');
    let at = await centre(page, '.tb-lit', 0);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('v');
    await rest(page);
    // Everything that runs after "Score", sampled.
    const ran = page.evaluate(() => new Promise((done) => {
      const names = new Set();
      const start = performance.now();
      const look = () => {
        for (const one of document.getAnimations()) {
          const target = one.effect.target;
          names.add(one.animationName ?? one.transitionProperty ?? (target.classList.contains('tb-token') ? 'token-turn' : `web:${target.className.baseVal ?? target.className}`));
        }
        if (performance.now() - start < 1700) requestAnimationFrame(look);
        else done([...names]);
      };
      document.querySelector('[data-do="confirm"]').click();
      look();
    }));
    const frames = [];
    if (SHOTS && !still) {
      for (const [name, wait] of [['a', 450], ['b', 250], ['c', 350]]) {
        await page.waitForTimeout(wait);
        frames.push(name);
        await page.screenshot({ path: join(SHOTS, `scored-${name}-1440x900.png`) });
      }
    }
    const names = await ran;
    if (SHOTS && still) await page.screenshot({ path: join(SHOTS, 'still-scored-1440x900.png') });
    const turned = await page.evaluate(() => [...document.querySelectorAll('.tb-token.tb-flipped b')].map((n) => n.textContent));
    must(turned.length && turned.every((t) => t === '1'), `claimed tokens do not show their other side: ${turned}`);
    if (still) {
      const moving = names.filter((n) => n !== 'tb-fade' && n !== 'tb-strip-out');
      must(!moving.length, `with reduced motion these still ran: ${moving.join(', ')}`);
    } else {
      for (const need of ['tb-draw', 'token-turn', 'tb-float-3d']) must(names.includes(need), `no ${need} among ${names.join(', ')}`);
    }
    console.log(`motion${still ? ' reduced' : ''}: after Score ran ${names.join(', ') || 'nothing'}; ${turned.length} token(s) turned over`);
    // The end of the tilt: under way at once, or half way.
    await idle(page);
    await page.keyboard.press('v');
    const during = await page.evaluate(() => document.getAnimations().filter((one) => !one.animationName && !one.transitionProperty).length);
    must(still ? during === 0 : during > 0, `changing view started ${during} movements`);
    await close(page);
  }
}

// Frame times with a full four-player board.
async function frames() {
  const page = await open('players=4&seed=view-4&delay=0');
  await idle(page);
  const first = await centre(page, '.tb-spot', 0);
  await page.mouse.click(first.x, first.y);
  await lateGame(page, 'view-4');
  await rest(page);
  const count = await page.evaluate(() => ({
    squares: window.ctl.state.board.width * window.ctl.state.board.height,
    buildings: window.ctl.state.buildings.length,
    pieces: document.querySelectorAll('.tb-pieces .tb-piece').length,
    gpu: (() => { const gl = document.createElement('canvas').getContext('webgl'); const info = gl?.getExtension('WEBGL_debug_renderer_info'); return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'; })(),
  }));
  console.log(`frames: ${count.squares} squares, ${count.buildings} buildings, ${count.pieces} standing pieces; drawn by ${count.gpu}`);
  const record = (ms) => page.evaluate((time) => {
    window.gaps = new Promise((done) => {
      const gaps = [];
      let last = null;
      const start = performance.now();
      const tick = (now) => {
        if (last !== null) gaps.push(now - last);
        last = now;
        if (performance.now() - start < time) requestAnimationFrame(tick);
        else done(gaps);
      };
      requestAnimationFrame(tick);
    });
  }, ms);
  const report = async (what) => {
    const gaps = (await page.evaluate(() => window.gaps)).sort((a, b) => b - a);
    const over = gaps.filter((g) => g > 34).length;
    console.log(`frames: ${what}: ${gaps.length} frames, median ${gaps[Math.floor(gaps.length / 2)].toFixed(1)} ms, slowest ${gaps.slice(0, 5).map((g) => g.toFixed(0)).join(', ')} ms, ${over} over 34 ms`);
  };
  for (let round = 1; round <= 2; round += 1) {
    for (const what of ['tilting over', 'tilting back']) {
      await record(1000);
      await page.keyboard.press('v');
      await report(`${what} ${round}`);
    }
  }
  for (const name of ['flat', 'tilted']) {
    if (name === 'tilted') { await page.keyboard.press('v'); await rest(page); }
    await page.click('[data-action="playCard"]');
    await page.locator('.tb-card:not(.tb-wait)').first().click();
    const squares = await squareMiddles(page);
    const lit = await page.evaluate(() => [...document.querySelectorAll('.tb-lit')].map((n) => `${n.dataset.x},${n.dataset.y}`));
    const spots = squares.filter((one) => lit.includes(`${one.x},${one.y}`)).slice(0, 20);
    await record(1200);
    for (const at of spots) await page.mouse.move(at.px, at.py, { steps: 2 });
    await page.mouse.click(spots.at(-1).px, spots.at(-1).py);
    await report(`${name}: moving over ${spots.length} squares and placing a tile`);
    await page.click('[data-do="cancel"]');
  }
  await close(page);
}

let failed = false;
try {
  // The parts do not depend on each other, so they run side by side.
  const reasons = new Set();
  const games = async () => {
    const ends = await Promise.allSettled([2, 3, 4].map((players) => playGame(players, `table-${players}`, reasons)));
    const bad = ends.find((one) => one.status === 'rejected');
    if (bad) throw bad.reason;
    console.log(`wrong presses explained (${reasons.size} different), for example:`);
    for (const one of [...reasons].slice(0, 6)) console.log(`  ${one}`);
  };
  const parts = { games, figures, aim, pace, touch, keys, walls, clock, view, motion, frames };
  // Frame times are only worth having with nothing else running, so ask for them by name.
  const wanted = WHAT === 'all' ? Object.keys(parts).filter((name) => name !== 'frames') : [WHAT];
  // In turn in Firefox, for the reason given at `aim`.
  let ends = [];
  if (ENGINE === 'firefox') {
    for (const name of wanted) ends.push(...await Promise.allSettled([parts[name]()]));
  } else ends = await Promise.allSettled(wanted.map((name) => parts[name]()));
  ends.forEach((end, i) => {
    if (end.status === 'fulfilled') return;
    console.error(`FAILED (${wanted[i]}): ${end.reason.message}`);
    failed = true;
  });
  if (!failed) console.log(`table browser checks passed: ${wanted.join(', ')}`);
} finally {
  await browser.close();
  server.close();
}
process.exitCode = failed ? 1 : 0;
