// The game table. It draws what the controller says and passes presses back.
// All rules, reasons and previews come from the controller.
//
//   mountTable(root, controller, { onFinish, onExit, onHelp }) -> { destroy() }
//
// `botDelay` (milliseconds) replaces every pause, for tests.

import { loadArt } from '../art.js';
import { BUILDING_NAMES } from '../../game/text.js';
import { createBoard } from './board.js';
import { chooseLayout, chooseTiltLayout, PIECE_SCALE, TILT } from './layout.js';
import { createOver, place } from './over.js';
import { box, el, icon, pieceArt, setBackground, styleSheet } from './parts.js';
import {
  beaconsPanel, cardElement, handPanel, headPanel, legendPanel, logPanel, logLines,
  playersPanel, sheetPanel, tracksPanel,
} from './panels.js';
import {
  confirmLabel, litCells, newsLine, onlyPairsPay, payWith, plural, promptFor, scoreBreakdownLine, trailFor,
} from './view.js';

// How long each rival move stays on screen, by what it was.
const SPEEDS = {
  slow: { build: 2500, score: 4500 },
  normal: { build: 1600, score: 3200 },
  fast: { build: 500, score: 1000 },
};
const OWN_MOVE = { build: 600, score: 1200 };  // long enough for your points to count up
const LEAD = 300;                              // before the first move with nothing to read
const SPEED_KEY = 'segovia-speed';
const LONG_PRESS = 400;
const TILT_TIME = 700;

const ACTION_BUTTONS = {
  playCard: ['Build', 'Place both buildings.', 'action-play-card'],
  startSettlement: ['Settle', 'New tower. Raise a value.', 'action-found'],
  scoreSettlement: ['Score', 'Bury one, then lock.', 'action-score'],
  restock: ['Restock', 'Swap cards. Refill to 3.', 'action-discard'],
};

const readSpeed = () => {
  try { return SPEEDS[localStorage.getItem(SPEED_KEY)] ? localStorage.getItem(SPEED_KEY) : 'normal'; } catch { return 'normal'; }
};
const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountTable(root, controller, { onFinish, onExit, onHelp, botDelay = null } = {}) {
  let table = null;
  let destroyed = false;
  Promise.all([styleSheet('../shared/theme.css'), styleSheet('table.css'), loadArt()]).then(() => {
    if (!destroyed) table = createTable(root, controller, { onFinish, onExit, onHelp, botDelay });
  });
  return {
    destroy() {
      destroyed = true;
      table?.destroy();
    },
  };
}

