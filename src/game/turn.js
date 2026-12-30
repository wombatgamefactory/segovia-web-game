// A turn as a short run of small choices. Given the state and the choices made
// so far, `nextStep` says what to ask next and what may be answered.

import {
  applyToView,
  applyTowerToView,
  buildBoardView,
  cardShowsType,
  distinctRotations,
  legalPlacements,
  legalRestockActions,
  legalSquareTowerSquares,
  legalStarts,
  otherType,
  placementCells,
  TYPE_INDEX,
  undoFromView,
} from '../engine/game.js';
import { beaconCard } from './beacons.js';
import {
  beaconReason,
  buildingsOf,
  buryReason,
  cardReason,
  makeReason,
  mustJoinTower,
  noStartReason,
  placementReason,
  secondWontFit,
  settlementReason,
  squareTowerReason,
  startWontFit,
  towerBlocksBuilding,
  towerReason,
} from './reasons.js';
import { PROMPTS, cardName, list, nameOf } from './text.js';

export const ACTIONS = ['playCard', 'startSettlement', 'scoreSettlement', 'restock', 'discardPass'];

const ACTION_LABELS = {
  playCard: 'Play a card',
  startSettlement: 'Start a settlement',
  scoreSettlement: 'Score a settlement',
  restock: 'Restock your hand',
  discardPass: 'Discard a card',
};

const squareId = (x, y) => `${x},${y}`;
export const placementId = (x, y, rotation) => `${x},${y},${rotation}`;
const cardById = (state, seat, id) => state.players[seat].hand.find((card) => card.id === id);
const choice = (id, label, why, extra = {}) => ({ id, label, legal: !why, reason: why ?? null, ...extra });

/** The choices so far as one object: { action, card, build, tower, ... }. */
export function selectionOf(picks) {
  return Object.fromEntries(picks.map((pick) => [pick.step, pick.value]));
}

/** The board with the pieces chosen so far already standing on it. */
export function viewWith(state, seat, sel) {
  const view = buildBoardView(state);
  if (sel.tower) applyTowerToView(view, seat, sel.tower.y * view.width + sel.tower.x);
  if (sel.first) {
    applyToView(view, seat, TYPE_INDEX[sel.first.type], sel.first.cells, sel.first.settlementIndex);
  }
  return view;
}

/** Second placements still open after `first`, or whether there is at least one. */
function secondFits(state, view, seat, card, first) {
  const type = TYPE_INDEX[card.first];
  const had = (view.settlements[first.settlementIndex].typeMask & (1 << type)) !== 0;
  applyToView(view, seat, type, first.cells, first.settlementIndex);
  const fits = legalPlacements(state, seat, card.second, { view, limit: 1 }).length > 0;
  undoFromView(view, seat, type, first.cells, first.settlementIndex, had);
  return fits;
}

function cardStep(state, seat, view, sel) {
  const { hand } = state.players[seat];
  if (sel.action !== 'startSettlement') {
    const choices = hand.map((card) => choice(card.id, cardName(card), cardReason(state, view, seat, card), { card }));
    return { kind: 'list', prompt: PROMPTS.card(), choices };
  }
  const starts = legalStarts(state, seat, { view });
  const none = noStartReason(state, view, seat);
  const choices = hand.map((card) => choice(
    card.id,
    cardName(card),
    starts.some((one) => one.card.id === card.id) ? null : none ?? startWontFit([card.first, card.second]),
    { card },
  ));
  return { kind: 'list', prompt: PROMPTS.startCard(), choices };
}

/**
 * The hand with what each card can do. Before an action is chosen a card is
 * legal if it can be played or can start a settlement; `startOnly` marks one
 * that can only start, and `why` says what stops it being played.
 */
export function cardChoices(state, seat, action) {
  const view = buildBoardView(state);
  const plays = cardStep(state, seat, view, { action }).choices;
  if (action) return plays;
  const starts = cardStep(state, seat, view, { action: 'startSettlement' }).choices;
  return plays.map((one, i) => ({
    ...one,
    legal: one.legal || starts[i].legal,
    reason: starts[i].legal ? null : one.reason,
    startOnly: !one.legal && starts[i].legal,
    why: one.reason,
  }));
}

