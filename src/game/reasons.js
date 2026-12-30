// Why something is not allowed, as { code, text, cells }. `cells` lists board
// squares worth pointing at. The engine decides; this file only words it, and
// always names the first broken rule in rulebook order.

import {
  REJECT,
  TOWER_TYPE_INDEX,
  TYPE_INDEX,
  coverableBuildings,
  isCardPlayable,
  legalPlacements,
  legalSquareTowerSquares,
  legalTowerPlacements,
  placementCells,
  qualifyingTiers,
  rejectionOnView,
  scorePaymentOptions,
  settlementBuildingsByIndex,
  squareTowerRejectionOnView,
  towerRejectionOnView,
  typesFromMask,
} from '../engine/game.js';
import { BUILDING_IDS } from '../engine/rules.js';
import { aBuilding, count, list, nameOf, pluralOf, who } from './text.js';

const reason = (code, text, cells = []) => ({ code, text, cells });

function neighbours(view, cell) {
  const out = [];
  for (let d = 0; d < 4; d += 1) {
    const n = view.nbr[cell * 4 + d];
    if (n >= 0) out.push(n);
  }
  return out;
}

function around(view, cells) {
  return [...new Set(cells.flatMap((cell) => neighbours(view, cell)))].filter(
    (cell) => !cells.includes(cell),
  );
}

function occupantName(state, view, cell) {
  const kind = view.kind[cell];
  const owner = view.owner[cell];
  if (owner < 0) return 'A resource token';
  const { you, name } = who(state, owner);
  const thing = kind === TOWER_TYPE_INDEX ? 'tower' : nameOf(BUILDING_IDS[kind]);
  return `${you ? 'Your' : `${name}’s`} ${thing}`;
}

function occupied(state, view, cells) {
  const taken = cells.filter((cell) => view.kind[cell] !== -1);
  return reason(REJECT.occupied, `${occupantName(state, view, taken[0])} is already there.`, taken);
}

export function placementReason(state, view, seat, type, rotation, x, y) {
  const cells = placementCells(state.board, type, rotation, x, y);
  if (!cells) return reason(REJECT.offBoard, 'That runs off the edge of the board.');
  const { reason: code } = rejectionOnView(view, seat, TYPE_INDEX[type], cells);
  if (!code) return null;
  const near = around(view, cells);
  const mine = near.filter((cell) => view.owner[cell] === seat);
  switch (code) {
    case REJECT.noStock:
      return reason(code, `You have no ${pluralOf(type)} left.`);
    case REJECT.occupied:
      return occupied(state, view, cells);
    case REJECT.suguru: {
      const same = near.filter((cell) => view.kind[cell] === TYPE_INDEX[type]);
      return reason(
        code,
        `Two ${pluralOf(type)} may never touch, whoever owns them. `
          + `${occupantName(state, view, same[0])} is next to this.`,
        same,
      );
    }
    case REJECT.noSettlement:
      return reason(code, 'A building must touch one of your settlements. This touches none.');
    case REJECT.twoSettlements:
      return reason(code, 'This touches two of your settlements. A building may touch only one.', mine);
    case REJECT.settlementLocked:
      return reason(code, 'That settlement has been scored. It takes no more buildings.', mine);
    case REJECT.typeInSettlement:
      return reason(code, `That settlement already has ${aBuilding(type)}. It may hold one of each type.`, mine);
    default:
      return reason(code, 'That settlement is full.', mine);
  }
}

export function secondWontFit(second) {
  return reason(
    'secondWontFit',
    `The ${nameOf(second)} would then have nowhere to go. You must be able to place both.`,
  );
}

// Asks the engine about one founding rule at a time, so the first broken rule
// in rulebook order can be named.
function foundingBreaks(view, seat, cell, rule) {
  const kept = view.options.founding;
  view.options.founding = {
    ...kept,
    requiresRivalContact: kept.requiresRivalContact && rule === 'requiresRivalContact',
    towersObeySuguru: kept.towersObeySuguru && rule === 'towersObeySuguru',
    ownBuildingContactForbidden:
      kept.ownBuildingContactForbidden && rule === 'ownBuildingContactForbidden',
  };
  try {
    return towerRejectionOnView(view, seat, cell) !== null;
  } finally {
    view.options.founding = kept;
  }
}

