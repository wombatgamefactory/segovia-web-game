// The finished board as a still picture, leaning back, for the result screen.

import { loadArt } from '../art.js';
import { createBoard } from './board.js';
import { fitTilt } from './layout.js';
import { styleSheet } from './parts.js';

const PICTURE_TILT = { angle: 44, perspective: 1900, originY: 0.1 };

/** Fills `host` with the board of `controller`, sized to the host as it changes. */
export async function finishedBoard(host, controller) {
  await Promise.all([styleSheet('../shared/theme.css'), styleSheet('table.css'), loadArt()]);
  const { state } = controller;
  const { width: columns, height: rows } = state.board;
  const board = createBoard({ columns, rows, playerCount: state.players.length });
  board.hit.remove();
  board.sync(state, state.players.flatMap((_, seat) => controller.settlements(seat)), { motion: false });
  host.classList.add('tb-3d', 'tb-picture');
  host.replaceChildren(board.frame);

  const fit = () => {
    const box = { width: host.clientWidth, height: host.clientHeight };
    if (!box.width || !box.height) return;
    const found = fitTilt(box, { columns, rows }, { top: 2, bottom: box.height - 8, tilt: PICTURE_TILT, max: 80 });
    // A board that does not fill the height sits in the middle of it.
    const spare = Math.max(0, box.height - found.height * Math.cos((PICTURE_TILT.angle * Math.PI) / 180) - 90);
    host.style.setProperty('--c', `${found.square}px`);
    board.frame.style.left = `${found.left}px`;
    board.frame.style.top = `${found.top - spare / 2}px`;
  };
  new ResizeObserver(fit).observe(host);
  fit();
}
