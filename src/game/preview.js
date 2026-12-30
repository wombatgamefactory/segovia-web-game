// What a choice would do, found by playing it on a copy of the game.

import {
  adjacentResourceTokens,
  buildBoardView,
  cloneState,
  foundSettlement,
  otherType,
  placeBuilding,
  settlementCellLists,
  takeTurn,
  trackValue,
} from '../engine/game.js';
import { scoreLines } from './events.js';
import { settlementReason } from './reasons.js';
import { nextStep, pickValue, selectionOf, toAction, viewWith } from './turn.js';
import { count, nameOf, pluralOf } from './text.js';

/** Applies a whole turn to a copy. The original is untouched, even on failure. */
export function applyToCopy(state, action, stuck = false) {
  const next = cloneState(state);
  const copy = JSON.parse(JSON.stringify(action));
  const record = takeTurn(next, copy, { stuck });
  return { state: next, action: copy, record };
}

const withPick = (picks, step, chosen) => [...picks, { step, value: pickValue(step, chosen) }];

function tokensTouching(state, view, cells) {
  return adjacentResourceTokens(state, view, cells).map((t) => ({
    tokenId: t.id, x: t.x, y: t.y, kind: t.kind,
    vp: t.flipped ? state.config.resources.flippedValue : t.value,
  }));
}

function previewPlacing(state, seat, picks, stepName) {
  const sel = selectionOf(picks);
  const name = stepName === 'confirm' ? 'second' : stepName;
  const placed = sel[name];
  if (!placed) return null;
  const view = viewWith(state, seat, sel);
  const cells = placed.cells ?? [placed.y * view.width + placed.x];
  if (name === 'tower') {
    const tokens = tokensTouching(state, view, cells);
    return { kind: 'tower', cells, tokens, touching: tokens, text: 'A new settlement starts here.' };
  }
  const joined = view.settlements[placed.settlementIndex];
  const before = joined.buildingCount - (name === 'first' ? 1 : 0);
  const whole = settlementCellLists(view)[placed.settlementIndex];
  const already = new Set(tokensTouching(state, view, whole.filter((c) => !cells.includes(c))).map((t) => t.tokenId));
  const tokens = tokensTouching(state, view, cells).filter((t) => !already.has(t.tokenId));
  const touching = tokensTouching(state, view, whole);
  const size = before + 1;
  const newTokens = tokens.length
    ? ` It now touches ${count(tokens.length, 'more token')}, worth ${tokens.reduce((sum, t) => sum + t.vp, 0)}.`
    : '';
  return {
    kind: 'place',
    settlementId: placed.settlementId,
    size,
    cells,
    tokens,
    touching,
    value: trackValue(state, state.players[seat], placed.type),
    text: `This settlement will have ${count(size, 'building')}.${newTokens}`,
  };
}

/** The step a track would go up, or null when it is at the top. */
function previewRaise(state, seat, track) {
  const at = state.players[seat].tracks[track];
  const curve = state.config.tracks.curves[track];
  if (at + 1 >= curve.length) return null;
  const open = new Set(state.settlements.filter((s) => s.ownerId === seat && !s.locked).map((s) => s.id));
  const view = viewWith(state, seat, {});
  const affected = state.buildings.filter(
    (b) => b.ownerId === seat && b.type === track && open.has(view.settlements[view.settlement[b.cells[0]]].id),
  ).length;
  return {
    track,
    from: { step: at + 1, value: curve[at] },
    to: { step: at + 2, value: curve[at + 1] },
    affected,
    text: `Each ${nameOf(track)} will score ${curve[at + 1]} instead of ${curve[at]}. `
      + `You have ${affected} ${affected === 1 ? nameOf(track) : pluralOf(track)} in unscored settlements.`,
  };
}

/** Starting a settlement: the piece last placed, and `raise`, what goes up. */
function previewStart(state, seat, picks) {
  const sel = selectionOf(picks);
  if (!sel.build) return null;
  const card = state.players[seat].hand.find((one) => one.id === sel.card);
  const raise = previewRaise(state, seat, otherType(card, sel.build));
  const placed = previewPlacing(state, seat, picks, sel.first ? 'first' : 'tower')
    ?? { kind: 'build', text: '' };
  return { ...placed, raise, text: [placed.text, raise?.text].filter(Boolean).join(' ') };
}

