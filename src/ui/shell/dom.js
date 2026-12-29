// Small helpers for building the screens.

import { SHAPES, markEdge, markInk } from '../shared/shapes.js';

const SVG = 'http://www.w3.org/2000/svg';

function fill(node, attributes, children) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined));
  return node;
}

export const el = (tag, attributes = {}, ...children) => fill(document.createElement(tag), attributes, children);
export const svg = (tag, attributes = {}, ...children) => fill(document.createElementNS(SVG, tag), attributes, children);

const INK = '#2b211a';
export const PLAYER_FILL = { red: '#b3262c', blue: '#1c5fae', black: '#29292e', white: '#fbf8f0' };
const SHADE = { red: '#7d1519', blue: '#103d75', black: '#101013', white: '#cfc6b2' };

/** The player's shape inside a drawing, centred on x, y. */
export const playerMark = (colour, x, y, size) => svg('path', {
  d: SHAPES[colour],
  transform: `translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`,
  fill: markInk(colour),
  stroke: markEdge(colour),
  'stroke-width': 2.4,
  'paint-order': 'stroke',
});

/** A small drawn tower, so that the landing page needs no picture of one. */
export function towerIcon(colour, shape = 'round') {
  const stone = { stroke: INK, 'stroke-width': 2.4, 'stroke-linejoin': 'round' };
  const parts = shape === 'round'
    ? [
      svg('ellipse', { cx: 30, cy: 84, rx: 21, ry: 7, fill: '#0004' }),
      svg('path', { ...stone, d: 'M13 82V42h34v40q-17 9-34 0z', fill: '#e6d8bb' }),
      svg('path', { d: 'M36 43h11v39q-5 3-11 4z', fill: '#b9a784' }),
      svg('path', { d: 'M15 56h9M27 62h8M17 70h8M31 74h9M36 53h8', stroke: '#8f7d5f', 'stroke-width': 1.8 }),
      svg('path', { d: 'M25 86V74q5-8 10 0v12z', fill: INK }),
      svg('path', { ...stone, d: 'M30 6L7 45q23 9 46 0z', fill: PLAYER_FILL[colour] }),
      svg('path', { d: 'M30 8l9 40q8-1 13-4z', fill: SHADE[colour] }),
      svg('circle', { ...stone, cx: 30, cy: 6, r: 3.4, fill: PLAYER_FILL[colour] }),
    ]
    : [
      svg('path', { d: 'M6 86h50l3 4H12z', fill: '#0004' }),
      svg('path', { ...stone, d: 'M7 34h46v52H7z', fill: '#e6d8bb' }),
      svg('path', { d: 'M41 35h11v50H41z', fill: '#b9a784' }),
      svg('path', { ...stone, d: 'M3 36V14h11v7h9v-7h14v7h9v-7h11v22z', fill: PLAYER_FILL[colour] }),
      svg('path', { ...stone, d: 'M17 41h26v30l-13 8-13-8z', fill: PLAYER_FILL[colour] }),
    ];
  const [x, y, size] = shape === 'round' ? [30, 33, 15] : [30, 55, 17];
  parts.push(playerMark(colour, x, y, size));
  return svg('svg', { class: 'sh-tower', viewBox: '0 0 60 92', 'aria-hidden': 'true' }, ...parts);
}

export const bookIcon = () => svg('svg', {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
  'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
}, svg('path', { d: 'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14' }));

/** A dialog over everything, whose key presses do not reach the screen behind. */
export function openDialog(className, label, build) {
  const dialog = el('dialog', { class: `sh-dialog paper ${className}`, 'aria-label': label });
  const opener = document.activeElement;
  const close = () => dialog.close();
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (opener?.isConnected) opener.focus();
  });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('keyup', (event) => event.stopPropagation());
  dialog.append(...build(close));
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
}
