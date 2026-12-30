// How to play: short panels in a dialog over whatever is on screen.

import { ART, artUrl } from '../art.js';
import { RULEBOOK_URL } from './config.js';
import { PLAYER_FILL, el, openDialog, playerMark, svg } from './dom.js';
import { BUILDINGS, CARDS, EXAMPLE, PANELS, TWO_PLAYER_NOTE } from './howto-content.js';

const C = 44; // one square of a diagram
const INK = '#2b211a';

function picture(id, x, y, width, height, ratio = 'none') {
  const url = artUrl(id);
  return url
    ? svg('image', { href: url, x, y, width, height, preserveAspectRatio: ratio })
    : svg('rect', { class: 'sh-missing', x, y, width, height, fill: '#cdbf9f' });
}

const tile = (type, x, y, w, h, colour) => svg('g', {},
  svg('rect', { x: x * C, y: y * C, width: w * C, height: h * C, fill: PLAYER_FILL[colour], stroke: INK }),
  picture(ART.building(type), x * C + 5, y * C + 5, w * C - 10, h * C - 10),
  svg('rect', { x: x * C + 5, y: y * C + 5, width: w * C - 10, height: h * C - 10, fill: 'none', stroke: INK }),
  svg('rect', { x: x * C, y: (y + h - 0.36) * C, width: 0.36 * C, height: 0.36 * C, fill: PLAYER_FILL[colour], stroke: INK }),
  playerMark(colour, (x + 0.18) * C, (y + h - 0.18) * C, 11));

const plate = (x, y, colour) => svg('rect', { x: x * C, y: y * C, width: C, height: C, fill: PLAYER_FILL[colour], stroke: INK });

function tower(shape, x, y, colour) {
  const [w, h] = shape === 'round' ? [1.1 * C, 1.65 * C] : [1.3 * C, 1.95 * C];
  // Where the middle of the roof is in the 384 x 576 pictures. It goes over the middle of the square.
  const [roofX, roofY] = shape === 'round' ? [93.5, 181] : [193.5, 278];
  const scale = w / 384;
  const [left, top] = [(x + 0.5) * C - roofX * scale, (y + 0.98) * C - h];
  return svg('g', {}, picture(ART.tower(shape, colour), left, top, w, h, 'xMidYMax meet'),
    playerMark(colour, left + roofX * scale, top + roofY * scale, 11));
}

const beacon = (x, y) => picture('beacon', (x + 0.5) * C - 0.55 * C, (y + 0.95) * C - 1.6 * C, 1.1 * C, 1.6 * C, 'xMidYMax meet');

function token(x, y, value) {
  return svg('g', {},
    picture(ART.token({ kind: 'well', flipped: false }), x * C + 3, y * C + 3, C - 6, C - 6),
    svg('circle', { cx: (x + 1) * C - 10, cy: y * C + 10, r: 11, fill: '#fffdf6', stroke: INK, 'stroke-width': 1.5 }),
    svg('text', { x: (x + 1) * C - 10, y: y * C + 15, class: 'sh-num' }, String(value)));
}

