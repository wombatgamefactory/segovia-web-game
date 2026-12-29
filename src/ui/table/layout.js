// How big everything is for a given window. Pure, so it can be tested in Node.

export const MAX_SQUARE = 60;
const FRAME = 28;

/**
 * window: { width, height }, board: { columns, rows }.
 * Returns the size class, one board square in pixels and the column widths.
 */
export function chooseLayout({ width, height }, { columns, rows }) {
  const square = (boardHeight, boardWidth) => Math.max(16, Math.min(
    MAX_SQUARE,
    Math.floor((boardHeight - FRAME) / rows),
    Math.floor((boardWidth - FRAME) / columns),
  ));

  // Too narrow for columns: everything stacks and the page scrolls.
  if (width < 900) {
    const middle = width - 12;
    const c = Math.max(20, Math.min(MAX_SQUARE, Math.floor((middle - FRAME) / columns)));
    return { mode: 'stack', square: c, middle, left: middle, right: middle };
  }

  if (width < 1280) {
    const right = 308;
    const middle = width - 16 - 8 - right;
    return { mode: 'narrow', square: square(height - 12 - 66 - 6, middle), middle, left: 0, right };
  }

  const full = height >= 860;
  const mode = full ? 'full' : 'compact';
  const left = full ? 292 : 314;
  const smallestRight = full ? 304 : 280;
  const available = width - 24 - 24 - left - smallestRight;
  const c = square(height - 20 - (full ? 72 : 66) - 8, available);
  const middle = Math.max(Math.min(full ? 796 : 620, available), columns * c + FRAME);
  const right = Math.min(380, width - 24 - 24 - left - middle);
  return { mode, square: c, middle, left, right };
}

// ---- the table view ---------------------------------------------------------

export const TILT = { angle: 54, perspective: 2000, originY: 0.1 };
export const MAX_TILTED_SQUARE = 64;
export const PIECE_SCALE = 1.4;
// The tallest standing piece, in squares, and the foot of it below its square's top.
const TALLEST = 1.55 * PIECE_SCALE;
const FOOT = 0.97;
const EDGE = 20;

/**
 * Where points of a tilted board land on the screen. The board is centred
 * across the box, its middle `centreY` down it, and leans back by `angle`.
 * dx and dy are measured on the board from its middle.
 */
export function tiltProjection({ width, height }, centreY, { angle, perspective, originY }) {
  const sin = Math.sin((angle * Math.PI) / 180);
  const cos = Math.cos((angle * Math.PI) / 180);
  const oy = height * originY;
  return (dx, dy) => {
    const scale = perspective / (perspective - dy * sin);
    return { x: width / 2 + dx * scale, y: oy + (centreY + dy * cos - oy) * scale, scale };
  };
}

/**
 * The biggest square at which the whole tilted board, and anything standing on
 * its back row, fits between `top` and `bottom` without its squares going under
 * a side panel. panels: { right, bottom } of each side panel, `right` being how
 * far it reaches in from its own edge.
 */
export function fitTilt(box, { columns, rows }, { top = 0, bottom = box.height, panels = [], max = MAX_TILTED_SQUARE, tilt = TILT }) {
  const sin = Math.sin((tilt.angle * Math.PI) / 180);
  const cos = Math.cos((tilt.angle * Math.PI) / 180);
  const oy = box.height * tilt.originY;
  let found = null;
  for (let c = max; c >= 16 && !found; c -= 1) {
    const wide = columns * c + FRAME;
    const tall = rows * c + FRAME;
    const near = tilt.perspective / (tilt.perspective - (tall / 2) * sin);
    const centreY = oy + (bottom - EDGE * sin - oy) / near - (tall / 2) * cos;
    const at = tiltProjection(box, centreY, tilt);
    const back = at(0, (-rows * c) / 2 + FOOT * c);
    const highest = Math.min(at(0, -tall / 2).y, back.y - TALLEST * c * back.scale);
    const farLeft = at((-columns * c) / 2, (-rows * c) / 2);
    const nearLeft = at((-columns * c) / 2, (rows * c) / 2);
    // A tower in the outside column reaches up and may not go under a panel
    // either: the board must have cleared it a tower's height further down.
    const clear = panels.every((panel) => {
      const reach = panel.bottom + TALLEST * c * 0.9;
      if (reach <= farLeft.y) return true;
      const part = Math.min(1, (reach - farLeft.y) / (nearLeft.y - farLeft.y));
      return farLeft.x + (nearLeft.x - farLeft.x) * part >= panel.right - c * 0.15;
    });
    if ((highest >= top && wide * near <= box.width - 8 && clear) || c === 16) {
      found = { square: c, left: (box.width - wide) / 2, top: centreY - tall / 2, width: wide, height: tall };
    }
  }
  return found;
}

/** Where everything goes in the table view. Null when the window is too narrow for it. */
export function chooseTiltLayout(window, board) {
  const { mode } = chooseLayout(window, board);
  if (mode === 'stack') return null;
  const { width, height } = window;
  const roomy = mode === 'full';
  const side = width >= 1280 ? 262 : 212;
  const card = roomy ? { width: 252, height: 92, k: 0.68 } : { width: 228, height: 82, k: 0.6 };
  const prompt = { top: roomy ? 12 : 8, height: roomy ? 72 : 66 };
  // From 1280 the prompt sits between the side panels; below that it lies over the right one.
  const between = width >= 1280;
  prompt.left = between ? 14 + side + 14 : 14 + side + 10;
  prompt.width = width - prompt.left - (between ? 14 + side + 14 : 14);
  const rightTop = between ? 12 : prompt.top + prompt.height + 8;
  const fit = fitTilt(window, board, {
    top: prompt.top + prompt.height + 2,
    bottom: height - 8 - card.height + 8,
    panels: [
      { right: 14 + side, bottom: roomy ? 312 : 286 },
      // The beacon list, with each card's payout line.
      { right: 14 + side, bottom: rightTop + (roomy ? 312 : between ? 304 : 330) },
    ],
  });
  return { mode, side, card, prompt, rightTop, ...fit };
}
