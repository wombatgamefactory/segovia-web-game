// What the browser checks share: opening the site and playing it with real
// presses, using nothing but what is on the screen.

import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
let loaded;
try { loaded = require('playwright'); } catch { loaded = require(join(process.env.NODE_PATH ?? '', 'playwright')); }
export const playwright = loaded;

export const must = (truth, message) => { if (!truth) throw new Error(message); };

export function randomFrom(seed) {
  let state = [...String(seed)].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 2147483647, 7);
  return (n) => { state = (state * 48271) % 2147483647; return state % n; };
}

/**
 * A page on the site, with a fresh profile. Requests to other sites are stopped
 * and noted. Errors, warnings, missing files and failed requests are kept in
 * `page.problems`.
 */
export async function openSite(browser, site, {
  width = 1440, height = 900, context: options = {}, speed = 'fast', go = true, block = true,
} = {}) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, ...options });
  const outside = [];
  // Intercepting requests turns the browser's cache off, so the checks that
  // count or time downloads pass `block: false`.
  if (block) {
    await context.route((url) => url.origin !== site.origin, (route) => {
      outside.push(route.request().url());
      route.abort();
    });
  }
  if (speed) await context.addInitScript((value) => { try { if (!localStorage.getItem('segovia-speed')) localStorage.setItem('segovia-speed', value); } catch { /* blocked */ } }, speed);
  const page = await context.newPage();
  page.problems = [];
  page.outside = outside;
  const ours = (url) => url.startsWith(site.origin) || url.startsWith('blob:') || url.startsWith('data:');
  page.on('console', (message) => {
    if (!['error', 'warning'].includes(message.type())) return;
    const from = message.location()?.url ?? '';
    // Stopping the studio's icons (another site) is not a fault of the page.
    if (from && !ours(from)) return;
    // Firefox's note that the one-column table redraws on scroll. It is advice, not a fault.
    if (/scroll-linked positioning/.test(message.text())) return;
    if (/favicon|apple-touch-icon|ERR_FAILED|NS_ERROR_FAILURE|Blocked by/i.test(`${message.text()} ${from}`)) return;
    page.problems.push(message.text());
  });
  page.on('pageerror', (error) => page.problems.push(error.stack ?? error.message));
  page.on('response', (answer) => { if (ours(answer.url()) && answer.status() >= 400) page.problems.push(`${answer.status()} ${answer.url()}`); });
  if (go) {
    await page.goto(site.url);
    await page.waitForSelector('.sh-land');
  }
  return page;
}

export async function finish(page) {
  must(!page.problems.length, `browser problems: ${[...new Set(page.problems)].slice(0, 5).join('; ')}`);
  await page.context().close();
}

export const stepOf = (page) => page.getAttribute('.tb-table', 'data-step');

/** Waits until it is your move (or the result is up). */
export const idle = (page) => page.waitForFunction(() => document.querySelector('.sh-end')?.checkVisibility()
  || document.querySelector('.tb-table')?.dataset.busy === '', null, { timeout: 30000 });

export const over = (page) => page.evaluate(() => Boolean(document.querySelector('.sh-end')?.checkVisibility()));

/** Sets up a game on the landing page and presses Start. */
export async function startGame(page, players, level = 'relaxed', colour = null) {
  await page.click(`[data-key="players-${players}"]`);
  if (colour) await page.click(`[data-key="colour-${colour}"]`);
  for (let i = 0; i < players - 1; i += 1) await page.click(`[data-key="rival-${i}-${level}"]`);
  await page.click('[data-action="start"]');
  await page.waitForSelector('.tb-board');
}

// Where to press. In the one-column layout a scroll redraws the lit squares, so
// an element found a moment ago may be gone: then it is looked for again.
async function middle(page, locator) {
  for (let i = 0; i < 10; i += 1) {
    try {
      await locator.scrollIntoViewIfNeeded();
    } catch (error) {
      if (!/not attached/.test(error.message)) throw error;
      continue;
    }
    const at = await locator.boundingBox();
    if (at) return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  }
  throw new Error(`nowhere to press: ${locator}`);
}

const press = async (page, at, touch) => (touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));

