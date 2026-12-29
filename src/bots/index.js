// The bots a game can use. Each is { id, name, chooseStart, chooseAction }:
//
//   chooseStart(state, seat, rng)  -> number of a free starting spot
//   chooseAction(state, seat, rng) -> one whole turn in the engine's form
//
// All randomness comes from `rng` (see src/engine/rng.js).

import { randomInt } from '../engine/rng.js';
import { POLICY_IDS, chooserFor, policyById } from './base/policies.js';
import { walkTurn } from './base/sequence.js';
import { makeBot } from './player.js';
import { RELAXED, SHARP } from './weights.js';

function practiceBot(policyId, id = policyId, name = policyId) {
  const policy = policyById(policyId);
  return {
    id,
    name,
    chooseStart(state, seat, rng) {
      const free = state.draft.spots.filter((spot) => spot.takenBy === null);
      return free[randomInt(rng, free.length)].number;
    },
    chooseAction(state, seat, rng) {
      return walkTurn(state, seat, { choose: chooserFor(policy, rng) }).action;
    },
  };
}

/** Offered on the set-up screen, weakest first. */
export const BOT_LEVELS = [
  makeBot('relaxed', 'Relaxed', RELAXED),
  makeBot('sharp', 'Sharp', SHARP),
];

/** Single-idea bots, for testing. */
export const PRACTICE_BOTS = POLICY_IDS.map((id) => practiceBot(id));

export function getBot(id) {
  const bot = [...BOT_LEVELS, ...PRACTICE_BOTS].find((one) => one.id === id);
  if (!bot) throw new Error(`Unknown bot: ${id}`);
  return bot;
}
