// The whole site in a real browser, from a sub-folder on a case-sensitive
// server, played with real presses. Needs Playwright.
//
//   node tests/qa/browser.mjs [part ...] [--browser chromium|firefox|webkit]
//        [--shots <folder>] [--loads <number>]
//
// With no part named, every part of MAIN runs. `loads` and `colours` run only
// when asked for. Parts run side by side (one after another in Firefox, whose
// pages share a pointer).

import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  checkResult, finish, idle, must, openSite, over, play, playStep, playwright, randomFrom, startGame, stepOf,
} from './driver.mjs';
import { serve } from './server.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? fallback : args[at + 1];
};
const ENGINE = option('browser', 'chromium');
const SHOTS = option('shots', null) && resolve(option('shots'));
const LOADS = Number(option('loads', 70));
const asked = args.filter((word, i) => !word.startsWith('--') && !(args[i - 1] ?? '').startsWith('--'));
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const site = await serve();
const browser = await playwright[ENGINE].launch();
const shot = async (page, name, options = {}) => {
  if (!SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), ...options });
};
const say = (text) => console.log(`[${ENGINE}] ${text}`);
const open = (options) => openSite(browser, site, options);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
// What the screen shows of an unfinished turn.
const turnShown = (page) => page.evaluate(() => JSON.stringify([
  document.querySelector('.tb-table').dataset.step, document.querySelector('.tb-table').dataset.turn,
  document.querySelector('.tb-big').textContent,
  [...document.querySelectorAll('.tb-card')].map((n) => `${n.dataset.card} ${n.classList.contains('tb-used')}`),
  [...document.querySelectorAll('.tb-step-layer .tb-ghost')].map((n) => n.style.left + n.style.top),
]));
const settle = async (page) => {
  await idle(page);
  await page.waitForFunction(() => document.getAnimations().every((one) => one.animationName === 'tb-strip-out'
    || one.playState === 'finished' || one.effect.getTiming().iterations === Infinity));
};
const midBuild = (step, turns) => step === 'second' && turns >= 1;

// ---- whole games ------------------------------------------------------------

async function games(players) {
  await Promise.all(['relaxed', 'sharp'].map(async (level) => {
    const page = await open();
    await startGame(page, players, level);
    const result = await play(page, randomFrom(`game-${players}-${level}`));
    const scores = await checkResult(page, players);
    await shot(page, `end-${players}p-${level}`);
    say(`games: ${players} players, ${level} rivals: ${result.turns} turns of yours, scores ${scores.join(', ')}; steps ${[...result.steps].join(' ')}`);
    await finish(page);
  }));
}

// ---- save and resume in the middle of a turn --------------------------------

async function resume() {
  const page = await open();
  await startGame(page, 3, 'relaxed');
  const roll = randomFrom('resume');
  const carryOn = async (what) => {
    const before = await turnShown(page);
    await page.reload();
    await page.click('[data-action="resume"]');
    await page.waitForSelector('.tb-board');
    await idle(page);
    const after = await turnShown(page);
    must(after === before, `resume ${what}: ${before} became ${after}`);
    say(`resume: ${what} came back as it was after a reload`);
  };
  await play(page, roll, { stop: midBuild });
  await carryOn('a turn with one building down');
  await play(page, roll, { stop: (step) => step === 'bury' });
  await carryOn('a scoring at the choice of building to bury');
  await play(page, roll, { stop: (step) => step === 'squareTower' });
  await carryOn('a scoring at the square tower');
  await play(page, roll);
  await checkResult(page, 3);
  must(await page.locator('[data-action="resume"]').count() === 0, 'Carry on offered for a finished game');
  say('resume: the game then finished and is no longer kept');
  await finish(page);
}

// ---- How to play during a turn ----------------------------------------------

