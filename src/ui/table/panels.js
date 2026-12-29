// The panels round the board. Each function returns a fresh element from what it
// is given. Presses are read from data attributes by the table.

import { ART, artElement } from '../art.js';
import { BEACON_CARDS } from '../../game/beacons.js';
import { BUILDING_NAMES } from '../../game/text.js';
import { BUILDING_IDS } from '../../engine/rules.js';
import { dotShape, el, icon, miniTower, pieceArt, setBackground } from './parts.js';
import { plural, sheetRows } from './view.js';

export const SIZES = { alcazar: [2, 2], aqueduct: [3, 1], cathedral: [2, 1], veraCruz: [1, 1], market: [1, 1] };
// Picture sizes on a card at full scale.
const PICTURE = { alcazar: [86, 86], aqueduct: [117, 39], cathedral: [117, 59], veraCruz: [82, 82], market: [82, 82] };

export function headPanel({ tilted = false, canTilt = true } = {}) {
  const logo = artElement('logo', { className: 'tb-logo', alt: 'Segovia' });
  const tool = (name, label, extra = {}) => el('button', { class: 'tb-tool', type: 'button', data: { tool: name, key: `tool-${name}` }, ...extra },
    icon(name), el('span', {}, label));
  const menu = tool('menu', 'Menu', { 'aria-haspopup': 'true' });
  const tilt = tool('tilt', tilted ? 'Flat view' : 'Table view', {
    hidden: !canTilt, 'aria-keyshortcuts': 'V', title: 'Press V',
  });
  // The table view keeps the header slim: How to play is in the menu there.
  return el('div', { class: 'tb-head' }, logo, tilted ? [tilt, menu] : [tool('help', 'How to play'), tilt, menu]);
}

/** rows: [{ seat, name, colour, score, scored, open, me, active }] */
export function playersPanel(rows, compact) {
  if (compact) {
    return el('div', { class: 'paper tb-players tb-players-row' }, rows.map((row) => el('div', {
      class: `tb-pq${row.me ? ' tb-me' : ''}${row.active ? ' tb-active' : ''}`,
      data: { seat: row.seat, tip: `${row.name}: ${row.score} points, ${row.scored} scored, ${row.open} open.` },
    }, pieceArt('round', row.colour), el('span', { class: 'tb-v tb-vp-number', data: { score: row.seat } }, String(row.score)),
    el('div', { class: 'tb-pq-name' }, row.name))));
  }
  return el('div', { class: 'paper tb-players' }, rows.map((row) => el('div', {
    class: `tb-pl${row.me ? ' tb-me' : ''}${row.active ? ' tb-active' : ''}`,
    data: { seat: row.seat },
  },
  pieceArt('round', row.colour),
  el('div', { class: 'tb-pl-body' }, el('b', {}, row.name), el('div', { class: 'tb-st' },
    el('span', {}, miniTower('square', row.colour), `${row.scored} scored`),
    el('span', {}, miniTower('round', row.colour), `${row.open} open`))),
  el('div', { class: 'tb-vp' }, el('span', { class: 'tb-vp-number', data: { score: row.seat } }, String(row.score)), el('small', {}, 'VP')))));
}

/**
 * players: [{ colour, tracks }], curves by type, me: seat, lit: type -> choice
 * on the track step.
 */
export function tracksPanel({ players, curves, me, choices = null, chosen = null, about }) {
  const own = players[me]?.colour ?? 'red';
  const rows = BUILDING_IDS.map((type) => {
    const picture = el('i');
    setBackground(picture, ART.building(type));
    const choice = choices?.find((one) => one.type === type);
    const steps = curves[type].map((value, step) => {
      const mine = players[me]?.tracks[type] === step;
      const next = choice?.legal && choice.to && step === choice.to.step - 1;
      const picked = chosen === type && players[me].tracks[type] + 1 === step;
      return el('span', { class: `tb-stp${mine ? ` tb-mine tb-mine-${own}` : ''}${next ? ' tb-next' : ''}${picked ? ' tb-picked' : ''}` },
        String(value),
        players.map((player) => (player.tracks[type] === step ? dotShape(player.colour, {
          class: `tb-dot tb-dot-${player.colour}`,
          data: { dot: `${type}-${player.colour}` },
        }) : null)));
    });
    return el('button', {
      class: 'tb-tr', type: 'button', data: { track: type, key: `track-${type}`, tip: about(type) },
      'aria-label': about(type),
    }, el('span', { class: 'tb-nm' }, picture, BUILDING_NAMES[type]), steps);
  });
  const name = own[0].toUpperCase() + own.slice(1);
  return el('div', { class: 'paper tb-tracks' },
    el('h2', {}, 'What a building is worth'),
    el('div', { class: 'tb-hint' }, `${name} ring: your value now. Upgrade to raise it.`),
    rows);
}

