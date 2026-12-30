// What happened, as a list of small events in the order of the rules. Screens
// animate and caption from these; they never need to compare two states.

import { settlementMembers, beaconsRemaining, buildBoardView } from '../engine/game.js';
import { beaconCard } from './beacons.js';
import { aBuilding, count, list, nameOf, who } from './text.js';

const settlementOf = (state, view, building) =>
  view.settlements[view.settlement[building.cells[0]]]?.id ?? null;

/** The sum for one scoring, line by line. `result` is the engine's breakdown. */
export function scoreLines(state, settlementId, result) {
  const buildings = settlementMembers(state, settlementId);
  const lines = result.buildingDetail.map((detail, i) => ({
    source: 'building',
    label: detail.covered ? `${nameOf(detail.type)}, under the beacon` : nameOf(detail.type),
    vp: detail.vp,
    building: detail.type,
    buildingId: buildings[i].id,
    buried: detail.covered,
  }));
  for (const paid of result.tokens) {
    const token = state.resources.find((one) => one.id === paid.id);
    lines.push({
      source: 'token',
      label: paid.firstClaim ? 'Resource token' : 'Flipped token',
      vp: paid.paid,
      tokenId: token.id,
      kind: token.kind,
      x: token.x,
      y: token.y,
      firstClaim: paid.firstClaim,
    });
  }
  const slot = state.beacons.tiers.find((one) => one.tier === result.tier);
  const card = beaconCard(slot.cardId);
  const times = card.each ? result.bonus / card.vp : 1;
  lines.push({
    source: 'beacon',
    label: card.each
      ? `${card.name}: ${card.vp} × ${count(times, card.each[0], card.each[1])}`
      : card.name,
    vp: result.bonus,
    cardId: card.id,
    tier: card.tier,
    each: card.vp,
    times,
  });
  return lines;
}

export function draftEvents(state, seat, placed) {
  const { x, y, number } = placed.spot;
  const { name, owner, verb } = who(state, seat);
  const events = [
    {
      type: 'draftPick',
      seat,
      spot: number,
      caption: `${name} ${verb('start', 'starts')} on square ${number}.`,
    },
    { type: 'towerPlaced', seat, shape: 'round', x, y, towerId: placed.towerId, settlementId: placed.settlementId },
  ];
  if (placed.done) {
    events.push({
      type: 'draftDone',
      firstSeat: seat,
      caption: `${name} picked last, so ${owner === 'your' ? 'you take' : `${name} takes`} the first turn.`,
    });
  }
  return events;
}

function caption(before, after, seat, action, record) {
  const { name, verb, you } = who(after, seat);
  switch (action.kind) {
    case 'playCard':
      return `${name} ${verb('place', 'places')} `
        + `${aBuilding(action.first.type)} and ${aBuilding(action.second.type)}.`;
    case 'startSettlement': {
      const { upgraded } = action;
      const built = `${name} ${verb('start', 'starts')} a settlement with ${aBuilding(action.building.type)}`;
      if (!upgraded) return `${built}.`;
      const value = after.config.tracks.curves[upgraded][after.players[seat].tracks[upgraded]];
      return `${built} and ${verb('raise', 'raises')} ${nameOf(upgraded)} to ${value}.`;
    }
    case 'restock': {
      const spent = action.cardIds.length;
      return spent
        ? `${name} ${verb('restock', 'restocks')}: ${count(spent, 'card')} discarded, ${record.drawn} drawn.`
        : `${name} ${verb('restock', 'restocks')}: ${count(record.drawn, 'card')} drawn.`;
    }
    case 'scoreSettlement': {
      const { result } = action;
      const parts = [`${result.buildings} from buildings`];
      if (result.resources) parts.push(`${result.resources} from tokens`);
      if (result.bonus) parts.push(`${result.bonus} from the beacon card`);
      return `${name} ${verb('score', 'scores')} a settlement of ${count(result.sizeAtClaim, 'building')} `
        + `for ${count(result.total, 'point')}: ${list(parts)}.`;
    }
    default:
      return action.cardId === null
        ? `${name} ${verb('have', 'has')} no cards and ${verb('pass', 'passes')}.`
        : `${name} can do nothing else and ${you ? 'discard' : 'discards'} a card.`;
  }
}