async function help() {
  const page = await open();
  await startGame(page, 4, 'relaxed');
  const roll = randomFrom('help');
  await play(page, roll, { stop: midBuild });
  const before = await turnShown(page);
  await page.click('.tb-head [data-tool="help"]');
  const panels = await page.locator('.sh-tabs button').count();
  for (let i = 1; i < panels; i += 1) await page.click('.sh-howto [data-action="next"]');
  await shot(page, 'how-to-play-mid-turn');
  await page.click('.sh-howto [data-action="next"]');
  // A dialog is taken away a moment after it closes, not during the click.
  await page.waitForSelector('.sh-howto', { state: 'detached', timeout: 5000 });
  must(await turnShown(page) === before, 'How to play changed the turn');
  // Rivals wait while it is open.
  await play(page, roll, { stop: (step) => step === 'confirm' });
  await page.click('[data-do="confirm"]');
  await page.click('.tb-head [data-tool="help"]');
  const turn = () => page.getAttribute('.tb-table', 'data-turn');
  const during = await turn();
  await page.waitForTimeout(2500);
  must(await turn() === during, 'a rival played behind How to play');
  await page.keyboard.press('Escape');
  await idle(page);
  say(`help: ${panels} panels read during a turn; the turn was untouched and rivals waited`);
  await finish(page);
}

// ---- table view and clean picture -------------------------------------------

async function view() {
  const page = await open();
  await startGame(page, 4, 'sharp');
  const roll = randomFrom('view');
  // Early enough that the game cannot be over by the end of this part.
  await play(page, roll, { stop: (step, turns) => step === 'action' && turns >= 3 });
  await page.keyboard.press('v');
  await settle(page);
  must(await page.locator('.tb-tilted').count() === 1, 'V did not tilt the board');
  await shot(page, `view-${ENGINE}-tilted-1440`);
  must(!(await play(page, roll, { stop: (step, turns) => turns >= 2 })).ended, 'the game ended too soon for this check');
  must(await page.locator('.tb-tilted').count() === 1, 'the view changed by itself');
  await page.keyboard.press('p');
  must(await page.locator('.tb-prompt').isHidden(), 'P did not hide the panels');
  await shot(page, `view-${ENGINE}-clean`);
  await page.keyboard.press('Escape');
  must(await page.locator('.tb-prompt').isVisible(), 'Escape did not bring the panels back');
  await page.click('.tb-head [data-tool="tilt"]');
  await settle(page);
  must(await page.locator('.tb-tilted').count() === 0, 'Flat view did not return');
  say('view: three turns played tilted by clicks, clean picture and back, both views');
  await finish(page);
}

// ---- problem report ---------------------------------------------------------

async function report() {
  const page = await open();
  const send = async (where) => {
    await page.fill('.sh-report textarea >> nth=0', `Test from ${where}`);
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('.sh-report button[type=submit]')]);
    const body = JSON.parse(await readFile(await download.path(), 'utf8'));
    must(body.words.happened === `Test from ${where}`, 'the words are not in the report');
    must(where === 'the first screen' || body.game?.state, 'the game is not in the report');
    const link = await page.getAttribute('.sh-report a', 'href');
    must(link.startsWith('mailto:info@wombatgamefactory.com?'), `mail goes to ${link}`);
    await page.click('.sh-report button:has-text("Close")');
    await page.waitForSelector('.sh-report', { state: 'detached' });
    say(`report: from ${where}, ${download.suggestedFilename()} downloads with a mail link to the studio`);
  };
  await page.click('.sh-foot [data-action="report"]');
  await send('the first screen');
  await startGame(page, 2);
  await play(page, randomFrom('report'), { stop: midBuild });
  await page.keyboard.press('Control+Shift+B');
  await send('the middle of a turn');
  await page.click('.tb-head [data-tool="help"]');
  await page.click('.sh-howto [data-action="report"]');
  await shot(page, 'report-over-how-to-play');
  await send('How to play');
  await finish(page);
}

// ---- four widths ------------------------------------------------------------

