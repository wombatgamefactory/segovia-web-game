// Hand-made positions checked against the written rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { legalScoreActions, placeSquareTower, takeTurn } from '../src/engine/game.js';
import { createRng } from '../src/engine/rng.js';
import { stateForSeat } from '../src/game/controller.js';
import { choose, controllerFor, emptyTable, hand, tile, token, tower } from './helpers.mjs';

const at = (state, x, y) => y * state.board.width + x;
const refusal = (ctl, x, y, rotation = 0) => {
  const judged = ctl.probe(x, y, { rotation, snap: false });
  assert.equal(judged.legal, false, `${x},${y} should be refused`);
  assert.deepEqual(ctl.choose({ x, y, rotation, snap: false }).reason, judged.reason);
  return judged.reason;
};

test('worked example: Jean scores 23', () => {
  // Columns a to f are 4 to 9, rows 1 to 3 are 5 to 7.
  const state = emptyTable(4, ['Jean', 'Charles', 'Loretta', 'Alan']);
  const jean = tower(state, 0, 5, 6);
  tile(state, 0, 'aqueduct', 6, 6);
  tile(state, 0, 'market', 5, 7);
  tile(state, 0, 'cathedral', 6, 7);
  tower(state, 1, 9, 5);
  tile(state, 1, 'market', 8, 5);
  tile(state, 1, 'veraCruz', 7, 5);
  const used = token(state, 4, 7, 4, true);
  const fresh = token(state, 9, 7, 5);
  state.players[0].tracks.aqueduct = 1;
  state.players[0].tracks.cathedral = 1;
  state.players[0].score = 14;
  hand(state, 0, ['market', 'aqueduct'], ['alcazar', 'veraCruz'], ['veraCruz', 'alcazar']);
  const ctl = controllerFor(state);

  choose(ctl, 'scoreSettlement', jean, 'h01');
  assert.deepEqual(ctl.step.choices.map((c) => c.legal), [true, true, true, false, false], 'tier 3 or lower');
  assert.match(ctl.step.choices[3].reason.text, /needs 4 buildings\. The settlement has 3/);
  choose(ctl, '3');
  const byType = Object.fromEntries(ctl.step.choices.map((c) => [c.type, c]));
  assert.equal(byType.cathedral.legal, false);
  assert.match(byType.cathedral.reason.text, /does not show a Cathedral/);
  assert.ok(byType.aqueduct.legal);
  choose(ctl, byType.market.id);
  assert.equal(ctl.preview({ x: 8, y: 7 }).total, 23);
  choose(ctl, { x: 8, y: 7 });

  const preview = ctl.preview();
  assert.equal(preview.exact, true);
  assert.deepEqual(preview.lines.map((l) => [l.source, l.label, l.vp]), [
    ['building', 'Aqueduct', 8],
    ['building', 'Market, under the beacon', 0],
    ['building', 'Cathedral', 5],
    ['token', 'Flipped token', 1],
    ['token', 'Resource token', 5],
    ['beacon', 'Rival Proximity: 4 × 1 rival settlement', 4],
  ]);
  assert.deepEqual([preview.total, preview.scoreBefore, preview.scoreAfter], [23, 14, 37]);

  const { events } = ctl.confirm();
  assert.equal(ctl.state.players[0].score, 37);
  const points = events.filter((e) => e.type === 'points');
  assert.equal(points.reduce((sum, e) => sum + e.vp, 0), 23);
  assert.deepEqual(
    events.filter((e) => e.type === 'tokenClaimed').map((e) => [e.tokenId, e.paid, e.flippedNow]).sort(),
    [[used, 1, false], [fresh, 5, true]].sort(),
  );
  assert.ok(ctl.state.settlements.find((s) => s.id === jean).locked);
  assert.equal(ctl.state.beacons.tiers[2].tokensRemaining, 1);
  assert.deepEqual(ctl.pointsBySource(0), { buildings: 13, tokens: 6, beacons: 4, total: 23 });

  // Loretta then scores a settlement touching the same token: it pays her 1.
  const later = ctl.save().state;
  const loretta = tower(later, 2, 10, 8);
  tile(later, 2, 'market', 10, 7);
  later.currentPlayerIndex = 2;
  later.players[0].isHuman = false;
  later.players[2].isHuman = true;
  hand(later, 2, ['market', 'aqueduct']);
  const next = controllerFor(later);
  choose(next, 'scoreSettlement', loretta, 'h21', '1', next.state.buildings.at(-1).id);
  choose(next, next.step.choices[0].id);
  assert.deepEqual(next.preview().lines.map((l) => l.vp), [0, 1, 3]);
});