// The wall that runs round a scored settlement, as it is drawn on the board.
const wallSwatch = () => el('span', {
  class: 'tb-legend-wall',
  'aria-hidden': 'true',
  html: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 4h16v16H4z" stroke="#2b211a" stroke-width="7"/>'
    + '<path d="M4 4h16v16H4z" stroke="#d8cba9" stroke-width="4"/><path d="M4 4h16v16H4z" stroke="#2b211a" stroke-width="4" stroke-dasharray="1.6 4"/></svg>',
});

export function legendPanel(colour) {
  const token = el('span', { class: 'tb-legend-token' }, setBackground(el('i'), 'token-well'), el('b', {}, '5'));
  return el('div', { class: 'paper tb-legend' },
    el('div', {}, pieceArt('round', colour), el('span', {}, 'Open: still growing')),
    el('div', {}, pieceArt('square', colour), wallSwatch(), el('span', {}, 'Scored and locked')),
    el('div', {}, el('span', { class: 'tb-legend-fire' }, pieceArt('beacon')), el('span', {}, 'Buried: loses its own value')),
    el('div', {}, token, el('span', {}, 'VP if you score beside it')));
}

export function logLines(history, players, limit) {
  return history.filter((entry) => entry.type === 'turnEnded' || entry.type === 'draftPick' || entry.type === 'gameEnded' || entry.type === 'deckEmpty')
    .slice(-limit).reverse()
    .map((entry) => el('p', {}, players[entry.seat] ? dotShape(players[entry.seat].colour, { class: 'tb-who' }) : el('i', { style: { background: '#8a7a60' } }), el('span', {}, entry.text)));
}

export function logPanel(history, players) {
  return el('button', { class: 'paper tb-log', type: 'button', data: { tool: 'history', key: 'log' }, 'aria-label': 'Open the move history' },
    el('h2', {}, 'Last moves'), logLines(history, players, 8));
}

const PAYS = {
  watchfire: ['3 VP', ''],
  'resource-access': ['3 VP', 'per token touching'],
  'rival-proximity': ['4 VP', 'per rival settlement touching'],
  'architectural-diversity': ['4 VP', 'per building type'],
  'grand-structures': ['7 VP', 'per Alcázar, Aqueduct or Cathedral'],
};
const CROP = {
  watchfire: ['190%', '50% 34%'],
  'resource-access': ['170%', '55% 46%'],
  'rival-proximity': ['150%', '50% 30%'],
  'architectural-diversity': ['170%', '30% 84%'],
  'grand-structures': ['150%', '30% 26%'],
};

/** tiers: [{ tier, cardId, need, left, total, state, upTo, tip }] */
export function beaconsPanel({ tiers, left, note, urgent }) {
  const rows = tiers.map((slot) => {
    const card = BEACON_CARDS.find((one) => one.id === slot.cardId);
    const art = setBackground(el('div', { class: 'tb-bc-art' }, el('div', { class: 'tb-need' }, `${slot.need}+`)), ART.beaconCard(slot.cardId));
    art.style.backgroundSize = CROP[slot.cardId][0];
    art.style.backgroundPosition = CROP[slot.cardId][1];
    const [vp, per] = PAYS[slot.cardId];
    const pays = slot.left
      ? el('span', { class: 'tb-pay' }, el('strong', {}, vp), ' ', per)
      : el('span', { class: 'tb-pay' }, 'None left');
    return el('button', {
      class: `tb-bc ${slot.state}`,
      type: 'button',
      data: { beacon: slot.tier, key: `beacon-${slot.tier}`, tip: slot.tip },
      'aria-label': `${card.name}, needs ${slot.need} or more buildings, ${slot.left} of ${slot.total} beacons left. ${slot.tip}`,
    }, art,
    el('b', { class: 'tb-bc-name' }, card.name), pays,
    el('div', { class: 'tb-fl' }, Array.from({ length: slot.total }, (_, i) =>
      el('span', { class: `tb-fire${i < slot.left ? '' : ' tb-gone'}` }, pieceArt('beacon')))),
    slot.upTo !== undefined ? el('span', { class: 'tb-upto' }, `up to ${slot.upTo}`) : null,
    slot.state === 'tb-short' ? el('span', { class: 'tb-short-note' }, `Needs ${slot.need} buildings`) : null);
  });
  return el('div', { class: 'paper tb-beacons' },
    el('div', { class: 'tb-clock' },
      el('div', {
        class: `tb-n${urgent === null ? '' : ' tb-urgent'}`,
        style: urgent === null ? {} : { 'animation-delay': `-${Math.round(urgent)}ms` },
      }, String(left)),
      el('div', {}, el('b', {}, left === 1 ? 'beacon left' : 'beacons left'), el('span', {}, 'The last one ends the game.'))),
    rows,
    el('div', { class: 'tb-bnote' }, note));
}

