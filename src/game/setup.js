// The opening: printed board, beacon cards and the draft of starting spots.
// Everything here sits outside the rules engine and only prepares its state.

import { createGame, foundSettlement, cellIndex } from '../engine/game.js';
import { TABLE_V3 } from '../engine/rules.js';
import { createRng, randomInt } from '../engine/rng.js';
import { BOARDS, TOKEN_KINDS } from './boards.js';
import { BEACON_CARDS } from './beacons.js';

export const PLAYER_COLOURS = ['red', 'blue', 'black', 'white'];

/** Settings passed to the engine: the turn, the track values and the beacon cards. */
export function gameConfig() {
  return {
    ...TABLE_V3.overrides,
    label: 'segovia-web',
    beacons: { cardBonuses: BEACON_CARDS.map((card) => card.bonus) },
  };
}

function assignColours(players) {
  const wanted = players.map((player) => player.colour ?? null);
  for (const colour of wanted) {
    if (colour !== null && !PLAYER_COLOURS.includes(colour)) {
      throw new Error(`Unknown player colour: ${colour}`);
    }
  }
  const chosen = wanted.filter(Boolean);
  if (new Set(chosen).size !== chosen.length) throw new Error('Two players have the same colour.');
  const free = PLAYER_COLOURS.filter((colour) => !chosen.includes(colour));
  return wanted.map((colour) => colour ?? free.shift());
}

function layTokens(state) {
  const { board } = state;
  board.cells.fill(null);
  state.resources = BOARDS[state.playerCount].tokens.map(([x, y, value], index) => ({
    id: `r${index + 1}`,
    x,
    y,
    value,
    claimed: false,
    claimedBy: null,
    flipped: false,
    kind: TOKEN_KINDS[index % TOKEN_KINDS.length],
  }));
  for (const token of state.resources) {
    board.cells[cellIndex(board, token.x, token.y)] = { kind: 'resource', id: token.id };
  }
}

/**
 * Creates a game that is ready for the draft.
 *
 * players: [{ name?, colour?, type: 'human' | 'bot', level? }], in clockwise order
 * options.seed: any string or number
 * options.firstPicker: a seat, to fix the first picker instead of drawing it
 */
export function setUpGame(players, options = {}) {
  const seed = options.seed ?? 'segovia';
  const colours = assignColours(players);
  const state = createGame(
    players.map((player) => ({
      name: player.name,
      isHuman: player.type === 'human',
      botType: player.type === 'human' ? null : (player.level ?? null),
    })),
    { seed, config: gameConfig() },
  );
  const board = BOARDS[state.playerCount];
  if (state.board.width !== board.width || state.board.height !== board.height) {
    throw new Error('The engine and the printed board have different sizes.');
  }

  colours.forEach((colour, seat) => {
    state.players[seat].colour = colour;
    const given = players[seat].name;
    state.players[seat].name = given
      || (players[seat].type === 'human' ? 'You' : colour[0].toUpperCase() + colour.slice(1));
  });
  layTokens(state);
  state.beacons.tiers.forEach((slot, index) => {
    slot.cardId = BEACON_CARDS[index].id;
  });

  const firstPicker = options.firstPicker
    ?? randomInt(createRng(`${seed}|first-picker`), state.playerCount);
  const order = Array.from(
    { length: state.playerCount },
    (_, i) => (firstPicker + i) % state.playerCount,
  );
  state.draft = {
    order,
    next: 0,
    spots: board.spots.map(([x, y], index) => ({ number: index + 1, x, y, takenBy: null })),
  };
  state.gamePhase = 'draft';
  state.currentPlayerIndex = order[0];
  return state;
}

/** Why a player may not take a spot, or null when they may. */
export function draftRejection(state, seat, number) {
  if (state.gamePhase !== 'draft') return 'draftOver';
  if (state.draft.order[state.draft.next] !== seat) return 'notYourPick';
  const spot = state.draft.spots.find((one) => one.number === number);
  if (!spot) return 'notASpot';
  return spot.takenBy === null ? null : 'spotTaken';
}

/** Takes a starting spot. The last player to pick then takes the first turn. */
export function takeStartingSpot(state, seat, number) {
  const reason = draftRejection(state, seat, number);
  if (reason) throw new Error(`Cannot take spot ${number}: ${reason}`);
  const { draft } = state;
  const spot = draft.spots.find((one) => one.number === number);
  const placed = foundSettlement(state, seat, spot.x, spot.y, { validate: false });
  spot.takenBy = seat;
  draft.next += 1;
  if (draft.next < draft.order.length) {
    state.currentPlayerIndex = draft.order[draft.next];
  } else {
    state.gamePhase = 'turn';
    state.currentPlayerIndex = seat;
    state.firstPlayerIndex = seat;
  }
  return { ...placed, spot: { number, x: spot.x, y: spot.y }, done: state.gamePhase === 'turn' };
}