function tileEvents(after, view, seat, buildings) {
  return buildings.map((b) => ({
    type: 'tilePlaced',
    seat,
    buildingId: b.id,
    building: b.type,
    x: b.x,
    y: b.y,
    rotation: b.rotation,
    cells: b.cells,
    settlementId: settlementOf(after, view, b),
  }));
}

/** Events for one finished turn. `action` has been applied, so it carries its result. */
export function turnEvents(before, after, seat, action, record) {
  const events = [];
  const view = buildBoardView(after);
  const spent = after.discard.slice(before.discard.length);
  const spend = (cards, purpose) => {
    if (cards.length) events.push({ type: 'cardsSpent', seat, cards, purpose });
  };
  const newTowers = after.towers.slice(before.towers.length);
  const towers = newTowers.map((t) => ({
    type: 'towerPlaced', seat, shape: t.shape, x: t.x, y: t.y, towerId: t.id, settlementId: t.settlementId,
  }));

  if (action.kind === 'playCard') {
    spend(spent, 'play');
    events.push(...tileEvents(after, view, seat, after.buildings.slice(before.buildings.length)));
  } else if (action.kind === 'startSettlement') {
    spend(spent, 'start');
    events.push(...towers);
    events.push(...tileEvents(after, view, seat, after.buildings.slice(before.buildings.length)));
    const track = action.upgraded;
    if (track) {
      const from = before.players[seat].tracks[track];
      const curve = after.config.tracks.curves[track];
      events.push({
        type: 'trackAdvanced',
        seat,
        track,
        from: { step: from + 1, value: curve[from] },
        to: { step: from + 2, value: curve[from + 1] },
      });
    }
  } else if (action.kind === 'scoreSettlement') {
    const { result } = action;
    const slot = after.beacons.tiers.find((one) => one.tier === result.tier);
    const buried = after.buildings.find((b) => b.id === result.coveredBuildingId);
    spend(spent, 'score');
    events.push({
      type: 'beaconTaken',
      seat,
      tier: slot.tier,
      cardId: slot.cardId,
      leftOnCard: slot.tokensRemaining,
      beaconsLeft: beaconsRemaining(after),
    });
    events.push({
      type: 'buildingBuried', seat, buildingId: buried.id, building: buried.type, cells: buried.cells,
      settlementId: action.settlementId,
    });
    events.push(...towers);
    const lines = scoreLines(after, action.settlementId, result);
    for (const line of lines.filter((one) => one.source === 'token')) {
      events.push({
        type: 'tokenClaimed', seat, tokenId: line.tokenId, kind: line.kind, x: line.x, y: line.y,
        paid: line.vp, flippedNow: line.firstClaim,
      });
    }
    for (const line of lines) events.push({ type: 'points', seat, settlementId: action.settlementId, ...line });
    events.push({
      type: 'settlementScored',
      seat,
      settlementId: action.settlementId,
      total: result.total,
      scoreBefore: before.players[seat].score,
      scoreAfter: after.players[seat].score,
    });
  } else {
    spend(spent, action.kind === 'restock' ? 'restock' : 'discard');
  }

  const { hand } = after.players[seat];
  hand.slice(hand.length - record.drawn).forEach((card, i) => {
    events.push({ type: 'cardDrawn', seat, card, deckLeft: before.deck.length - i - 1 });
  });
  if (before.deck.length && !after.deck.length) {
    events.push({ type: 'deckEmpty', caption: 'The deck is empty. Play on until every hand is empty or the last beacon is taken.' });
  }
  events.push({ type: 'turnEnded', seat, action: action.kind, caption: caption(before, after, seat, action, record) });
  if (after.gameOver) {
    events.push({
      type: 'gameEnded',
      trigger: after.endTrigger,
      winners: after.winnerIds,
      caption: after.endTrigger === 'lastBeaconClaimed'
        ? 'The last beacon has been taken. The game is over.'
        : 'Every hand is empty. The game is over.',
    });
  } else {
    events.push({ type: 'turnStarted', seat: after.currentPlayerIndex, turn: after.turnCount + 1 });
  }
  return events;
}
