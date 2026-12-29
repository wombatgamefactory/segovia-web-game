// The board. Tiles lie flat in one layer and standing pieces are separate
// elements placed by square, so that a parent element can be tilted in 3D.
// Three layers change at different times: what is on the board (kept between
// turns, piece by piece), what the current step offers, and what follows the
// pointer. Nothing is rebuilt on hover except that last one.

import { ART, artElement, artUrl } from '../art.js';
import { BUILDING_NAMES } from '../../game/text.js';
import { box, el, setBackground, sq, standingPiece, tileShape, HEX } from './parts.js';
import { outlinePath } from './view.js';

const SVG = 'http://www.w3.org/2000/svg';
const SIZE = { alcazar: [2, 2], aqueduct: [3, 1], cathedral: [2, 1], veraCruz: [1, 1], market: [1, 1] };

const svg = (columns, rows, className) => {
  const node = document.createElementNS(SVG, 'svg');
  node.setAttribute('viewBox', `0 0 ${columns} ${rows}`);
  node.setAttribute('class', className);
  node.setAttribute('aria-hidden', 'true');
  return node;
};

export function tileSize(type, rotation) {
  const [w, h] = SIZE[type];
  return rotation === 90 ? [h, w] : [w, h];
}

/** A building tile: the picture inside a band of the owner's colour. */
export function tileElement({ type, x, y, rotation }, colour, className = '') {
  const [w, h] = tileSize(type, rotation);
  const [longSide, shortSide] = SIZE[type];
  const art = artElement(ART.building(type), { className: 'tb-art', alt: BUILDING_NAMES[type] });
  if (rotation === 90) {
    Object.assign(art.style, {
      left: '50%',
      top: '50%',
      width: sq(longSide - 0.24),
      height: sq(shortSide - 0.24),
      margin: `${sq(-(shortSide - 0.24) / 2)} 0 0 ${sq(-(longSide - 0.24) / 2)}`,
      transform: 'rotate(90deg)',
    });
  } else {
    Object.assign(art.style, { left: sq(0.12), top: sq(0.12), width: sq(w - 0.24), height: sq(h - 0.24) });
  }
  return el('div', { class: `tb-tile ${className}`, style: { ...box(x, y, w, h), 'background-color': HEX[colour] } }, art, tileShape(colour));
}

function onSquare(node, cell) {
  node.dataset.cell = cell;
  return node;
}

// A tower not yet confirmed stands over its own lit plate.
function raised(node, y) {
  node.style.zIndex = String(62 + y * 2);
  return node;
}

function tokenElement(token) {
  const picture = el('span', { class: 'tb-token-art' });
  setBackground(picture, ART.token(token));
  return el('div', {
    class: `tb-token${token.flipped ? ' tb-flipped' : ''}`,
    style: box(token.x + 0.07, token.y + 0.07, 0.86, 0.86),
    data: { token: token.id, face: token.flipped ? 'back' : 'front' },
  }, picture, el('b', {}, String(token.flipped ? 1 : token.value)));
}

function showFlipped(node, token) {
  node.classList.add('tb-flipped');
  setBackground(node.firstChild, ART.token(token));
  node.querySelector('b').textContent = '1';
}

/** A claimed token turns over, once the points it paid have risen from it. */
function turnOver(node, token, delay) {
  const half = (from, to, wait) => node.animate(
    [{ transform: `rotateY(${from}deg)` }, { transform: `rotateY(${to}deg)` }],
    { duration: 225, delay: wait, easing: from ? 'ease-out' : 'ease-in' },
  );
  half(0, 90, delay).onfinish = () => {
    showFlipped(node, token);
    half(-90, 0, 0);
  };
}

// The soft oval under a standing piece, seen in the table view.
const shadow = (x, y) => el('div', { class: 'tb-shadow', style: box(x - 0.1, y + 0.3, 1.45, 0.95) });