// The five beacon cards, on one settlement of five buildings.
test('each beacon card pays what it says', () => {
  const state = emptyTable(3);
  const mine = tower(state, 0, 4, 4);
  tile(state, 0, 'market', 3, 4);
  tile(state, 0, 'veraCruz', 5, 4);
  tile(state, 0, 'aqueduct', 3, 3);
  tile(state, 0, 'cathedral', 6, 4);
  tile(state, 0, 'alcazar', 4, 5);
  token(state, 2, 4, 6);
  token(state, 2, 3, 2, true);
  tower(state, 1, 9, 9);
  hand(state, 0, ['market', 'veraCruz'], ['market', 'alcazar']);
  tower(state, 2, 7, 6);
  tile(state, 2, 'market', 6, 6);
  const base = controllerFor(state);
  choose(base, 'scoreSettlement', mine, 'h01');
  const paid = {};
  for (const tier of ['1', '2', '3', '4', '5']) {
    choose(base, tier);
    choose(base, base.step.choices.find((c) => c.type === 'market').id);
    // The first free square on the left touches both tokens' neighbours only once.
    choose(base, base.step.choices[0].id);
    const lines = base.preview().lines;
    paid[tier] = lines.at(-1).vp;
    if (tier === '2') assert.equal(lines.at(-1).times, lines.filter((l) => l.source === 'token').length);
    base.back(); base.back(); base.back();
  }
  assert.deepEqual(paid, { 1: 3, 2: 6, 3: 4, 4: 20, 5: 21 });
});

// Jean scores a Market and an Aqueduct at tier 3. `rivals` adds the neighbours.
// Her tower is at 4,4, Market 4,5, Aqueduct 5,4 to 7,4, Cathedral 3,3 to 4,3.
function rivalBonus(rivals, squareTower = { x: 3, y: 5 }) {
  const state = emptyTable(3);
  const mine = tower(state, 0, 4, 4);
  tile(state, 0, 'market', 4, 5);
  tile(state, 0, 'aqueduct', 5, 4);
  tile(state, 0, 'cathedral', 3, 3);
  hand(state, 0, ['market', 'aqueduct']);
  rivals(state);
  const ctl = controllerFor(state);
  choose(ctl, 'scoreSettlement', mine, 'h01', '3', state.buildings[0].id, squareTower);
  const line = ctl.preview().lines.at(-1);
  // The copy a bot searches, played through the engine alone.
  const copy = stateForSeat(ctl.state, 0, createRng('copy'));
  const action = legalScoreActions(copy, 0).find((one) => one.tier === 3
    && one.coveredBuildingId === state.buildings[0].id
    && one.squareTower.x === squareTower.x && one.squareTower.y === squareTower.y);
  takeTurn(copy, action);
  assert.equal(action.result.bonus, line.vp, 'a bot searching a copy sees the same');
  const paid = ctl.confirm().events.find((e) => e.type === 'points' && e.source === 'beacon');
  assert.equal(paid.vp, line.vp, 'preview and result agree');
  assert.equal(line.vp, 4 * line.times);
  return line.vp;
}

test('Rival Proximity: contact through a tower pays nothing, on either side', () => {
  assert.equal(rivalBonus((state) => {
    tower(state, 1, 8, 4);
    tile(state, 1, 'market', 9, 4);
  }), 0, 'a rival round tower beside my building');
  assert.equal(rivalBonus((state) => {
    tower(state, 1, 1, 5);
    tile(state, 1, 'veraCruz', 2, 5);
  }), 0, 'a rival building beside my new square tower');
});

