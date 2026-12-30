// What the screen says and highlights, worked out from what the controller
// reports. No DOM and no rules here, so it can be tested in Node.

import { BUILDING_NAMES } from '../../game/text.js';

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The large prompt and the line under it.
 * info: { step, selection, preview, handSize, discardOnly, activeName, restock }
 * `restock` is { out, draws }: the cards marked to go, and how many would come.
 */
export function promptFor({
  step, selection = {}, preview = null, handSize = 0, discardOnly = false, activeName = '', noMatch = null,
  marked = null, news = '', restock = null,
}) {
  const say = (big, sub = '') => ({ big, sub });
  switch (step.name) {
    case 'draft': return say('Choose where your first settlement starts');
    case 'wait': return say(`${activeName} is thinking`);
    case 'action':
      if (!discardOnly) return news ? say('Do one thing', news) : say('Your turn: do one thing');
      return say(handSize ? 'You can’t do any action. Discard a card' : 'You have no cards left. Pass');
    case 'card': return selection.action === 'startSettlement'
      ? say('Start a settlement with which card?', 'You build one of its buildings. The other goes up.')
      : say('Play which card?');
    case 'build': return say('Build which?', 'The other goes up a step.');
    case 'tower': return say('Place the round tower beside a rival building');
    case 'first': return say(`Place the ${BUILDING_NAMES[step.piece.type]}${selection.action === 'startSettlement' ? ' beside your new tower' : ''}`);
    case 'second': return say(`Now place the ${BUILDING_NAMES[step.piece.type]}`);
    case 'payment':
      // Paying with two: `marked` is how many have been pressed.
      if (marked !== null) return say(`Choose 2 cards to discard (${marked} of 2)`);
      // No card in hand shows what is wanted, so go straight to choosing two.
      if (noMatch) {
        const what = noMatch.length > 2 ? 'card showing these buildings' : `${noMatch.join(' or ')} card`;
        return say(`You have no ${what}. Pay with any 2 cards`);
      }
      return say('Pay with a card showing one of its buildings, or any 2 cards', 'The card decides what you can bury.');
    case 'settlement': return say('Score which settlement?');
    case 'beacon': return say('Take which beacon?');
    case 'bury': return say('Bury which building?');
    case 'squareTower': return say('Place the square tower to lock it');
    case 'restock':
      return say('Press the cards you want to swap', restock?.out || restock?.draws
        ? `Discard ${restock.out}, then draw ${restock.draws}.`
        : 'You then draw back up to 3.');
    case 'discard': return say('Discard which card?');
    case 'confirm':
      if (selection.action === 'startSettlement' && preview?.raise) {
        const { track, from, to, affected } = preview.raise;
        const gain = affected
          ? `${plural(affected, 'unscored settlement')} ${affected === 1 ? 'gains' : 'gain'} from this.`
          : 'None of your unscored settlements has one yet.';
        return say(`${BUILDING_NAMES[track]} goes from ${from.value} to ${to.value}`, gain);
      }
      if (selection.action === 'scoreSettlement' && preview) {
        return say(`Score ${preview.total} points?`, preview.endsGame ? 'This ends the game.' : '');
      }
      if (selection.action === 'discardPass' && !handSize) return say('You have no cards left. Pass');
      return say('Happy with this?');
    case 'over': return say('The game is over');
    default: return say(step.prompt);
  }
}

/**
 * What the rivals did since your last turn, in one line. moves: [{ name,
 * action, total, track }] in order.
 */
export function newsLine(moves) {
  if (!moves.length) return '';
  const scored = moves.filter((one) => one.action === 'scoreSettlement');
  if (scored.length > 2) return `Scored: ${scored.map((one) => `${one.name} ${one.total}`).join(', ')}.`;
  if (scored.length) return scored.map((one) => `${one.name} scored ${one.total}.`).join(' ');
  const raised = moves.filter((one) => one.track);
  if (raised.length === 1) return `${raised[0].name} raised ${BUILDING_NAMES[raised[0].track]}.`;
  // Several names and buildings would not fit; the marks on the tracks show whose.
  if (raised.length) return `Raised: ${[...new Set(raised.map((one) => BUILDING_NAMES[one.track]))].join(', ')}.`;
  return 'Rivals’ pieces are outlined.';
}

/** The text on the button that commits the turn. */
export function confirmLabel(selection, preview, handSize) {
  if (selection.action === 'scoreSettlement') return `Score ${preview?.total ?? ''}`.trim();
  if (selection.action === 'discardPass') return handSize ? 'Discard' : 'Pass';
  return 'End turn';
}

