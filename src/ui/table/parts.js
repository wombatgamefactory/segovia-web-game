// Small building blocks: elements, icons, diagrams and the standing pieces.

import { ART, artElement, artUrl } from '../art.js';
import { dotMark, tileMark, towerMark } from '../shared/shapes.js';

/** el('button', { class, data: {}, style: {}, onclick, ...attributes }, ...children) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'data') {
      for (const [name, data] of Object.entries(value)) if (data !== undefined && data !== null) node.dataset[name] = data;
    } else if (key === 'style') {
      for (const [name, style] of Object.entries(value)) node.style.setProperty(name, style);
    } else if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== ''));
  return node;
}

/** Adds a style sheet of the table's once, and waits for it. */
export function styleSheet(path) {
  const href = new URL(path, import.meta.url).href;
  const found = [...document.querySelectorAll('link[rel="stylesheet"]')].find((link) => link.href === href);
  if (found) return found.sheet ? Promise.resolve() : new Promise((done) => found.addEventListener('load', done, { once: true }));
  const link = el('link', { rel: 'stylesheet', href });
  const loaded = new Promise((done) => {
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', done, { once: true });
  });
  document.head.append(link);
  return loaded;
}

/** A length in board squares. */
export const sq = (n) => `calc(var(--c)*${Math.round(n * 1000) / 1000})`;
export const box = (x, y, w, h) => ({ left: sq(x), top: sq(y), width: sq(w), height: sq(h) });

export const setBackground = (node, id) => {
  const url = artUrl(id);
  if (url) node.style.backgroundImage = `url("${url}")`;
  return node;
};

const stroke = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
export const ICONS = {
  rotate: `<svg viewBox="0 0 24 24" ${stroke} stroke-width="2.4"><path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 3v5h-5"/></svg>`,
  back: `<svg viewBox="0 0 24 24" ${stroke} stroke-width="2.4"><path d="M9 6l-5 5 5 5"/><path d="M4 11h10a5 5 0 0 1 0 10h-3"/></svg>`,
  help: `<svg viewBox="0 0 24 24" ${stroke} stroke-width="2"><path d="M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14"/></svg>`,
  tilt: `<svg viewBox="0 0 24 24" ${stroke} stroke-width="2"><path d="M7 11h10l5 9H2zM12 11v9M4.5 15.5h15M12 3v5M9.5 5.5L12 3l2.5 2.5"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" ${stroke} stroke-width="2.4"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" ${stroke} stroke-width="3"><path d="M4 12h15M13 6l6 6-6 6"/></svg>`,
};

export const icon = (name) => el('span', { class: 'tb-icon', html: ICONS[name], 'aria-hidden': 'true' });

const INK = '#2b211a';
export const HEX = { red: '#b3262c', blue: '#1c5fae', black: '#29292e', white: '#fbf8f0' };

/** The small tower shapes used in text: round is open, square is scored. */
export function miniTower(shape, colour) {
  const d = shape === 'round' ? 'M10 1L2 11h2v12h12V11h2z' : 'M1 4h4v3h3V4h4v3h3V4h4v19H1z';
  return el('span', {
    class: 'tb-mini',
    'aria-hidden': 'true',
    html: `<svg viewBox="0 0 20 24"><path d="${d}" fill="${HEX[colour]}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  });
}

// The tower and beacon pictures have empty space round the piece. These are the
// boxes of the pieces inside their 384 x 576 files; check them if a file changes.
const TRIM = {
  round: { x: 4, y: 46, w: 179, h: 483 },
  square: { x: 63, y: 239, w: 261, h: 298 },
  beacon: { x: 108, y: 220, w: 168, h: 325 },
};
const FILE = { w: 384, h: 576 };

/** The owner's shape: in the corner of a tile, or alone in lists and on the tracks. */
export const tileShape = (colour) => el('span', { class: 'tb-tile-mark', html: tileMark(colour), 'aria-hidden': 'true' });
export const dotShape = (colour, props = {}) => el('span', { ...props, html: dotMark(colour) });

/** Height in board squares of each standing piece. */
export const PIECE_HEIGHT = { round: 1.55, square: 1.02, beacon: 1.42 };

export const pieceAspect = (kind) => TRIM[kind].w / TRIM[kind].h;

/** A trimmed picture of a tower or a beacon. Size it from outside by its height. */
export function pieceArt(kind, colour) {
  const t = TRIM[kind];
  const id = kind === 'beacon' ? 'beacon' : ART.tower(kind, colour);
  const holder = el('span', { class: `tb-cut tb-cut-${kind}`, style: { 'aspect-ratio': `${t.w} / ${t.h}` } });
  const picture = artElement(id, { className: 'tb-cut-img', alt: '' });
  Object.assign(picture.style, {
    width: `${(FILE.w / t.w) * 100}%`,
    height: `${(FILE.h / t.h) * 100}%`,
    left: `${(-t.x / t.w) * 100}%`,
    top: `${(-t.y / t.h) * 100}%`,
  });
  holder.append(picture);
  if (kind !== 'beacon') holder.append(el('span', { class: 'tb-tower-mark', html: towerMark(colour), 'aria-hidden': 'true' }));
  return holder;
}

/** A standing piece on the board, placed by its square. */
export function standingPiece(kind, colour, x, y, { ghost = false, base = 0.97 } = {}) {
  const height = PIECE_HEIGHT[kind];
  const width = height * pieceAspect(kind);
  const bottom = y + base;
  const node = el('div', {
    class: `tb-piece tb-piece-${kind} tb-up${ghost ? ' tb-faint' : ''}`,
    style: { ...box(x + 0.5 - width / 2, bottom - height, width, height), 'z-index': String((ghost ? 62 : 10) + Math.round(bottom * 2)) },
  });
  if (kind === 'beacon') node.append(el('span', { class: 'tb-glow' }));
  node.append(pieceArt(kind, colour));
  return node;
}
