// The parts of the game table that need no browser: sizes, wording, lit squares,
// outlines, paying and the score sheet.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng, randomInt } from '../src/engine/rng.js';
import { createController } from '../src/game/controller.js';
import { chooseLayout, chooseTiltLayout, tiltProjection, TILT, MAX_SQUARE } from '../src/ui/table/layout.js';
import { confirmLabel, litCells, outlinePath, newsLine, payWith, promptFor, scoreBreakdownLine, sheetRows, trailFor, onlyPairsPay } from '../src/ui/table/view.js';

const BOARDS = [{ columns: 11, rows: 12 }, { columns: 13, rows: 15 }, { columns: 16, rows: 16 }];
const FOUR = BOARDS[2];

test('the square size matches the design at the three screen sizes', () => {
  assert.deepEqual(chooseLayout({ width: 1440, height: 900 }, FOUR), { mode: 'full', square: 48, left: 292, middle: 796, right: 304 });
  assert.deepEqual(chooseLayout({ width: 1280, height: 720 }, FOUR), { mode: 'compact', square: 37, left: 314, middle: 620, right: 298 });
  const small = chooseLayout({ width: 1024, height: 768 }, FOUR);
  assert.equal(small.mode, 'narrow');
  assert.equal(small.square, 41);
  assert.equal(small.right, 308);
});

test('the board and columns fit every window from 900 x 600 up', () => {
  for (const board of BOARDS) {
    for (let width = 900; width <= 2560; width += 37) {
      for (let height = 600; height <= 1440; height += 41) {
        const layout = chooseLayout({ width, height }, board);
        const columns = layout.left ? layout.left + layout.middle + layout.right + 48 : layout.middle + layout.right + 24;
        assert.ok(columns <= width, `${width} x ${height}: columns take ${columns}`);
        assert.ok(board.columns * layout.square + 28 <= layout.middle, `${width} x ${height}: board too wide`);
        const around = { full: 100, compact: 94, narrow: 84 }[layout.mode];
        assert.ok(board.rows * layout.square + 28 + around <= height, `${width} x ${height}: board too tall`);
        assert.ok(layout.square <= MAX_SQUARE);
        assert.ok(layout.right >= 280, `${width} x ${height}: right column ${layout.right}`);
      }
    }
  }
});

test('smaller boards get bigger squares', () => {
  const sizes = BOARDS.map((board) => chooseLayout({ width: 1440, height: 900 }, board).square);
  assert.deepEqual(sizes, [60, 51, 48]);
});

test('the outline of a set of squares', () => {
  assert.equal(outlinePath([0], 4), 'M0 0L1 0L1 1L0 1L0 0Z');
  assert.equal((outlinePath([0, 2], 4).match(/Z/g) ?? []).length, 2);
  // Squares at the two ends of neighbouring rows are not next to each other.
  assert.equal((outlinePath([3, 4], 4).match(/Z/g) ?? []).length, 2);
});

// Plays whole games through the controller and asks the screen's words for every step.
function walk(players, seed, visit) {
  const ctl = createController({
    seed,
    players: Array.from({ length: players }, (_, i) => (i ? { type: 'bot', level: 'random' } : { type: 'human' })),
  });
  const rng = createRng(`table-${seed}`);
  for (let guard = 0; guard < 2000 && ctl.phase !== 'over'; guard += 1) {
    if (ctl.waitingFor === 'bot') { ctl.playBot(); continue; }
    visit(ctl);
    const { step } = ctl;
    if (step.name === 'confirm') { ctl.confirm(); continue; }
    const legal = step.choices.filter((one) => one.legal);
    const score = legal.find((one) => one.id === 'scoreSettlement');
    ctl.choose((score && randomInt(rng, 2) ? score : legal[randomInt(rng, legal.length)]).id);
  }
  assert.equal(ctl.phase, 'over');
}