test('Rival Proximity: my round tower and a rival square tower do not count', () => {
  const state = emptyTable(2);
  const mine = tower(state, 0, 4, 4);
  tile(state, 0, 'aqueduct', 5, 4);
  tile(state, 0, 'market', 5, 5);
  tile(state, 0, 'cathedral', 6, 5);
  tower(state, 1, 2, 4);
  tile(state, 1, 'veraCruz', 3, 4);
  const other = tower(state, 1, 10, 4);
  tile(state, 1, 'market', 9, 4);
  placeSquareTower(state, 1, other, 8, 4);
  hand(state, 0, ['market', 'aqueduct']);
  const ctl = controllerFor(state);
  choose(ctl, 'scoreSettlement', mine, 'h01', '3', state.buildings[1].id, { x: 5, y: 6 });
  assert.equal(ctl.preview().lines.at(-1).vp, 0);
});

test('Rival Proximity: each rival settlement counts once, scored or not', () => {
  const two = (state) => {
    const id = tower(state, 1, 7, 6);
    tile(state, 1, 'veraCruz', 7, 5);
    tile(state, 1, 'alcazar', 5, 5);
    return id;
  };
  assert.equal(rivalBonus(two), 4, 'two buildings of one settlement');
  assert.equal(rivalBonus((state) => {
    const id = two(state);
    state.settlements.find((s) => s.id === id).locked = true;
  }), 4, 'a scored settlement');
  assert.equal(rivalBonus((state) => {
    two(state);
    tower(state, 2, 6, 2);
    tile(state, 2, 'veraCruz', 6, 3);
  }), 8, 'two settlements');
});

test('Rival Proximity: contact through the buried building counts', () => {
  // The Market at 4,5 is the building Jean buries.
  assert.equal(rivalBonus((state) => {
    tower(state, 1, 4, 7);
    tile(state, 1, 'veraCruz', 4, 6);
  }), 4);
});

test('placing: each refusal names the rule', () => {
  const state = emptyTable(3);
  tower(state, 0, 4, 4);
  tile(state, 0, 'market', 4, 3);
  tower(state, 1, 7, 4);
  tile(state, 1, 'veraCruz', 6, 4);
  token(state, 3, 4, 5);
  tower(state, 0, 4, 8);
  tile(state, 0, 'veraCruz', 4, 7);
  hand(state, 0, ['veraCruz', 'cathedral'], ['market', 'cathedral'], ['cathedral', 'alcazar']);
  const ctl = controllerFor(state);
  choose(ctl, 'playCard', 'h01');
  assert.equal(ctl.step.name, 'first');
  assert.match(ctl.step.prompt, /Place the Vera Cruz/);

  assert.match(refusal(ctl, 3, 4).text, /resource token is already there/i);
  assert.match(refusal(ctl, 6, 4).text, /Charles’s Vera Cruz is already there/);
  const touch = refusal(ctl, 5, 4);
  assert.equal(touch.code, 'suguru');
  assert.match(touch.text, /may never touch.*Charles’s Vera Cruz/);
  assert.deepEqual(touch.cells, [at(state, 6, 4)]);
  assert.match(refusal(ctl, 9, 9).text, /touches none/);
  assert.match(refusal(ctl, 3, 8).text, /already has a Vera Cruz/);
  assert.equal(refusal(ctl, -1, 4).code, 'offBoard');
  assert.ok(ctl.probe(4, 2).legal);

  ctl.cancel();
  choose(ctl, 'playCard', 'h03');
  assert.equal(refusal(ctl, 4, 5, 90).code, 'twoSettlements');
  assert.match(refusal(ctl, 12, 3, 0).text, /edge of the board/);
});

test('scored settlements take no more buildings', () => {
  const state = emptyTable(2);
  const done = tower(state, 0, 4, 4);
  state.settlements.find((s) => s.id === done).locked = true;
  tower(state, 0, 8, 8);
  hand(state, 0, ['market', 'veraCruz']);
  const ctl = controllerFor(state);
  choose(ctl, 'playCard', 'h01');
  assert.equal(ctl.step.name, 'first');
  assert.match(refusal(ctl, 4, 3).text, /has been scored/);
});

