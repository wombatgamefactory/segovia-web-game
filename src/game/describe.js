// What a thing on the table is and what it is worth, for hover text.

import { adjacentResourceTokens, buildBoardView, settlementCellLists, trackValue } from '../engine/game.js';
import { BUILDING_IDS } from '../engine/rules.js';
import { beaconCard } from './beacons.js';
import { buildingsOf } from './reasons.js';
import { TOKEN_NAMES, count, list, nameOf, pluralOf, who } from './text.js';

/** Every settlement of a player, with what it holds and what it touches. */
export function settlementsOf(state, seat) {
  const view = buildBoardView(state);
  const cellLists = settlementCellLists(view);
  return state.settlements.filter((s) => s.ownerId === seat).map((record) => {
    const cells = cellLists[view.settlementIndexById.get(record.id)];
    const buildings = buildingsOf(state, view, record.id);
    return {
      id: record.id,
      seat,
      scored: record.locked,
      points: record.score,
      buildings: buildings.map((b) => ({ id: b.id, type: b.type, buried: b.covered, cells: b.cells })),
      size: buildings.length,
      cells,
      tokens: adjacentResourceTokens(state, view, cells).map((t) => t.id),
      trackTotal: buildings.reduce((sum, b) => sum + trackValue(state, state.players[seat], b.type), 0),
    };
  });
}

const settlementLine = (settlement) => (settlement.scored
  ? `This settlement has been scored for ${count(settlement.points, 'point')}.`
  : `This settlement has ${count(settlement.size, 'building')} and has not been scored.`);

export function describeSquare(state, x, y) {
  const { width, height, cells } = state.board;
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const at = y * width + x;
  const cell = cells[at];
  if (!cell) {
    const spot = state.gamePhase === 'draft'
      && state.draft?.spots.find((one) => one.x === x && one.y === y);
    return spot
      ? { kind: 'spot', title: `Starting square ${spot.number}`, lines: ['Free'], cells: [at] }
      : { kind: 'empty', title: 'Empty square', lines: [], cells: [at] };
  }
  if (cell.kind === 'resource') {
    const token = state.resources.find((one) => one.id === cell.id);
    const lines = token.flipped
      ? ['Flipped. Pays 1 point to any settlement that touches it when scored.']
      : [`Pays ${token.value} points to the first settlement that touches it when scored. After that it pays 1.`];
    return { kind: 'token', title: TOKEN_NAMES[token.kind], lines, cells: [at], tokenId: token.id };
  }
  const { owner } = who(state, cell.ownerId);
  const whose = owner === 'your' ? 'Your' : owner;
  const settlement = settlementsOf(state, cell.ownerId).find((one) => one.cells.includes(at));
  const lines = [settlementLine(settlement)];
  // Only what everyone can see: values on the tracks and the tokens touched.
  if (!settlement.scored) {
    const touched = settlement.tokens
      .map((id) => state.resources.find((one) => one.id === id))
      .map((one) => (one.flipped ? state.config.resources.flippedValue : one.value))
      .sort((a, b) => b - a);
    lines.push(`Its buildings are worth ${settlement.trackTotal} now.`);
    lines.push(touched.length
      ? `It touches ${touched.length === 1 ? 'a token' : 'tokens'} worth ${list(touched.map(String))}.`
      : 'It touches no tokens.');
  }
  if (cell.kind === 'tower') {
    const tower = state.towers.find((one) => one.id === cell.id);
    return {
      kind: 'tower',
      title: `${whose} ${tower.shape} tower`,
      lines,
      cells: [at],
      settlementId: settlement.id,
      settlementCells: settlement.cells,
    };
  }
  const building = state.buildings.find((one) => one.id === cell.id);
  if (building.covered) lines.unshift('A beacon stands here, so this building scored nothing.');
  else if (!settlement.scored) {
    lines.unshift(`This building is worth ${trackValue(state, state.players[cell.ownerId], cell.type)}.`);
  }
  return {
    kind: 'building',
    title: `${whose} ${nameOf(cell.type)}`,
    lines,
    cells: building.cells,
    settlementId: settlement.id,
    settlementCells: settlement.cells,
  };
}

export function describeBeacon(state, tier) {
  const slot = state.beacons.tiers.find((one) => one.tier === tier);
  if (!slot) return null;
  const card = beaconCard(slot.cardId);
  return {
    kind: 'beacon',
    title: card.name,
    lines: [
      card.text,
      `Needs at least ${count(slot.minSettlementSize, 'building')} in the settlement.`,
      `${count(slot.tokensRemaining, 'beacon')} left of ${slot.tokensTotal}.`,
    ],
  };
}

export function describeTrack(state, seat, type) {
  if (!BUILDING_IDS.includes(type)) return null;
  const at = state.players[seat].tracks[type];
  const curve = state.config.tracks.curves[type];
  const { owner } = who(state, seat);
  return {
    kind: 'track',
    title: `${owner === 'your' ? 'Your' : owner} ${nameOf(type)} track`,
    lines: [
      `Each of ${owner} ${pluralOf(type)} scores ${curve[at]} points.`,
      at + 1 < curve.length ? `The next step is ${curve[at + 1]}.` : 'This is the top step.',
      `${count(state.players[seat].piecesRemaining[type], 'tile')} left to place.`,
    ],
    values: curve.slice(),
    step: at + 1,
  };
}
