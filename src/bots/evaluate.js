// What a position is worth to a bot. A settlement is worth what a scoring would
// pay for it today (buildings, tokens and beacon card) plus something for the
// room it still has to grow. Unscored settlements pay nothing at the end, so
// only as many as there are likely to be beacons for count in full.

import {
  TOWER_TYPE_INDEX,
  TYPE_INDEX,
  applyToView,
  applyTowerToView,
  buildBoardView,
  evaluateBeaconBonus,
  rejectionOnView,
  undoFromView,
  undoTowerFromView,
} from '../engine/game.js';
import { BUILDING_IDS, footprintCells } from '../engine/rules.js';
import '../game/beacons.js'; // registers the bonus used by one of the beacon cards

const EMPTY = -1;

/** A working copy of the board on which pieces can be tried and taken off again. */
export function createModel(state, me, weights) {
  const view = buildBoardView(state);
  const sets = view.settlements.map((record) => ({
    owner: record.ownerId, locked: record.locked, cells: [], buildings: [],
  }));
  for (let cell = 0; cell < view.size; cell += 1) {
    const index = view.settlement[cell];
    if (index >= 0) sets[index].cells.push(cell);
  }
  for (const building of state.buildings) {
    const index = view.settlement[building.cells[0]];
    if (index >= 0) sets[index].buildings.push({ type: building.type, cells: building.cells });
  }
  const tokens = new Map();
  for (const token of state.resources) {
    tokens.set(token.y * view.width + token.x, token.flipped ? state.config.resources.flippedValue : token.value);
  }
  return {
    state,
    view,
    sets,
    tokens,
    me,
    weights,
    curves: state.config.tracks.curves,
    tracks: state.players.map((player) => ({ ...player.tracks })),
    tiers: state.beacons.tiers.map((slot) => ({ ...slot })),
    beaconsLeft: state.beacons.tiers.reduce((sum, slot) => sum + slot.tokensRemaining, 0),
    seen: new Int32Array(view.size),
    mark: 0,
  };
}

export const valueOfType = (model, player, type) => model.curves[type][model.tracks[player][type]];

/** Puts a legal placement on the board. Returns the function that takes it off. */
export function tryBuilding(model, player, play) {
  const { view } = model;
  const typeIndex = TYPE_INDEX[play.type];
  const index = play.settlementIndex;
  const set = model.sets[index];
  const hadType = (view.settlements[index].typeMask & (1 << typeIndex)) !== 0;
  applyToView(view, player, typeIndex, play.cells, index);
  set.buildings.push({ type: play.type, cells: play.cells });
  const before = set.cells.length;
  for (const cell of play.cells) set.cells.push(cell);
  return () => {
    set.cells.length = before;
    set.buildings.pop();
    undoFromView(view, player, typeIndex, play.cells, index, hadType);
  };
}

export function tryTower(model, player, cell) {
  applyTowerToView(model.view, player, cell);
  model.sets.push({ owner: player, locked: false, cells: [cell], buildings: [] });
  return () => {
    model.sets.pop();
    undoTowerFromView(model.view, player, cell);
  };
}

/** Calls `fn` once for each token touching any of `cells`. */
export function forTokens(model, cells, fn) {
  const { view, tokens, seen } = model;
  model.mark += 1;
  for (const cell of cells) {
    for (let side = 0; side < 4; side += 1) {
      const next = view.nbr[cell * 4 + side];
      if (next < 0 || seen[next] === model.mark) continue;
      seen[next] = model.mark;
      const value = tokens.get(next);
      if (value !== undefined) fn(value, next);
    }
  }
}

export function tokenSum(model, cells) {
  let sum = 0;
  forTokens(model, cells, (value) => { sum += value; });
  return sum;
}

export function beaconBonus(model, slot, set, cells) {
  return evaluateBeaconBonus(slot, {
    state: model.state,
    view: model.view,
    playerId: set.owner,
    buildings: set.buildings,
    cells,
  }).vp;
}

// Could a square tower still go beside this settlement? Once none can, none ever will.
function canEverScore(model, index) {
  const { view } = model;
  for (const cell of model.sets[index].cells) {
    for (let side = 0; side < 4; side += 1) {
      const next = view.nbr[cell * 4 + side];
      if (next < 0 || view.kind[next] !== EMPTY) continue;
      let fine = true;
      for (let other = 0; other < 4 && fine; other += 1) {
        const near = view.nbr[next * 4 + other];
        if (near < 0) continue;
        if (view.kind[near] === TOWER_TYPE_INDEX) fine = false;
        else if (view.owner[near] === model.sets[index].owner && view.settlement[near] !== index) fine = false;
      }
      if (fine) return true;
    }
  }
  return false;
}