// Fills in the choices not made yet with the best-paying ones. A building's
// track value does not depend on the beacon or the tower square, so the cheapest
// building to bury can be found first.
function bestFinish(state, seat, picks) {
  const player = state.players[seat];
  let options = [picks];
  for (let step = nextStep(state, seat, picks).name; step !== 'confirm';) {
    const grown = [];
    for (const partial of options) {
      let choices = nextStep(state, seat, partial).choices.filter((one) => one.legal);
      if (step === 'bury') {
        choices = [choices.reduce((low, one) =>
          (trackValue(state, player, one.type) < trackValue(state, player, low.type) ? one : low))];
      }
      for (const one of choices) grown.push(withPick(partial, step, one));
    }
    if (step === 'payment') {
      // Payments only differ in which building they let you bury.
      const cost = (partial) => Math.min(
        ...nextStep(state, seat, [...partial, { step: 'beacon', value: '1' }]).choices
          .filter((one) => one.legal).map((one) => trackValue(state, player, one.type)),
      );
      grown.sort((a, b) => cost(a) - cost(b));
      grown.length = 1;
    }
    options = grown;
    step = nextStep(state, seat, options[0]).name;
  }
  let best = null;
  for (const full of options) {
    const { action } = applyToCopy(state, toAction(state, seat, full));
    if (!best || action.result.total > best.total) best = { total: action.result.total, picks: full };
  }
  return best.picks;
}

function previewScore(state, seat, picks) {
  const sel = selectionOf(picks);
  if (!sel.settlement) return null;
  const exact = nextStep(state, seat, picks).name === 'confirm';
  const full = exact ? picks : bestFinish(state, seat, picks);
  const done = applyToCopy(state, toAction(state, seat, full));
  const { result } = done.action;
  return {
    kind: 'score',
    exact,
    assumed: full.slice(picks.length).map((pick) => pick.step),
    lines: scoreLines(done.state, sel.settlement, result),
    total: result.total,
    scoreBefore: state.players[seat].score,
    scoreAfter: done.state.players[seat].score,
    endsGame: done.state.gameOver,
    text: exact
      ? `This scores ${count(result.total, 'point')}.`
      : `This can score up to ${count(result.total, 'point')}.`,
  };
}

// The board as it would stand with the pieces chosen so far, for asking what
// each settlement would then score.
function withPieces(state, seat, sel) {
  if (!sel.tower && !sel.first) return state;
  const next = cloneState(state);
  const player = next.players[seat];
  if (sel.tower) foundSettlement(next, seat, sel.tower.x, sel.tower.y, { validate: false });
  for (const which of ['first', 'second']) {
    const put = sel[which];
    if (put) placeBuilding(next, seat, put.type, put.rotation, put.x, put.y);
  }
  if (sel.build && sel.first) {
    const raised = otherType(player.hand.find((one) => one.id === sel.card), sel.build);
    player.tracks[raised] = Math.min(player.tracks[raised] + 1, next.config.tracks.steps - 1);
  }
  // The card spent is replaced while the deck lasts, so the hand is as good as
  // it is now. With an empty deck it is simply gone.
  if (!next.deck.length) player.hand = player.hand.filter((one) => one.id !== sel.card);
  return next;
}

/**
 * For each of a player's unscored settlements: the most it could be scored for
 * now, with the cards in hand, or why it cannot be. Worked out exactly as the
 * Score steps work out their "up to".
 */
export function settlementWorth(state, seat, picks) {
  const board = withPieces(state, seat, selectionOf(picks));
  const view = buildBoardView(board);
  const cells = settlementCellLists(view);
  return board.settlements.filter((one) => one.ownerId === seat && !one.locked).map(({ id }) => {
    const reason = settlementReason(board, view, seat, id);
    let total = null;
    if (!reason) {
      const full = bestFinish(board, seat, [{ step: 'action', value: 'scoreSettlement' }, { step: 'settlement', value: id }]);
      total = applyToCopy(board, toAction(board, seat, full)).action.result.total;
    }
    return { settlementId: id, seat, cells: cells[view.settlementIndexById.get(id)], total, reason };
  });
}

/** Preview of the picks so far, plus one more choice if given. */
export function previewTurn(state, seat, picks, stepName, chosen) {
  const all = chosen ? withPick(picks, stepName, chosen) : picks;
  const sel = selectionOf(all);
  if (sel.action === 'playCard') {
    const last = all.filter((pick) => ['first', 'second'].includes(pick.step)).pop();
    return last ? previewPlacing(state, seat, all, last.step) : null;
  }
  if (sel.action === 'startSettlement') return previewStart(state, seat, all);
  if (sel.action === 'scoreSettlement') return previewScore(state, seat, all);
  return null;
}
