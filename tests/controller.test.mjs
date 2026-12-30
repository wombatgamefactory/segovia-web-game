// The controller against the engine: every step, over many real positions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSerialisable, legalActions } from '../src/engine/game.js';
import { createRng, randomInt } from '../src/engine/rng.js';
import { resumeController, stateForSeat } from '../src/game/controller.js';
import { nextStep, pickValue, toAction } from '../src/game/turn.js';
import { humanGame, legalOf, playBots, randomFrom } from './helpers.mjs';

function answer(ctl, rng) {
  const { step } = ctl;
  // Mostly play cards, so that the board fills and every rule comes up.
  if (step.name === 'action' && step.choices[0].legal && randomInt(rng, 3)) return ctl.choose('playCard');
  const pick = randomFrom(rng, legalOf(step));
  return ctl.choose(step.kind === 'board' && step.name !== 'draft'
    ? { x: pick.x, y: pick.y, rotation: pick.rotation, snap: false }
    : pick.id);
}

function checkPreview(ctl, preview, before, events) {
  const seat = ctl.humanSeat;
  const { state } = ctl;
  if (preview?.kind === 'score') {
    assert.equal(preview.exact, true);
    assert.equal(preview.scoreAfter, state.players[seat].score);
    assert.equal(preview.lines.reduce((sum, l) => sum + l.vp, 0), preview.total);
    const points = events.filter((e) => e.type === 'points');
    assert.deepEqual(
      points.map(({ type, seat: s, settlementId, ...line }) => line),
      preview.lines,
      'the lines shown are the lines paid',
    );
    assert.equal(preview.endsGame, state.gameOver);
  } else if (preview?.kind === 'place') {
    const tile = events.filter((e) => e.type === 'tilePlaced').pop();
    const home = ctl.settlements(seat).find((s) => s.id === tile.settlementId);
    assert.equal(home.size, preview.size);
    assert.deepEqual(tile.cells, preview.cells);
    const up = events.find((e) => e.type === 'trackAdvanced');
    assert.equal(Boolean(up), Boolean(preview.raise));
    if (up) {
      assert.deepEqual([up.track, up.from, up.to], [preview.raise.track, preview.raise.from, preview.raise.to]);
      assert.equal(state.config.tracks.curves[up.track][state.players[seat].tracks[up.track]], up.to.value);
    }
    for (const t of preview.tokens) assert.ok(home.tokens.includes(t.tokenId));
  } else {
    assert.equal(before.name, 'confirm');
  }
}

test('random human play through every step, with previews, going back and saving', () => {
  const seen = new Set();
  const refusals = new Set();
  let turns = 0;
  for (let g = 0; g < 45; g += 1) {
    const rng = createRng(`human-${g}`);
    let ctl = humanGame(2 + (g % 3), `human-${g}`);
    for (let guard = 0; ctl.phase !== 'over'; guard += 1) {
      assert.ok(guard < 3000, 'the game must end');
      playBots(ctl);
      if (ctl.phase === 'over') break;
      const { step } = ctl;
      seen.add(step.name);
      assert.ok(step.prompt.length > 5);
      for (const one of step.choices) {
        assert.equal(one.legal, one.reason === null);
        if (one.reason) { assert.ok(one.reason.text.endsWith('.')); refusals.add(one.reason.code); }
      }
      if (step.name === 'confirm') {
        const preview = ctl.preview();
        const text = JSON.stringify(ctl.state);
        const { ok, events } = ctl.confirm();
        assert.ok(ok);
        assert.notEqual(JSON.stringify(ctl.state), text);
        checkPreview(ctl, preview, step, events);
        assertSerialisable(ctl.state);
        assertSerialisable(events);
        turns += 1;
        continue;
      }
      assert.ok(legalOf(step).length > 0, `${step.name} must offer something`);
      if (step.kind === 'board') {
        const x = randomInt(rng, ctl.state.board.width);
        const y = randomInt(rng, ctl.state.board.height);
        const judged = ctl.probe(x, y, { rotation: randomInt(rng, 2) * 90, snap: false });
        assert.equal(judged.legal, judged.reason === null);
        if (judged.reason) refusals.add(judged.reason.code);
      }
      const roll = randomInt(rng, 12);
      const frozen = JSON.stringify(ctl.state);
      if (roll === 0 && step.canBack) {
        const now = ctl.save().picks.length;
        assert.ok(ctl.back());
        assert.ok(ctl.save().picks.length < now);
      } else if (roll === 1 && step.canCancel) {
        ctl.cancel();
        assert.equal(ctl.step.name, 'action');
      } else {
        const result = answer(ctl, rng);
        assert.ok(result.ok, result.reason?.text);
        if (roll === 2) ctl = resumeController(JSON.parse(JSON.stringify(ctl.save())));
      }
      if (step.name !== 'draft') assert.equal(JSON.stringify(ctl.state), frozen, 'nothing changes before confirming');
    }
    for (const player of ctl.state.players) assert.equal(ctl.pointsBySource(player.id).total, player.score);
    assert.equal(ctl.botRefusals, 0);
  }
  assert.ok(turns > 300, `${turns} human turns`);
  for (const name of ['draft', 'action', 'card', 'build', 'tower', 'first', 'second', 'payment',
    'settlement', 'beacon', 'bury', 'squareTower', 'restock', 'confirm']) assert.ok(seen.has(name), `${name} was reached`);
  for (const code of ['suguru', 'occupied', 'noSettlement', 'twoSettlements', 'settlementLocked', 'typeInSettlement',
    'towerAdjacentTower', 'towerNoRivalContact', 'towerOwnBuildingContact', 'squareTowerNotAdjacent',
    'settlementTooSmall', 'tierEmpty', 'buildingNotOnCard', 'typeNotOnCard', 'offBoard']) {
    assert.ok(refusals.has(code), `${code} was given as a reason`);
  }
});