// How freely a building of this type could still join, from 0 to 1.
function roomFor(model, index, type) {
  const { view } = model;
  const set = model.sets[index];
  const typeIndex = TYPE_INDEX[type];
  const wanted = model.weights.roomWanted;
  const rotations = type === 'veraCruz' || type === 'market' || type === 'alcazar' ? [0] : [0, 90];
  let found = 0;
  model.mark += 1;
  for (const source of set.cells) {
    for (let side = 0; side < 4; side += 1) {
      const next = view.nbr[source * 4 + side];
      if (next < 0 || view.kind[next] !== EMPTY || model.seen[next] === model.mark) continue;
      model.seen[next] = model.mark;
      if (fitsAt(model, set.owner, index, type, typeIndex, rotations, next)) {
        found += 1;
        if (found >= wanted) return 1;
      }
    }
  }
  return found / wanted;
}

function fitsAt(model, owner, index, type, typeIndex, rotations, cell) {
  const { view } = model;
  const x = cell % view.width;
  const y = (cell / view.width) | 0;
  for (const rotation of rotations) {
    const shape = footprintCells(type, rotation);
    for (const [ox, oy] of shape) {
      const cells = [];
      for (const [dx, dy] of shape) {
        const cx = x - ox + dx;
        const cy = y - oy + dy;
        if (cx < 0 || cy < 0 || cx >= view.width || cy >= view.height) break;
        cells.push(cy * view.width + cx);
      }
      if (cells.length !== shape.length) continue;
      const verdict = rejectionOnView(view, owner, typeIndex, cells);
      if (!verdict.reason && verdict.settlementIndex === index) return true;
    }
  }
  return false;
}

/** What one unscored settlement is worth. `detail` also measures its room to grow. */
export function settlementValue(model, index, detail) {
  const set = model.sets[index];
  const { weights, view } = model;
  const owner = set.owner;
  if (!canEverScore(model, index)) return 0;

  const size = set.buildings.length;
  let buildings = 0;
  let cheapest = Infinity;
  for (const building of set.buildings) {
    const value = valueOfType(model, owner, building.type);
    buildings += value;
    if (value < cheapest) cheapest = value;
  }
  let now = 0;
  if (size) {
    let bonus = 0;
    if (weights.beacon) {
      for (const slot of model.tiers) {
        if (slot.tokensRemaining > 0 && slot.minSettlementSize <= size) {
          bonus = Math.max(bonus, beaconBonus(model, slot, set, set.cells));
        }
      }
    }
    now = buildings - cheapest + tokenSum(model, set.cells) * weights.tokens + bonus * weights.beacon;
  }

  const gains = [];
  for (const type of BUILDING_IDS) {
    const typeIndex = TYPE_INDEX[type];
    if (view.settlements[index].typeMask & (1 << typeIndex)) continue;
    if (view.stock[owner][typeIndex] <= 0) continue;
    const room = detail ? roomFor(model, index, type) : 1;
    if (room > 0) gains.push(room * (valueOfType(model, owner, type) + weights.perBuilding));
  }
  gains.sort((a, b) => b - a);
  let growth = 0;
  let step = 1;
  for (const gain of gains) {
    growth += gain * step;
    step *= weights.growthDecay;
  }
  const time = Math.min(1, model.beaconsLeft / (model.state.players.length * weights.growthTime));
  return now * weights.ripe + growth * weights.growth * time;
}

/** The unscored worth of one player's side. */
export function potential(model, player, values, share) {
  const { weights } = model;
  const list = [];
  for (let index = 0; index < model.sets.length; index += 1) {
    const set = model.sets[index];
    if (set.owner === player && !set.locked) list.push(values[index]);
  }
  list.sort((a, b) => b - a);
  let sum = 0;
  for (let i = 0; i < list.length; i += 1) {
    const chance = Math.max(weights.spare, Math.min(1, share - i));
    sum += list[i] * chance * weights.discount;
  }
  // Higher track steps also pay on buildings not yet placed.
  const stock = model.view.stock[player];
  const uses = Math.max(0, Math.min(share, 3));
  for (const type of BUILDING_IDS) {
    const gain = valueOfType(model, player, type) - model.curves[type][0];
    if (gain > 0) sum += gain * uses * weights.track[type] * (stock[TYPE_INDEX[type]] > 0 ? 1 : 0.3);
  }
  return sum;
}

export const shareOf = (model) => model.beaconsLeft / model.state.players.length + model.weights.shareBias;

/**
 * My potential less the strongest rival's. `myShare` overrides how many more
 * scorings I can expect.
 */
export function judge(model, { detail = true, myShare = null } = {}) {
  const values = model.sets.map((set, index) => (set.locked ? 0 : settlementValue(model, index, detail)));
  const share = shareOf(model);
  const mine = potential(model, model.me, values, myShare ?? share);
  if (!model.weights.rival) return mine;
  let best = 0;
  let total = 0;
  for (let player = 0; player < model.state.players.length; player += 1) {
    if (player === model.me) continue;
    const theirs = potential(model, player, values, share);
    total += theirs;
    best = Math.max(best, theirs);
  }
  const rivals = model.state.players.length - 1;
  return mine - model.weights.rival * (best + total / rivals) / 2;
}
