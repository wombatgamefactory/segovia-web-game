// The plain screen. It shows what the controller says and nothing else, so it
// is also a small example of how to use the controller.

import { createController } from '../../game/controller.js';
import { BEACON_CARDS } from '../../game/beacons.js';
import { BUILDING_NAMES } from '../../game/text.js';
import { BOT_LEVELS } from '../../bots/index.js';

const LETTERS = { alcazar: 'A', aqueduct: 'Q', cathedral: 'C', veraCruz: 'V', market: 'M' };

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { data, ...rest } = props;
  Object.assign(node, rest);
  Object.assign(node.dataset, data ?? {});
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

/** Shows the plain set-up form, then the game. */
export function mountPlain(root) {
  const params = new URLSearchParams(location.search);
  const players = el('select', { id: 'players' }, ...[2, 3, 4].map((n) => el('option', { value: n }, `${n} players`)));
  const level = el('select', { id: 'level' }, ...BOT_LEVELS.map((bot) => el('option', { value: bot.id }, bot.name)));
  const seed = el('input', { id: 'seed', value: params.get('seed') ?? String(Date.now() % 1000000) });
  const start = () => {
    const ctl = createController({
      seed: seed.value,
      players: Array.from({ length: Number(players.value) }, (_, i) =>
        (i === 0 ? { type: 'human' } : { type: 'bot', level: level.value })),
    });
    mountPlainGame(root, ctl, { botDelay: Number(params.get('delay') ?? 500), onNewGame: () => mountPlain(root) });
  };
  root.replaceChildren(el('div', { className: 'setup' },
    el('h1', {}, 'Segovia'),
    el('label', {}, 'Players ', players),
    el('label', {}, 'Bots ', level),
    el('label', {}, 'Game number ', seed),
    el('button', { id: 'start', onclick: start }, 'Start')));
}