// Walks every path through the steps and lists the turns it can build.
function everyTurn(state, seat, picks = [], out = []) {
  const step = nextStep(state, seat, picks);
  if (step.name === 'confirm') {
    out.push(JSON.stringify(toAction(state, seat, picks)));
    return out;
  }
  for (const one of step.choices) {
    if (one.legal) everyTurn(state, seat, [...picks, { step: step.name, value: pickValue(step.name, one) }], out);
  }
  return out;
}

const plain = (action) => JSON.stringify(action.kind === 'scoreSettlement'
  ? { ...action, payment: { ...action.payment, coverableTypes: [...action.payment.coverableTypes].sort() } }
  : action);

test('the steps reach exactly the turns the engine allows', () => {
  let compared = 0;
  const kinds = {};
  const depths = [2, 6, 10, 14, 18, 22, 26, 30, 36, 42, 48];
  for (const [players, moves] of [2, 3, 4].flatMap((n) => depths.map((depth) => [n, depth]))) {
    const ctl = humanGame(players, `all-${players}-${moves}`);
    const rng = createRng(moves);
    for (let i = 0; i < moves * 6 && ctl.phase !== 'over' && ctl.state.turnCount < moves; i += 1) {
      if (ctl.waitingFor === 'bot') ctl.playBot();
      else if (ctl.step.name === 'confirm') ctl.confirm();
      else answer(ctl, rng);
    }
    if (ctl.phase !== 'turn') continue;
    const { state, activeSeat } = ctl;
    const mine = new Set(everyTurn(state, activeSeat).map((text) => plain(JSON.parse(text))));
    const theirs = new Set(legalActions(state, activeSeat).map(plain));
    assert.equal(mine.size, theirs.size);
    for (const text of theirs) assert.ok(mine.has(text), text);
    compared += theirs.size;
    for (const { kind } of legalActions(state, activeSeat)) kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  assert.ok(compared > 5000, `${compared} turns compared`);
  for (const kind of ['playCard', 'startSettlement', 'scoreSettlement', 'restock']) assert.ok(kinds[kind] > 50, `${kind}: ${kinds[kind]}`);
});

test('the "up to" total before a scoring is complete is the best there is', () => {
  let checked = 0;
  for (let g = 0; g < 30 && checked < 25; g += 1) {
    const ctl = humanGame(2 + (g % 3), `best-${g}`);
    const rng = createRng(g);
    while (ctl.phase !== 'over') {
      playBots(ctl);
      if (ctl.phase === 'over') break;
      if (ctl.step.name === 'settlement') {
        for (const one of legalOf(ctl.step)) {
          const guess = ctl.preview(one.id);
          const start = [{ step: 'action', value: 'scoreSettlement' }, { step: 'settlement', value: one.id }];
          let best = 0;
          for (const text of everyTurn(ctl.state, ctl.activeSeat, start)) {
            const copy = resumeController({ ...ctl.save(), picks: [] });
            const action = JSON.parse(text);
            copy.choose('scoreSettlement');
            copy.choose(action.settlementId);
            copy.choose(action.payment.cardIds.join('+'));
            copy.choose(String(action.tier));
            copy.choose(action.coveredBuildingId);
            copy.choose({ ...action.squareTower });
            best = Math.max(best, copy.preview().total);
          }
          assert.equal(guess.total, best);
          checked += 1;
        }
        ctl.cancel();
        ctl.choose(randomFrom(rng, legalOf(ctl.step)).id);
      } else if (ctl.step.name === 'confirm') ctl.confirm();
      else answer(ctl, rng);
      if (checked >= 25) break;
    }
  }
  assert.ok(checked >= 10, `${checked} settlements checked`);
});

test('a click on any square of a legal tile finds it, and rotating is suggested', () => {
  const ctl = humanGame(2, 'snap', { firstPicker: 0 });
  ctl.choose('1');
  playBots(ctl);
  while (!(ctl.step.name === 'first' && ctl.step.piece.rotations.length === 2)) {
    if (ctl.step.name === 'confirm') { ctl.confirm(); playBots(ctl); } else answer(ctl, createRng(ctl.state.turnCount + ctl.save().picks.length));
  }
  const { width } = ctl.state.board;
  for (const one of ctl.step.choices) {
    for (const cell of one.cells) {
      const judged = ctl.probe(cell % width, Math.floor(cell / width), { rotation: one.rotation });
      assert.ok(judged.legal && judged.piece.cells.includes(cell));
    }
  }
  assert.equal(ctl.rotation, 0);
  assert.equal(ctl.rotate(), 90);
  assert.equal(ctl.rotate(), 0);
});

test('a failing bot is stopped after three tries and the game goes on', () => {
  let asked = 0;
  const broken = {
    chooseStart() { asked += 1; return 99; },
    chooseAction() { asked += 1; return { kind: 'discardPass', cardId: null }; },
  };
  const ctl = humanGame(2, 'broken', { firstPicker: 1, getBot: () => broken });
  const { events } = ctl.playBot();
  assert.equal(asked, 3);
  assert.equal(events.filter((e) => e.type === 'botRefused').length, 3);
  assert.ok(events.some((e) => e.type === 'draftPick'));
  ctl.choose(legalOf(ctl.step)[0].id);
  ctl.choose('restock');
  ctl.choose(legalOf(ctl.step)[0].id);
  assert.ok(ctl.confirm().ok);
  const turn = ctl.playBot();
  assert.ok(turn.events.some((e) => e.type === 'turnEnded'));
  assert.equal(ctl.botRefusals, 6);
  assert.equal(ctl.activeSeat, 0);
});

test('a bot cannot see rival hands or the deck order', () => {
  const ctl = humanGame(3, 'hidden', { firstPicker: 0 });
  const seen = stateForSeat(ctl.state, 1, createRng('eyes'));
  assert.deepEqual(seen.players[1].hand, ctl.state.players[1].hand);
  assert.notDeepEqual(seen.players[0].hand, ctl.state.players[0].hand);
  assert.notDeepEqual(seen.deck, ctl.state.deck);
  const all = (s) => [...s.deck, ...s.players.flatMap((p) => p.hand)].map((c) => c.id).sort();
  assert.deepEqual(all(seen), all(ctl.state));
});

test('listeners get every event once, and a saved game plays on the same way', () => {
  const ctl = humanGame(2, 'save', { firstPicker: 0 });
  const heard = [];
  const stop = ctl.subscribe((events) => heard.push(...events));
  const { events } = ctl.choose('2');
  assert.deepEqual(heard, events);
  const twin = resumeController(ctl.save());
  assert.deepEqual(twin.playBot().events, ctl.playBot().events);
  assert.deepEqual(twin.save(), ctl.save());
  stop();
  const count = heard.length;
  ctl.playBot();
  assert.equal(ctl.waitingFor, 'human');
  assert.equal(heard.length, count);
  assert.throws(() => resumeController({ version: 99 }));
  assert.throws(() => resumeController({ ...ctl.save(), version: 1 }), /cannot be opened/, 'a game under the first rules');
  assert.equal(ctl.playBot().ok, false);
});

test('hover descriptions exist for every square, beacon and track', () => {
  const ctl = humanGame(3, 'describe');
  const rng = createRng('describe');
  for (let i = 0; i < 400 && ctl.phase !== 'over'; i += 1) {
    if (ctl.waitingFor === 'bot') ctl.playBot();
    else if (ctl.step.name === 'confirm') ctl.confirm();
    else answer(ctl, rng);
  }
  const { width, height } = ctl.state.board;
  const kinds = new Set();
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const about = ctl.describeSquare(x, y);
    assert.ok(about.title);
    kinds.add(about.kind);
  }
  assert.deepEqual([...kinds].sort(), ['building', 'empty', 'token', 'tower']);
  assert.equal(ctl.describeSquare(-1, 0), null);
  assert.match(ctl.describeBeacon(2).lines[0], /3 points for each resource token/);
  assert.match(ctl.describeBeacon(1).lines[1], /at least 1 building in/);
  assert.equal(ctl.describeTrack(0, 'alcazar').values.length, 5);
});