test('every step of whole games has a prompt, labels and lit squares', () => {
  const seen = new Set();
  let sheets = 0;
  for (const [players, seed] of [[2, 'a'], [3, 'b'], [4, 'c'], [2, 'd'], [4, 'e']]) {
    walk(players, seed, (ctl) => {
      const { step, selection } = ctl;
      seen.add(step.name);
      const preview = step.name === 'confirm' ? ctl.preview() : null;
      const hand = ctl.state.players[0].hand.length;
      const prompt = promptFor({ step, selection, preview, handSize: hand });
      assert.ok(prompt.big && !/undefined|null|NaN/.test(prompt.big + prompt.sub), `${step.name}: ${prompt.big} ${prompt.sub}`);
      assert.ok(!/suguru|orthogonal/i.test(prompt.big + prompt.sub));
      for (const part of trailFor(step, selection)) assert.ok(!/undefined/.test(part.label), `${step.name}: ${part.label}`);
      if (step.kind === 'board' && step.name !== 'draft') {
        const lit = litCells(step);
        assert.ok(lit.length, step.name);
        for (const cell of lit) assert.ok(cell >= 0 && cell < ctl.state.board.cells.length);
      }
      if (step.name === 'confirm') assert.ok(confirmLabel(selection, preview, hand));
      if (selection.action === 'scoreSettlement' && selection.payment) {
        const score = ctl.preview();
        const rows = sheetRows(score);
        assert.equal(rows.reduce((sum, row) => sum + row.vp, 0), score.total, 'the sheet adds up to the total');
        sheets += 1;
      }
    });
  }
  for (const name of ['draft', 'action', 'card', 'build', 'tower', 'first', 'second', 'payment', 'settlement', 'beacon', 'bury', 'squareTower', 'restock', 'confirm']) {
    assert.ok(seen.has(name), `${name} was never reached`);
  }
  assert.ok(sheets > 0);
});

test('paying: one matching card pays alone, two others pay as a pair', () => {
  const card = (id) => ({ id });
  const no = { text: 'This card does not show an Alcázar. Any two cards also pay.' };
  const choices = [
    { id: 'a', pair: false, legal: true, cards: [card('a')] },
    { id: 'b', pair: false, legal: false, reason: no, cards: [card('b')] },
    { id: 'c', pair: false, legal: false, reason: no, cards: [card('c')] },
    { id: 'a+b', pair: true, legal: true, cards: [card('a'), card('b')] },
    { id: 'a+c', pair: true, legal: true, cards: [card('a'), card('c')] },
    { id: 'b+c', pair: true, legal: true, cards: [card('b'), card('c')] },
  ];
  assert.deepEqual(payWith(choices, { card: 'a' }), { choose: 'a' });
  assert.deepEqual(payWith(choices, { card: 'b' }), { mark: 'b' });
  assert.deepEqual(payWith(choices, { card: 'c', marked: 'b' }), { choose: 'b+c' });
  assert.deepEqual(payWith(choices, { card: 'b', marked: 'b' }), { mark: null });
  assert.deepEqual(payWith(choices, { card: 'a', pairMode: true }), { mark: 'a' });
  assert.deepEqual(payWith(choices.slice(1, 2), { card: 'b' }), { refuse: no });
});

test('a rival’s scoring is summed by source from the events', () => {
  const events = [
    { type: 'points', source: 'building', vp: 7 },
    { type: 'points', source: 'building', vp: 3 },
    { type: 'points', source: 'token', vp: 5 },
    { type: 'points', source: 'beacon', vp: 12 },
  ];
  assert.equal(scoreBreakdownLine(events), 'Buildings 10, tokens 5, beacon card 12.');
  assert.equal(scoreBreakdownLine([{ type: 'tilePlaced' }]), '');
});

test('when no card matches, the prompt asks for two and names what is missing', () => {
  const say = (noMatch) => promptFor({ step: { name: 'payment' }, selection: { action: 'scoreSettlement' }, noMatch }).big;
  assert.equal(say(['Vera Cruz']), 'You have no Vera Cruz card. Pay with any 2 cards');
  assert.equal(say(['Market', 'Cathedral']), 'You have no Market or Cathedral card. Pay with any 2 cards');
  assert.equal(say(['Market', 'Cathedral', 'Alcázar']), 'You have no card showing these buildings. Pay with any 2 cards');
  assert.match(say(null), /^Pay with a card showing/);
  const one = (id, legal) => ({ pair: false, legal, cards: [{ id }] });
  const two = { pair: true, legal: true, cards: [{ id: 'a' }, { id: 'b' }] };
  assert.equal(onlyPairsPay([one('a', false), one('b', false), two]), true);
  assert.equal(onlyPairsPay([one('a', true), one('b', false), two]), false);
  assert.equal(onlyPairsPay([one('a', false)]), false);
});