const startsWith = (state, seat, view, sel, type) => legalStarts(state, seat, { view })
  .filter((one) => one.card.id === sel.card && one.placement.type === type);

/** Which building goes down. The other one goes up. */
function buildStep(state, seat, view, sel) {
  const card = cardById(state, seat, sel.card);
  const types = [card.first, card.second];
  const choices = types.map((type) => {
    const raises = otherType(card, type);
    const at = state.players[seat].tracks[raises];
    const curve = state.config.tracks.curves[raises];
    const up = at + 1 < curve.length ? `${nameOf(raises)} goes from ${curve[at]} to ${curve[at + 1]}` : `${nameOf(raises)} is already at the top`;
    return choice(
      type,
      `Build the ${nameOf(type)}. ${up}.`,
      startsWith(state, seat, view, sel, type).length ? null : startWontFit([type]),
      { type, raises, from: curve[at], to: curve[at + 1] ?? null },
    );
  });
  const step = { kind: 'list', prompt: PROMPTS.build(), choices };
  const open = choices.filter((one) => one.legal);
  return open.length === 1
    ? { ...step, auto: open[0].id, note: `Only the ${nameOf(open[0].type)} fits beside a new tower, so the ${nameOf(open[0].raises)} is the one that goes up.` }
    : step;
}

function towerStep(state, seat, view, sel) {
  const spots = new Map(startsWith(state, seat, view, sel, sel.build).map(({ spot }) => [spot.cell, spot]));
  const choices = [...spots.values()].map((spot) =>
    choice(squareId(spot.x, spot.y), 'Round tower', null, { x: spot.x, y: spot.y, cells: [spot.cell] }));
  return { kind: 'board', piece: { kind: 'tower', shape: 'round' }, prompt: PROMPTS.tower(), choices };
}

function placementChoice(placement) {
  const { x, y, rotation, cells, settlementId, settlementIndex, type } = placement;
  return choice(placementId(x, y, rotation), nameOf(type), null, {
    type, x, y, rotation, cells, settlementId, settlementIndex,
  });
}

function buildingStep(which) {
  return (state, seat, view, sel) => {
    const card = cardById(state, seat, sel.card);
    const starting = sel.action === 'startSettlement';
    const type = starting ? sel.build : card[which];
    let placements = legalPlacements(state, seat, type, { view });
    if (starting) {
      // The new tower is the last one put on the board.
      placements = placements.filter((one) => one.settlementIndex === view.settlements.length - 1);
    } else if (which === 'first') {
      placements = placements.filter((one) => secondFits(state, view, seat, card, one));
    }
    return {
      kind: 'board',
      piece: { kind: 'building', type, rotations: distinctRotations(type) },
      prompt: starting ? PROMPTS.startBuilding({ type }) : PROMPTS[which]({ type }),
      choices: placements.map(placementChoice),
    };
  };
}

/** Single cards and pairs. `test(cards)` returns a reason or null. */
function paymentChoices(state, seat, test) {
  const { hand } = state.players[seat];
  const sets = hand.map((card) => [card]);
  for (let i = 0; i < hand.length; i += 1) {
    for (let j = i + 1; j < hand.length; j += 1) sets.push([hand[i], hand[j]]);
  }
  return sets.map((cards) =>
    choice(
      cards.map((card) => card.id).join('+'),
      cards.map(cardName).join(' and '),
      test(cards),
      { cards, pair: cards.length === 2 },
    ));
}

function settlementStep(state, seat, view) {
  const own = state.settlements.filter((one) => one.ownerId === seat);
  return {
    kind: 'settlement',
    prompt: PROMPTS.settlement(),
    choices: own.map((record) => {
      const buildings = buildingsOf(state, view, record.id);
      const index = view.settlementIndexById.get(record.id);
      const cells = [];
      for (let cell = 0; cell < view.size; cell += 1) if (view.settlement[cell] === index) cells.push(cell);
      const label = buildings.length
        ? `Settlement with ${list(buildings.map((b) => nameOf(b.type)))}`
        : 'Settlement with no buildings';
      return choice(record.id, label, settlementReason(state, view, seat, record.id), {
        settlementId: record.id,
        cells,
        buildings: buildings.map((b) => ({ id: b.id, type: b.type })),
      });
    }),
  };
}

