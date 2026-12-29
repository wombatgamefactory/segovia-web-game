// The five beacon cards. `bonus` is read by the rules engine; `each` and `vp`
// let the screens describe the sum.

import { BEACON_BONUS_EVALUATORS, TOWER_TYPE_INDEX } from '../engine/game.js';

// Rival settlements with a building touching a building of this settlement.
// Towers do not count on either side. Added to the engine's own list, so that
// every scoring, on the real game or on a copy, pays the same.
BEACON_BONUS_EVALUATORS.perRivalSettlementByBuildings = ({ view, playerId, buildings }, { vp }) => {
  const rivals = new Set();
  for (const cell of buildings.flatMap((building) => building.cells)) {
    for (let side = 0; side < 4; side += 1) {
      const next = view.nbr[cell * 4 + side];
      if (next < 0 || view.owner[next] < 0 || view.owner[next] === playerId) continue;
      if (view.kind[next] !== TOWER_TYPE_INDEX) rivals.add(view.settlement[next]);
    }
  }
  return { vp: vp * rivals.size };
};

export const BEACON_CARDS = [
  {
    id: 'watchfire',
    tier: 1,
    name: 'Watchfire',
    vp: 3,
    each: null,
    text: 'Scores 3 points.',
    bonus: { kind: 'flat', vp: 3 },
  },
  {
    id: 'resource-access',
    tier: 2,
    name: 'Resource Access',
    vp: 3,
    each: ['resource token', 'resource tokens'],
    text: 'Scores 3 points for each resource token touching this settlement, face up or flipped.',
    bonus: { kind: 'perAdjacentResource', vp: 3 },
  },
  {
    id: 'rival-proximity',
    tier: 3,
    name: 'Rival Proximity',
    vp: 4,
    each: ['rival settlement', 'rival settlements'],
    text: '4 for each rival settlement whose buildings touch yours.',
    bonus: { kind: 'perRivalSettlementByBuildings', vp: 4 },
  },
  {
    id: 'architectural-diversity',
    tier: 4,
    name: 'Architectural Diversity',
    vp: 4,
    each: ['building type', 'building types'],
    text: 'Scores 4 points for each different building type in this settlement, buried or not.',
    bonus: { kind: 'perDistinctType', vp: 4 },
  },
  {
    id: 'grand-structures',
    tier: 5,
    name: 'Grand Structures',
    vp: 7,
    each: ['large building', 'large buildings'],
    text: 'Scores 7 points for each Alcázar, Aqueduct or Cathedral in this settlement, buried or not.',
    bonus: { kind: 'perBuildingType', vp: 7, types: ['alcazar', 'aqueduct', 'cathedral'] },
  },
];

export function beaconCard(id) {
  return BEACON_CARDS.find((card) => card.id === id) ?? null;
}