export function towerReason(state, view, seat, cell) {
  const code = towerRejectionOnView(view, seat, cell);
  if (!code) return null;
  if (code === REJECT.noTowerStock) return reason(code, 'You have no round towers left.');
  if (code === REJECT.occupied) return occupied(state, view, [cell]);
  const near = neighbours(view, cell);
  if (foundingBreaks(view, seat, cell, 'requiresRivalContact')) {
    return reason(
      REJECT.towerNoRivalContact,
      'A new settlement must touch a rival building. This square touches none.',
    );
  }
  if (foundingBreaks(view, seat, cell, 'towersObeySuguru')) {
    return reason(
      REJECT.towerAdjacentTower,
      'Two towers may never touch.',
      near.filter((n) => view.kind[n] === TOWER_TYPE_INDEX),
    );
  }
  return reason(
    REJECT.towerOwnBuildingContact,
    'A new settlement may not touch your own buildings.',
    near.filter((n) => view.owner[n] === seat),
  );
}

export function towerBlocksBuilding(type) {
  return reason('buildingWontFit', `With a tower here, the ${nameOf(type)} would not fit beside it.`);
}

export function mustJoinTower(type) {
  return reason('notAtNewTower', `The ${nameOf(type)} must touch your new tower.`);
}

/** Why no settlement can be started at all, or null. */
export function noStartReason(state, view, seat) {
  if (state.players[seat].towersRemaining <= 0) return reason('noTowerStock', 'You have no round towers left.');
  if (!legalTowerPlacements(state, seat, { view, limit: 1 }).length) {
    return reason('noFoundingSquare', 'There is no free square for a new tower.');
  }
  return null;
}

/** For a card, or one type on it, that fits beside no new tower. */
export function startWontFit(types) {
  return short(reason(
    'buildingWontFit',
    `There is no room for ${list(types.map(aBuilding), 'or')} beside a new tower.`,
  ), 'no room by a new tower');
}

export function squareTowerReason(state, view, seat, cell, settlementIndex) {
  const code = squareTowerRejectionOnView(view, seat, cell, settlementIndex, {
    exactlyOneSettlement: state.config.scoring.squareTowerJoinsExactlyOneSettlement !== false,
  });
  if (!code) return null;
  if (code === REJECT.occupied) return occupied(state, view, [cell]);
  const near = neighbours(view, cell);
  if (!near.some((n) => view.settlement[n] === settlementIndex)) {
    return reason(
      REJECT.squareTowerNotAdjacent,
      'The square tower must touch the settlement you are scoring.',
    );
  }
  if (code === REJECT.towerAdjacentTower) {
    return reason(
      code,
      'Two towers may never touch.',
      near.filter((n) => view.kind[n] === TOWER_TYPE_INDEX),
    );
  }
  return reason(
    code,
    'This would touch another of your settlements.',
    near.filter((n) => view.owner[n] === seat && view.settlement[n] !== settlementIndex),
  );
}

/** For a card whose two buildings do not both fit in the settlements you have. */
export function cardReason(state, view, seat, card) {
  if (isCardPlayable(state, seat, card, { view })) return null;
  const stock = state.players[seat].piecesRemaining;
  for (const type of [card.first, card.second]) {
    if (stock[type] <= 0) return short(reason(REJECT.noStock, `You have no ${pluralOf(type)} left.`), `no ${pluralOf(type)} left`);
  }
  if (!legalPlacements(state, seat, card.first, { view, limit: 1 }).length) {
    return noRoom(state, view, seat, card.first, 'firstWontFit');
  }
  // The second may still fit once the first is down, so only a rule the first
  // cannot lift is named for it alone.
  if (state.settlements.every((one) => one.ownerId !== seat
    || view.settlements[view.settlementIndexById.get(one.id)].locked
    || view.settlements[view.settlementIndexById.get(one.id)].typeMask & (1 << TYPE_INDEX[card.second]))) {
    return noRoom(state, view, seat, card.second, 'secondWontFit');
  }
  const taken = state.settlements.some((one) => one.ownerId === seat
    && view.settlements[view.settlementIndexById.get(one.id)].typeMask & (1 << TYPE_INDEX[card.second]));
  return short(reason(
    'secondWontFit',
    `The ${nameOf(card.first)} fits, but then the ${nameOf(card.second)} has nowhere to go.`
      + (taken ? ' A settlement holds one of each building.' : ''),
  ), 'no room for both');
}