function payScoreStep(state, seat, view, sel) {
  const types = buildingsOf(state, view, sel.settlement).map((b) => b.type);
  return {
    kind: 'list',
    prompt: PROMPTS.payScore(),
    choices: paymentChoices(state, seat, (cards) =>
      (cards.length === 2 || types.some((type) => cardShowsType(cards[0], type))
        ? null
        : makeReason('typeNotOnCard', 'This card shows no building in the settlement. Any two cards also pay.'))),
  };
}

function beaconStep(state, seat, view, sel) {
  const size = buildingsOf(state, view, sel.settlement).length;
  return {
    kind: 'beacon',
    prompt: PROMPTS.beacon(),
    choices: state.beacons.tiers.map((slot) => {
      const card = beaconCard(slot.cardId);
      return choice(String(slot.tier), card.name, beaconReason(slot, size), {
        tier: slot.tier, cardId: slot.cardId, text: card.text, tokensLeft: slot.tokensRemaining,
      });
    }),
  };
}

function scorePayment(state, seat, view, sel) {
  const cardIds = sel.payment.split('+');
  const buildings = buildingsOf(state, view, sel.settlement);
  if (cardIds.length === 2) {
    const types = buildings.map((b) => b.type);
    return { cardIds, type: null, converted: true, coverableTypes: types };
  }
  const card = cardById(state, seat, cardIds[0]);
  const coverableTypes = [card.first, card.second].filter((type) => buildings.some((b) => b.type === type));
  return { cardIds, type: null, converted: false, coverableTypes };
}

function buryStep(state, seat, view, sel) {
  const payment = scorePayment(state, seat, view, sel);
  return {
    kind: 'building',
    prompt: PROMPTS.bury(),
    choices: buildingsOf(state, view, sel.settlement).map((building) =>
      choice(building.id, nameOf(building.type), buryReason(building, payment), {
        buildingId: building.id, type: building.type, cells: building.cells,
      })),
  };
}

function squareTowerStep(state, seat, view, sel) {
  const index = view.settlementIndexById.get(sel.settlement);
  return {
    kind: 'board',
    piece: { kind: 'tower', shape: 'square' },
    prompt: PROMPTS.squareTower(),
    choices: legalSquareTowerSquares(state, seat, index, { view }).map((spot) =>
      choice(squareId(spot.x, spot.y), 'Square tower', null, { x: spot.x, y: spot.y, cells: [spot.cell] })),
  };
}

/** Every set of cards that may go back. Its id is their ids, or 'none'. */
function restockStep(state, seat) {
  const { hand } = state.players[seat];
  return {
    kind: 'list',
    prompt: PROMPTS.restock(),
    choices: legalRestockActions(state, seat).map(({ cardIds }) => {
      const cards = cardIds.map((id) => cardById(state, seat, id));
      const draws = Math.min(state.config.hand.drawTo - hand.length + cards.length, state.deck.length);
      const label = cards.length ? `Discard ${list(cards.map(cardName))}. Draw ${draws}.` : `Keep every card. Draw ${draws}.`;
      return choice(cardIds.join('+') || 'none', label, null, { cards, draws });
    }),
  };
}

function discardStep(state, seat) {
  return {
    kind: 'list',
    prompt: PROMPTS.discard(),
    choices: state.players[seat].hand.map((card) => choice(card.id, cardName(card), null, { card })),
  };
}

const AS_ONE = {
  settlementEmpty: 'None of your open settlements has a building yet.',
  noSquareTowerSquare: 'None of your open settlements has a free square for its square tower.',
  noPayment: 'You have no card showing a building in any of your open settlements.',
};