/** Runs one game on the plain screen. */
export function mountPlainGame(root, ctl, { botDelay = 500, onNewGame = null } = {}) {
  let refusal = '';
  let blocked = [];
  let hover = null;
  let timer = null;

  const boardBox = el('div', { className: 'board' });
  const panel = el('div', { className: 'panel' });
  root.replaceChildren(el('div', { className: 'game' }, boardBox, panel));
  const { width, height } = ctl.state.board;
  boardBox.style.setProperty('--cell', `${Math.max(34, Math.min(46, Math.floor((innerHeight - 40) / height)))}px`);
  boardBox.style.gridTemplateColumns = `repeat(${width}, var(--cell))`;
  const cells = Array.from({ length: width * height }, (_, i) =>
    el('div', { className: 'cell', data: { x: i % width, y: Math.floor(i / width) } }));
  boardBox.append(...cells);

  function act(result) {
    refusal = result.ok ? '' : result.reason.text;
    blocked = result.ok ? [] : result.reason.cells;
    hover = null;
    render();
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    if (ctl.waitingFor === 'bot') timer = setTimeout(() => act(ctl.playBot()), botDelay);
  }

  const cellAt = (event) => {
    const cell = event.target.closest?.('.cell');
    return cell ? { x: Number(cell.dataset.x), y: Number(cell.dataset.y) } : null;
  };

  boardBox.addEventListener('click', (event) => {
    const at = cellAt(event);
    if (!at) return;
    const { step } = ctl;
    if (step.kind === 'board') { act(ctl.choose(at)); return; }
    const cell = at.y * width + at.x;
    const picked = step.choices.find((one) => one.cells?.includes(cell));
    if (picked) act(ctl.choose(picked.id));
  });
  boardBox.addEventListener('mouseover', (event) => {
    const at = cellAt(event);
    if (!at) return;
    hover = at;
    paintBoard();
    paintHover();
  });
  boardBox.addEventListener('mouseleave', () => { hover = null; paintBoard(); paintHover(); });
  const rotate = () => { ctl.rotate(); render(); };
  boardBox.addEventListener('contextmenu', (event) => { event.preventDefault(); rotate(); });
  const onKey = (event) => {
    if (!root.contains(boardBox)) { document.removeEventListener('keydown', onKey); return; }
    if (event.key.toLowerCase() === 'r') rotate();
  };
  document.addEventListener('keydown', onKey);

  function paintBoard() {
    const { state, step } = ctl;
    const legal = new Set();
    if (step.kind === 'board') {
      const turned = step.piece.rotations?.includes(ctl.rotation) ? ctl.rotation : 0;
      for (const one of step.choices) {
        if (one.legal && (one.rotation === undefined || one.rotation === turned)) one.cells.forEach((c) => legal.add(c));
      }
    } else {
      for (const one of step.choices) if (one.legal) one.cells?.forEach((c) => legal.add(c));
    }
    const judged = hover && step.kind === 'board' ? ctl.probe(hover.x, hover.y) : null;
    const pending = new Map(ctl.pending.flatMap((piece) => piece.cells.map((c) => [c, piece])));

    cells.forEach((node, i) => {
      const cell = state.board.cells[i];
      const classes = ['cell'];
      let text = '';
      if (cell?.kind === 'resource') {
        const token = state.resources.find((t) => t.id === cell.id);
        classes.push('token', token.flipped ? 'flipped' : 'fresh');
        text = token.flipped ? '1' : String(token.value);
      } else if (cell) {
        classes.push(state.players[cell.ownerId].colour);
        if (cell.kind === 'tower') {
          const { shape } = state.towers.find((t) => t.id === cell.id);
          classes.push(shape);
          text = shape === 'round' ? '●' : '■';
        } else {
          text = LETTERS[cell.type];
          if (state.buildings.find((b) => b.id === cell.id).covered) classes.push('buried');
          if (i % width < width - 1 && state.board.cells[i + 1]?.id === cell.id) classes.push('join-right');
          if (state.board.cells[i + width]?.id === cell.id) classes.push('join-down');
        }
      }
      const spot = state.gamePhase === 'draft' && state.draft.spots.find((s) => s.y * width + s.x === i && s.takenBy === null);
      if (spot) text = `#${spot.number}`;
      if (legal.has(i)) classes.push('legal');
      const piece = pending.get(i);
      if (piece) {
        classes.push('ghost');
        text = piece.kind === 'tower' ? (piece.shape === 'round' ? '●' : '■') : LETTERS[piece.type];
      }
      if (judged?.piece.cells.includes(i)) classes.push('ghost', judged.legal ? 'good' : 'bad');
      if (blocked.includes(i)) classes.push('blocked');
      node.className = classes.join(' ');
      node.textContent = text;
    });
  }

  function sumTable(preview) {
    const rows = preview.lines.map((line) => [line.label, line.vp]);
    rows.push([preview.exact ? 'Total' : 'Best possible total', preview.total]);
    return el('table', { className: 'sum' }, ...rows.map(([label, vp]) => el('tr', {}, el('td', {}, label), el('td', {}, String(vp)))));
  }

  function showPreview(preview) {
    if (!preview) return [];
    return [el('div', { className: 'preview' }, preview.text), preview.kind === 'score' ? sumTable(preview) : null].filter(Boolean);
  }

  const hoverBox = el('div', { className: 'note', id: 'hover' });
  function paintHover() {
    hoverBox.replaceChildren();
    if (!hover) return;
    const about = ctl.describeSquare(hover.x, hover.y);
    hoverBox.append(el('strong', {}, about.title), ` ${about.lines.join(' ')}`);
    if (ctl.step.kind !== 'board') return;
    const judged = ctl.probe(hover.x, hover.y);
    if (judged.legal) hoverBox.append(...showPreview(ctl.preview(hover)));
    else hoverBox.append(el('div', { className: 'refusal' }, judged.reason.text));
  }

  function choiceButton(one) {
    const button = el('button', { onclick: () => act(ctl.choose(one.id)), data: { choice: one.id } }, one.label);
    button.setAttribute('aria-disabled', String(!one.legal));
    if (one.from && one.to) button.append(` (${one.from.value} to ${one.to.value})`);
    if (one.text) button.append(`: ${one.text} ${one.tokensLeft} left.`);
    if (one.settlementId && one.legal && ctl.step.name === 'settlement') button.append(` (${ctl.preview(one.id).text})`);
    if (one.reason) button.append(el('small', {}, one.reason.text));
    return button;
  }

  function render() {
    const { state, step } = ctl;
    const curves = state.config.tracks.curves;
    const human = state.players[ctl.humanSeat];
    paintBoard();
    paintHover();

    const listed = step.kind === 'board' ? [] : step.choices;
    const controls = el('div', { className: 'choices' },
      step.name === 'confirm' ? el('button', { id: 'confirm', onclick: () => act(ctl.confirm()) }, 'Confirm') : null,
      step.piece?.rotations?.length > 1 ? el('button', { id: 'rotate', onclick: rotate }, 'Rotate (R)') : null,
      step.canBack ? el('button', { id: 'back', onclick: () => { ctl.back(); act({ ok: true }); } }, 'Step back') : null,
      step.canCancel ? el('button', { id: 'cancel', onclick: () => { ctl.cancel(); act({ ok: true }); } }, 'Cancel') : null,
      ctl.phase === 'over' && onNewGame ? el('button', { id: 'again', onclick: onNewGame }, 'New game') : null);

    const head = el('tr', {}, ...['Player', 'Points', 'Buildings', 'Tokens', 'Beacons', 'Scored',
      ...Object.values(BUILDING_NAMES)].map((t) => el('th', {}, t)));
    const rows = ctl.standings().sort((a, b) => a.seat - b.seat).map((row) => {
      const player = state.players[row.seat];
      return el('tr', { className: ctl.phase !== 'over' && row.seat === ctl.activeSeat ? 'active' : '' },
        el('td', {}, `${player.name} (${player.colour})${ctl.phase === 'over' ? `, place ${row.rank}` : ''}`),
        ...[row.score, row.points.buildings, row.points.tokens, row.points.beacons, row.settlementsScored,
          ...Object.keys(BUILDING_NAMES).map((type) => curves[type][player.tracks[type]])].map((v) => el('td', {}, String(v))));
    });

    panel.replaceChildren(
      el('div', { className: 'prompt', id: 'prompt', data: { step: step.name } }, step.prompt),
      ...step.notes.map((text) => el('div', { className: 'note' }, text)),
      el('div', { className: 'refusal', id: 'refusal' }, refusal),
      el('div', { className: 'choices', id: 'choices' }, ...listed.map(choiceButton)),
      ...(step.kind === 'board' ? [] : showPreview(ctl.preview())),
      controls,
      hoverBox,
      el('div', {}, human ? `Your cards: ${human.hand.map((c) => `${BUILDING_NAMES[c.first]} then ${BUILDING_NAMES[c.second]}`).join(' | ') || 'none'}. Deck: ${state.deck.length}.` : ''),
      el('div', { className: 'beacons' }, ...state.beacons.tiers.map((slot) =>
        el('span', { title: ctl.describeBeacon(slot.tier).lines.join(' ') },
          `${slot.minSettlementSize}+ ${BEACON_CARDS.find((c) => c.id === slot.cardId).name}: ${slot.tokensRemaining} of ${slot.tokensTotal}`))),
      el('table', { className: 'scores' }, head, ...rows),
      el('div', { className: 'log', id: 'log' }, ...ctl.history.slice().reverse().map((entry) => el('p', {}, entry.text))),
    );
  }

  render();
  schedule();
}
