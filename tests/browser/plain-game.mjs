// Plays whole games on the plain screen with real clicks, at 2, 3 and 4
// players, in a headless browser. Needs Playwright. Not part of `npm test`.
//
//   node tests/browser/plain-game.mjs [--shots <folder>]

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng, randomInt } from '../../src/engine/rng.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png' };
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? process.argv[shotsAt + 1] : null;

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = resolve(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
  try {
    if (!file.startsWith(ROOT + sep)) throw new Error('outside');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
let failed = false;
try {
  for (const players of [2, 3, 4]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const problems = [];
    page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('response', (answer) => { if (answer.status() >= 400) problems.push(`${answer.status()} ${answer.url()}`); });
    await page.goto(`${address}?plain=1&delay=0&seed=browser-${players}`);
    await page.selectOption('#players', String(players));
    await page.selectOption('#level', 'sharp');
    await page.click('#start');

    const rng = createRng(`clicks-${players}`);
    const steps = new Set();
    let confirms = 0;
    let refused = 0;
    let previewsRight = 0;
    let over = false;
    for (let guard = 0; guard < 4000 && !over; guard += 1) {
      await page.waitForFunction(() => document.querySelector('#prompt').dataset.step !== 'wait');
      const step = await page.getAttribute('#prompt', 'data-step');
      steps.add(step);
      if (step === 'over') { over = true; break; }
      if (step === 'confirm') {
        const total = page.locator('.sum tr:last-child td:last-child');
        const promised = await total.count() ? Number(await total.textContent()) : null;
        const points = () => page.locator('.scores tr:nth-child(2) td:nth-child(2)').textContent().then(Number);
        const before = await points();
        if (promised !== null && shots) await page.screenshot({ path: join(shots, `plain-${players}p-scoring.png`) });
        await page.click('#confirm');
        confirms += 1;
        if (promised !== null) {
          if (await points() !== before + promised) throw new Error('the points paid differ from the preview');
          previewsRight += 1;
        }
        continue;
      }
      // Now and then, click something that is not allowed and expect a reason.
      if (randomInt(rng, 8) === 0) {
        const bad = page.locator('#choices button[aria-disabled="true"]');
        if (await bad.count()) {
          await bad.first().click({ force: true });
          if (!(await page.textContent('#refusal'))) throw new Error(`no reason given at ${step}`);
          refused += 1;
        }
      }
      const buttons = page.locator('#choices button[aria-disabled="false"]');
      const squares = page.locator('.cell.legal');
      if (await buttons.count()) {
        const names = await buttons.evaluateAll((all) => all.map((one) => one.dataset.choice));
        const play = names.indexOf('playCard');
        const score = names.indexOf('scoreSettlement');
        let pick = randomInt(rng, names.length);
        if (score >= 0 && randomInt(rng, 2)) pick = score;
        else if (play >= 0 && randomInt(rng, 3)) pick = play;
        await buttons.nth(pick).click();
      } else if (await squares.count()) {
        await squares.nth(randomInt(rng, await squares.count())).click();
      } else {
        await page.click('#rotate');
        if (!(await squares.count())) throw new Error(`nothing can be chosen at ${step}`);
      }
      if (shots && confirms === 6 && step === 'first') await page.screenshot({ path: join(shots, `plain-${players}p-placing.png`) });
    }
    if (!over) throw new Error(`the ${players}-player game did not finish`);
    if (shots) await page.screenshot({ path: join(shots, `plain-${players}p-end.png`) });
    if (problems.length) throw new Error(`browser errors: ${problems.join('; ')}`);
    console.log(`${players} players: finished after ${confirms} human turns, ${previewsRight} scorings paid as previewed, `
      + `${refused} refusals explained, steps seen: ${[...steps].join(', ')}`);
    await page.close();
  }
} catch (error) {
  console.error(error.message);
  failed = true;
} finally {
  await browser.close();
  server.close();
}
process.exitCode = failed ? 1 : 0;
