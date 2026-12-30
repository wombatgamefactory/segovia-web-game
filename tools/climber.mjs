// Sparring partners that put everything into one value track: climb it to the
// top, build settlements holding that building, and score them once they are
// of a fair size or the beacons are running out.

import {
  buildBoardView,
  legalScoreActions,
  legalStarts,
  otherType,
  settlementSize,
  startAction,
} from '../src/engine/game.js';
import { randomInt } from '../src/engine/rng.js';
import { getBot } from '../src/bots/index.js';
import { walkTurn } from '../src/bots/base/sequence.js';

const bestOf = (list, rng, score) => {
  let top = -Infinity;
  let ties = [];
  for (let i = 0; i < list.length; i += 1) {
    const value = score(list[i]);
    if (value > top) {
      top = value;
      ties = [i];
    } else if (value === top) ties.push(i);
  }
  return ties[randomInt(rng, ties.length)];
};

// Any new settlement that raises the track.
function raising(state, seat, type, rng) {
  if (state.players[seat].tracks[type] >= state.config.tracks.steps - 1) return null;
  const starts = legalStarts(state, seat).filter((one) => one.placement.type !== type && otherType(one.card, one.placement.type) === type);
  return starts.length ? startAction(starts[randomInt(rng, starts.length)]) : null;
}

function climber(type) {
  const spot = getBot('random');
  return {
    id: `climb-${type}`,
    name: `Climber (${type})`,
    chooseStart: spot.chooseStart,
    chooseAction(state, seat, rng) {
      const view = buildBoardView(state);
      const raise = raising(state, seat, type, rng);
      if (raise) return raise;
      const beacons = state.beacons.tiers.reduce((sum, slot) => sum + slot.tokensRemaining, 0);
      const sizes = new Map();
      const size = (id) => {
        if (!sizes.has(id)) sizes.set(id, settlementSize(state, id, view));
        return sizes.get(id);
      };
      const holds = (id) => state.buildings.some((b) => b.type === type
        && view.settlement[b.cells[0]] === view.settlementIndexById.get(id));
      const scores = legalScoreActions(state, seat, { view }).filter((a) => (
        beacons <= state.players.length + 1 || (holds(a.settlementId) && size(a.settlementId) >= 3)
      ));
      if (scores.length) {
        const buried = (a) => state.buildings.find((b) => b.id === a.coveredBuildingId).type;
        return scores[bestOf(scores, rng, (a) => (holds(a.settlementId) ? 1000 : 0)
          + size(a.settlementId) * 100 + a.tier * 10
          - (buried(a) === type ? 50 : 0) - a.payment.cardIds.length)];
      }
      return walkTurn(state, seat, {
        choose: (node) => {
          if (node.name === 'action') {
            const play = node.options.indexOf('playCard');
            return play >= 0 ? play : randomInt(rng, node.options.length);
          }
          if (node.name === 'first') {
            return bestOf(node.options, rng, (group) => {
              const { first } = group[0];
              const joined = node.ctx.view.settlements[first.settlementIndex];
              return (first.type === type ? 10 : 0) + (joined ? joined.buildingCount : 0);
            });
          }
          return randomInt(rng, node.options.length);
        },
      }).action;
    },
  };
}

// A harder version: the same climb, then everything else as Sharp would do it.
function sharpClimber(type) {
  const sharp = getBot('sharp');
  return {
    id: `climbsharp-${type}`,
    name: `Climber (${type}), then Sharp`,
    chooseStart: sharp.chooseStart,
    chooseAction(state, seat, rng) {
      const raise = raising(state, seat, type, rng);
      if (raise) return raise;
      return sharp.chooseAction(state, seat, rng);
    },
  };
}

export const climbers = Object.fromEntries(['alcazar', 'aqueduct', 'cathedral'].flatMap((type) => [
  [`climb-${type}`, climber(type)],
  [`climbsharp-${type}`, sharpClimber(type)],
]));