/** The small labels above the prompt: the steps done and the one in hand. */
export function trailFor(step, selection) {
  const name = step.name;
  if (name === 'action' || !selection.action) return [];
  let parts;
  if (selection.action === 'startSettlement') {
    parts = [['card', 'Card'], ['build', 'Which'], ['tower', 'Tower'], ['first', 'Building']];
  } else if (selection.action === 'playCard') {
    if (name === 'first' || name === 'second' || (name === 'confirm' && selection.second)) {
      const first = selection.first?.type ?? step.piece?.type;
      const second = selection.second?.type ?? (name === 'second' ? step.piece.type : null);
      return [
        { label: `1 ${BUILDING_NAMES[first]}`, state: name === 'first' ? 'on' : 'done' },
        { label: second ? `2 ${BUILDING_NAMES[second]}` : '2', state: name === 'second' ? 'on' : name === 'confirm' ? 'done' : '' },
      ];
    }
    parts = [['card', 'Card']];
  } else if (selection.action === 'scoreSettlement') {
    parts = [['settlement', 'Settlement'], ['payment', 'Card'], ['beacon', 'Beacon'], ['bury', 'Bury'], ['squareTower', 'Tower']];
  } else if (selection.action === 'restock') {
    parts = [['restock', 'Restock']];
  } else {
    parts = [['discard', 'Card']];
  }
  const at = parts.findIndex(([key]) => key === name);
  if (name === 'confirm') return parts.map(([, label]) => ({ label, state: 'done' }));
  const shown = selection.action === 'scoreSettlement' ? parts : parts.slice(0, at + 1);
  return shown.map(([, label], i) => ({ label, state: i < at ? 'done' : i === at ? 'on' : '' }));
}

/** The squares to light on a board step: every square some legal choice covers. */
export function litCells(step) {
  if (step.kind !== 'board' || step.name === 'draft') return [];
  return [...new Set(step.choices.filter((one) => one.legal).flatMap((one) => one.cells))];
}

/** The outline of a set of squares as an SVG path, in square units. */
export function outlinePath(cells, width) {
  const inside = new Set(cells);
  const has = (x, y) => x >= 0 && x < width && y >= 0 && inside.has(y * width + x);
  const edges = [];
  for (const cell of cells) {
    const x = cell % width;
    const y = Math.floor(cell / width);
    if (!has(x, y - 1)) edges.push([x, y, x + 1, y]);
    if (!has(x + 1, y)) edges.push([x + 1, y, x + 1, y + 1]);
    if (!has(x, y + 1)) edges.push([x + 1, y + 1, x, y + 1]);
    if (!has(x - 1, y)) edges.push([x, y + 1, x, y]);
  }
  let path = '';
  while (edges.length) {
    const start = edges.shift();
    path += `M${start[0]} ${start[1]}L${start[2]} ${start[3]}`;
    let end = [start[2], start[3]];
    for (;;) {
      const next = edges.findIndex((edge) => edge[0] === end[0] && edge[1] === end[1]);
      if (next < 0) break;
      const [edge] = edges.splice(next, 1);
      path += `L${edge[2]} ${edge[3]}`;
      end = [edge[2], edge[3]];
    }
    path += 'Z';
  }
  return path;
}

/** True when no single card can pay but two of them can. */
export function onlyPairsPay(choices) {
  return !choices.some((one) => !one.pair && one.legal) && choices.some((one) => one.pair && one.legal);
}

/**
 * A press on a card while paying. `marked` is the first card of a pair already
 * pressed. Returns { choose }, { mark } or { refuse }.
 */
export function payWith(choices, { card, marked = null, pairMode = false }) {
  const single = choices.find((one) => !one.pair && one.cards[0].id === card);
  if (marked === card) return { mark: null };
  if (marked) {
    const pair = choices.find((one) => one.pair
      && one.cards.some((c) => c.id === card) && one.cards.some((c) => c.id === marked));
    if (pair?.legal) return { choose: pair.id };
    return { refuse: pair?.reason ?? single?.reason };
  }
  if (single?.legal && !pairMode) return { choose: single.id };
  const canPair = choices.some((one) => one.pair && one.legal && one.cards.some((c) => c.id === card));
  return canPair ? { mark: card } : { refuse: single?.reason };
}

/** The lines of a score, grouped as the score sheet shows them. */
export function sheetRows(preview) {
  const rows = preview.lines.filter((line) => line.source === 'building').map((line) => ({
    kind: 'building', type: line.building, label: BUILDING_NAMES[line.building], note: line.buried ? 'buried' : '', vp: line.vp, buried: line.buried,
  }));
  const tokens = preview.lines.filter((line) => line.source === 'token');
  rows.push({
    kind: 'token',
    label: 'Tokens touching',
    note: tokens.length > 1 ? tokens.map((line) => line.vp).join(' + ') : '',
    vp: tokens.reduce((sum, line) => sum + line.vp, 0),
  });
  const beacon = preview.lines.find((line) => line.source === 'beacon');
  if (beacon) {
    const unit = BEACON_UNITS[beacon.cardId];
    rows.push({
      kind: 'beacon',
      label: 'Beacon card',
      note: unit ? `${beacon.each} × ${plural(beacon.times, unit[0], unit[1])}` : '',
      vp: beacon.vp,
    });
  }
  return rows;
}

const BEACON_UNITS = {
  'resource-access': ['token', 'tokens'],
  'rival-proximity': ['rival settlement', 'rival settlements'],
  'architectural-diversity': ['type', 'types'],
  'grand-structures': ['big building', 'big buildings'],
};

/** "Buildings 26, tokens 18, beacon card 21." from the events of a scoring, or ''. */
export function scoreBreakdownLine(events) {
  const sum = { building: 0, token: 0, beacon: 0 };
  let scored = false;
  for (const event of events) {
    if (event.type !== 'points') continue;
    sum[event.source] += event.vp;
    scored = true;
  }
  return scored ? `Buildings ${sum.building}, tokens ${sum.token}, beacon card ${sum.beacon}.` : '';
}