function mark(x, y, yes) {
  return svg('g', { transform: `translate(${x} ${y})` },
    svg('circle', { r: 14, fill: yes ? '#17535a' : '#8c2f1b', stroke: '#fff', 'stroke-width': 2 }),
    svg('path', {
      d: yes ? 'M-7 0l5 5 9-10' : 'M-6-6L6 6M6-6L-6 6', fill: 'none', stroke: '#fff',
      'stroke-width': 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
}

const words = (x, y, text, className = 'sh-cap') => svg('text', { x, y, class: className }, text);

function grid(x0, y0, columns, rows) {
  const lines = [svg('rect', { x: x0 * C, y: y0 * C, width: columns * C, height: rows * C, fill: '#dfe2c4' })];
  for (let i = 0; i <= columns; i += 1) lines.push(svg('path', { d: `M${(x0 + i) * C} ${y0 * C}v${rows * C}`, stroke: '#6d7a5288' }));
  for (let i = 0; i <= rows; i += 1) lines.push(svg('path', { d: `M${x0 * C} ${(y0 + i) * C}h${columns * C}`, stroke: '#6d7a5288' }));
  return svg('g', {}, ...lines);
}

// Towers and beacons are a little wider than a square, so each drawing keeps a margin.
const EDGE = 16;
const drawing = (width, height, label, ...parts) => svg('svg', {
  class: 'sh-diagram', viewBox: `${-EDGE} ${-2 * EDGE} ${width + 2 * EDGE} ${height + 3 * EDGE}`, role: 'img', 'aria-label': label,
}, ...parts);

const SIZE = Object.fromEntries(BUILDINGS.map((one) => [one.type, [one.across, one.down]]));

function scoringBoard() {
  const { columns, rows, roundTower, buildings, squareTower, tokens, bury } = EXAMPLE;
  const [, bx, by] = buildings.find(([type]) => type === bury);
  return drawing(columns * C, rows * C, 'A red settlement of four different buildings, a market buried under a beacon, two towers and two round tokens.',
    grid(0, 0, columns, rows),
    buildings.map(([type, x, y]) => tile(type, x, y, ...SIZE[type], 'red')),
    plate(...roundTower, 'red'), plate(...squareTower, 'red'),
    tokens.map(([x, y, value]) => token(x, y, value)),
    tower('round', ...roundTower, 'red'), tower('square', ...squareTower, 'red'),
    beacon(bx, by));
}

const sumTable = () => el('table', { class: 'sh-sum' },
  el('tbody', {},
    EXAMPLE.sum.map(([what, vp]) => el('tr', { class: what.startsWith('Architectural') ? 'sh-card-line' : null },
      el('th', { scope: 'row' }, what), el('td', {}, String(vp)))),
    el('tr', { class: 'sh-total-line' }, el('th', { scope: 'row' }, 'Total'), el('td', {}, `${EXAMPLE.total} points`))));

const picturePart = (id, className) => (artUrl(id) ? el('img', { class: className, src: artUrl(id), alt: '' }) : null);

const DIAGRAMS = {
  aim: () => drawing(8 * C, 3.6 * C, 'A red settlement with a round tower, still open, beside a blue one already scored, with a beacon and a square tower.',
    grid(0, 0, 8, 2),
    tile('veraCruz', 1, 0, 1, 1, 'red'), tile('alcazar', 2, 0, 2, 2, 'red'),
    tile('cathedral', 4, 1, 2, 1, 'blue'), tile('market', 6, 0, 1, 1, 'blue'),
    plate(1, 1, 'red'), plate(6, 1, 'blue'), plate(7, 0, 'blue'),
    tower('round', 1, 1, 'red'), tower('round', 6, 1, 'blue'), tower('square', 7, 0, 'blue'),
    beacon(6, 0),
    words(2 * C, 2.6 * C, 'Round tower:'), words(2 * C, 3.05 * C, 'still open'),
    words(6 * C, 2.6 * C, 'Square tower:'), words(6 * C, 3.05 * C, 'scored')),

  buildings: () => el('ul', { class: 'sh-buildings' }, BUILDINGS.map((one) => el('li', {},
    el('span', { class: 'sh-thumb' }, picturePart(ART.building(one.type))),
    el('b', {}, one.name),
    el('span', { class: 'sh-shape', role: 'img', 'aria-label': `${one.across} by ${one.down} squares`, style: `grid-template-columns:repeat(${one.across},13px)` },
      Array.from({ length: one.across * one.down }, () => el('u'))),
    el('span', { class: 'sh-value' }, `${one.value} VP`)))),

  turn: () => el('div', { class: 'sh-actions' }, [
    ['action-play-card', 'Build'], ['action-found', 'Settle'], ['action-score', 'Score'], ['action-discard', 'Restock'],
  ].map(([id, name]) => el('figure', {}, picturePart(id), el('figcaption', {}, name)))),

  touching: () => drawing(7 * C, 3.6 * C, 'Two markets side by side are not allowed. Two markets meeting only at a corner are allowed.',
    grid(0, 0, 3, 2), grid(4, 0, 3, 2),
    tile('market', 0, 0, 1, 1, 'red'), tile('market', 1, 0, 1, 1, 'blue'),
    tile('market', 5, 0, 1, 1, 'red'), tile('market', 6, 1, 1, 1, 'blue'),
    mark(1.5 * C, 2 * C, false), mark(5.5 * C, 2 * C, true),
    words(1.5 * C, 2.75 * C, 'Sides touch:'), words(1.5 * C, 3.2 * C, 'not allowed'),
    words(5.5 * C, 2.75 * C, 'Corners only:'), words(5.5 * C, 3.2 * C, 'allowed')),

  settling: () => drawing(8 * C, 4.4 * C, 'A new tower may stand beside a rival building, but never beside another tower.',
    grid(0, 0, 4, 3), grid(5, 0, 3, 3),
    plate(0, 1, 'blue'), tile('cathedral', 1, 1, 2, 1, 'blue'), plate(3, 1, 'red'),
    tower('round', 0, 1, 'blue'), tower('round', 3, 1, 'red'),
    plate(5, 1, 'blue'), plate(6, 1, 'red'),
    tower('round', 5, 1, 'blue'), tower('round', 6, 1, 'red'),
    mark(3.5 * C, 3 * C, true), mark(6 * C, 3 * C, false),
    words(2 * C, 3.8 * C, 'Beside a rival'), words(2 * C, 4.25 * C, 'building'),
    words(6.5 * C, 3.8 * C, 'Towers never'), words(6.5 * C, 4.25 * C, 'touch')),

  pays: () => el('div', { class: 'sh-pays' }, scoringBoard(), sumTable()),

  costs: () => drawing(5 * C, 3.4 * C, 'A scored settlement: a beacon buries the market, and a square tower beside the settlement locks it.',
    grid(0, 0, 5, 2),
    tile('market', 1, 1, 1, 1, 'red'), tile('alcazar', 2, 0, 2, 2, 'red'),
    plate(0, 1, 'red'), plate(4, 1, 'red'),
    tower('round', 0, 1, 'red'), tower('square', 4, 1, 'red'),
    beacon(1, 1),
    words(1.5 * C, 2.6 * C, 'Buried'), words(4.5 * C, 2.6 * C, 'Locked')),

  beacons: () => el('div', { class: 'sh-cards' },
    el('table', {},
      el('thead', {}, el('tr', {}, el('th', { colspan: '2' }, 'Beacon card'), el('th', {}, 'Buildings needed'), el('th', {}, 'Pays'))),
      el('tbody', {}, CARDS.map((card) => el('tr', {},
        el('td', {}, picturePart(ART.beaconCard(card.id))),
        el('th', { scope: 'row' }, card.name),
        el('td', { class: 'sh-needs' }, String(card.needs)),
        el('td', {}, card.pays))))),
    el('p', {}, TWO_PLAYER_NOTE)),
};

// Text between pairs of asterisks is shown in bold.
const rich = (line) => line.split('**').map((part, i) => (i % 2 ? el('b', {}, part) : part));

/** Starts loading every picture in a diagram. The image objects are kept so the browser keeps the pictures. */
function load(diagram) {
  const urls = [...diagram.querySelectorAll('image, img')].map((node) => node.getAttribute('href') ?? node.getAttribute('src'));
  const images = [...new Set(urls)].map((url) => Object.assign(new Image(), { src: url }));
  return { images, ready: Promise.all(images.map((image) => image.decode().catch(() => {}))) };
}

/** Opens How to play. `onReport` opens the problem report. */
export function openHowTo({ onReport }) {
  let at = 0;
  // All are drawn now, so their pictures are on the way before they are asked for.
  const diagrams = PANELS.map((panel) => {
    const node = DIAGRAMS[panel.id]();
    return { node, ...load(node) };
  });
  return openDialog('sh-howto', 'How to play', (close) => {
    const tabs = el('div', { class: 'sh-tabs', role: 'group', 'aria-label': 'Panels' },
      PANELS.map((panel, i) => el('button', { type: 'button', onclick: () => show(i) }, `${i + 1}. ${panel.tab}`)));
    const body = el('div', { class: 'sh-panel', 'aria-live': 'polite' });
    const back = el('button', { type: 'button', class: 'btn quiet', 'data-action': 'back', onclick: () => show(at - 1) }, 'Back');
    const next = el('button', { type: 'button', class: 'btn go', 'data-action': 'next', onclick: () => (at === PANELS.length - 1 ? close() : show(at + 1)) });

    function show(index) {
      at = Math.max(0, Math.min(PANELS.length - 1, index));
      const panel = PANELS[at];
      [...tabs.children].forEach((tab, i) => tab.setAttribute('aria-current', String(i === at)));
      const { node, ready } = diagrams[at];
      // The drawing stays unseen until all of its pictures have arrived.
      const box = el('div', { class: 'sh-picture sh-loading', 'data-panel': panel.id }, node);
      ready.then(() => box.classList.remove('sh-loading'));
      body.replaceChildren(
        el('div', { class: 'sh-words' }, el('h3', {}, panel.title), panel.text.map((line) => el('p', {}, rich(line))),
          panel.note ? el('p', { class: 'sh-keys' }, panel.note) : null),
        box);
      back.disabled = at === 0;
      next.textContent = at === PANELS.length - 1 ? 'Got it' : 'Next';
    }
    show(0);

    const keys = el('div', {
      onkeydown: (event) => {
        if (event.key === 'ArrowRight') show(at + 1);
        if (event.key === 'ArrowLeft') show(at - 1);
      },
      class: 'sh-howto-inner',
    },
    el('header', {}, el('h2', {}, 'How to play'),
      el('button', { type: 'button', class: 'btn quiet', 'data-action': 'close', onclick: close }, 'Close')),
    tabs, body,
    el('footer', {},
      el('a', { class: 'sh-link', href: RULEBOOK_URL, target: '_blank', rel: 'noopener', 'data-action': 'rulebook' }, 'Rule book (PDF, earlier rules)'),
      el('button', { type: 'button', class: 'sh-link', 'data-action': 'report', onclick: onReport }, 'Report a problem'),
      back, next));
    return [keys];
  });
}