async function widths() {
  await Promise.all([[1440, 900], [1280, 720], [1024, 768], [390, 844]].map(async ([width, height]) => {
    const page = await open({ width, height });
    if (width < 700) await page.click('[data-action="continue"]');
    must(!(await sideways(page)), `${width}: the first screen scrolls sideways`);
    await shot(page, `width-${width}-landing`, { fullPage: true });
    await startGame(page, 2);
    const roll = randomFrom(`width-${width}`);
    await play(page, roll, { stop: (step, turns) => step === 'action' && turns >= 3 });
    must(!(await sideways(page)), `${width}: the table scrolls sideways`);
    await shot(page, `width-${width}-table`);
    await play(page, roll);
    await checkResult(page, 2);
    must(!(await sideways(page)), `${width}: the result scrolls sideways`);
    await shot(page, `width-${width}-end`, { fullPage: true });
    say(`widths: ${width} x ${height}: first screen, a whole game and the result`);
    await finish(page);
  }));
}

// ---- touch ------------------------------------------------------------------

async function touch() {
  const page = await open({ width: 1024, height: 768, context: { hasTouch: true } });
  await page.locator('[data-key="players-2"]').tap();
  await page.locator('[data-action="start"]').tap();
  await page.locator('.tb-tool[data-tool="tilt"]').tap();
  await settle(page);
  must(await page.locator('.tb-tilted').count() === 1, 'the Table view button did nothing');
  const roll = randomFrom('touch');
  const result = await play(page, roll, {
    touch: true,
    stop: async (step, turns) => {
      if (step === 'action' && turns === 5) await shot(page, `touch-${ENGINE}-tilted-1024x768`);
      return false;
    },
  });
  await page.waitForSelector('.sh-result');
  await checkResult(page, 2);
  say(`touch: 1024 x 768, table view, a whole game by taps (${result.turns} turns)`);
  await finish(page);
}

// ---- keyboard only ----------------------------------------------------------

