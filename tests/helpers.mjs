import { foundSettlement, placeBuilding } from '../src/engine/game.js';
import { createRng, randomInt } from '../src/engine/rng.js';
import { SAVE_VERSION, createController, resumeController } from '../src/game/controller.js';
import { setUpGame, takeStartingSpot } from '../src/game/setup.js';

export const LEVELS = [
  'random', 'mono-build', 'wide-sprawl', 'cathedral-builder', 'track-specialist', 'resource-hugger',
];

export function botGame(playerCount, seed, shift = 0) {
  return createController({
    seed,
    players: Array.from({ length: playerCount }, (_, i) => ({ type: 'bot', level: LEVELS[(i + shift) % LEVELS.length] })),
  });
}

/** Seat 0 is human, the rest are bots. */
export function humanGame(playerCount, seed, extra = {}) {
  return createController({
    seed,
    players: Array.from({ length: playerCount }, (_, i) =>
      (i === 0 ? { type: 'human' } : { type: 'bot', level: LEVELS[i] })),
    ...extra,
  });
}

export function playBots(ctl) {
  while (ctl.waitingFor === 'bot') ctl.playBot();
}

export const randomFrom = (rng, items) => items[randomInt(rng, items.length)];
export const legalOf = (step) => step.choices.filter((one) => one.legal);

/**
 * An empty table for hand-made positions. No tokens, no towers.
 * Seat 0 is human and to move unless changed.
 */
export function emptyTable(playerCount = 3, names = ['Jean', 'Charles', 'Loretta', 'Alan']) {
  const state = setUpGame(
    Array.from({ length: playerCount }, (_, i) => ({ type: i ? 'bot' : 'human', level: i ? 'random' : undefined, name: names[i] })),
    { seed: 'table', firstPicker: 1 },
  );
  while (state.gamePhase === 'draft') {
    const seat = state.currentPlayerIndex;
    takeStartingSpot(state, seat, state.draft.next + 1);
  }
  state.board.cells.fill(null);
  state.resources = [];
  state.towers = [];
  state.settlements = [];
  state.nextId = { building: 1, settlement: 1, tower: 1 };
  for (const player of state.players) player.towersRemaining = 7;
  state.currentPlayerIndex = 0;
  return state;
}

export const tower = (state, seat, x, y) => foundSettlement(state, seat, x, y, { validate: false }).settlementId;
export const tile = (state, seat, type, x, y, rotation = 0) => placeBuilding(state, seat, type, rotation, x, y);

export function token(state, x, y, value, flipped = false) {
  const id = `r${state.resources.length + 1}`;
  state.resources.push({ id, x, y, value, flipped, claimed: flipped, claimedBy: null, kind: 'well' });
  state.board.cells[y * state.board.width + x] = { kind: 'resource', id };
  return id;
}

export function hand(state, seat, ...pairs) {
  state.players[seat].hand = pairs.map(([first, second], i) => ({ id: `h${seat}${i + 1}`, first, second }));
}

export function controllerFor(state) {
  return resumeController({
    version: SAVE_VERSION,
    state,
    botRngs: state.players.map((_, seat) => createRng(`bot${seat}`)),
    picks: [],
    rotation: 0,
    history: [],
    refusals: 0,
  });
}

export function choose(ctl, ...answers) {
  for (const answer of answers) {
    const result = ctl.choose(answer);
    if (!result.ok) throw new Error(`${ctl.step.name} refused ${JSON.stringify(answer)}: ${result.reason.text}`);
  }
}