// Why Score is closed, naming the settlement meant or speaking of them all.
function noScoreReason(open, largest) {
  const { code, text } = largest.reason;
  if (open.length === 1 && code === 'settlementEmpty') return makeReason(code, 'Your new settlement has no buildings yet.');
  const name = largest.buildings.length
    ? `settlement with ${list(largest.buildings.map((b) => `the ${nameOf(b.type)}`))}`
    : 'settlement with no buildings';
  if (open.length === 1) return makeReason(code, text.replace('This settlement', `Your ${name}`).replace('this settlement', `your ${name}`));
  if (open.every((one) => one.reason.code === code)) {
    if (AS_ONE[code]) return makeReason(code, AS_ONE[code]);
    const least = /need at least (\d+)/.exec(text)?.[1];
    if (least) return makeReason(code, `None of your settlements can score yet: each needs at least ${least} buildings.`);
  }
  const about = text.replace('This settlement', 'It').replace('this settlement', 'it').replace('its square', 'its square');
  return makeReason(code, `None of your settlements can score yet. Your ${name}: ${about}`);
}

/** Which of the actions are open, with the reason for each that is not. */
export function actionChoices(state, seat, view = buildBoardView(state)) {
  const { hand } = state.players[seat];
  const empty = hand.length ? null : makeReason('noCards', 'You have no cards left.');
  const why = {};

  why.playCard = empty
    ?? (cardStep(state, seat, view, {}).choices.some((one) => one.legal)
      ? null
      : makeReason('noCardFits', 'None of your cards fits. You must be able to place both buildings.'));

  why.startSettlement = empty ?? noStartReason(state, view, seat)
    ?? (legalStarts(state, seat, { view, limit: 1 }).length
      ? null
      : makeReason('noCardFits', 'None of your buildings would fit beside a new tower.'));

  why.scoreSettlement = empty;
  if (!empty) {
    const open = settlementStep(state, seat, view).choices.filter(
      (one) => one.reason?.code !== 'settlementLocked',
    );
    if (!open.some((one) => one.legal)) {
      const largest = open.slice().sort((a, b) => b.buildings.length - a.buildings.length)[0];
      why.scoreSettlement = largest
        ? noScoreReason(open, largest)
        : makeReason('noOpenSettlement', 'All your settlements have been scored.');
    }
  }

  why.restock = legalRestockActions(state, seat).length ? null : makeReason('deckEmpty', 'The deck is empty.');

  const possible = ACTIONS.some((id) => id !== 'discardPass' && !why[id]);
  why.discardPass = possible
    ? makeReason('otherActionPossible', 'You may only discard when no other action is possible.')
    : null;

  return ACTIONS.map((id) =>
    choice(id, id === 'discardPass' && empty ? 'Pass' : ACTION_LABELS[id], why[id]));
}

function actionStep(state, seat, view) {
  return { kind: 'list', prompt: PROMPTS.action(), choices: actionChoices(state, seat, view) };
}

function nextName(state, seat, sel) {
  switch (sel.action) {
    case undefined:
      return 'action';
    case 'playCard':
      return ['card', 'first', 'second'].find((name) => sel[name] === undefined) ?? 'confirm';
    case 'startSettlement':
      return ['card', 'build', 'tower', 'first'].find((name) => sel[name] === undefined) ?? 'confirm';
    case 'restock':
      return sel.restock === undefined ? 'restock' : 'confirm';
    case 'scoreSettlement':
      return ['settlement', 'payment', 'beacon', 'bury', 'squareTower']
        .find((name) => sel[name] === undefined) ?? 'confirm';
    default:
      return state.players[seat].hand.length && sel.discard === undefined ? 'discard' : 'confirm';
  }
}

const BUILDERS = {
  action: actionStep,
  card: cardStep,
  build: buildStep,
  tower: towerStep,
  first: buildingStep('first'),
  second: buildingStep('second'),
  settlement: settlementStep,
  payment: payScoreStep,
  beacon: beaconStep,
  bury: buryStep,
  squareTower: squareTowerStep,
  restock: restockStep,
  discard: discardStep,
  confirm: (state, seat, view, sel) => ({
    kind: 'confirm',
    prompt: sel.action === 'discardPass' && !state.players[seat].hand.length
      ? PROMPTS.pass()
      : PROMPTS.confirm(),
    choices: [],
  }),
};

export function nextStep(state, seat, picks) {
  const sel = selectionOf(picks);
  const name = nextName(state, seat, sel);
  const view = viewWith(state, seat, sel);
  return { name, ...BUILDERS[name](state, seat, view, sel) };
}