// `short` is the few words that go on the card itself.
const short = (why, words) => ({ ...why, short: words });

// Names the rule that leaves a building type with nowhere to go.
function noRoom(state, view, seat, type, code) {
  const mine = state.settlements.filter((one) => one.ownerId === seat).map((one) => view.settlements[view.settlementIndexById.get(one.id)]);
  const open = mine.filter((one) => !one.locked);
  if (!open.length) {
    return short(reason(code, 'All your settlements have been scored, so they take no more buildings.'), 'all settlements scored');
  }
  if (open.every((one) => one.typeMask & (1 << TYPE_INDEX[type]))) {
    return short(reason(
      code,
      open.length === 1
        ? `Your open settlement already has ${aBuilding(type)}.`
        : `Each of your open settlements already has ${aBuilding(type)}.`,
    ), `already has ${aBuilding(type)}`);
  }
  // Otherwise: is it the rule that two of a kind never touch?
  let alike = false;
  for (let y = 0; y < state.board.height && !alike; y += 1) {
    for (let x = 0; x < state.board.width && !alike; x += 1) {
      for (const rotation of [0, 90]) {
        const cells = placementCells(state.board, type, rotation, x, y);
        if (cells && rejectionOnView(view, seat, TYPE_INDEX[type], cells).reason === REJECT.suguru) alike = true;
      }
    }
  }
  return short(reason(
    code,
    alike
      ? `There is no room for the ${nameOf(type)}: two ${pluralOf(type)} may never touch.`
      : `There is no free room for the ${nameOf(type)} beside your open settlements.`,
  ), `no room for the ${nameOf(type)}`);
}

/** The first thing that stops this settlement from being scored now, or null. */
export function settlementReason(state, view, seat, settlementId) {
  const index = view.settlementIndexById.get(settlementId);
  const summary = view.settlements[index];
  if (summary.locked) return reason('settlementLocked', 'This settlement has already been scored.');
  const size = summary.buildingCount;
  if (size === 0) return reason('settlementEmpty', 'This settlement has no buildings yet.');
  if (!qualifyingTiers(state, size).length) {
    const least = Math.min(
      ...state.beacons.tiers.filter((t) => t.tokensRemaining > 0).map((t) => t.minSettlementSize),
    );
    return reason(
      'settlementTooSmall',
      `This settlement has ${count(size, 'building')}. The beacons left need at least ${least}.`,
    );
  }
  if (!legalSquareTowerSquares(state, seat, index, { view, limit: 1 }).length) {
    return reason('noSquareTowerSquare', 'There is no free square for its square tower.');
  }
  if (!scorePaymentOptions(state, seat, typesFromMask(summary.typeMask)).length) {
    return reason('noPayment', 'You have no card showing a building in this settlement.');
  }
  return null;
}

export function beaconReason(slot, size) {
  if (slot.tokensRemaining <= 0) return reason('tierEmpty', 'There are no beacons left on this card.');
  if (slot.minSettlementSize > size) {
    return reason(
      'settlementTooSmall',
      `This card needs ${count(slot.minSettlementSize, 'building')}. The settlement has ${size}.`,
    );
  }
  return null;
}

export function buryReason(building, payment) {
  if (coverableBuildings([building], payment).length) return null;
  return reason(
    'buildingNotOnCard',
    `The card you are spending does not show ${aBuilding(building.type)}.`,
  );
}

export function buildingsOf(state, view, settlementId) {
  return settlementBuildingsByIndex(state, view, view.settlementIndexById.get(settlementId));
}

export { reason as makeReason };