async function keys() {
  const page = await open();
  const roll = randomFrom('keys');
  const hidden = new Set();
  const press = (key) => page.keyboard.press(key);
  // Is the focus ring there to be seen?
  const ring = () => page.evaluate(() => {
    const node = document.activeElement;
    const style = getComputedStyle(node);
    const seen = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
    return seen ? null : `${node.tagName}.${node.className} "${node.textContent.slice(0, 30)}"`;
  });
  // Forwards, then back: a headless Firefox stops at the end of the page.
  const tabTo = async (selector, index = 0) => {
    const there = () => page.evaluate(([s, i]) => document.querySelectorAll(s)[i] === document.activeElement, [selector, index]);
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 90; i += 1) {
        if (await there()) {
          const missing = await ring();
          if (missing) hidden.add(missing);
          return;
        }
        await press(ENGINE === 'webkit' ? `Alt+${key}` : key);
        if (await page.evaluate(() => document.activeElement !== document.body)) {
          const missing = await ring();
          if (missing) hidden.add(missing);
        }
      }
    }
    throw new Error(`Tab never reached ${selector} (${index}) at ${await stepOf(page).catch(() => 'landing')}`);
  };
  const activate = async (selector, index = 0) => {
    await tabTo(selector, index);
    await press('Enter');
  };
  const choose = async (selector) => {
    const n = await page.locator(selector).count();
    must(n, `nothing matches ${selector}`);
    await activate(selector, roll(n));
  };
  // Walks the board cursor with the arrows to one of the squares on offer.
  const square = async (selector) => {
    const n = await page.locator(selector).count();
    must(n, `nothing matches ${selector}`);
    const index = roll(n);
    await press('ArrowRight');
    for (let i = 0; i < 60; i += 1) {
      const gap = await page.evaluate(([s, at]) => {
        const goal = document.querySelectorAll(s)[at].getBoundingClientRect();
        const cursor = document.querySelector('.tb-cursor').getBoundingClientRect();
        return {
          x: (goal.x + goal.width / 2 - cursor.x - cursor.width / 2) / cursor.width,
          y: (goal.y + goal.height / 2 - cursor.y - cursor.height / 2) / cursor.height,
        };
      }, [selector, index]);
      if (Math.abs(gap.x) < 0.5 && Math.abs(gap.y) < 0.5) break;
      if (Math.abs(gap.x) >= 0.5) await press(gap.x > 0 ? 'ArrowRight' : 'ArrowLeft');
      else await press(gap.y > 0 ? 'ArrowDown' : 'ArrowUp');
    }
    await press('Enter');
  };

  await activate('[data-key="players-2"]');
  await activate('.sh-start .btn.quiet');
  must(await page.locator('.sh-howto').count() === 1, 'How to play did not open');
  await press('Escape');
  await page.waitForSelector('.sh-howto', { state: 'detached' });
  await activate('[data-action="start"]');
  await page.waitForSelector('.tb-board');

  let turns = 0;
  for (let guard = 0; guard < 400 && !(await over(page)); guard += 1) {
    await idle(page);
    if (await over(page)) break;
    const step = await stepOf(page);
    if (step === 'draft') await square('.tb-spot');
    else if (step === 'action') {
      const open = await page.locator('.tb-act').evaluateAll((all) => all.map((one) => !one.classList.contains('tb-off')));
      const want = open[2] && roll(2) ? 2 : open[1] && roll(2) ? 1 : open[0] && roll(3) ? 0 : open.indexOf(true);
      await activate('.tb-act', want);
    } else if (step === 'card') await choose('.tb-card:not(.tb-flying):not(.tb-wait)');
    else if (step === 'build') await choose('[data-do="build"]');
    else if (step === 'restock') {
      await choose('.tb-card:not(.tb-flying)');
      await activate('[data-do="restock"]');
      turns += 1;
    }
    else if (step === 'discard') await choose('.tb-card:not(.tb-flying)');
    else if (['tower', 'first', 'second', 'squareTower'].includes(step)) await square('.tb-lit');
    else if (step === 'payment') {
      await choose(await page.locator('.tb-card:not(.tb-flying):not(.tb-wait)').count() ? '.tb-card:not(.tb-flying):not(.tb-wait)' : '.tb-card:not(.tb-flying)');
      if (await stepOf(page) === 'payment') await choose('.tb-card:not(.tb-flying):not(.tb-used)');
    } else if (step === 'settlement') await choose('.tb-flag');
    else if (step === 'beacon') await choose('.tb-bc.tb-open');
    else if (step === 'bury') await activate('[data-do="bury"]');
    else if (step === 'confirm') {
      await activate('[data-do="confirm"]');
      turns += 1;
    } else if (step !== 'over' && step !== 'wait') throw new Error(`unknown step ${step}`);
  }
  await checkResult(page, 2);
  await activate('[data-action="again"]');
  await page.waitForSelector('.tb-board');
  must(!hidden.size, `focus cannot be seen on: ${[...hidden].slice(0, 5).join('; ')}`);
  say(`keys: a whole game by keyboard only (${turns} turns), from the first screen to Play again; focus ring on every stop`);
  await finish(page);
}

// ---- names, contrast, reduced motion ----------------------------------------

/** Controls and pictures with no name for a screen reader. */
const unnamed = (page) => page.evaluate(() => {
  const nameOf = (node) => (node.getAttribute('aria-label') || node.getAttribute('aria-labelledby')
    || node.textContent.trim() || node.getAttribute('title') || node.closest('label')?.textContent.trim()
    || [...node.querySelectorAll('img[alt]')].map((img) => img.alt).join(''));
  const out = [];
  for (const node of document.querySelectorAll('button, a[href], input, textarea, select, [tabindex="0"], [role="img"], [role="dialog"], dialog')) {
    if (node.checkVisibility() && !nameOf(node)) out.push(node.outerHTML.slice(0, 80));
  }
  for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt')) out.push(img.outerHTML.slice(0, 80));
  for (const picture of document.querySelectorAll('svg')) {
    if (picture.checkVisibility() && !picture.closest('[aria-hidden="true"], [role="img"], button, a') && !picture.getAttribute('aria-label')) out.push(picture.outerHTML.slice(0, 80));
  }
  return out;
});