test('the tilted board and its back row fit between the prompt and the cards', () => {
  assert.equal(chooseTiltLayout({ width: 800, height: 900 }, FOUR), null);
  for (const board of BOARDS) {
    for (const [width, height] of [[900, 700], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
      const lean = chooseTiltLayout({ width, height }, board);
      const where = `${board.columns} columns at ${width} x ${height}`;
      const at = tiltProjection({ width, height }, lean.top + lean.height / 2, TILT);
      const c = lean.square;
      const back = at(0, (-board.rows * c) / 2 + 0.97 * c);
      assert.ok(back.y - 1.55 * 1.4 * c * back.scale >= lean.prompt.top + lean.prompt.height, `${where}: a back tower reaches the prompt`);
      const near = at((board.columns * c) / 2, (board.rows * c) / 2);
      assert.ok(near.y <= height - lean.card.height, `${where}: squares run under the cards`);
      assert.ok(near.x <= width, `${where}: too wide`);
      assert.ok(c >= 27, `${where}: squares of ${c}`);
    }
  }
});

// The worth on a settlement's tag must be what scoring it then offers and pays.
test('worth is the most the score steps offer, and placing shows what it becomes', () => {
  // Every finished scoring reachable from here, taken on the controller itself.
  const most = (ctl) => {
    if (ctl.step.name === 'confirm') return ctl.preview().total;
    let best = 0;
    for (const one of ctl.step.choices.filter((choice) => choice.legal)) {
      assert.ok(ctl.choose(one.id).ok);
      best = Math.max(best, most(ctl));
      ctl.back();
    }
    return best;
  };
  let compared = 0;
  let exhaustive = 0;
  let placed = 0;
  for (const [players, seed] of [[2, 'worth-a'], [4, 'worth-b']]) {
    walk(players, seed, (ctl) => {
      const { step } = ctl;
      if (step.name === 'action') {
        const open = ctl.worth().filter((one) => one.total !== null);
        if (!open.length) return;
        assert.ok(ctl.choose('scoreSettlement').ok);
        for (const one of open) {
          const offered = ctl.step.name === 'settlement' ? ctl.preview(one.settlementId).total : ctl.preview().total;
          if (ctl.step.name !== 'settlement' && ctl.selection.settlement !== one.settlementId) continue;
          assert.equal(one.total, offered, 'the tag and the offer differ');
          compared += 1;
        }
        if (exhaustive < 3) {
          if (ctl.step.name === 'settlement') ctl.choose(open[0].settlementId);
          const id = ctl.selection.settlement;
          assert.equal(most(ctl), open.find((one) => one.settlementId === id).total, 'a better scoring exists');
          exhaustive += 1;
        }
        ctl.cancel();
      } else if ((step.name === 'first' || step.name === 'second') && placed < 12) {
        const choice = step.choices[0];
        const shown = ctl.worth(choice.id);
        assert.ok(ctl.choose(choice.id).ok);
        assert.deepEqual(ctl.worth().map((one) => one.total), shown.map((one) => one.total));
        ctl.back();
        placed += 1;
      }
    });
  }
  assert.ok(compared >= 5 && exhaustive === 3 && placed >= 5, `${compared} ${exhaustive} ${placed}`);
});

test('the news line says who scored, or whose track went up', () => {
  const move = (name, action, extra = {}) => ({ name, action, ...extra });
  assert.equal(newsLine([]), '');
  assert.equal(
    newsLine([move('Loretta', 'scoreSettlement', { total: 40 }), move('Jean', 'playCard'), move('Charles', 'scoreSettlement', { total: 45 })]),
    'Loretta scored 40. Charles scored 45.',
  );
  assert.equal(newsLine([move('Jean', 'startSettlement', { track: 'market' }), move('Alan', 'restock')]), 'Jean raised Market.');
  assert.equal(
    newsLine([move('Jean', 'startSettlement', { track: 'market' }), move('Alan', 'startSettlement', { track: 'alcazar' }), move('Loretta', 'startSettlement', { track: 'market' })]),
    'Raised: Market, Alcázar.',
  );
  assert.equal(newsLine([move('Jean', 'playCard')]), 'Rivals’ pieces are outlined.');
});

test('paying with two cards has its own heading and count', () => {
  const say = (marked) => promptFor({ step: { name: 'payment' }, selection: { action: 'scoreSettlement' }, marked }).big;
  assert.equal(say(0), 'Choose 2 cards to discard (0 of 2)');
  assert.equal(say(1), 'Choose 2 cards to discard (1 of 2)');
});