export function createBoard({ columns, rows, playerCount }) {
  const flat = el('div', { class: 'tb-layer tb-flat' }, el('div', { class: 'tb-grid' }));
  const tiles = el('div', { class: 'tb-layer' });
  const tokens = el('div', { class: 'tb-layer' });
  const walls = svg(columns, rows, 'tb-walls');
  flat.append(tiles, tokens, walls);
  const pieces = el('div', { class: 'tb-layer tb-pieces' });
  const stepLayer = el('div', { class: 'tb-layer tb-step-layer' });
  const hoverLayer = el('div', { class: 'tb-layer tb-hover-layer' });
  const anchor = el('div', { class: 'tb-anchor' });
  const hit = el('div', {
    class: 'tb-hit',
    tabindex: '0',
    role: 'application',
    'aria-label': 'Board. Use the arrow keys to move, Enter to choose, R to rotate.',
    data: { key: 'board' },
  });
  const board = el('div', { class: 'tb-board' }, flat, pieces, stepLayer, hoverLayer, hit, anchor);
  const url = artUrl(ART.board(playerCount));
  if (url) board.style.backgroundImage = `url("${url}")`;
  const frame = el('div', {
    class: 'tb-frame',
    style: { width: `calc(var(--c)*${columns} + 28px)`, height: `calc(var(--c)*${rows} + 28px)` },
  }, board, el('div', { class: 'tb-edge' }));
  board.style.width = sq(columns);
  board.style.height = sq(rows);

  const kept = new Map();
  const outlines = new Map();
  let filled = false;
  let litShown = '';

  // An entrance plays once. Left on, it would play again whenever the table is
  // hidden and shown.
  function enter(node, name) {
    node.classList.add(name);
    node.addEventListener('animationend', () => node.classList.remove(name), { once: true });
  }

  // Keeps an element per thing, so that only new things animate in.
  function keep(layer, key, make, present) {
    present.add(key);
    let node = kept.get(key);
    if (!node) {
      node = make();
      if (filled) enter(node, 'tb-new');
      kept.set(key, node);
      layer.append(node);
    }
    return node;
  }

  // The wall of a settlement just scored draws itself round: edge and stone run
  // along their length, then the joints appear. It ends with the joints.
  function drawIn(node) {
    const [edge, stone, joints] = node.children;
    edge.setAttribute('pathLength', '1');
    stone.setAttribute('pathLength', '1');
    node.classList.add('tb-wall-new');
    const done = (event) => {
      if (event.target !== node && event.target !== joints) return;
      node.classList.remove('tb-wall-new');
      edge.removeAttribute('pathLength');
      stone.removeAttribute('pathLength');
      node.removeEventListener('animationend', done);
    };
    node.addEventListener('animationend', done);
  }

  // One outline or wall per settlement, redrawn in place when its shape changes.
  // Only a settlement that has just been scored gets the wall's entrance.
  function syncWalls(settlements) {
    const present = new Set();
    for (const settlement of settlements) {
      present.add(settlement.id);
      const d = outlinePath(settlement.cells, columns);
      let drawn = outlines.get(settlement.id);
      if (!drawn || drawn.scored !== settlement.scored) {
        const node = document.createElementNS(SVG, settlement.scored ? 'g' : 'path');
        node.setAttribute('class', settlement.scored ? 'tb-wall' : 'tb-open-line');
        node.dataset.settlement = settlement.id;
        if (settlement.scored) {
          for (const part of ['edge', 'stone', 'joints']) {
            const path = document.createElementNS(SVG, 'path');
            path.setAttribute('class', `tb-wall-${part}`);
            node.append(path);
          }
          if (filled) drawIn(node);
        }
        if (drawn) drawn.node.replaceWith(node);
        else walls.append(node);
        drawn = { node, scored: settlement.scored, d: null };
        outlines.set(settlement.id, drawn);
      }
      if (drawn.d !== d) {
        for (const path of settlement.scored ? drawn.node.children : [drawn.node]) path.setAttribute('d', d);
        drawn.d = d;
      }
    }
    for (const [id, drawn] of outlines) {
      if (present.has(id)) continue;
      drawn.node.remove();
      outlines.delete(id);
    }
  }

  /**
   * Draws what is on the board. `settlements` covers every player. With
   * `motion` off, claimed tokens show their other side at once.
   */
  function sync(state, settlements, { motion = true } = {}) {
    const colour = (seat) => state.players[seat].colour;
    const scored = new Set(state.settlements.filter((one) => one.locked).map((one) => one.id));
    const lockedCells = new Set(settlements.filter((one) => one.scored).flatMap((one) => one.cells));
    const present = new Set();
    for (const building of state.buildings) {
      const node = keep(tiles, `b:${building.id}`, () => tileElement(building, colour(building.ownerId)), present);
      node.classList.toggle('tb-locked', lockedCells.has(building.cells[0]));
      node.classList.toggle('tb-buried', building.covered);
      if (building.covered) {
        const [w, h] = tileSize(building.type, building.rotation);
        keep(pieces, `s:f:${building.id}`, () => shadow(building.x + w / 2 - 0.5, building.y + h / 2 - 0.5), present);
        keep(pieces, `f:${building.id}`,
          () => standingPiece('beacon', null, building.x + w / 2 - 0.5, building.y + h / 2 - 0.5, { base: 0.95 }), present);
      }
    }
    for (const tower of state.towers) {
      keep(tiles, `p:${tower.id}`, () => el('div', {
        class: `tb-base tb-base-${tower.shape}`,
        style: { ...box(tower.x, tower.y, 1, 1), 'background-color': HEX[colour(tower.ownerId)] },
      }, el('i')), present);
      keep(pieces, `s:t:${tower.id}`, () => shadow(tower.x, tower.y), present);
      const node = keep(pieces, `t:${tower.id}`,
        () => standingPiece(tower.shape, colour(tower.ownerId), tower.x, tower.y), present);
      node.dataset.tower = tower.id;
      node.dataset.cell = tower.y * columns + tower.x;
      node.dataset.settled = scored.has(tower.settlementId) ? '1' : '';
    }
    let turning = 0;
    for (const token of state.resources) {
      const node = keep(tokens, `k:${token.id}`, () => tokenElement(token), present);
      node.dataset.cell = token.y * columns + token.x;
      if (token.flipped && node.dataset.face === 'front') {
        node.dataset.face = 'back';
        if (motion) turnOver(node, token, 450 + 150 * turning++);
        else showFlipped(node, token);
      }
    }
    for (const [key, node] of kept) {
      if (present.has(key)) continue;
      node.remove();
      kept.delete(key);
    }
    for (const building of state.buildings) {
      kept.get(`b:${building.id}`).dataset.cell = building.cells[0];
      const fire = kept.get(`f:${building.id}`);
      if (fire) fire.dataset.cell = building.cells[0];
    }

    syncWalls(settlements);
    filled = true;
  }

  /**
   * Draws what the current step offers: lit squares, pieces chosen but not
   * confirmed, starting spots, dimming, outlines and recent pieces.
   */
  function showStep({ lit = [], pending = [], spots = [], focus = null, outlines = [], recent = [], marks = [], state }) {
    stepLayer.replaceChildren();
    const colour = state.players;
    const at = (cell) => [cell % columns, Math.floor(cell / columns)];

    for (const node of [...pieces.children, ...tiles.children, ...tokens.children]) {
      node.classList.toggle('tb-dim', Boolean(focus) && !focus.has(Number(node.dataset.cell)));
    }
    if (focus) {
      const scrim = svg(columns, rows, 'tb-scrim');
      const holes = [...focus].map((cell) => { const [x, y] = at(cell); return `M${x} ${y}h1v1h-1z`; }).join('');
      scrim.innerHTML = `<path fill-rule="evenodd" d="M0 0H${columns}V${rows}H0z${holes}"/>`;
      stepLayer.append(scrim);
    }
    // The mark on a new piece lies outside its band: every occupied square is
    // cut out of it, so whose piece it is stays in sight.
    if (recent.length) {
      const taken = state.board.cells.map((one, cell) => (one && one.kind !== 'resource' ? cell : -1)).filter((cell) => cell >= 0);
      const holes = taken.map((cell) => { const [x, y] = at(cell); return `<rect x="${x}" y="${y}" width="1" height="1" fill="#000"/>`; }).join('');
      const ring = svg(columns, rows, 'tb-recent');
      ring.innerHTML = `<mask id="tb-outside" maskUnits="userSpaceOnUse" x="-1" y="-1" width="${columns + 2}" height="${rows + 2}">`
        + `<rect x="-1" y="-1" width="${columns + 2}" height="${rows + 2}" fill="#fff"/>${holes}</mask>`
        + `<g mask="url(#tb-outside)">${recent.map((cells) => {
          const d = outlinePath(cells, columns);
          return `<path class="tb-recent-under" d="${d}"/><path class="tb-recent-over" d="${d}"/>`;
        }).join('')}</g>`;
      stepLayer.append(ring);
    }
    // Lit squares fade in when they change, not each time the step is drawn.
    const newlyLit = lit.join(',') !== litShown;
    litShown = lit.join(',');
    for (const cell of lit) {
      const [x, y] = at(cell);
      const square = el('div', { class: 'tb-lit', style: box(x, y, 1, 1), data: { x, y } });
      if (newlyLit) enter(square, 'tb-appear');
      stepLayer.append(square);
    }
    for (const outline of outlines) {
      const line = svg(columns, rows, 'tb-chosen');
      const d = outlinePath(outline, columns);
      line.innerHTML = `<path class="tb-chosen-under" d="${d}"/><path class="tb-chosen-over" d="${d}"/>`;
      stepLayer.append(line);
    }
    for (const piece of pending) {
      const owner = colour[piece.seat].colour;
      if (piece.kind === 'building') stepLayer.append(tileElement(piece, owner, 'tb-ghost'));
      else if (piece.kind === 'tower') {
        stepLayer.append(el('div', {
          class: `tb-base tb-base-${piece.shape} tb-ghost`,
          style: { ...box(piece.x, piece.y, 1, 1), 'background-color': HEX[owner] },
        }, el('i')), onSquare(raised(standingPiece(piece.shape, owner, piece.x, piece.y), piece.y), piece.y * columns + piece.x));
      } else if (piece.kind === 'beacon') {
        const building = state.buildings.find((one) => one.id === piece.buildingId);
        const [w, h] = tileSize(building.type, building.rotation);
        stepLayer.append(onSquare(standingPiece('beacon', null, building.x + w / 2 - 0.5, building.y + h / 2 - 0.5, { base: 0.95 }), building.cells[0]));
      }
    }
    for (const spot of spots) {
      stepLayer.append(el('div', { class: 'tb-spot', style: box(spot.x + 0.04, spot.y + 0.04, 0.92, 0.92), data: { x: spot.x, y: spot.y, spot: spot.number } }, String(spot.number)));
    }
    for (const mark of marks) {
      stepLayer.append(el('div', { class: 'tb-mark', style: { left: sq(mark.x + 0.5), top: sq(mark.y) } }, mark.text));
    }
  }

  /** The ghost, the hatching of a refused square and the keyboard cursor. */
  function showPointer({ ghost = null, legal = true, shake = false, bad = null, ring = [], cursor = null, settlement = null, state }) {
    hoverLayer.replaceChildren();
    const at = (cell) => [cell % columns, Math.floor(cell / columns)];
    if (settlement) {
      const line = svg(columns, rows, 'tb-chosen tb-about');
      const d = outlinePath(settlement, columns);
      line.innerHTML = `<path class="tb-chosen-over" d="${d}"/>`;
      hoverLayer.append(line);
    }
    if (ghost && legal) {
      const owner = state.players[ghost.seat].colour;
      if (ghost.kind === 'building') hoverLayer.append(tileElement(ghost, owner, 'tb-ghost'));
      else {
        hoverLayer.append(el('div', { class: 'tb-ghost tb-ghost-square', style: box(ghost.x, ghost.y, 1, 1) }),
          standingPiece(ghost.shape, owner, ghost.x, ghost.y, { ghost: true }));
      }
    }
    for (const cell of bad ?? []) {
      const [x, y] = at(cell);
      const square = el('div', { class: 'tb-bad', style: box(x, y, 1, 1) });
      if (shake) enter(square, 'tb-shaking');
      hoverLayer.append(square);
    }
    for (const cell of ring) {
      const [x, y] = at(cell);
      hoverLayer.append(el('div', { class: 'tb-ring', style: box(x, y, 1, 1) }));
    }
    if (cursor) hoverLayer.append(el('div', { class: 'tb-cursor', style: box(cursor.x, cursor.y, 1, 1) }));
  }

  /** The pieces standing on the board, ghosts left out. */
  const standing = () => [...pieces.querySelectorAll('.tb-piece'), ...stepLayer.querySelectorAll('.tb-piece')];

  /** The square under a pointer event on the hit layer. */
  function squareOf(event) {
    const size = hit.offsetWidth / columns;
    const x = Math.floor(event.offsetX / size);
    const y = Math.floor(event.offsetY / size);
    return x >= 0 && y >= 0 && x < columns && y < rows ? { x, y } : null;
  }

  /** An element over a square, for anchoring messages. */
  function anchorAt(x, y, w = 1, h = 1) {
    Object.assign(anchor.style, box(x, y, w, h));
    return anchor;
  }

  return { frame, board, hit, sync, showStep, showPointer, squareOf, anchorAt, standing, columns, rows };
}