/**
 * Contrast of the text on show against what is really drawn behind it: the text
 * is made invisible, the screen photographed, and each run compared with the
 * pixels under it (the worst tenth is left out).
 */
async function contrast(page) {
  // Measure a screen that has stopped changing: a picture arriving moves words.
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => [...document.images].every((one) => one.complete));
  await page.waitForTimeout(400);
  const runs = await page.evaluate(() => {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const node = text.parentElement;
      if (!text.textContent.trim() || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      // Words inside a picture of the board (the result screen) are part of the
      // picture, and the last line of the move list fades out on purpose.
      if (node.closest('.tb-sr, noscript, script, style, .sh-shot, .tb-log p')) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const rect = range.getClientRects()[0];
      if (!rect || rect.width < 3 || rect.right > innerWidth || rect.bottom > innerHeight || rect.left < 0 || rect.top < 0) continue;
      const under = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (under && !node.contains(under) && !under.contains(node) && getComputedStyle(under).pointerEvents !== 'none') continue;
      const style = getComputedStyle(node);
      let alpha = 1;
      for (let at = node; at; at = at.parentElement) alpha *= Number(getComputedStyle(at).opacity);
      const colour = node instanceof SVGElement ? style.fill : style.color;
      const size = parseFloat(style.fontSize);
      out.push({
        text: text.textContent.trim().slice(0, 40), colour, alpha, size,
        large: size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700),
        off: Boolean(node.closest('.tb-off, :disabled, [aria-disabled="true"], .tb-wait, .tb-out, .tb-dimmed, .tb-short')),
        where: `${node.tagName.toLowerCase()}.${node.getAttribute('class') ?? node.parentElement.getAttribute('class') ?? ''}`,
        // The middle of the line: its full height takes in what lies round a
        // small label, which is not behind any letter.
        rect: { x: rect.x + 1, y: rect.y + rect.height * 0.25, width: rect.width - 2, height: rect.height * 0.5 },
      });
    }
    return out;
  });
  const hide = await page.addStyleTag({ content: '*,*:before,*:after{color:transparent !important;-webkit-text-fill-color:transparent !important;text-shadow:none !important;text-decoration-color:transparent !important;transition:none !important} svg text{fill:transparent !important}' });
  const picture = (await page.screenshot()).toString('base64');
  await hide.evaluate((node) => node.remove());
  return page.evaluate(async ([data, list]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const draw = canvas.getContext('2d', { willReadFrequently: true });
    draw.drawImage(image, 0, 0);
    const scale = image.width / innerWidth;
    const light = ([r, g, b]) => {
      const part = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
    };
    return list.map((run) => {
      const [r, g, b, a = 1] = run.colour.match(/[\d.]+/g).map(Number);
      const { x, y, width, height } = run.rect;
      const pixels = draw.getImageData(x * scale, y * scale, Math.max(1, width * scale), Math.max(1, height * scale)).data;
      const ratios = [];
      for (let i = 0; i < pixels.length; i += 4) {
        const back = [pixels[i], pixels[i + 1], pixels[i + 2]];
        const front = [r, g, b].map((v, k) => v * a * run.alpha + back[k] * (1 - a * run.alpha));
        const [hi, lo] = [light(front), light(back)].sort((p, q) => q - p);
        ratios.push((hi + 0.05) / (lo + 0.05));
      }
      ratios.sort((p, q) => p - q);
      return { ...run, ratio: Math.round(ratios[Math.floor(ratios.length / 10)] * 100) / 100 };
    });
  }, [picture, runs]);
}