/** What a pick stores: board picks keep their squares, others keep their id. */
export function pickValue(name, picked) {
  if (name === 'tower' || name === 'squareTower') return { x: picked.x, y: picked.y };
  if (name === 'first' || name === 'second') {
    const { type, x, y, rotation, cells, settlementId, settlementIndex } = picked;
    return { type, x, y, rotation, cells, settlementId, settlementIndex };
  }
  return picked.id;
}

/** Judges any square for the current board step, legal or not. */
export function probeSquare(state, seat, picks, step, x, y, rotation, snap) {
  const sel = selectionOf(picks);
  const view = viewWith(state, seat, sel);
  const inside = x >= 0 && y >= 0 && x < view.width && y < view.height;
  const cell = y * view.width + x;

  if (step.piece.kind === 'tower') {
    const piece = { ...step.piece, x, y, cells: inside ? [cell] : [] };
    if (!inside) {
      return { legal: false, choice: null, piece, reason: makeReason('offBoard', 'That is off the board.') };
    }
    const found = step.choices.find((one) => one.x === x && one.y === y) ?? null;
    if (found) return { legal: true, choice: found, piece, reason: null };
    const why = step.name === 'tower'
      ? towerReason(state, view, seat, cell) ?? towerBlocksBuilding(sel.build)
      : squareTowerReason(state, view, seat, cell, view.settlementIndexById.get(sel.settlement));
    return { legal: false, choice: null, piece, reason: why };
  }

  const { type, rotations } = step.piece;
  const turned = rotations.includes(rotation) ? rotation : rotations[0];
  const exact = step.choices.find((one) => one.x === x && one.y === y && one.rotation === turned);
  const covering = step.choices.filter((one) => one.cells.includes(cell));
  const nearest = snap && inside && covering
    .filter((one) => one.rotation === turned)
    .sort((a, b) => Math.abs(a.x - x) + Math.abs(a.y - y) - Math.abs(b.x - x) - Math.abs(b.y - y))[0];
  const found = exact ?? (nearest || null);
  if (found) {
    return {
      legal: true,
      choice: found,
      piece: { kind: 'building', type, x: found.x, y: found.y, rotation: turned, cells: found.cells },
      reason: null,
    };
  }

  const cells = placementCells(state.board, type, turned, x, y) ?? (inside ? [cell] : []);
  const why = placementReason(state, view, seat, type, turned, x, y)
    ?? (sel.action === 'startSettlement' ? mustJoinTower(type) : secondWontFit(cardById(state, seat, sel.card).second));
  const turnHelps = inside && covering.length > 0
    && covering.every((one) => one.rotation !== turned);
  return {
    legal: false,
    choice: null,
    piece: { kind: 'building', type, x, y, rotation: turned, cells },
    reason: turnHelps ? { ...why, text: `${why.text} It fits here if you rotate it.` } : why,
    turnHelps,
  };
}

/** The finished turn in the form the engine takes. */
export function toAction(state, seat, picks) {
  const sel = selectionOf(picks);
  const view = buildBoardView(state);
  const place = ({ type, rotation, x, y }) => ({ type, rotation, x, y });
  switch (sel.action) {
    case 'playCard':
      return {
        kind: 'playCard',
        cardId: sel.card,
        first: place(sel.first),
        second: place(sel.second),
        found: null,
      };
    case 'startSettlement':
      return { kind: 'startSettlement', cardId: sel.card, tower: { ...sel.tower }, building: place(sel.first) };
    case 'restock':
      return { kind: 'restock', cardIds: sel.restock === 'none' ? [] : sel.restock.split('+') };
    case 'scoreSettlement': {
      const payment = scorePayment(state, seat, view, sel);
      if (payment.converted) {
        payment.type = state.buildings.find((b) => b.id === sel.bury).type;
        payment.coverableTypes = [payment.type];
      }
      return {
        kind: 'scoreSettlement',
        settlementId: sel.settlement,
        tier: Number(sel.beacon),
        payment,
        coveredBuildingId: sel.bury,
        squareTower: { ...sel.squareTower },
        trackChoice: null,
      };
    }
    default:
      return { kind: 'discardPass', cardId: sel.discard ?? null };
  }
}