function createTable(root, ctl, { onFinish, onExit, onHelp, botDelay }) {
  const { width: columns, height: rows } = ctl.state.board;
  const playerCount = ctl.state.players.length;
  const board = createBoard({ columns, rows, playerCount });

  const left = el('div', { class: 'tb-col tb-left' });
  const promptSlot = el('div', { class: 'tb-prompt-slot' });
  const middle = el('div', { class: 'tb-mid' }, promptSlot, el('div', { class: 'tb-stage' }, board.frame));
  const over = createOver({ board, columns, rows });
  const right = el('div', { class: 'tb-col tb-right' });
  const tip = el('div', { class: 'tb-tip', role: 'tooltip' });
  const spoken = el('div', { class: 'tb-sr', 'aria-live': 'assertive' });
  const overlay = el('div', { class: 'tb-overlay' });
  const fan = el('div', { class: 'tb-fan' });
  const view = el('div', { class: 'tb-table' }, left, middle, right, fan, over.node, tip, overlay, spoken);
  tip.hidden = true;
  overlay.hidden = true;
  root.replaceChildren(view);

  let destroyed = false;
  let layout = null;
  let speed = readSpeed();
  let ui = freshUi('');
  let hover = null;          // square under the mouse or the keyboard cursor
  let pointerKind = 'mouse';
  let cursor = null;         // keyboard cursor, shown only after an arrow key
  let holding = null;        // { prompt, timer, rival } while a move is being shown
  let botTimer = null;
  let tipTimer = null;
  let pressTimer = null;
  let swallowClick = false;
  let refusal = null;        // { bad, ring } on the board while its message shows
  // What the rivals have placed and done: in the last move, and since your own.
  let latest = { cells: [], tracks: [] };
  let since = { cells: [], tracks: [], moves: [] };
  let offered = [];          // squares that can be chosen at this step
  let ended = ctl.phase === 'over';
  // A game finished at this table belongs to the result screen, so the table
  // offers no way out of its own then; it does for one that arrived finished.
  const arrivedOver = ended;
  const mayLeave = () => !ended || arrivedOver;
  let finishCalled = false;
  let menuOpen = false;
  const timers = new Set();
  let tilted = false;       // the angled table view
  let tilting = null;       // ends the change of view under way
  let clean = false;        // every panel and message hidden, for a picture
  let pointer = null;       // where the mouse or finger is, over the board
  let ghostCells = [];      // the squares of the piece following the pointer
  let arriving = { key: '', at: new Map(), last: 0 };   // score lines on their way in

  let pulseTurn = null;     // the turn in which the beacons left last pulsed
  let pulseStart = 0;
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  const me = () => Math.max(0, ctl.humanSeat);
  const myTurn = () => ctl.waitingFor === 'human';

  function freshUi(key) {
    return { key, marked: null, pairMode: false, burySel: null, restock: new Set(), touchKey: null, cache: new Map() };
  }

  const stepKey = () => `${ctl.state.turnCount}|${ctl.activeSeat}|${ctl.step.name}|${JSON.stringify(ctl.selection)}`;

  // Previews do not change within a step, so each is worked out once.
  function previewOf(choice) {
    const key = choice === undefined ? '*' : JSON.stringify(choice);
    if (!ui.cache.has(key)) ui.cache.set(key, ctl.preview(choice));
    return ui.cache.get(key);
  }

  // ---- layout ---------------------------------------------------------------

  function applyLayout() {
    const size = { width: innerWidth, height: innerHeight };
    layout = chooseLayout(size, { columns, rows });
    const lean = tilted ? chooseTiltLayout(size, { columns, rows }) : null;
    tilted = Boolean(lean);
    layout.tilt = lean;
    const set = (name, value) => view.style.setProperty(name, value);
    set('--c', `${lean ? lean.square : layout.square}px`);
    set('--left', `${layout.left}px`);
    set('--mid', `${layout.middle}px`);
    set('--right', `${layout.right}px`);
    if (lean) {
      set('--tx', `${lean.left}px`);
      set('--ty', `${lean.top}px`);
      set('--side', `${lean.side}px`);
      set('--px', `${lean.prompt.left}px`);
      set('--py', `${lean.prompt.top}px`);
      set('--pw', `${lean.prompt.width}px`);
      set('--ry', `${lean.rightTop}px`);
      set('--cw', `${lean.card.width}px`);
      set('--ch', `${lean.card.height}px`);
      set('--fan', `${lean.card.height + 22}px`);
      fan.style.setProperty('--k', String(lean.card.k));
    }
    view.classList.toggle('tb-tilted', tilted);
    view.classList.toggle('tb-3d', tilted);
    view.dataset.mode = layout.mode;
  }

  // ---- messages -------------------------------------------------------------

  function placeTip(anchor) {
    tip.hidden = false;
    const at = anchor.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    // A beacon card's words go beside the list, so no other card is covered.
    const panel = anchor.closest?.('.tb-beacons')?.getBoundingClientRect();
    const beside = panel && panel.left - size.width - 12 > 4;
    tip.classList.toggle('tb-beside', Boolean(beside));
    if (beside) {
      tip.classList.remove('tb-below');
      tip.style.left = `${panel.left - size.width - 12}px`;
      tip.style.top = `${Math.max(6, Math.min(innerHeight - size.height - 6, at.top + at.height / 2 - size.height / 2))}px`;
      return;
    }
    const below = at.top - size.height - 12 < 4;
    const x = Math.max(6, Math.min(innerWidth - size.width - 6, at.left + at.width / 2 - size.width / 2));
    const y = below ? Math.min(innerHeight - size.height - 6, at.bottom + 11) : at.top - size.height - 11;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
    tip.style.setProperty('--ax', `${Math.max(8, Math.min(size.width - 20, at.left + at.width / 2 - x - 6))}px`);
    tip.classList.toggle('tb-below', below);
  }

  function showTip(anchor, content, kind) {
    if (tip.dataset.kind === 'bad' && !tip.hidden && kind !== 'bad') return;
    tip.dataset.kind = kind;
    tip.replaceChildren(...[].concat(content).filter(Boolean));
    placeTip(anchor);
  }

  function hideTip(kind) {
    if (!kind || tip.dataset.kind === kind) {
      tip.hidden = true;
      tip.dataset.kind = '';
    }
  }

  function clearRefusal() {
    clearTimeout(tipTimer);
    if (!refusal && tip.dataset.kind !== 'bad') return;
    refusal = null;
    hideTip('bad');
    renderPointer();
  }

  /** Says why something cannot be done, beside what was pressed. */
  function refuse(anchor, text, { bad = null, ring = [] } = {}) {
    clearTimeout(tipTimer);
    refusal = bad || ring.length ? { bad, ring } : null;
    hideTip();
    renderPointer();
    spoken.textContent = '';
    spoken.textContent = text;
    const onBoard = anchor?.classList.contains('tb-anchor');
    showTip(anchor?.isConnected ? anchor : promptSlot, el('span', {}, onBoard ? el('b', {}, 'Not here. ') : null, text), 'bad');
    tipTimer = setTimeout(clearRefusal, 4000);
  }

  // A refusal from the controller, anchored to a panel element found by selector.
  function answer(result, selector) {
    if (result.ok) return true;
    const cells = result.reason.cells ?? [];
    refuse(view.querySelector(selector), result.reason.text, { ring: cells });
    return false;
  }

  function info(anchor, title, lines, kind = 'info') {
    showTip(anchor, el('span', {}, el('b', {}, `${title}. `), lines.join(' ')), kind);
  }

  // ---- rendering ------------------------------------------------------------

  const allSettlements = () => ctl.state.players.flatMap((_, seat) => ctl.settlements(seat));

  // The worth of each of your settlements, as things stand or with one more choice.
  function worthOf(choice) {
    const key = `worth:${choice ?? ''}`;
    if (!ui.cache.has(key)) ui.cache.set(key, ctl.worth(choice));
    return ui.cache.get(key);
  }

  const showsWorth = () => myTurn() && !ended && !holding
    && (ctl.step.name === 'action' || ['playCard', 'startSettlement'].includes(ctl.selection.action));

  function render() {
    if (destroyed) return;
    const key = stepKey();
    if (key !== ui.key) {
      ui = freshUi(key);
      refusal = null;
      hideTip();
      clearTimeout(tipTimer);
      if (ctl.step.name === 'bury' && myTurn()) ui.burySel = bestBurial();
    }
    const focused = view.contains(document.activeElement) ? document.activeElement.dataset.key : null;

    view.dataset.step = ctl.step.name;
    view.dataset.action = (myTurn() && ctl.selection.action) || '';
    view.dataset.turn = ctl.state.turnCount;
    view.dataset.busy = holding || ctl.waitingFor === 'bot' ? '1' : '';
    renderPrompt();
    renderColumns();
    board.sync(ctl.state, allSettlements(), { motion: !stillness() && botDelay !== 0 });
    renderStep();
    renderPointer();

    if (focused && !view.contains(document.activeElement)) {
      (view.querySelector(`[data-key="${focused}"]`) ?? promptSlot.querySelector('button') ?? board.hit)
        .focus({ preventScroll: true });
    }
  }

  function bestBurial() {
    const legal = ctl.step.choices.filter((one) => one.legal);
    const totals = new Map(legal.map((one) => [one.id, ctl.preview(one.id).total]));
    return legal.sort((a, b) => totals.get(b.id) - totals.get(a.id))[0]?.id ?? null;
  }

  function promptModel() {
    if (ended) {
      const last = ctl.history.filter((entry) => entry.type === 'gameEnded').pop();
      const deck = last?.text.startsWith('Every hand');
      return { big: deck ? 'Every hand is empty. The game is over' : 'The last beacon is taken. The game is over', sub: '' };
    }
    if (holding?.prompt) return holding.prompt;
    const state = ctl.state;
    const selection = ctl.selection;
    const needsPreview = ctl.step.name === 'confirm';
    return promptFor({
      noMatch: missingNames(),
      restock: restocking() && { out: ui.restock.size, draws: restocking().choice?.draws ?? 0 },
      marked: pairing(),
      news: newsLine(since.moves),
      step: ctl.step,
      selection,
      preview: needsPreview ? previewOf() : null,
      handSize: state.players[me()].hand.length,
      discardOnly: ctl.step.name === 'action' && Boolean(ctl.step.choices.find((one) => one.id === 'discardPass')?.legal),
      activeName: state.players[ctl.activeSeat].name,
    });
  }

  /** How many of two cards have been pressed, while paying with two. */
  const pairing = () => (ctl.step.name === 'payment' && myTurn() && (ui.pairMode || ui.marked) ? (ui.marked ? 1 : 0) : null);

  /** While restocking: the choice that the marked cards make, if they make one. */
  function restocking() {
    if (ctl.step.name !== 'restock' || !myTurn()) return null;
    const { hand } = ctl.state.players[me()];
    const id = hand.filter((card) => ui.restock.has(card.id)).map((card) => card.id).join('+') || 'none';
    return { choice: ctl.step.choices.find((one) => one.id === id) ?? null };
  }

  /** The square tower's totals, square by square. */
  function towerTotals() {
    const { step } = ctl;
    if (step.name !== 'squareTower' || !myTurn() || ended || holding) return null;
    const totals = new Map(step.choices.map((one) => [one.cells[0], previewOf(one.id).total]));
    const best = Math.max(...totals.values());
    return { totals, best, same: [...totals.values()].every((one) => one === best) };
  }

  /** When only two cards can pay, the buildings no card in hand shows. */
  function missingNames() {
    const { step, selection } = ctl;
    if (step.name !== 'payment' || !myTurn() || !onlyPairsPay(step.choices)) return null;
    const settlement = ctl.settlements(me()).find((one) => one.id === selection.settlement);
    return [...new Set(settlement.buildings.map((one) => BUILDING_NAMES[one.type]))];
  }

  const button = (kind, label, data, ...extra) => el('button', {
    class: `btn ${kind}`, type: 'button', data: { ...data, key: data.key ?? data.do },
  }, ...extra, label);

  function promptButtons() {
    if (ended) return arrivedOver ? [button('quiet', 'Leave the table', { do: 'leave' })] : [];
    if (holding?.prompt || !myTurn()) return [];
    const { step } = ctl;
    const out = [];
    if (step.name === 'action') {
      const actions = ctl.actions();
      if (actions.find((one) => one.id === 'discardPass').legal) {
        const empty = !ctl.state.players[me()].hand.length;
        return [actionButton('discardPass', empty ? ['Pass', 'Your turn ends.', 'action-discard'] : ['Discard', 'Throw away one card.', 'action-discard'], null)];
      }
      return actions.filter((one) => ACTION_BUTTONS[one.id]).map((one) => actionButton(one.id, ACTION_BUTTONS[one.id], one.reason));
    }
    if (step.name === 'build') {
      for (const one of step.choices) {
        const up = one.to === null ? 'is at the top' : `${one.from} → ${one.to}`;
        out.push(button('go tb-which', el('span', {}, `Build ${BUILDING_NAMES[one.type]}`, el('small', {}, `${BUILDING_NAMES[one.raises]} ${up}`)), {
          do: 'build', choice: one.id, key: `build-${one.id}`,
        }));
      }
    }
    if (step.name === 'restock') {
      const { choice } = restocking();
      if (choice) out.push(button('go', `${ui.restock.size ? `Swap ${ui.restock.size}` : `Draw ${choice.draws}`}`, { do: 'restock' }));
    }
    if (step.name === 'confirm') {
      const selection = ctl.selection;
      const preview = previewOf();
      out.push(button('go', confirmLabel(selection, preview, ctl.state.players[me()].hand.length), { do: 'confirm' }));
    }
    if (step.name === 'bury' && ui.burySel) {
      const chosen = step.choices.find((one) => one.id === ui.burySel);
      out.push(button('go', `Bury ${BUILDING_NAMES[chosen.type]}`, { do: 'bury' }));
    }
    if (step.piece?.rotations?.length > 1) {
      out.push(button('quiet', 'Rotate', { do: 'rotate' }, icon('rotate')));
      out[out.length - 1].append(el('kbd', {}, 'R'));
    }
    if (step.canBack) out.push(button('quiet', 'Step back', { do: 'back' }, icon('back')));
    if (step.canCancel) out.push(button('quiet', 'Cancel', { do: 'cancel' }));
    return out;
  }

  function actionButton(id, [name, words, art], reason) {
    return el('button', {
      class: `tb-act${reason ? ' tb-off' : ''}`,
      type: 'button',
      data: { action: id, key: `action-${id}`, tip: reason?.text },
      'aria-disabled': reason ? 'true' : null,
      'aria-label': `${name}. ${words}${reason ? ` Not possible: ${reason.text}` : ''}`,
    }, setBackground(el('i', { class: 'tb-ic' }), art), el('span', {}, el('b', {}, name),
      el('span', {}, words)));
  }

  function renderPrompt() {
    const model = promptModel();
    const { step } = ctl;
    const busy = holding?.prompt || !myTurn() || ended;
    // When only one building fits, saying so takes the place of the step labels.
    const why = !busy && step.name === 'tower' && step.notes.length ? step.notes[step.notes.length - 1] : '';
    const trail = busy || why || step.kind === 'none' ? [] : trailFor(step, ctl.selection);
    const long = model.big.length > 30;
    const words = step.name === 'action' && !busy ? model.big.replace(': ', ':\n') : model.big;
    let sub = step.name === 'payment' && trail.length ? '' : model.sub;
    // Why there was no choice of building, and what the figures on the squares mean.
    if (why) sub = why;
    const totals = busy ? null : towerTotals();
    if (totals) sub = totals.same ? `Every square scores ${totals.best}.` : `Each square shows its total. The most is ${totals.best}.`;
    const say = el('div', { class: 'tb-say', title: busy ? null : step.prompt },
      trail.length ? el('div', { class: 'tb-trail' }, trail.map((part) =>
        el('i', { class: part.state ? `tb-${part.state}` : '' }, part.label + (part.state === 'done' ? ' ✓' : '')))) : null,
      el('div', { class: `tb-big${long ? ' tb-long' : ''}`, role: 'status' }, words),
      sub ? el('div', { class: 'tb-sub' }, sub) : null,
      busy ? null : el('span', { class: 'tb-sr' }, step.prompt));
    promptSlot.replaceChildren(el('div', { class: `paper tb-prompt${step.name === 'action' && !busy ? ' tb-actions' : ''}` },
      say, promptButtons()));
  }

  function playerRows() {
    const state = ctl.state;
    return state.players.map((player, seat) => {
      const own = ctl.settlements(seat);
      return {
        seat,
        name: player.name,
        colour: player.colour,
        score: player.score,
        scored: own.filter((one) => one.scored).length,
        open: own.filter((one) => !one.scored).length,
        me: seat === ctl.humanSeat,
        // While a rival's move is shown, the highlight stays with whoever made it.
        active: !ended && ctl.phase !== 'over' && seat === (holding?.rival ? holding.seat : ctl.activeSeat) && seat !== ctl.humanSeat,
      };
    });
  }

  function tracks() {
    const state = ctl.state;
    // The track that goes up when this new settlement is started.
    const raise = myTurn() && ctl.selection.build ? previewOf()?.raise : null;
    const panel = tracksPanel({
      players: state.players,
      curves: state.config.tracks.curves,
      me: me(),
      chosen: raise?.track ?? null,
      about: (type) => {
        const about = ctl.describeTrack(me(), type);
        return `${about.title}. ${about.lines.join(' ')}`;
      },
    });
    const raised = holding ? (holding.rival ? latest.tracks : []) : myTurn() ? since.tracks : [];
    for (const [type, colour] of raised) panel.querySelector(`[data-dot="${type}-${colour}"]`)?.classList.add('tb-dot-new');
    return panel;
  }

  const scoreChoosing = () => myTurn() && ctl.selection.action === 'scoreSettlement' && !holding;

  function beacons() {
    const state = ctl.state;
    const step = ctl.step;
    const selection = scoreChoosing() ? ctl.selection : {};
    const tiers = state.beacons.tiers.map((slot) => {
      const choice = scoreChoosing() && step.name === 'beacon' ? step.choices.find((one) => one.tier === slot.tier) : null;
      let look = slot.tokensRemaining ? '' : 'tb-out';
      if (choice) look = choice.legal ? 'tb-open' : slot.tokensRemaining ? 'tb-short' : 'tb-out';
      else if (selection.beacon) look = Number(selection.beacon) === slot.tier ? 'tb-pick' : `${look} tb-dimmed`;
      const about = ctl.describeBeacon(slot.tier);
      return {
        tier: slot.tier,
        cardId: slot.cardId,
        need: slot.minSettlementSize,
        left: slot.tokensRemaining,
        total: slot.tokensTotal,
        state: look,
        upTo: choice?.legal ? previewOf(choice.id).total : undefined,
        tip: about.lines.join(' '),
      };
    });
    const count = tiers.reduce((sum, slot) => sum + slot.left, 0);
    const least = tiers.find((slot) => slot.need > 1)?.need ?? 3;
    return beaconsPanel({
      tiers,
      left: count,
      urgent: pulseFor(count),
      note: selection.beacon || (scoreChoosing() && step.name === 'bury')
        ? 'This beacon goes on the building you bury.'
        : el('span', {}, el('b', {}, `${tiers[2]?.need ?? least}+`), ` means it needs ${tiers[2]?.need ?? least} or more buildings.`),
    });
  }

  // At the last two beacons the number pulses once a turn, not at every redraw.
  // Returns how far into the pulse to start, or null for none.
  function pulseFor(count) {
    if (count > 2 || count < 1) return null;
    if (pulseTurn !== ctl.state.turnCount) {
      pulseTurn = ctl.state.turnCount;
      pulseStart = performance.now();
    }
    const elapsed = performance.now() - pulseStart;
    return elapsed < 1800 ? elapsed : null;
  }

  function sheet() {
    const selection = ctl.selection;
    const step = ctl.step;
    let preview = previewOf();
    if (step.name === 'bury' && ui.burySel) preview = previewOf(ui.burySel);
    if (step.name === 'squareTower' && hover) {
      const judged = ctl.probe(hover.x, hover.y);
      if (judged?.legal) preview = previewOf(judged.choice.id);
    }
    const hand = ctl.state.players[me()].hand;
    const cards = selection.payment.split('+').map((id) => hand.find((card) => card.id === id)).filter(Boolean);
    const names = cards.map((card) => `${BUILDING_NAMES[card.first]} / ${BUILDING_NAMES[card.second]}`);
    const paidWith = cards.length === 2 ? 'You pay with two cards.' : `You pay with your ${names[0]} card.`;
    let label = preview.exact ? (step.name === 'squareTower' ? 'With the tower here' : 'Total') : 'Total, up to';
    // Where every square pays the same, the total is already exact.
    if (!preview.exact && towerTotals()?.same) {
      preview = previewOf(step.choices[0].id);
      label = 'Total';
    }
    return sheetPanel({
      preview,
      paidWith,
      label,
      more: step.name === 'squareTower' ? 'The best squares are filled in.' : null,
      arrive: arrival(`${ctl.state.turnCount}|${selection.settlement}|${selection.payment}`),
    });
  }

  // The lines of a sum arrive one after another, and only new ones do: the sheet
  // is drawn afresh often, and a line on its way carries on from where it was.
  function arrival(key) {
    if (arriving.key !== key) arriving = { key, at: new Map(), last: 0 };
    return (line) => {
      if (stillness() || botDelay === 0) return null;
      const now = performance.now();
      if (!arriving.at.has(line)) {
        arriving.last = Math.max(now, arriving.last + 120);
        arriving.at.set(line, arriving.last);
      }
      const delay = arriving.at.get(line) - now;
      return delay > -200 ? delay : null;
    };
  }

  const showsSheet = () => scoreChoosing() && Boolean(ctl.selection.payment);

  function hand() {
    const state = ctl.state;
    if (ctl.humanSeat < 0) return handPanel({ cards: [], note: '' });
    const step = ctl.step;
    const live = myTurn() && !(holding && holding.prompt);
    const selection = live ? ctl.selection : {};
    // In the narrower columns the deck count takes this line; the arrows on the cards show the order.
    let noteText = layout.mode === 'full' ? 'Left building goes first' : '';
    let extra = null;
    // No card shows what is wanted: every card is on offer, as half of a pair.
    const pairsOnly = live && step.name === 'payment' && onlyPairsPay(step.choices);
    const two = live ? pairing() : null;
    const canPair = (card) => step.choices.some((one) => one.pair && one.legal && one.cards.some((c) => c.id === card.id));
    if (selection.action === 'playCard' && layout.mode === 'full') noteText = 'Playing one card';
    if (live && step.name === 'payment') {
      noteText = ui.marked ? 'Now press a second card' : pairsOnly || ui.pairMode ? 'Press any 2 cards' : 'Or press 2 others';
      const pairs = step.choices.filter((one) => one.pair && one.legal);
      if (!pairsOnly && pairs.length) {
        // The most a pair can score, so that it is not missed.
        const most = selection.action === 'scoreSettlement' ? `: up to ${Math.max(...pairs.map((one) => previewOf(one.id).total))}` : '';
        extra = el('button', {
          class: `btn ${ui.pairMode ? 'go' : 'quiet'} tb-pairs`, type: 'button', data: { do: 'pairs', key: 'pairs' },
          'aria-pressed': String(ui.pairMode),
        }, `Pay with 2 cards${most}`);
      }
    }
    // Which cards fit, before one is chosen.
    const discarding = step.name === 'action' && live && ctl.actions().some((one) => one.id === 'discardPass' && one.legal);
    const fits = live && !discarding && (step.name === 'action' || step.name === 'card') ? ctl.cards() : [];
    const playing = ['build', 'tower', 'first', 'second', 'confirm'].includes(step.name) && ['playCard', 'startSettlement'].includes(selection.action);
    const cards = state.players[ctl.humanSeat].hand.map((card) => {
      const options = {};
      let classes = '';
      const fit = fits.find((one) => one.id === card.id);
      if (fit) {
        if (!fit.legal) {
          classes = 'tb-wait';
          options.tip = fit.reason.text;
          const short = fit.reason.short ?? 'does not fit';
          options.warn = short[0].toUpperCase() + short.slice(1);
        } else if (fit.startOnly) {
          options.note = 'Only starts a settlement';
          options.tip = `${fit.why.text} You can start a new settlement with this card.`;
        }
      } else if (playing) {
        const chosen = card.id === selection.card;
        classes = chosen ? 'tb-used' : 'tb-wait';
        if (chosen && selection.action === 'playCard') {
          options.done = Boolean(selection.first) && step.name !== 'confirm';
          options.now = step.name === 'second';
        }
      } else if (live && step.name === 'restock') {
        const out = ui.restock.has(card.id);
        classes = out ? 'tb-used' : '';
        options.spent = out;
      } else if (live && step.name === 'payment') {
        const single = step.choices.find((one) => !one.pair && one.cards[0].id === card.id);
        if (ui.marked === card.id) classes = 'tb-used';
        else if (two !== null ? !canPair(card) : !single.legal && !pairsOnly) classes = 'tb-wait';
        if (selection.action === 'scoreSettlement' && single.legal && !ui.pairMode && !ui.marked) {
          options.note = `up to ${previewOf(single.id).total}`;
        }
      } else if (live && step.name === 'confirm') {
        const spent = selection.payment?.split('+') ?? [selection.discard];
        classes = spent.includes(card.id) ? 'tb-used' : 'tb-wait';
      }
      return cardElement(card, { ...options, classes });
    });
    return handPanel({ cards, note: noteText, extra, deck: state.deck.length });
  }

  function renderColumns() {
    const state = ctl.state;
    const compact = layout.mode !== 'full';
    const log = () => logPanel(ctl.history, state.players);
    const colour = state.players[me()].colour;
    const beaconBox = beacons();
    const bottom = showsSheet() ? sheet() : hand();
    const head = () => headPanel({ tilted, canTilt: layout.mode !== 'stack' });
    fan.replaceChildren();
    if (tilted) {
      // The tracks come out only while a settlement is being started.
      const raising = myTurn() && ctl.selection.action === 'startSettlement';
      left.replaceChildren(head(), raising ? tracks() : playersPanel(playerRows(), false));
      right.replaceChildren(beaconBox);
      fan.replaceChildren(bottom);
    } else if (layout.mode === 'narrow' || layout.mode === 'stack') {
      left.replaceChildren();
      right.replaceChildren(head(), playersPanel(playerRows(), true), beaconBox, tracks(), bottom);
    } else {
      left.replaceChildren(head(), playersPanel(playerRows(), compact), tracks(), legendPanel(colour), log());
      right.replaceChildren(beaconBox, bottom);
    }
    const help = view.querySelector('.tb-head [data-tool="menu"]');
    help?.setAttribute('aria-expanded', String(menuOpen));
  }

  function renderStep() {
    offered = [];
    over.flags.replaceChildren();
    if (clean) {
      board.showStep({ state: ctl.state });
      return;
    }
    const state = ctl.state;
    const step = ctl.step;
    const seat = me();
    const live = myTurn() && !ended && !(holding && holding.prompt);
    const selection = live ? ctl.selection : {};
    // The marks name the player in the headline while a move is shown, and
    // everything since your last turn once it is yours, until you act.
    const marked = holding ? (holding.rival ? latest.cells : []) : myTurn() && !selection.action ? since.cells : [];
    const options = { state, recent: marked };
    let labels = [];

    if (live && step.name === 'draft') {
      options.spots = step.choices.filter((one) => one.legal);
      offered = options.spots.map((one) => one.y * columns + one.x);
    } else if (live && step.kind === 'board') {
      options.lit = litCells(step);
      offered = options.lit;
    }
    options.pending = live ? ctl.pending.map((piece) => ({ ...piece, seat })) : [];

    if (live && step.name === 'settlement') {
      const open = step.choices.filter((one) => one.legal);
      options.outlines = open.map((one) => one.cells);
      labels = open.map((one) => ({ id: one.id, cells: one.cells, words: [`up to ${previewOf(one.id).total}`] }));
    }
    if (selection.action === 'scoreSettlement' && selection.settlement) {
      const chosen = ctl.settlements(seat).find((one) => one.id === selection.settlement);
      const tokens = state.resources.filter((token) => chosen.tokens.includes(token.id));
      options.focus = new Set([...chosen.cells, ...tokens.map((token) => token.y * columns + token.x)]);
      options.outlines = [chosen.cells];
      if (step.name === 'squareTower') {
        for (const cell of options.lit) options.focus.add(cell);
        options.outlines = [chosen.cells];
      }
      if (selection.squareTower) options.focus.add(selection.squareTower.y * columns + selection.squareTower.x);
    }
    if (live && step.name === 'bury') {
      const legal = step.choices.filter((one) => one.legal);
      labels = legal.map((one) => ({
        id: one.id,
        cells: one.cells,
        on: one.id === ui.burySel,
        words: [`Bury ${BUILDING_NAMES[one.type]}: `, `up to ${previewOf(one.id).total}`],
      }));
      const chosen = step.choices.find((one) => one.id === ui.burySel);
      if (chosen) options.pending.push({ kind: 'beacon', buildingId: chosen.id, seat });
    }
    board.showStep(options);
    drawLabels(labels);
  }

  // ---- what is drawn over the board, in screen pixels -------------------------

  const rectOf = (node) => node.getBoundingClientRect();
  const centreOf = (at, cell, dx = 0.5, dy = 0.5) => at((cell % columns) + dx, Math.floor(cell / columns) + dy);
  const bounds = () => {
    const frame = rectOf(board.frame);
    return {
      left: Math.max(2, frame.left), top: Math.max(2, frame.top),
      right: Math.min(innerWidth - 2, frame.right), bottom: Math.min(innerHeight - 2, frame.bottom),
    };
  };
  const tokenRects = () => [...board.board.querySelectorAll('.tb-token, .tb-token b')].map(rectOf);

  // The labels on your settlements and buildings that can be pressed. They never
  // lie over one another.
  function drawLabels(labels) {
    if (!labels.length || tilting) return;
    const at = over.projection(layout, tilted);
    const taken = [...tokenRects().map((rect) => ({ rect, weight: 3 }))];
    for (const one of labels.slice().sort((a, b) => Number(b.on ?? false) - Number(a.on ?? false))) {
      const node = el('button', {
        class: `tb-flag${one.on ? ' tb-on' : ''}`, type: 'button', data: { flag: one.id, key: `flag-${one.id}` },
      }, one.words.map((word) => el('span', {}, word)));
      over.flags.append(node);
      const ys = one.cells.map((cell) => Math.floor(cell / columns));
      const xs = one.cells.map((cell) => cell % columns);
      const middle = (Math.min(...xs) + Math.max(...xs) + 1) / 2;
      const centre = at(middle, (Math.min(...ys) + Math.max(...ys) + 1) / 2);
      const above = at(middle, Math.min(...ys) - 0.1);
      const below = at(middle, Math.max(...ys) + 1.1);
      // A building's label sits on it; a settlement's stands above, leaving it to be seen.
      const spots = ctl.step.name === 'bury' ? [centre, above, below] : [above, below, centre];
      taken.push({ rect: place(node, spots, taken, bounds()), weight: 1000 });
    }
  }

  // "worth 50" on each of your open settlements that could be scored now. With a
  // piece pointed at, what the figure would become.
  function drawTags(pointed) {
    over.tags.replaceChildren();
    if (clean || tilting || !showsWorth()) return;
    const now = worthOf();
    const next = pointed === undefined ? now : worthOf(pointed) ?? now;
    const at = over.projection(layout, tilted);
    const avoid = [
      ...tokenRects().map((rect) => ({ rect, weight: 1000 })),
      ...[...board.standing()].map((node) => ({ rect: rectOf(node), weight: 2 })),
      ...offered.map((cell) => ({ rect: over.cellBox(at, cell), weight: 2 })),
    ];
    if (pointed !== undefined && !tip.hidden) avoid.push({ rect: rectOf(tip), weight: 500 });
    ctl.state.board.cells.forEach((one, cell) => {
      if (one && one.kind !== 'resource') avoid.push({ rect: over.cellBox(at, cell), weight: 0.3, cell });
    });
    for (const entry of next) {
      const was = now.find((one) => one.settlementId === entry.settlementId)?.total ?? null;
      if (entry.total === null && was === null) continue;
      const changed = pointed !== undefined && entry.total !== was;
      let words = entry.total === null ? `can’t score, was ${was}` : `worth ${entry.total}`;
      if (changed && entry.total !== null && was !== null) words += `, was ${was}`;
      const node = el('div', { class: `tb-worth${changed ? ' tb-changed' : ''}`, data: { settlement: entry.settlementId, total: entry.total ?? '' } }, words);
      over.tags.append(node);
      // Inside its own settlement where possible: across two of its squares, then on one.
      const own = new Set(entry.cells);
      const low = [...entry.cells].sort((a, b) => b - a);
      const spots = [
        ...low.filter((cell) => cell % columns < columns - 1 && own.has(cell + 1)).map((cell) => centreOf(at, cell, 1, 0.78)),
        ...low.map((cell) => centreOf(at, cell, 0.5, 0.78)),
        ...low.map((cell) => centreOf(at, cell, 0.5, 0.2)),
      ];
      const harm = avoid.map((one) => (own.has(one.cell) ? { ...one, weight: 0 } : one));
      avoid.push({ rect: place(node, spots, harm, bounds()), weight: 1000 });
    }
  }

  // The outlines of the squares on offer, above the standing pieces, and the
  // square tower's total on each.
  function drawAim() {
    const totals = clean || tilting ? null : towerTotals();
    if (clean || tilting || (!tilted && !totals)) {
      over.drawAim(null, {});
      return;
    }
    over.drawAim(over.projection(layout, tilted), {
      outlines: tilted ? offered : [], totals: totals?.totals ?? null, best: totals?.best,
    });
  }

  // ---- the pointer on the board ---------------------------------------------

  /** Judges a square, turning the tile when only the other way round fits. */
  function judge(x, y) {
    let judged = ctl.probe(x, y);
    if (judged && !judged.legal && judged.turnHelps) {
      const turned = ctl.step.piece.rotations.find((one) => one !== judged.piece.rotation);
      const other = ctl.probe(x, y, { rotation: turned });
      if (other.legal) judged = other;
    }
    return judged;
  }

  function placingWords(judged) {
    const { step } = ctl;
    if (step.name === 'draft') return 'Click to start here.';
    const preview = previewOf(judged.choice.id);
    const press = pointerKind === 'touch' ? 'Tap again to place.' : 'Click to place.';
    if (step.name === 'squareTower') return `${press} This settlement scores ${preview.total}.`;
    // What this piece adds, and everything the settlement will then touch.
    const figures = (tokens) => {
      const all = tokens.map((token) => token.vp).sort((a, b) => b - a);
      return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : String(all[0]);
    };
    const added = preview.tokens.length ? ` Adds ${preview.tokens.map((token) => `a ${token.vp}`).join(' and ')}.` : '';
    const all = preview.touching.length ? ` This settlement now touches ${figures(preview.touching)}.` : ' This settlement touches no tokens.';
    if (step.name === 'tower') return `${press} A new settlement starts here.${added}${all}`;
    return `${press} ${plural(preview.size, 'building')}.${added}${all}`;
  }

  function renderPointer() {
    if (destroyed) return;
    const state = ctl.state;
    const step = ctl.step;
    ghostCells = [];
    let pointed;              // the placing choice under the pointer
    if (clean) {
      board.showPointer({ state });
      veil();
      drawAim();
      drawTags();
      return;
    }
    const options = { state, cursor };
    if (refusal) {
      options.shake = !refusal.shaken;
      refusal.shaken = true;
      options.bad = refusal.bad;
      options.ring = refusal.ring;
    }
    const live = myTurn() && !ended && !(holding && holding.prompt);
    const about = hover ? ctl.describeSquare(hover.x, hover.y) : null;
    let words = null;
    let spot = null;          // where the words hang: x, y, width, height
    let extraMarks = [];

    if (hover && !refusal) {
      const occupied = about && about.kind !== 'empty' && about.kind !== 'spot';
      const judged = live && step.kind === 'board' ? judge(hover.x, hover.y) : null;
      if (judged?.legal) {
        options.ghost = { ...judged.piece, seat: me() };
        ghostCells = judged.piece.cells;
        spot = [judged.piece.x, judged.piece.y, ...spanOf(judged.piece.cells)];
        words = el('span', {}, placingWords(judged));
        if (['tower', 'first', 'second'].includes(step.name)) pointed = judged.choice.id;
        if (step.name === 'squareTower') {
          const settlement = ctl.settlements(me()).find((one) => one.id === ctl.selection.settlement);
          extraMarks = previewOf(judged.choice.id).lines
            .filter((line) => line.source === 'token' && !settlement.tokens.includes(line.tokenId));
        }
      } else if (occupied) {
        spot = [hover.x, hover.y];
        words = el('span', {}, el('b', {}, `${about.title}. `), aboutLines(about).join(' '));
        options.settlement = about.settlementCells;
      }
    }
    board.showPointer(options);
    veil();
    for (const line of extraMarks) {
      board.board.querySelector('.tb-hover-layer').append(el('div', { class: 'tb-mark', style: markAt(line) }, `+${line.vp}`));
    }
    if (words) showTip(board.anchorAt(...spot), words, 'square');
    else hideTip('square');
    drawAim();
    drawTags(pointed);
  }

  // For your own open settlement, what it would score now, or why it cannot.
  function aboutLines(about) {
    const mine = showsWorth() && worthOf().find((one) => one.settlementId === about.settlementId);
    if (!mine) return about.lines;
    const lines = about.lines.filter((line) => !line.startsWith('Its buildings are worth'));
    return [...lines, mine.reason ? `It cannot be scored now: ${mine.reason.text}` : `Scored now, it would pay ${mine.total}.`];
  }

  const markAt = ({ x, y }) => {
    const { left: markLeft, top } = box(x + 0.5, y, 1, 1);
    return { left: markLeft, top };
  };

  // With the square tower under the pointer the sum is exact for that square.
  function updateSheet() {
    if (ctl.step.name !== 'squareTower' || !showsSheet()) return;
    view.querySelector('.tb-sheet')?.replaceWith(sheet());
  }

  function spanOf(cells) {
    const xs = cells.map((cell) => cell % columns);
    const ys = cells.map((cell) => Math.floor(cell / columns));
    return [Math.max(...xs) - Math.min(...xs) + 1, Math.max(...ys) - Math.min(...ys) + 1];
  }

  // ---- the table view: what the pointer is on, and what hides what ----------
  // The hit layer lies flat on the board, under the standing pieces. A square
  // that can be acted on is picked through them, and they fade so it is seen;
  // anywhere else a press on a standing piece means that piece's square.

  const tokenOn = (x, y) => ctl.state.resources.some((token) => token.x === x && token.y === y);

  function actionable({ x, y }) {
    if (tokenOn(x, y)) return true;
    const { step } = ctl;
    if (!myTurn() || ended || holding?.prompt) return false;
    if (step.name === 'draft') return step.choices.some((one) => one.legal && one.x === x && one.y === y);
    if (step.kind === 'board') return Boolean(judge(x, y)?.legal);
    return step.choices.some((one) => one.cells?.includes(y * columns + x));
  }

  const within = (at, rect) => at.x >= rect.left && at.x <= rect.right && at.y >= rect.top && at.y <= rect.bottom;
  const middleOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });

  /** The square of the nearest standing piece drawn at this point. */
  function pieceSquare(at) {
    let found = null;
    let lowest = -Infinity;
    for (const node of board.standing()) {
      const rect = node.getBoundingClientRect();
      const trim = rect.width * 0.1;
      if (at.x < rect.left + trim || at.x > rect.right - trim || at.y < rect.top || at.y > rect.bottom || rect.bottom <= lowest) continue;
      lowest = rect.bottom;
      const cell = Number(node.dataset.cell);
      found = { x: cell % columns, y: Math.floor(cell / columns) };
    }
    return found;
  }

  const onBoardArea = (target) => target === board.hit || (tilted && Boolean(target.closest?.('.tb-stage')) && !target.closest('button'));

  /** The square a pointer event means, or null. */
  function squareAt(event) {
    const plane = event.target === board.hit ? board.squareOf(event) : null;
    if (!tilted || (plane && actionable(plane))) return plane;
    return pieceSquare({ x: event.clientX, y: event.clientY }) ?? plane;
  }

  /** Fades the pieces in front of what the player is after, and of every square on offer. */
  function veil() {
    const nodes = board.standing();
    for (const node of nodes) node.classList.remove('tb-veiled');
    if (!tilted || clean || tilting) return;
    const wanted = [...ghostCells];
    if (hover && (cursor || actionable(hover))) wanted.push(hover.y * columns + hover.x);
    const points = wanted.map((cell) => middleOf(board.anchorAt(cell % columns, Math.floor(cell / columns)).getBoundingClientRect()));
    const tokens = [...view.querySelectorAll('.tb-token')].map((node) => node.getBoundingClientRect());
    const at = over.projection(layout, true);
    const squares = [...offered, ...ghostCells].map((cell) => over.cellBox(at, cell));
    const covers = (rect, one) => Math.max(0, Math.min(rect.right, one.right) - Math.max(rect.left, one.left))
      * Math.max(0, Math.min(rect.bottom, one.bottom) - Math.max(rect.top, one.top))
      > 0.06 * (one.right - one.left) * (one.bottom - one.top);
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      const hidesToken = pointer && tokens.some((token) => {
        const at = middleOf(token);
        const near = Math.hypot(pointer.x - at.x, pointer.y - at.y) < token.width * 1.2;
        return within(at, rect) && (near || within(pointer, rect));
      });
      if (hidesToken || points.some((spot) => within(spot, rect)) || squares.some((one) => covers(rect, one))) node.classList.add('tb-veiled');
    }
  }

  // ---- changing the view ------------------------------------------------------

  // A board last pressed with the mouse keeps the focus, and its outline would
  // show round the picture at the next key. A keyboard player keeps theirs.
  function dropFocus() {
    if (pointerKind !== 'key' && document.activeElement === board.hit) board.hit.blur();
  }

  /** Tilts the board over, or back. Nothing chosen this turn is touched. */
  function toggleView() {
    tilting?.();
    if (!tilted && !chooseTiltLayout({ width: innerWidth, height: innerHeight }, { columns, rows })) return;
    dropFocus();
    closeOverlay();
    clearRefusal();
    hideTip();
    hover = null;
    cursor = null;
    pointer = null;
    ui.touchKey = null;
    const lean = !tilted;
    const redraw = (to) => {
      tilted = to;
      applyLayout();
      render();
    };
    if (stillness()) {
      redraw(lean);
      return;
    }
    // The movement is played with the table view laid out, to or from where the
    // board lies in the flat one.
    let flat = board.frame.getBoundingClientRect();
    redraw(lean);
    if (!lean) {
      flat = board.frame.getBoundingClientRect();
      redraw(true);
    }
    moveBoard(flat, lean);
  }

  function moveBoard(flat, lean) {
    const to = layout.tilt;
    const dx = flat.left + flat.width / 2 - (to.left + to.width / 2);
    const dy = flat.top + flat.height / 2 - (to.top + to.height / 2);
    const moves = [];
    const move = (node, frames, time = TILT_TIME) => moves.push(node.animate(lean ? frames : [...frames].reverse(), {
      duration: time, easing: 'ease-in-out', fill: 'both',
    }));
    move(board.frame, [
      { transform: `translate(${dx}px,${dy}px) rotateX(0deg) scale(${flat.width / to.width})` },
      { transform: `translate(0px,0px) rotateX(${TILT.angle}deg) scale(1)` },
    ]);
    for (const node of board.standing()) {
      move(node, [{ transform: 'rotateX(0deg) scale(1)' }, { transform: `rotateX(${-TILT.angle}deg) scale(${PIECE_SCALE})` }]);
    }
    for (const node of board.frame.querySelectorAll('.tb-shadow, .tb-edge')) move(node, [{ opacity: 0 }, { opacity: 1 }]);
    const panels = [left, right, fan, promptSlot];
    // Panels of the view being left fade out; those of the new one fade in.
    if (lean) for (const node of panels) move(node, [{ opacity: 0 }, { opacity: 1 }]);
    else for (const node of panels) moves.push(node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }));
    const done = () => {
      if (tilting !== done) return;
      tilting = null;
      over.node.hidden = false;
      if (!lean && !destroyed) {
        tilted = false;
        applyLayout();
        render();
        for (const node of [left, right, promptSlot]) node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
      }
      for (const one of moves) one.cancel();
      if (!destroyed) {
        renderStep();
        renderPointer();
      }
    };
    tilting = done;
    // Nothing measured on screen holds while the board moves.
    over.node.hidden = true;
    moves[0].onfinish = done;
  }

  function setClean(on) {
    if (on === clean) return;
    dropFocus();
    closeOverlay();
    clearRefusal();
    hideTip();
    hover = null;
    cursor = null;
    clean = on;
    view.classList.toggle('tb-clean', on);
    if (on) spoken.textContent = 'Clean picture. Press P or Escape, or tap, to bring the panels back.';
    render();
    if (!on) schedule();
  }

  // ---- presses ----------------------------------------------------------------

  const notNow = (anchor) => refuse(anchor, `First: ${promptModel().big.replace(/[?.]$/, '')}.`);

  function chooseAndShow(wanted, anchorSelector) {
    const ok = answer(ctl.choose(wanted), anchorSelector);
    if (ok) render();
    return ok;
  }

  // Cards can also start their action straight from "do one thing".
  function startWith(action, wanted, anchorSelector) {
    const open = ctl.actions().find((one) => one.id === action);
    if (!open.legal) {
      refuse(view.querySelector(anchorSelector), open.reason.text);
      return;
    }
    ctl.choose(action);
    const result = ctl.choose(wanted);
    if (!result.ok) ctl.cancel();
    render();
    answer(result, anchorSelector);
  }

  function pressCard(id) {
    const selector = `[data-card="${id}"]`;
    const step = ctl.step;
    if (!myTurn()) refuse(view.querySelector(selector), `It is ${ctl.state.players[ctl.activeSeat].name}’s turn.`);
    else if (step.name === 'action') {
      const discard = ctl.actions().find((one) => one.id === 'discardPass').legal;
      const card = ctl.cards().find((one) => one.id === id);
      if (discard) startWith('discardPass', id, selector);
      else if (!card.legal) refuse(view.querySelector(selector), card.reason.text);
      else startWith(card.startOnly ? 'startSettlement' : 'playCard', id, selector);
    } else if (step.name === 'card' || step.name === 'discard') chooseAndShow(id, selector);
    else if (step.name === 'restock') {
      if (!ui.restock.delete(id)) ui.restock.add(id);
      render();
    } else if (step.name === 'payment') {
      const result = payWith(step.choices, { card: id, marked: ui.marked, pairMode: ui.pairMode });
      if (result.choose) chooseAndShow(result.choose, selector);
      else if (result.mark !== undefined) {
        ui.marked = result.mark;
        render();
      } else refuse(view.querySelector(selector), result.refuse.text);
    } else notNow(view.querySelector(selector));
  }

  function pressTrack(type) {
    const about = ctl.describeTrack(me(), type);
    info(view.querySelector(`[data-track="${type}"]`), about.title, about.lines);
  }

  function pressBeacon(tier, anchor) {
    if (myTurn() && ctl.step.name === 'beacon') chooseAndShow(String(tier), `[data-beacon="${tier}"]`);
    else {
      const about = ctl.describeBeacon(tier);
      info(anchor, about.title, about.lines);
    }
  }

  function pressFlag(id) {
    if (ctl.step.name === 'settlement') chooseAndShow(id, `[data-flag="${id}"]`);
    else if (ctl.step.name === 'bury') selectBurial(id);
  }

  function selectBurial(id) {
    if (ui.burySel === id) {
      chooseAndShow(id, `[data-flag="${id}"]`);
      return;
    }
    ui.burySel = id;
    render();
  }

  function pressSquare({ x, y }) {
    if (ended) return;
    const step = ctl.step;
    const anchor = () => board.anchorAt(x, y);
    const cell = y * columns + x;
    clearRefusal();
    if (!myTurn()) {
      refuse(anchor(), `It is ${ctl.state.players[ctl.activeSeat].name}’s turn.`);
      return;
    }
    if (step.kind === 'board') {
      const judged = judge(x, y);
      if (judged.legal) {
        const key = `${judged.piece.x},${judged.piece.y},${judged.piece.rotation}`;
        if (pointerKind === 'touch' && ui.touchKey !== key) {
          ui.touchKey = key;
          hover = { x, y };
          renderPointer();
          return;
        }
        hover = null;
        hideTip();
        const result = ctl.choose({ x, y, rotation: judged.piece.rotation });
        if (result.ok) render();
        else refuse(anchor(), result.reason.text, { ring: result.reason.cells });
      } else {
        hover = null;
        refuse(anchor(), judged.reason.text, { bad: judged.piece.cells, ring: judged.reason.cells });
      }
      return;
    }
    const found = step.choices.find((one) => one.cells?.includes(cell));
    if (step.kind === 'settlement') {
      if (!found) refuse(anchor(), 'Choose one of your own settlements.', { bad: [cell] });
      else {
        const result = ctl.choose(found.id);
        if (result.ok) render();
        else refuse(anchor(), result.reason.text, { ring: result.reason.cells });
      }
    } else if (step.kind === 'building') {
      if (!found) refuse(anchor(), 'Choose a building in the settlement you are scoring.', { bad: [cell] });
      else if (!found.legal) refuse(anchor(), found.reason.text, { ring: found.cells });
      else selectBurial(found.id);
    } else {
      const about = ctl.describeSquare(x, y);
      if (about.kind !== 'empty') info(anchor(), about.title, about.lines);
      else if (step.name === 'action') refuse(anchor(), 'Choose Build, Settle, Score or Restock first.');
      else notNow(anchor());
    }
  }

  function doAction(name, choice) {
    if (name === 'leave') onExit?.();
    else if (name === 'confirm') confirmTurn();
    else if (name === 'build') { hover = null; chooseAndShow(choice, `[data-key="build-${choice}"]`); }
    // The button says what will happen, so there is nothing left to confirm.
    else if (name === 'restock') { if (ctl.choose(restocking().choice.id).ok) confirmTurn(); }
    else if (name === 'back') { ctl.back(); hover = null; render(); }
    else if (name === 'cancel') { ctl.cancel(); hover = null; render(); }
    else if (name === 'rotate') rotate();
    else if (name === 'bury') chooseAndShow(ui.burySel, '[data-do="bury"]');
    else if (name === 'pairs') { ui.pairMode = !ui.pairMode; ui.marked = null; render(); }
  }

  function rotate() {
    if (!ctl.step.piece?.rotations) return;
    ctl.rotate();
    ui.touchKey = null;
    refusal = null;
    hideTip();
    // Keep the ghost the way the player turned it: judge without turning back.
    renderStep();
    renderPointer();
  }

  function confirmTurn() {
    flyCard();
    const result = ctl.confirm();
    if (!result.ok) refuse(promptSlot, result.reason.text);
  }

  function pressAction(id) {
    const selector = `[data-action="${id}"]`;
    if (!chooseAndShow(id, selector)) return;
    // A pass has nothing to decide.
    if (id === 'discardPass' && ctl.step.name === 'confirm') confirmTurn();
  }

  function onClick(event) {
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    if (clean) {
      setClean(false);
      return;
    }
    // A press while the board is still moving only settles it.
    const moving = Boolean(tilting);
    tilting?.();
    let target = event.target.closest('[data-tool],[data-do],[data-action],[data-card],[data-track],[data-beacon],[data-flag],[data-speed],.tb-hit,.tb-stage,.tb-log');
    const boardPress = target === board.hit || Boolean(target?.classList.contains('tb-stage'));
    if (boardPress && (moving || (!tilted && target !== board.hit))) target = null;
    if (menuOpen && !event.target.closest('.tb-menu') && target?.dataset.tool !== 'menu') closeOverlay();
    // A press or a tap moves a rival's turn on; the menu does not.
    const wasHolding = holding;
    const aside = Boolean(target?.dataset.tool || target?.dataset.speed || event.target.closest('.tb-overlay'));
    if (!aside) {
      if (wasHolding) finishHold();
      else if (ctl.waitingFor === 'bot' && !ended) {
        clearTimeout(botTimer);
        ctl.playBot();
        return;
      }
    }
    if (wasHolding && !aside && !myTurn()) return;
    if (!target) {
      clearRefusal();
      return;
    }
    const data = { ...target.dataset };
    if (boardPress) {
      // A press that cuts a rival's move short does nothing else on the board.
      if (wasHolding?.rival && pointerKind !== 'key') return;
      pointer = { x: event.clientX, y: event.clientY };
      const at = squareAt(event);
      if (at) pressSquare(at);
      else clearRefusal();
      return;
    }
    clearRefusal();
    hideTip('panel');
    if (data.tool === 'help') { closeOverlay(); onHelp?.(); }
    else if (data.tool === 'menu') { if (menuOpen) closeOverlay(); else openMenu(); }
    else if (data.tool === 'history') openHistory();
    else if (data.tool === 'tilt') toggleView();
    else if (data.tool === 'clean') setClean(true);
    else if (data.tool === 'close') closeOverlay();
    else if (data.speed) setSpeed(data.speed);
    else if (data.do) doAction(data.do, data.choice);
    else if (data.action) pressAction(data.action);
    else if (data.card) pressCard(data.card);
    else if (data.track) pressTrack(data.track);
    else if (data.beacon) pressBeacon(Number(data.beacon), view.querySelector(`[data-beacon="${data.beacon}"]`));
    else if (data.flag) pressFlag(data.flag);
  }

  // ---- menu and history -----------------------------------------------------

  function openMenu() {
    menuOpen = true;
    const compact = tilted || layout.mode === 'narrow' || layout.mode === 'stack';
    const speeds = Object.keys(SPEEDS).map((name) => el('button', {
      class: `btn ${speed === name ? 'go' : 'quiet'}`, type: 'button', data: { speed: name, key: `speed-${name}` },
      'aria-pressed': String(speed === name),
    }, name[0].toUpperCase() + name.slice(1)));
    const tool = (name, label) => el('button', { class: 'btn quiet', type: 'button', data: { tool: name, key: `menu-${name}` } }, label);
    overlay.className = 'tb-overlay tb-menu-wrap';
    overlay.replaceChildren(el('div', { class: 'paper tb-menu', role: 'dialog', 'aria-label': 'Menu' },
      el('h2', {}, 'Rivals’ speed'),
      el('div', { class: 'tb-seg' }, speeds),
      tool('history', 'Move history'),
      tool('help', 'How to play'),
      layout.mode === 'stack' ? null : tool('tilt', tilted ? 'Flat view (V)' : 'Table view (V)'),
      tool('clean', 'Clean picture (P)'),
      compact ? legendPanel(ctl.state.players[me()].colour) : null,
      mayLeave() ? el('button', { class: 'btn quiet', type: 'button', data: { do: 'leave', key: 'leave' } }, 'Leave the game') : null,
      tool('close', 'Close')));
    overlay.hidden = false;
    overlay.querySelector('button').focus();
  }

  function openHistory() {
    menuOpen = false;
    overlay.className = 'tb-overlay tb-dialog-wrap';
    overlay.replaceChildren(el('div', { class: 'paper tb-history', role: 'dialog', 'aria-label': 'Move history' },
      el('div', { class: 'tb-top' }, el('h2', {}, 'Move history'),
        el('button', { class: 'btn quiet', type: 'button', data: { tool: 'close', key: 'close' } }, 'Close')),
      el('div', { class: 'tb-history-list' }, logLines(ctl.history, ctl.state.players, Infinity))));
    overlay.hidden = false;
    overlay.querySelector('button').focus();
  }

  function closeOverlay() {
    if (overlay.hidden) return;
    menuOpen = false;
    overlay.hidden = true;
    overlay.replaceChildren();
    view.querySelector('.tb-head [data-tool="menu"]')?.setAttribute('aria-expanded', 'false');
  }

  function setSpeed(name) {
    speed = name;
    try { localStorage.setItem(SPEED_KEY, name); } catch { /* private browsing */ }
    openMenu();
  }

  // ---- the run of the game ----------------------------------------------------

  const pauses = () => (botDelay === null ? SPEEDS[speed] : { build: botDelay, score: botDelay });

  // True while something else, such as How to play, lies over the table.
  function covered() {
    const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return Boolean(top) && !root.contains(top) && top !== document.body && top !== document.documentElement;
  }

  function schedule() {
    clearTimeout(botTimer);
    if (destroyed || holding || clean || ctl.waitingFor !== 'bot') return;
    botTimer = setTimeout(function move() {
      if (destroyed || clean || ctl.waitingFor !== 'bot') return;
      if (covered()) botTimer = setTimeout(move, 300);
      else ctl.playBot();
    }, botDelay ?? LEAD);
  }

  function hold(ms, prompt, rival, seat) {
    if (holding) clearTimeout(holding.timer);
    holding = { prompt, rival, seat, timer: setTimeout(finishHold, ms) };
  }

  function finishHold() {
    if (!holding) return;
    clearTimeout(holding.timer);
    const botNext = !ended && !clean && ctl.waitingFor === 'bot';
    // With How to play over the table the move stays where it is.
    if (botNext && covered()) {
      holding.timer = setTimeout(finishHold, 300);
      return;
    }
    holding = null;
    // The next rival moves at once, so the headline always names whose pieces are marked.
    if (botNext) {
      ctl.playBot();
      return;
    }
    render();
    if (ended) finish();
    else schedule();
  }

  function finish() {
    if (finishCalled) return;
    finishCalled = true;
    onFinish?.();
  }

  function onEvents(events) {
    if (destroyed) return;
    for (const event of events) if (event.type === 'botRefused') console.warn('Bot move refused:', event.message);
    const main = events.find((event) => event.type === 'turnEnded') ?? events.find((event) => event.type === 'draftPick');
    if (!main) return;
    const rival = main.seat !== ctl.humanSeat;
    const colour = ctl.state.players[main.seat].colour;
    const scored = events.find((event) => event.type === 'settlementScored');
    if (rival) {
      latest = {
        cells: events.filter((event) => event.type === 'tilePlaced' || event.type === 'buildingBuried').map((event) => event.cells)
          .concat(events.filter((event) => event.type === 'towerPlaced').map((event) => [event.y * columns + event.x])),
        tracks: events.filter((event) => event.type === 'trackAdvanced').map((event) => [event.track, colour]),
      };
      since.cells.push(...latest.cells);
      since.tracks.push(...latest.tracks);
      if (main.type === 'turnEnded') {
        since.moves.push({
          name: ctl.state.players[main.seat].name,
          action: main.action,
          total: scored?.total,
          track: events.find((event) => event.type === 'trackAdvanced')?.track,
        });
      }
    } else since = { cells: [], tracks: [], moves: [] };
    hover = null;
    cursor = null;
    ended = ctl.phase === 'over';

    const done = events.find((event) => event.type === 'draftDone');
    let prompt = null;
    let ms = pauses().build;
    if (done) {
      const first = ctl.state.players[done.firstSeat];
      prompt = { big: done.firstSeat === ctl.humanSeat ? 'You take the first turn' : `${first.name} takes the first turn`, sub: 'The last to choose goes first.' };
      ms = botDelay === null ? 1500 : botDelay;
    } else if (rival) {
      // A scoring is told in two short lines; the whole sentence is in the history.
      prompt = scored
        ? { big: `${ctl.state.players[main.seat].name} scores a settlement: ${plural(scored.total, 'point')}.`, sub: scoreBreakdownLine(events) }
        : { big: main.caption, sub: '' };
      if (scored) ms = pauses().score;
    } else {
      prompt = scored
        ? { big: `You score a settlement: ${plural(scored.total, 'point')}.`, sub: scoreBreakdownLine(events) }
        : { big: main.caption, sub: '' };
      ms = botDelay ?? (scored ? OWN_MOVE.score : OWN_MOVE.build);
    }
    if (ended) ms = botDelay === null ? Math.max(ms, 2200) : botDelay;
    hold(ms, prompt, rival, main.seat);
    const flights = measure(events);
    render();
    animate(events, flights);
  }

  // ---- movement -------------------------------------------------------------

  /** Where things were before the panels are redrawn. */
  function measure(events) {
    const taken = events.find((event) => event.type === 'beaconTaken');
    if (!taken) return {};
    const fire = view.querySelector(`[data-beacon="${taken.tier}"] .tb-fire:not(.tb-gone):last-of-type`)
      ?? view.querySelector(`[data-beacon="${taken.tier}"]`);
    return { beaconFrom: fire?.getBoundingClientRect() };
  }

  function fly(node, from, to, ms) {
    Object.assign(node.style, { position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    view.append(node);
    const move = node.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { transform: `translate(${to.left + to.width / 2 - from.left - from.width / 2}px,${to.top + to.height / 2 - from.top - from.height / 2}px) scale(.8)`, opacity: 0.2 },
    ], { duration: ms, easing: 'ease-out' });
    move.onfinish = () => node.remove();
  }

  // Your own card moves towards the board.
  function flyCard() {
    if (stillness() || botDelay === 0 || !ctl.selection.card) return;
    const card = view.querySelector(`[data-card="${ctl.selection.card}"]`);
    if (!card) return;
    const copy = card.cloneNode(true);
    copy.removeAttribute('data-card');
    copy.classList.add('tb-flying');
    copy.style.setProperty('--k', getComputedStyle(card).getPropertyValue('--k'));
    fly(copy, card.getBoundingClientRect(), board.board.getBoundingClientRect(), 250);
  }

  function countUp(node, from, to) {
    const start = performance.now();
    const tick = (now) => {
      const part = Math.min(1, (now - start) / 600);
      node.textContent = String(Math.round(from + (to - from) * part));
      if (part < 1 && node.isConnected) requestAnimationFrame(tick);
    };
    node.textContent = String(from);
    requestAnimationFrame(tick);
  }

  function animate(events, flights) {
    for (const event of events) {
      if (event.type === 'cardDrawn' && event.seat === ctl.humanSeat) view.querySelector(`[data-card="${event.card.id}"]`)?.classList.add('tb-arrive');
    }
    if (stillness() || botDelay === 0) return;

    events.filter((event) => event.type === 'tokenClaimed').forEach((event, i) => {
      const rise = el('div', { class: 'tb-rise', style: { ...markAt(event), 'animation-delay': `${i * 150}ms` } }, `+${event.paid}`);
      board.board.append(rise);
      later(() => rise.remove(), 500 + i * 150);
    });
    const taken = events.find((event) => event.type === 'beaconTaken');
    const buried = events.find((event) => event.type === 'buildingBuried');
    if (taken && buried && flights.beaconFrom) {
      const fire = el('span', { class: 'tb-flying-fire' }, pieceArt('beacon'));
      const cell = buried.cells[0];
      const to = board.anchorAt(cell % columns, Math.floor(cell / columns)).getBoundingClientRect();
      fly(fire, flights.beaconFrom, to, 700);
    }
    const scored = events.find((event) => event.type === 'settlementScored');
    if (scored) {
      const number = view.querySelector(`[data-score="${scored.seat}"]`);
      if (number) countUp(number, scored.scoreBefore, scored.scoreAfter);
    }
    for (const event of events.filter((one) => one.type === 'trackAdvanced')) {
      const dot = view.querySelector(`[data-dot="${event.track}-${ctl.state.players[event.seat].colour}"]`);
      const cell = dot?.parentElement;
      if (cell) dot.animate([{ transform: `translateX(${-cell.offsetWidth}px)` }, { transform: 'none' }], { duration: 350, easing: 'ease-out' });
    }
  }

  // ---- listeners --------------------------------------------------------------

  function onPointerMove(event) {
    if (event.pointerType === 'touch') {
      if (pressTimer && Math.hypot(event.clientX - pressTimer.x, event.clientY - pressTimer.y) > 10) stopPress();
      return;
    }
    if (clean || tilting || !onBoardArea(event.target)) return;
    pointerKind = 'mouse';
    pointer = { x: event.clientX, y: event.clientY };
    const at = squareAt(event);
    if (at && hover && at.x === hover.x && at.y === hover.y) {
      // The same square, but perhaps nearer a hidden token.
      if (tilted) veil();
      return;
    }
    if (!at && !hover) {
      if (tilted) veil();
      return;
    }
    hover = at;
    cursor = null;
    if (tip.dataset.kind === 'bad') { clearTimeout(tipTimer); refusal = null; hideTip('bad'); }
    updateSheet();
    renderPointer();
  }

  function onPointerOver(event) {
    if (event.pointerType === 'touch') return;
    const target = event.target.closest('[data-tip]');
    if (target) showTip(target, el('span', {}, target.dataset.tip), 'panel');
  }

  function onPointerOut(event) {
    if (event.pointerType === 'touch') return;
    const left = tilted
      ? onBoardArea(event.target) && !event.relatedTarget?.closest?.('.tb-stage')
      : event.target === board.hit;
    if (left) {
      hover = null;
      pointer = null;
      updateSheet();
      renderPointer();
    } else if (event.target.closest('[data-tip]') && !event.relatedTarget?.closest?.('[data-tip]')) hideTip('panel');
  }

  function stopPress() {
    if (pressTimer) clearTimeout(pressTimer.id);
    pressTimer = null;
  }

  // A long press says what a hover would.
  function onPointerDown(event) {
    pointerKind = event.pointerType === 'mouse' ? 'mouse' : 'touch';
    swallowClick = false;
    if (pointerKind !== 'touch') return;
    stopPress();
    const onBoard = onBoardArea(event.target);
    if (onBoard) pointer = { x: event.clientX, y: event.clientY };
    const at = onBoard ? squareAt(event) : null;
    const target = event.target.closest('[data-tip]');
    pressTimer = {
      x: event.clientX,
      y: event.clientY,
      id: setTimeout(() => {
        pressTimer = null;
        if (at) {
          const about = ctl.describeSquare(at.x, at.y);
          if (about.kind === 'empty') return;
          info(board.anchorAt(at.x, at.y), about.title, about.lines);
        } else if (target?.isConnected) showTip(target, el('span', {}, target.dataset.tip), 'panel');
        else return;
        swallowClick = true;
      }, LONG_PRESS),
    };
  }

  function onContextMenu(event) {
    if (!onBoardArea(event.target)) return;
    event.preventDefault();
    if (pointerKind === 'mouse') rotate();
  }

  function moveCursor(dx, dy) {
    if (!cursor) {
      const lit = ctl.step.kind === 'board' ? litCells(ctl.step)[0] : undefined;
      const spot = ctl.step.name === 'draft' ? ctl.step.choices.find((one) => one.legal) : null;
      const settled = ctl.step.choices.find((one) => one.legal && one.cells)?.cells[0];
      const cell = lit ?? settled;
      cursor = spot ? { x: spot.x, y: spot.y }
        : cell !== undefined ? { x: cell % columns, y: Math.floor(cell / columns) }
          : { x: Math.floor(columns / 2), y: Math.floor(rows / 2) };
    } else {
      cursor = {
        x: Math.max(0, Math.min(columns - 1, cursor.x + dx)),
        y: Math.max(0, Math.min(rows - 1, cursor.y + dy)),
      };
    }
    hover = cursor;
    pointer = null;
    pointerKind = 'key';
    clearRefusal();
    updateSheet();
    renderPointer();
  }

  function onKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || covered()) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    if (event.target !== document.body && !root.contains(event.target)) return;
    const { key } = event;
    if (!overlay.hidden) {
      if (key === 'Escape') closeOverlay();
      return;
    }
    const letter = key.toLowerCase();
    if (letter === 'v') {
      toggleView();
      return;
    }
    if (letter === 'p' || (clean && key === 'Escape')) {
      setClean(!clean);
      return;
    }
    // Nothing is chosen blind.
    if (clean) {
      if (key !== 'Tab') event.preventDefault();
      return;
    }
    tilting?.();
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[key]) {
      event.preventDefault();
      board.hit.focus({ preventScroll: true });
      if (holding) finishHold();
      moveCursor(...arrows[key]);
    } else if (key === 'Enter' || key === ' ') {
      // Buttons answer these themselves.
      if (event.target.closest('button')) {
        pointerKind = 'key';
        return;
      }
      event.preventDefault();
      if (holding) finishHold();
      else if (event.target === board.hit && cursor) {
        pointerKind = 'key';
        pressSquare(cursor);
      } else if (myTurn() && ctl.step.name === 'confirm') confirmTurn();
    } else if (key.toLowerCase() === 'r') {
      if (myTurn() && !holding) rotate();
    } else if (key === 'Escape') {
      if (myTurn() && ctl.step.canCancel) doAction('cancel');
      else clearRefusal();
    } else if (key === 'Backspace') {
      event.preventDefault();
      if (myTurn() && ctl.step.canBack) doAction('back');
    }
  }

  function onResize() {
    tilting?.();
    applyLayout();
    hideTip();
    render();
  }

  view.addEventListener('click', onClick);
  view.addEventListener('pointermove', onPointerMove);
  view.addEventListener('pointerover', onPointerOver);
  view.addEventListener('pointerout', onPointerOut);
  view.addEventListener('pointerdown', onPointerDown);
  view.addEventListener('pointerup', stopPress);
  view.addEventListener('pointercancel', stopPress);
  view.addEventListener('contextmenu', onContextMenu);
  // Stacked, the table scrolls and what is drawn over the board must follow.
  view.addEventListener('scroll', () => { renderStep(); renderPointer(); });
  document.addEventListener('keydown', onKey);
  addEventListener('resize', onResize);
  const unsubscribe = ctl.subscribe(onEvents);

  applyLayout();
  render();
  schedule();

  return {
    destroy() {
      destroyed = true;
      tilting?.();
      unsubscribe();
      clearTimeout(botTimer);
      clearTimeout(tipTimer);
      if (holding) clearTimeout(holding.timer);
      stopPress();
      for (const id of timers) clearTimeout(id);
      document.removeEventListener('keydown', onKey);
      removeEventListener('resize', onResize);
      root.replaceChildren();
    },
  };
}