async function a11y() {
  const page = await open();
  const low = new Map();
  const faint = new Map();
  const nameless = new Set();
  let measured = 0;
  const look = async (where) => {
    for (const one of await unnamed(page)) nameless.add(`${where}: ${one}`);
    for (const run of await contrast(page)) {
      measured += 1;
      if (run.ratio >= (run.large ? 3 : 4.5)) continue;
      (run.off ? faint : low).set(`${run.where} "${run.text}"`, `${run.ratio} at ${run.size}px (${where})`);
      if (SHOTS && !run.off) {
        const { x, y, width, height } = run.rect;
        await page.screenshot({
          path: join(SHOTS, `low-contrast-${low.size}.png`),
          clip: { x: Math.max(0, x - 40), y: Math.max(0, y - 14), width: width + 80, height: height + 28 },
        }).catch(() => {});
      }
    }
  };
  const roll = randomFrom('a11y');
  await look('first screen');
  await page.click('.sh-start .btn:has-text("How to play")');
  const panels = await page.locator('.sh-tabs button').count();
  for (let i = 0; i < panels; i += 1) {
    await page.waitForSelector('.sh-picture:not(.sh-loading)');
    await look(`How to play ${i + 1}`);
    await page.click('.sh-howto [data-action="next"]');
  }
  await startGame(page, 4, 'relaxed');
  await idle(page);
  await look('choosing a start');
  for (const step of ['action', 'card', 'first', 'confirm', 'beacon', 'bury', 'squareTower']) {
    await play(page, roll, { stop: (now, turns) => now === step && (step !== 'action' || turns >= 1) });
    await settle(page);
    await look(step);
  }
  await page.click('.tb-head [data-tool="menu"]');
  await look('menu');
  await page.keyboard.press('Escape');
  await play(page, roll);
  await page.waitForSelector('.sh-result');
  await look('result');
  must(!nameless.size, `no name: ${[...nameless].slice(0, 8).join(' | ')}`);
  say(`a11y: every control and picture has a name (first screen, How to play, table steps, menu, result)`);
  say(`a11y: ${measured} runs of text measured; below 4.5:1 (3:1 large): ${low.size}${low.size ? `\n  ${[...low].map(([k, v]) => `${k}: ${v}`).join('\n  ')}` : ''}`);
  say(`a11y: greyed-out (unavailable) text below that: ${faint.size}${faint.size ? `\n  ${[...faint].slice(0, 12).map(([k, v]) => `${k}: ${v}`).join('\n  ')}` : ''}`);
  await finish(page);
  must(!low.size, 'text below the contrast floor');
}

async function motion() {
  const page = await open({ context: { reducedMotion: 'reduce' } });
  const moving = () => page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running'
    && !['tb-fade', 'tb-strip-out'].includes(one.animationName)).map((one) => one.animationName ?? one.transitionProperty ?? 'script'));
  const seen = new Set();
  must(!(await moving()).length, 'the first screen moves');
  await startGame(page, 3);
  const roll = randomFrom('motion');
  await play(page, roll, {
    stop: async (step) => {
      for (const name of await moving()) seen.add(`${name} at ${step}`);
      if (step === 'action') await page.keyboard.press('v');
      for (const name of await moving()) seen.add(`${name} after changing view`);
      return false;
    },
  });
  must(!seen.size, `with reduced motion these still moved: ${[...seen].slice(0, 6).join('; ')}`);
  say('motion: with reduced motion, nothing moved in a whole game, view changes included (only 150 ms fades)');
  await finish(page);
}

