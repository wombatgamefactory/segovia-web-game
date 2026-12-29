// What is drawn over the board in screen pixels, the same in both views: the
// outlines of the squares on offer, the square tower's totals, the worth tags
// and the labels on settlements and buildings. A tilted board sorts its pieces
// by depth, so nothing lying on it can be drawn above them.

import { el } from './parts.js';
import { tiltProjection, TILT } from './layout.js';

const SVG = 'http://www.w3.org/2000/svg';

export function createOver({ board, columns, rows }) {
  const aim = document.createElementNS(SVG, 'svg');
  aim.setAttribute('class', 'tb-aim');
  aim.setAttribute('aria-hidden', 'true');
  const tags = el('div', { class: 'tb-over-layer' });
  const flags = el('div', { class: 'tb-over-layer' });
  const node = el('div', { class: 'tb-over' }, aim, tags, flags);

  /** Where a point of the board, in squares, lands on the screen. */
  function projection(layout, tilted) {
    if (tilted) {
      const lean = layout.tilt;
      const at = tiltProjection({ width: innerWidth, height: innerHeight }, lean.top + lean.height / 2, TILT);
      const c = lean.square;
      return (x, y) => at((x - columns / 2) * c, (y - rows / 2) * c);
    }
    const rect = board.board.getBoundingClientRect();
    const c = rect.width / columns;
    return (x, y) => ({ x: rect.left + x * c, y: rect.top + y * c });
  }

  const corners = (at, x, y, inset) => [
    at(x + inset, y + inset), at(x + 1 - inset, y + inset), at(x + 1 - inset, y + 1 - inset), at(x + inset, y + 1 - inset),
  ];

  /** The box round one square as it is drawn. */
  function cellBox(at, cell) {
    const points = corners(at, cell % columns, Math.floor(cell / columns), 0);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }

  /**
   * outlines: cells to ring. totals: Map of cell -> number, with `best` the
   * highest of them.
   */
  function drawAim(at, { outlines = [], totals = null, best = 0 }) {
    const parts = [];
    for (const cell of outlines) {
      const d = corners(at, cell % columns, Math.floor(cell / columns), 0.07).map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
      parts.push(`<path class="tb-aim-under" d="${d}Z"/><path class="tb-aim-over" data-cell="${cell}" d="${d}Z"/>`);
    }
    for (const [cell, total] of totals ?? []) {
      const rect = cellBox(at, cell);
      const wide = rect.right - rect.left;
      const tall = rect.bottom - rect.top;
      // Too small to read on every square: only the best keep their figure.
      if (Math.min(wide, tall * 1.5) < 26 && total !== best) continue;
      const size = Math.round(Math.max(14, Math.min(19, wide * 0.4)));
      const x = (rect.left + rect.right) / 2;
      const y = (rect.top + rect.bottom) / 2;
      const chip = Math.max(wide * 0.66, size * 1.5);
      parts.push(`<g class="tb-total${total === best ? ' tb-best' : ''}" data-cell="${cell}">`
        + `<rect x="${x - chip / 2}" y="${y - size * 0.65}" width="${chip}" height="${size * 1.3}" rx="4"/>`
        + `<text x="${x}" y="${y}" font-size="${size}">${total}</text></g>`);
    }
    aim.innerHTML = parts.join('');
  }

  return { node, aim, tags, flags, projection, cellBox, drawAim };
}

const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * Puts a label where it does least harm. `spots` are wanted centres, best
 * first; `avoid` is [{ rect, weight }]; `bounds` keeps it in sight. Returns its
 * box, to be avoided by the labels after it.
 */
export function place(node, spots, avoid, bounds) {
  const width = node.offsetWidth;
  const height = node.offsetHeight;
  let best = null;
  spots.forEach((spot, i) => {
    // The spot itself, then a step aside each way.
    for (const [dx, dy, far] of [[0, 0, 0], [0, -0.6, 1], [0, 0.6, 1], [-0.35, 0, 1], [0.35, 0, 1], [0, -1.1, 2], [0, 1.1, 2], [-0.8, 0, 2], [0.8, 0, 2], [0, -1.7, 3], [0, 1.7, 3]]) {
      const left = Math.max(bounds.left, Math.min(bounds.right - width, spot.x - width / 2 + dx * width));
      const top = Math.max(bounds.top, Math.min(bounds.bottom - height, spot.y - height / 2 + dy * height));
      const rect = { left, top, right: left + width, bottom: top + height };
      const cost = avoid.reduce((sum, one) => sum + overlap(rect, one.rect) * one.weight, (i + far * 6) * 12);
      if (!best || cost < best.cost) best = { cost, rect };
    }
  });
  node.style.left = `${Math.round(best.rect.left)}px`;
  node.style.top = `${Math.round(best.rect.top)}px`;
  return best.rect;
}