test('both buildings must fit', () => {
  const state = emptyTable(2);
  // One open corner: a single free square beside the tower.
  tower(state, 0, 0, 0);
  token(state, 0, 1, 2);
  token(state, 2, 0, 2);
  token(state, 1, 1, 2);
  hand(state, 0, ['market', 'veraCruz'], ['alcazar', 'market'], ['veraCruz', 'cathedral']);
  const ctl = controllerFor(state);
  const play = ctl.step.choices.find((c) => c.id === 'playCard');
  assert.equal(play.legal, false);
  assert.match(play.reason.text, /place both/);
  assert.equal(ctl.choose('playCard').ok, false);
});

test('a first building that strands the second is refused', () => {
  const state = emptyTable(2);
  tower(state, 0, 0, 0);
  token(state, 2, 0, 2);
  token(state, 1, 2, 2);
  token(state, 2, 1, 2);
  token(state, 0, 3, 2);
  // Free: 1,0  0,1  1,1  0,2. The Cathedral needs two in a row after the Market.
  hand(state, 0, ['market', 'alcazar'], ['market', 'cathedral']);
  const ctl = controllerFor(state);
  choose(ctl, 'playCard');
  assert.match(ctl.step.choices[0].reason.text, /The Market fits, but then the Alcázar has nowhere to go/);
  choose(ctl, 'h02');
  assert.ok(ctl.probe(1, 0).legal);
  state.board.cells[at(state, 1, 1)] = { kind: 'resource', id: 'r1' };
  const tight = controllerFor(state);
  choose(tight, 'playCard', 'h02');
  assert.equal(refusal(tight, 0, 1).code, 'secondWontFit');
  assert.ok(tight.probe(1, 0).legal);
});

test('starting a settlement: refusals in rulebook order, then the turn', () => {
  const state = emptyTable(3);
  tower(state, 0, 4, 4);
  tile(state, 0, 'cathedral', 5, 4);
  tower(state, 1, 9, 4);
  tile(state, 1, 'market', 8, 4);
  tile(state, 1, 'aqueduct', 8, 3);
  token(state, 10, 2, 3);
  hand(state, 0, ['veraCruz', 'market'], ['market', 'veraCruz'], ['alcazar', 'aqueduct']);
  const ctl = controllerFor(state);
  choose(ctl, 'startSettlement', 'h01');
  assert.equal(ctl.step.name, 'build');
  assert.deepEqual(ctl.step.choices.map((c) => [c.id, c.raises, c.from, c.to]), [['veraCruz', 'market', 2, 3], ['market', 'veraCruz', 2, 3]]);
  choose(ctl, 'veraCruz');
  assert.equal(ctl.step.name, 'tower');
  assert.equal(refusal(ctl, 1, 1).code, 'towerNoRivalContact');
  assert.equal(refusal(ctl, 5, 5).code, 'towerNoRivalContact', 'own contact is a later rule');
  assert.equal(refusal(ctl, 9, 5).code, 'towerNoRivalContact', 'a rival tower is not a building');
  assert.equal(refusal(ctl, 10, 4).code, 'towerAdjacentTower');
  assert.equal(refusal(ctl, 7, 4).code, 'towerOwnBuildingContact');
  assert.equal(refusal(ctl, 10, 2).code, 'occupied');
  choose(ctl, { x: 8, y: 5 });
  assert.equal(ctl.step.name, 'first');
  assert.match(ctl.step.prompt, /must touch your new tower/);
  assert.equal(refusal(ctl, 4, 3).code, 'notAtNewTower', 'it fits the old settlement, but must join the new one');
  choose(ctl, { x: 8, y: 6 });
  assert.deepEqual(ctl.pending.map((p) => p.kind), ['tower', 'building']);
  assert.match(ctl.preview().text, /1 building\. Each Market will score 3 instead of 2/);
  const { events } = ctl.confirm();
  assert.deepEqual(events.map((e) => e.type), [
    'cardsSpent', 'towerPlaced', 'tilePlaced', 'trackAdvanced', 'cardDrawn', 'turnEnded', 'turnStarted',
  ]);
  const [, placed, one, up] = events;
  assert.equal(one.settlementId, placed.settlementId);
  assert.deepEqual([up.track, up.to], ['market', { step: 2, value: 3 }]);
  assert.deepEqual([ctl.state.players[0].tracks.market, ctl.state.players[0].tracks.veraCruz], [1, 0]);
  assert.equal(events.find((e) => e.type === 'turnEnded').caption, 'You start a settlement with a Vera Cruz and raise Market to 3.');
});