// Reported only: a late game as colour-blind players may see it.
async function colours() {
  const page = await open();
  await startGame(page, 4, 'relaxed');
  await play(page, randomFrom('colours'), { stop: (step, turns) => step === 'action' && turns >= 7 });
  const matrix = {
    deuteranopia: '0.367 0.861 -0.228 0 0 0.280 0.673 0.047 0 0 -0.012 0.043 0.969 0 0',
    protanopia: '0.152 1.053 -0.205 0 0 0.115 0.786 0.099 0 0 -0.004 -0.048 1.052 0 0',
    tritanopia: '1.256 -0.077 -0.179 0 0 -0.078 0.931 0.148 0 0 0.005 0.691 0.304 0 0',
    greyscale: '0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0',
  };
  await shot(page, 'colour-normal');
  for (const [name, values] of Object.entries(matrix)) {
    await page.evaluate((all) => {
      document.getElementById('qa-filter')?.remove();
      document.body.insertAdjacentHTML('beforeend', `<svg id="qa-filter" width="0" height="0" style="position:absolute"><filter id="qa-cvd"><feColorMatrix type="matrix" values="${all} 0 0 0 1 0"/></filter></svg>`);
      document.getElementById('app').style.filter = 'url(#qa-cvd)';
    }, values);
    await shot(page, `colour-${name}`);
  }
  say('colours: pictures taken (normal, deuteranopia, protanopia, tritanopia, greyscale)');
  await page.context().close();
}

// ---- what is downloaded -----------------------------------------------------

async function loading() {
  const limit = 3_000_000;
  for (const players of [2, 3, 4]) {
    const log = [];
    const counted = await serve({ log: (entry) => log.push(entry) });
    const page = await openSite(browser, counted, { block: false });
    const total = (key) => log.reduce((sum, one) => sum + one[key], 0);
    const quiet = async () => {
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700);
    };
    await quiet();
    const landing = [total('bytes'), total('packed'), log.length];
    await startGame(page, players);
    const roll = randomFrom(`load-${players}`);
    await play(page, roll, { stop: (step) => step === 'action' });
    await quiet();
    const table = [total('bytes'), total('packed'), log.length];
    await play(page, roll);
    await checkResult(page, players);
    await quiet();
    say(`loading ${players} players: first screen ${landing[0]} bytes (${landing[1]} compressed, ${landing[2]} files); `
      + `with the table ${table[0]} (${table[1]} compressed, ${table[2]} files); after a whole game ${total('bytes')} (${total('packed')})`);
    must(table[1] < limit, `${players} players: first screen and table are ${table[1]} bytes`);
    must(log.every((one) => one.status === 200), `missing: ${log.filter((one) => one.status !== 200).map((one) => one.path).join(' ')}`);
    await finish(page);
    counted.close();
  }
}

// About 1.5 Mbit a second, 150 ms before each answer.
async function slow() {
  const line = await serve({ rate: 187_500, delay: 150 });
  const page = await openSite(browser, line, { go: false, block: false });
  const start = Date.now();
  const since = () => ((Date.now() - start) / 1000).toFixed(1);
  await page.goto(line.url, { waitUntil: 'commit' });
  await page.waitForSelector('#app > *');
  await shot(page, 'slow-first-paint');
  await page.waitForSelector('[data-action="start"]');
  const usable = since();
  await shot(page, 'slow-landing-usable');
  await page.waitForTimeout(2000);
  await shot(page, 'slow-landing-2s-later');
  await page.waitForLoadState('networkidle');
  const complete = since();
  await shot(page, 'slow-landing-complete');
  must(Number(usable) < 6, `the first screen took ${usable} s to be usable`);
  await startGame(page, 4);
  const at = since();
  await shot(page, 'slow-table-first');
  await page.waitForTimeout(3000);
  await shot(page, 'slow-table-3s');
  await page.waitForLoadState('networkidle');
  await shot(page, 'slow-table-complete');
  say(`slow line: first screen usable after ${usable} s, its pictures all in by ${complete} s; table drawn at ${at} s, complete at ${since()} s`);
  await finish(page);
  line.close();
}

// ---- the first screen, over and over ----------------------------------------