export function footprint(type) {
  const [w, h] = SIZES[type];
  return el('span', { class: 'tb-fp', style: { 'grid-template-columns': `repeat(${w}, 7px)` }, 'aria-hidden': 'true' },
    Array.from({ length: w * h }, () => el('u')));
}

export function cardElement(card, { classes = '', done = false, now = false, spent = false, note = '', warn = '', key = card.id, tip } = {}) {
  const half = (type, first) => el('span', { class: 'tb-half' },
    el('span', { class: 'tb-pic' }, artElement(ART.building(type), {
      className: `tb-card-art tb-card-${type}`, alt: '',
    })),
    el('span', { class: 'tb-cap', data: { order: first ? 1 : 2 } }, footprint(type), BUILDING_NAMES[type]));
  const node = el('button', {
    class: `tb-card ${classes}`, type: 'button', data: { card: card.id, key: `card-${key}`, tip },
    'aria-label': `Card: ${BUILDING_NAMES[card.first]} then ${BUILDING_NAMES[card.second]}${note || warn ? `. ${note || warn}` : ''}`,
  },
  half(card.first, true), el('span', { class: 'tb-ord' }, icon('arrow')), half(card.second, false),
  done ? el('span', { class: 'tb-badge' }, '✓ placed') : null,
  now ? el('span', { class: 'tb-badge tb-now' }, 'now') : null,
  spent ? el('span', { class: 'tb-badge tb-spent' }, 'discarding') : null,
  note ? el('span', { class: 'tb-card-note' }, note) : null,
  warn ? el('span', { class: 'tb-card-warn' }, warn) : null);
  for (const type of [card.first, card.second]) {
    for (const picture of node.querySelectorAll(`.tb-card-${type}`)) {
      picture.style.width = `calc(${PICTURE[type][0]}px * var(--k))`;
      picture.style.height = `calc(${PICTURE[type][1]}px * var(--k))`;
    }
  }
  return node;
}

export function handPanel({ cards, note, deck = null, extra = null }) {
  return el('div', { class: 'paper tb-hand' },
    el('div', { class: 'tb-top' }, el('h2', {}, 'Your cards'),
      el('span', {}, note)),
    cards.length ? cards : el('p', { class: 'tb-empty' }, 'You have no cards.'),
    extra,
    deck === null ? null : el('div', { class: 'tb-deck' }, deck ? `${plural(deck, 'card')} left` : 'Deck empty'));
}

/**
 * The score, line by line. `preview` is the controller's score preview.
 * `arrive(key)` gives the delay of a line that is still on its way in, or null.
 */
export function sheetPanel({ preview, paidWith, label, more = null, arrive = () => null }) {
  const coming = (node, key) => {
    const delay = arrive(key);
    if (delay !== null) {
      node.classList.add('tb-in');
      node.style.animationDelay = `${Math.round(delay)}ms`;
    }
    return node;
  };
  const rows = sheetRows(preview).map((row, i) => {
    let picture = el('i');
    if (row.kind === 'building') setBackground(picture, ART.building(row.type));
    else if (row.kind === 'token') setBackground(picture, 'token-well');
    else picture = el('span', { class: 'tb-fire' }, pieceArt('beacon'));
    return coming(el('div', { class: `tb-ln${row.buried ? ' tb-x' : ''}` },
      picture,
      el('span', {}, el('span', { class: 'tb-lnm' }, row.label), row.note ? el('small', {}, row.note) : null),
      el('span', { class: 'tb-v' }, String(row.vp))), `${row.kind}:${row.label}:${row.kind === 'building' ? i : 0}`);
  });
  return el('div', { class: 'paper tb-sheet', 'aria-live': 'polite' },
    el('h2', {}, 'This settlement scores'),
    el('div', { class: 'tb-paid' }, paidWith),
    el('div', { class: 'tb-lines' }, rows),
    coming(el('div', { class: 'tb-sum' }, el('span', {}, label), el('span', { class: 'tb-v', data: { total: preview.total } }, String(preview.total))), 'sum'),
    coming(el('p', { class: 'tb-then' }, 'Your score: ', el('b', {}, String(preview.scoreBefore)),
      preview.exact ? ' becomes ' : ' becomes up to ', el('b', {}, String(preview.scoreAfter))), 'sum'),
    preview.exact ? null : el('p', { class: 'tb-bnote' }, more ?? 'The exact total comes when you place the square tower that locks it.'));
}