test('starting a settlement: a full track, a building that cannot fit, and no towers left', () => {
  const state = emptyTable(2);
  tower(state, 0, 1, 1);
  tower(state, 1, 9, 4);
  tile(state, 1, 'market', 8, 4);
  hand(state, 0, ['market', 'alcazar']);
  state.players[0].tracks.market = 4;
  const ctl = controllerFor(state);
  choose(ctl, 'startSettlement', 'h01');
  const market = ctl.step.choices.find((c) => c.id === 'alcazar');
  assert.equal(market.to, null);
  assert.match(market.label, /already at the top/);
  choose(ctl, 'alcazar', { x: 7, y: 4 });
  choose(ctl, ctl.step.choices[0].id);
  assert.equal(ctl.preview().raise, null);
  const { events } = ctl.confirm();
  assert.ok(!events.some((e) => e.type === 'trackAdvanced'));
  assert.equal(events.find((e) => e.type === 'turnEnded').caption, 'You start a settlement with an Alcázar.');

  // No Alcázar left: the Market is the only one that can be built, so it is not asked.
  state.players[0].piecesRemaining.alcazar = 0;
  const forced = controllerFor(state);
  choose(forced, 'startSettlement', 'h01');
  assert.equal(forced.step.name, 'tower');
  assert.match(forced.step.notes[0], /Only the Market fits/);
  state.players[0].towersRemaining = 0;
  const start = controllerFor(state).actions().find((a) => a.id === 'startSettlement');
  assert.match(start.reason.text, /no round towers left/);
});

test('before an action is chosen, a card that can only start a settlement says so', () => {
  const state = emptyTable(2);
  const done = tower(state, 0, 1, 1);
  state.settlements.find((s) => s.id === done).locked = true;
  tower(state, 1, 9, 4);
  tile(state, 1, 'market', 8, 4);
  hand(state, 0, ['market', 'veraCruz']);
  const [card] = controllerFor(state).cards();
  assert.equal(card.legal, true);
  assert.equal(card.startOnly, true);
  assert.match(card.why.text, /have been scored/);
});

test('square tower refusals', () => {
  const state = emptyTable(2);
  const mine = tower(state, 0, 4, 4);
  tile(state, 0, 'aqueduct', 5, 4);
  tower(state, 0, 9, 4);
  tower(state, 1, 6, 2);
  token(state, 7, 5, 3);
  hand(state, 0, ['aqueduct', 'market']);
  const ctl = controllerFor(state);
  choose(ctl, 'scoreSettlement', mine, 'h01', '1', state.buildings[0].id);
  assert.equal(ctl.step.name, 'squareTower');
  assert.equal(refusal(ctl, 1, 9).code, 'squareTowerNotAdjacent');
  assert.equal(refusal(ctl, 4, 3).code, 'towerAdjacentTower');
  assert.equal(refusal(ctl, 6, 3).code, 'towerAdjacentTower');
  assert.equal(refusal(ctl, 7, 5).code, 'occupied');
  assert.equal(refusal(ctl, 8, 4).code, 'towerAdjacentTower');
  tile(state, 0, 'cathedral', 8, 3);
  const joined = controllerFor(state);
  choose(joined, 'scoreSettlement', mine, 'h01', '1', state.buildings[0].id);
  assert.equal(refusal(joined, 7, 3).code, 'squareTowerTwoSettlements');
});