async function loads() {
  let done = 0;
  let worst = 0;
  const lane = async (first) => {
    for (let i = first; i < LOADS; i += 8) {
      const roll = randomFrom(`${ENGINE}-load-${i}`);
      const page = await openSite(browser, site, { go: false });
      await page.context().route(`${site.origin}/**`, async (route) => {
        await new Promise((next) => setTimeout(next, roll(8) === 0 ? 600 + roll(900) : roll(150)));
        await route.continue();
      });
      const start = Date.now();
      await page.goto(site.url);
      await page.waitForSelector('.sh-land', { timeout: 30000 });
      worst = Math.max(worst, Date.now() - start);
      const styled = await page.evaluate(() => getComputedStyle(document.querySelector('[data-action="start"]')).backgroundColor === 'rgb(23, 83, 90)'
        && Boolean(document.querySelector('.sh-sign')?.getAttribute('src')));
      must(styled, `load ${i}: the first screen came up without its style or pictures`);
      done += 1;
      await finish(page);
    }
  };
  await Promise.all(Array.from({ length: 8 }, (_, i) => lane(i)));
  say(`loads: the first screen appeared, styled, ${done} times of ${LOADS} with random delays; slowest ${(worst / 1000).toFixed(1)} s`);

  for (const [name, pattern] of [['style sheet', '**/shared/theme.css'], ['picture list', '**/assets/manifest.json'],
    ['script', '**/ui/shell/howto.js'], ['table style sheet', '**/table/table.css']]) {
    const page = await openSite(browser, site, { go: false });
    await page.context().route(pattern, () => { /* never answered */ });
    const start = Date.now();
    await page.goto(site.url, { waitUntil: 'commit' });
    let said;
    if (name === 'script') {
      await page.waitForSelector('.sh-wait-late', { state: 'visible', timeout: 20000 });
      said = `the loading line and "reload the page" show (${await page.textContent('#app')})`;
    } else if (name === 'table style sheet') {
      await page.click('[data-action="start"]', { timeout: 20000 });
      await page.waitForSelector('.sh-opening', { state: 'visible', timeout: 20000 });
      said = `"${await page.textContent('.sh-opening')}" shows`;
    } else {
      await page.waitForSelector('.sh-land', { timeout: 20000 });
      said = 'the first screen still appears';
    }
    await shot(page, `stalled-${name.replaceAll(' ', '-')}`);
    say(`loads: ${name} stalled: ${said} after ${((Date.now() - start) / 1000).toFixed(1)} s`);
    await page.context().close();
  }
}

const MAIN = {
  'games-2': () => games(2), 'games-3': () => games(3), 'games-4': () => games(4),
  resume, help, view, report, widths, touch, keys, a11y, motion, loading, slow,
};
const PARTS = { ...MAIN, loads, colours };
let failed = false;
try {
  const names = asked.length ? asked : Object.keys(MAIN);
  const unknown = names.filter((name) => !PARTS[name]);
  must(!unknown.length, `no such part: ${unknown.join(', ')}. Parts: ${Object.keys(PARTS).join(', ')}`);
  const run = async (name) => {
    const start = Date.now();
    try {
      await PARTS[name]();
      say(`PASS ${name} (${Math.round((Date.now() - start) / 1000)} s)`);
    } catch (error) {
      failed = true;
      console.error(`[${ENGINE}] FAIL ${name}: ${error.message}`);
    }
  };
  // The timed parts run on their own; the rest side by side, a few at a time.
  const alone = names.filter((name) => ['slow', 'loads', 'loading'].includes(name));
  const shared = names.filter((name) => !alone.includes(name));
  const lanes = ENGINE === 'firefox' ? 1 : 4;
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (shared.length) await run(shared.shift());
  }));
  for (const name of alone) await run(name);
  console.log(failed ? `[${ENGINE}] browser checks FAILED` : `[${ENGINE}] browser checks passed: ${names.join(', ')}`);
} finally {
  await browser.close();
  site.close();
}
process.exitCode = failed ? 1 : 0;
