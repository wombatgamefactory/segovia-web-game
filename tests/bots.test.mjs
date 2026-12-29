// A quick check of the two bots. tools/tournament.mjs does the large runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/engine/rng.js';
import { createController } from '../src/game/controller.js';
import { BOT_LEVELS, PRACTICE_BOTS, getBot } from '../src/bots/index.js';
import { emptyTable, hand, tile, tower } from './helpers.mjs';

function play(levels, seed) {
  const ctl = createController({ seed, players: levels.map((level) => ({ type: 'bot', level })) });
  for (let turns = 0; ctl.phase !== 'over'; turns += 1) {
    assert.ok(turns < 400, `${seed} does not end`);
    ctl.playBot();
  }
  assert.equal(ctl.botRefusals, 0, `${seed}: a bot move was refused`);
  return ctl;
}

// Wins for the first bot, seats taking turns. A shared win counts half.
function wins(a, b, games, label) {
  let total = 0;
  for (let g = 0; g < games; g += 1) {
    const seat = g % 2;
    const ctl = play(seat ? [b, a] : [a, b], `${label}-${g}`);
    const { winnerIds } = ctl.state;
    if (winnerIds.includes(seat)) total += 1 / winnerIds.length;
  }
  return total / games;
}

test('the set-up screen is offered Relaxed and Sharp', () => {
  assert.deepEqual(BOT_LEVELS.map((bot) => [bot.id, bot.name]), [['relaxed', 'Relaxed'], ['sharp', 'Sharp']]);
  assert.ok(PRACTICE_BOTS.some((bot) => bot.id === 'random'));
  assert.throws(() => getBot('nobody'));
});

test('both bots finish games at every player count with no refused move', () => {
  for (const players of [2, 3, 4]) {
    for (let g = 0; g < 6; g += 1) {
      play(Array.from({ length: players }, (_, i) => ((i + g) % 2 ? 'sharp' : 'relaxed')), `finish-${players}-${g}`);
    }
  }
});

test('Sharp usually beats Relaxed, and Relaxed beats random moves', () => {
  assert.ok(wins('sharp', 'relaxed', 40, 'levels') >= 0.6);
  assert.ok(wins('relaxed', 'random', 20, 'floor') >= 0.8);
});

test('Sharp scores at least twice a game', () => {
  let scorings = 0;
  for (let g = 0; g < 10; g += 1) {
    scorings += play(['sharp', 'sharp'], `scorings-${g}`).state.players[0].settlementsScored;
  }
  assert.ok(scorings >= 20, `${scorings} scorings in 10 games`);
});

test('the same seed gives the same game', () => {
  const first = play(['sharp', 'relaxed'], 'again').state;
  assert.deepEqual(play(['sharp', 'relaxed'], 'again').state, first);
});

// One beacon is left, so scoring ends the game.
function lastBeacon(myScore, rivalScore, large = false) {
  const state = emptyTable(2);
  tower(state, 0, 2, 2);
  tile(state, 0, 'market', 3, 2);
  if (large) {
    tile(state, 0, 'alcazar', 0, 2);
    tile(state, 0, 'aqueduct', 1, 1);
  }
  tower(state, 1, 8, 8);
  tile(state, 1, 'cathedral', 8, 9);
  hand(state, 0, ['market', 'veraCruz'], ['aqueduct', 'cathedral'], ['veraCruz', 'alcazar']);
  state.beacons.tiers.forEach((slot, i) => { slot.tokensRemaining = i === 0 ? 1 : 0; });
  state.players[0].score = myScore;
  state.players[1].score = rivalScore;
  return getBot('sharp').chooseAction(state, 0, createRng('last'));
}

test('Sharp ends the game when that wins and not when it would lose', () => {
  // Ahead: take even a small score to close the game.
  assert.equal(lastBeacon(50, 10).kind, 'scoreSettlement');
  // Behind: leave even a large one, or the game ends lost.
  assert.notEqual(lastBeacon(10, 90, true).kind, 'scoreSettlement');
});