test('one card is drawn after a turn, and a restock fills the hand', () => {
  const state = emptyTable(2);
  const mine = tower(state, 0, 4, 4);
  tile(state, 0, 'market', 5, 4);
  hand(state, 0, ['cathedral', 'aqueduct'], ['alcazar', 'aqueduct'], ['veraCruz', 'aqueduct']);
  const ctl = controllerFor(state);
  choose(ctl, 'scoreSettlement', mine);
  assert.deepEqual(ctl.step.choices.filter((c) => c.legal).map((c) => c.pair), [true, true, true], 'only two cards can pay');
  choose(ctl, 'h01+h02', '1', state.buildings[0].id);
  choose(ctl, ctl.step.choices[0].id);
  assert.equal(ctl.confirm().events.filter((e) => e.type === 'cardDrawn').length, 1);
  assert.equal(ctl.state.players[0].hand.length, 2);

  const after = ctl.save().state;
  after.currentPlayerIndex = 0;
  const next = controllerFor(after);
  choose(next, 'restock');
  assert.equal(next.step.choices.length, 4, 'any cards or none');
  const [kept, out] = after.players[0].hand.map((card) => card.id);
  assert.deepEqual(next.step.choices.map((c) => c.draws), [1, 2, 2, 3]);
  choose(next, out);
  const { events } = next.confirm();
  assert.equal(events.find((e) => e.type === 'turnEnded').caption, 'You restock: 1 card discarded, 2 drawn.');
  assert.equal(next.state.players[0].hand.length, 3);
  assert.equal(next.state.players[0].hand[0].id, kept);

  // With a full hand a restock must swap something.
  const full = next.save().state;
  full.currentPlayerIndex = 0;
  const swap = controllerFor(full);
  choose(swap, 'restock');
  assert.ok(!swap.step.choices.some((c) => c.id === 'none'));
  assert.equal(swap.step.choices.length, 7);
});

test('scoring: why a settlement cannot score', () => {
  const state = emptyTable(2);
  const bare = tower(state, 0, 4, 4);
  hand(state, 0, ['market', 'aqueduct']);
  const why = () => controllerFor(state).actions().find((a) => a.id === 'scoreSettlement').reason?.text;
  assert.match(why(), /no buildings yet/);
  tile(state, 0, 'cathedral', 5, 4);
  assert.match(why(), /no card showing/);
  state.players[0].hand[0].first = 'cathedral';
  assert.equal(why(), undefined);
  for (const slot of state.beacons.tiers.slice(0, 2)) slot.tokensRemaining = 0;
  assert.match(why(), /has 1 building\. The beacons left need at least 3/);
  state.settlements.find((s) => s.id === bare).locked = true;
  assert.match(why(), /have been scored/);
});

test('discarding and passing only when nothing else is possible', () => {
  const state = emptyTable(2);
  tower(state, 0, 0, 0);
  token(state, 0, 1, 2);
  token(state, 1, 0, 2);
  hand(state, 0, ['market', 'aqueduct']);
  const early = controllerFor(state);
  assert.match(early.choose('discardPass').reason.text, /only discard when/);
  assert.ok(early.actions().find((a) => a.id === 'restock').legal, 'a restock is always there while the deck lasts');
  state.deck = [];
  const ctl = controllerFor(state);
  assert.deepEqual(ctl.actions().map((a) => a.legal), [false, false, false, false, true]);
  assert.match(ctl.actions().find((a) => a.id === 'restock').reason.text, /deck is empty/);
  choose(ctl, 'discardPass', 'h01');
  assert.match(ctl.confirm().events.find((e) => e.type === 'turnEnded').caption, /discard a card/);
  const after = ctl.save().state;
  after.currentPlayerIndex = 0;
  const passing = controllerFor(after);
  choose(passing, 'discardPass');
  assert.match(passing.step.prompt, /no cards left/);
  assert.match(passing.confirm().events.find((e) => e.type === 'turnEnded').caption, /pass/);
});

test('the last beacon ends the game at once, with no draw', () => {
  const state = emptyTable(2);
  const mine = tower(state, 0, 4, 4);
  tile(state, 0, 'market', 5, 4);
  state.beacons.tiers.forEach((slot, i) => { slot.tokensRemaining = i === 0 ? 1 : 0; });
  hand(state, 0, ['market', 'aqueduct']);
  const ctl = controllerFor(state);
  choose(ctl, 'scoreSettlement', mine, 'h01', '1', state.buildings[0].id);
  choose(ctl, ctl.step.choices[0].id);
  assert.equal(ctl.preview().endsGame, true);
  const types = ctl.confirm().events.map((e) => e.type);
  assert.equal(types.at(-1), 'gameEnded');
  assert.ok(!types.includes('cardDrawn'));
  assert.equal(ctl.phase, 'over');
  assert.equal(ctl.step.name, 'over');
  assert.equal(ctl.standings()[0].seat, 0);
  assert.equal(ctl.choose('playCard').ok, false);
});
