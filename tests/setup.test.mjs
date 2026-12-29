// The opening: printed boards, supplies and the draft.
import test from 'node:test';
import assert from 'node:assert/strict';
import { roundTrips } from '../src/engine/game.js';
import { BOARDS } from '../src/game/boards.js';
import { setUpGame, takeStartingSpot, draftRejection } from '../src/game/setup.js';
import { humanGame, playBots } from './helpers.mjs';

const seats = (n) => Array.from({ length: n }, (_, i) => ({ type: i ? 'bot' : 'human', level: 'random' }));

// From the rules: size, token mix, starting spots, deck and beacons by tier.
const EXPECTED = {
  2: { size: [11, 12], mix: { 3: 2, 4: 4, 5: 3, 6: 2, 8: 1 }, spots: 4, deck: 60, beacons: [2, 2, 1, 1] },
  3: { size: [13, 15], mix: { 2: 6, 3: 5, 4: 3, 5: 2, 6: 1, 8: 1 }, spots: 5, deck: 90, beacons: [2, 2, 2, 1, 1] },
  4: { size: [16, 16], mix: { 2: 8, 3: 6, 4: 4, 5: 3, 6: 2, 8: 1 }, spots: 6, deck: 120, beacons: [4, 3, 2, 1, 1] },
};

for (const n of [2, 3, 4]) {
  test(`${n} players: board, tokens and supplies`, () => {
    const want = EXPECTED[n];
    const state = setUpGame(seats(n), { seed: 'x' });
    assert.deepEqual([state.board.width, state.board.height], want.size);
    const mix = {};
    for (const t of state.resources) mix[t.value] = (mix[t.value] ?? 0) + 1;
    assert.deepEqual(mix, want.mix);
    assert.equal(state.resources.length, { 2: 12, 3: 18, 4: 24 }[n]);
    assert.ok(state.resources.every((t) => !t.flipped));
    assert.deepEqual(state.resources.map((t) => [t.x, t.y, t.value]), BOARDS[n].tokens);
    assert.equal(state.board.cells.filter(Boolean).length, state.resources.length, 'only tokens on the board');
    for (const t of state.resources) assert.equal(state.board.cells[t.y * state.board.width + t.x].id, t.id);
    assert.equal(state.draft.spots.length, want.spots);
    const squares = [...BOARDS[n].tokens, ...BOARDS[n].spots].map(([x, y]) => `${x},${y}`);
    assert.equal(new Set(squares).size, squares.length, 'no spot is on a token');
    assert.equal(state.deck.length + 3 * n, want.deck);
    assert.ok(state.players.every((p) => p.hand.length === 3 && p.towersRemaining === 7));
    assert.deepEqual(state.beacons.tiers.map((t) => t.tokensTotal), want.beacons);
    assert.deepEqual(state.beacons.tiers.map((t) => t.cardId), [
      'watchfire', 'resource-access', 'rival-proximity', 'architectural-diversity', 'grand-structures',
    ].slice(0, want.beacons.length));
    assert.ok(roundTrips(state));
  });

  test(`${n} players: tokens worth 5 or more are at least 4 squares apart`, () => {
    const high = BOARDS[n].tokens.filter((t) => t[2] >= 5);
    high.forEach((a, i) => high.slice(i + 1).forEach((b) => {
      assert.ok(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) >= 4);
    }));
  });

  for (let first = 0; first < n; first += 1) {
    test(`${n} players: draft starting with seat ${first}`, () => {
      const state = setUpGame(seats(n), { seed: 'draft', firstPicker: first });
      const order = [];
      while (state.gamePhase === 'draft') {
        const seat = state.currentPlayerIndex;
        order.push(seat);
        const free = state.draft.spots.filter((s) => s.takenBy === null);
        assert.equal(free.length, n + 2 - order.length + 1);
        takeStartingSpot(state, seat, free[free.length - 1].number);
      }
      assert.deepEqual(order, Array.from({ length: n }, (_, i) => (first + i) % n), 'once round, clockwise');
      assert.equal(state.currentPlayerIndex, order[n - 1], 'last to pick plays first');
      assert.equal(state.firstPlayerIndex, order[n - 1]);
      assert.equal(state.resources.length, BOARDS[n].tokens.length);
      assert.equal(state.board.cells.filter((c) => c?.kind === 'resource').length, BOARDS[n].tokens.length, 'no token lost');
      assert.equal(state.towers.length, n);
      assert.ok(state.players.every((p) => p.towersRemaining === 6));
    });
  }
}

test('track values', () => {
  const { tracks } = setUpGame(seats(2)).config;
  assert.deepEqual(tracks.curves, {
    alcazar: [7, 11, 16, 22, 29],
    aqueduct: [5, 8, 12, 17, 23],
    cathedral: [3, 5, 8, 12, 17],
    veraCruz: [2, 3, 5, 8, 12],
    market: [2, 3, 4, 5, 6],
  });
});

test('the first picker is random and depends only on the seed', () => {
  const firsts = Array.from({ length: 60 }, (_, i) => setUpGame(seats(4), { seed: i }).draft.order[0]);
  assert.deepEqual(new Set(firsts), new Set([0, 1, 2, 3]));
  assert.equal(setUpGame(seats(4), { seed: 9 }).draft.order[0], firsts[9]);
});

test('draft refusals', () => {
  const state = setUpGame(seats(3), { firstPicker: 1 });
  assert.equal(draftRejection(state, 0, 1), 'notYourPick');
  assert.equal(draftRejection(state, 1, 6), 'notASpot');
  takeStartingSpot(state, 1, 2);
  assert.equal(draftRejection(state, 2, 2), 'spotTaken');
  assert.throws(() => takeStartingSpot(state, 2, 2));
});

test('the human drafts by square or by number, and is told why not', () => {
  const ctl = humanGame(3, 'd', { firstPicker: 2 });
  assert.equal(ctl.phase, 'draft');
  playBots(ctl);
  assert.equal(ctl.step.name, 'draft');
  const taken = ctl.step.choices.find((c) => !c.legal);
  assert.match(ctl.choose({ x: taken.x, y: taken.y }).reason.text, /already taken/);
  assert.match(ctl.choose({ x: 0, y: 0 }).reason.text, /numbered squares/);
  const free = ctl.step.choices.find((c) => c.legal);
  const { ok, events } = ctl.choose({ x: free.x, y: free.y });
  assert.ok(ok);
  assert.deepEqual(events.map((e) => e.type), ['draftPick', 'towerPlaced']);
  const last = ctl.playBot().events.map((e) => e.type);
  assert.deepEqual(last, ['draftPick', 'towerPlaced', 'draftDone', 'turnStarted']);
  assert.equal(ctl.activeSeat, 1);
});

test('colours', () => {
  const state = setUpGame([{ type: 'human', colour: 'black' }, { type: 'bot' }, { type: 'bot', colour: 'red' }]);
  assert.deepEqual(state.players.map((p) => p.colour), ['black', 'blue', 'red']);
  assert.throws(() => setUpGame([{ type: 'human', colour: 'red' }, { type: 'bot', colour: 'red' }]));
  assert.throws(() => setUpGame([{ type: 'human', colour: 'ochre' }, { type: 'bot' }]));
});