/** Answers whatever the screen is asking, with one or two presses. */
export async function playStep(page, roll, { touch = false } = {}) {
  const step = await stepOf(page);
  const click = async (selector, index = 0, options = {}) => {
    const one = page.locator(selector).nth(index);
    if (touch) await one.tap(options);
    else await one.click(options);
  };
  const any = async (selector) => {
    const n = await page.locator(selector).count();
    must(n, `nothing matches ${selector} at ${step}`);
    await click(selector, roll(n));
  };
  const square = async (selector) => {
    const n = await page.locator(selector).count();
    must(n, `nothing matches ${selector} at ${step}`);
    const at = await middle(page, page.locator(selector).nth(roll(n)));
    await press(page, at, touch);
    // A finger shows the piece first and places it on the second tap.
    if (touch && await stepOf(page) === step) await press(page, at, touch);
    must(!(await page.locator('.tb-tip[data-kind="bad"]:visible').count()), `a lit square was refused at ${step}`);
  };
  if (step === 'draft') await square('.tb-spot');
  else if (step === 'action') {
    const open = await page.locator('.tb-act:not(.tb-off)').evaluateAll((all) => all.map((one) => one.dataset.action));
    must(open.length, 'no action is open');
    let pick = open[roll(open.length)];
    if (open.includes('playCard') && roll(3)) pick = 'playCard';
    if (open.includes('scoreSettlement') && roll(2)) pick = 'scoreSettlement';
    await click(`.tb-act[data-action="${pick}"]`);
  } else if (step === 'card') await any('.tb-card:not(.tb-flying):not(.tb-wait)');
  else if (step === 'build') await any('[data-do="build"]');
  else if (step === 'restock') {
    // Short of cards, a restock may discard none; with a full hand it must discard one.
    if (!(await page.locator('[data-do="restock"]').count()) || roll(2)) await any('.tb-card:not(.tb-flying)');
    await click('[data-do="restock"]');
  }
  else if (step === 'discard') await any('.tb-card:not(.tb-flying)');
  else if (['tower', 'first', 'second', 'squareTower'].includes(step)) await square('.tb-lit');
  else if (step === 'payment') {
    if (await page.locator('.tb-card:not(.tb-flying):not(.tb-wait)').count()) await any('.tb-card:not(.tb-flying):not(.tb-wait)');
    else await any('.tb-card:not(.tb-flying)');
    if (await stepOf(page) === 'payment') await any('.tb-card:not(.tb-flying):not(.tb-used)');
  } else if (step === 'settlement') {
    const n = await page.locator('.tb-flag').count();
    await click('.tb-flag', roll(n), { force: true });
  } else if (step === 'beacon') await any('.tb-bc.tb-open');
  else if (step === 'bury') await click('[data-do="bury"]');
  else if (step === 'confirm') {
    const total = page.locator('.tb-sum [data-total]');
    const promised = await total.count() ? Number(await total.textContent()) : null;
    if (promised !== null) {
      const label = await page.textContent('[data-do="confirm"]');
      must(label === `Score ${promised}`, `the button says ${label} and the sheet ${promised}`);
    }
    await click('[data-do="confirm"]');
  } else must(step === 'over' || step === 'wait', `unknown step ${step}`);
  return step;
}

/**
 * A press on the bare table hurries a rival's turn along, as a player's would.
 * The margin at the left edge holds no button at any size.
 */
export async function hurry(page) {
  for (let i = 0; i < 12; i += 1) {
    const busy = await page.evaluate(() => document.querySelector('.tb-table')?.dataset.busy === '1'
      && !document.querySelector('.sh-end')?.checkVisibility() && !document.querySelector('dialog[open]'));
    if (!busy) return;
    await page.mouse.click(2, 300);
    await page.waitForTimeout(20);
  }
}

/**
 * Plays with presses until `stop(step, turns)` is true or the game is over.
 * Returns { turns, steps, ended }.
 */
export async function play(page, roll, { stop = null, touch = false, seen = new Set() } = {}) {
  let turns = 0;
  for (let guard = 0; guard < 1500; guard += 1) {
    await hurry(page);
    await idle(page);
    if (await over(page)) return { turns, steps: seen, ended: true };
    const step = await stepOf(page);
    if (stop && await stop(step, turns)) return { turns, steps: seen, ended: false };
    await playStep(page, roll, { touch });
    seen.add(step);
    if (step === 'confirm' || step === 'restock') turns += 1;
  }
  throw new Error('the game did not finish in 1500 presses');
}

/** The result screen adds up, and the finished game is no longer kept. */
export async function checkResult(page, players) {
  await page.waitForSelector('.sh-result', { timeout: 30000 });
  const rows = await page.locator('.sh-result tbody tr').evaluateAll((all) => all.map((row) => [...row.querySelectorAll('td')].map((cell) => Number(cell.textContent))));
  must(rows.length === players, `${rows.length} result rows for ${players} players`);
  for (const [buildings, tokens, beacons, total] of rows) must(buildings + tokens + beacons === total, `the result does not add up: ${buildings} + ${tokens} + ${beacons} is not ${total}`);
  must(await page.evaluate(() => localStorage.getItem('segovia.save.v1') === null), 'a finished game is still saved');
  return rows.map((row) => row[3]);
}
