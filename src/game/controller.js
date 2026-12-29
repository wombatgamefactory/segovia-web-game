// The one interface the screens use. It holds the game, asks the human one
// small question at a time, runs the bots and reports everything as events.

import {
  buildBoardView,
  finalStandings,
  hasLegalCardPlay,
  hasLegalScore,
  legalUpgradeActions,
} from '../engine/game.js';
import { BUILDING_IDS } from '../engine/rules.js';
import { createRng, nextUint32, randomInt, shuffle } from '../engine/rng.js';
import { getBot as defaultGetBot } from '../bots/index.js';
import { walkTurn } from '../bots/base/sequence.js';
import { describeBeacon, describeSquare, describeTrack, settlementsOf } from './describe.js';
import { draftEvents, turnEvents } from './events.js';
import { applyToCopy, previewTurn, settlementWorth } from './preview.js';
import { makeReason } from './reasons.js';
import { draftRejection, setUpGame, takeStartingSpot } from './setup.js';
import { PROMPTS } from './text.js';
import { actionChoices, cardChoices, nextStep, pickValue, probeSquare, selectionOf, toAction } from './turn.js';

const SAVE_VERSION = 1;
const MAX_BOT_FAILURES = 3;

const DRAFT_REASONS = {
  spotTaken: 'Another player has already taken that square.',
  notASpot: 'Choose one of the free numbered squares.',
  notYourPick: 'It is not your pick yet.',
  draftOver: 'The starting squares have been chosen.',
};

/**
 * The game as one player is allowed to know it: rival hands and the order of
 * the deck are dealt again at random, so a bot cannot look at them.
 */
export function stateForSeat(state, seat, rng) {
  const copy = JSON.parse(JSON.stringify(state));
  const rivals = copy.players.filter((player) => player.id !== seat);
  const unseen = shuffle(rng, [...rivals.flatMap((player) => player.hand), ...copy.deck]);
  for (const player of rivals) player.hand = unseen.splice(0, player.hand.length);
  copy.deck = unseen;
  copy.seed = 0;
  copy.rng = createRng(nextUint32(rng));
  return copy;
}

function isStuck(state, seat) {
  const view = buildBoardView(state);
  return !legalUpgradeActions(state, seat).length
    && !hasLegalScore(state, seat, { view })
    && !hasLegalCardPlay(state, seat, { view });
}

// Checks what the engine takes on trust, then plays the turn on a copy.
function playSafely(state, seat, action) {
  if (action?.kind === 'discardPass') {
    if (!isStuck(state, seat)) throw new Error('another action is possible');
    if (action.cardId === null && state.players[seat].hand.length) throw new Error('a card must be discarded');
    return applyToCopy(state, action, true);
  }
  if (action?.kind === 'scoreSettlement' && action.payment) {
    const { cardIds, converted, type } = action.payment;
    const cards = cardIds.map((id) => state.players[seat].hand.find((card) => card.id === id));
    if (cards.some((card) => !card)) throw new Error('that card is not in hand');
    const coverableTypes = converted ? [type] : BUILDING_IDS.filter((t) => cards[0].first === t || cards[0].second === t);
    return applyToCopy(state, { ...action, payment: { ...action.payment, coverableTypes } });
  }
  return applyToCopy(state, action);
}

function build({ state, botRngs, picks = [], rotation = 0, history = [], refusals = 0 }, options) {
  const getBot = options.getBot ?? defaultGetBot;
  const listeners = new Set();
  let cachedStep = null;

  const phase = () => (state.gameOver ? 'over' : state.gamePhase === 'draft' ? 'draft' : 'turn');
  const seat = () => state.currentPlayerIndex;
  const waitingFor = () => (state.gameOver ? 'nobody' : state.players[seat()].isHuman ? 'human' : 'bot');
  const changed = () => { cachedStep = null; };

  function draftStep() {
    const { spots } = state.draft;
    return {
      name: 'draft',
      kind: 'board',
      piece: { kind: 'tower', shape: 'round' },
      prompt: PROMPTS.draft(),
      choices: spots.map((spot) => {
        const code = draftRejection(state, seat(), spot.number);
        return {
          id: String(spot.number),
          label: `Square ${spot.number}`,
          legal: !code,
          reason: code ? makeReason(code, DRAFT_REASONS[code]) : null,
          number: spot.number,
          x: spot.x,
          y: spot.y,
          cells: [spot.y * state.board.width + spot.x],
        };
      }),
    };
  }

  function computeStep() {
    const base = { notes: [], canBack: false, canCancel: false };
    if (phase() === 'over') return { ...base, name: 'over', kind: 'none', prompt: PROMPTS.over(), choices: [] };
    if (waitingFor() === 'bot') {
      const doing = phase() === 'draft' ? 'is choosing a starting square' : 'is taking a turn';
      return { ...base, name: 'wait', kind: 'none', prompt: `${state.players[seat()].name} ${doing}.`, choices: [] };
    }
    if (phase() === 'draft') return { ...base, ...draftStep() };
    const asked = nextStep(state, seat(), picks);
    return {
      ...base,
      ...asked,
      notes: picks.filter((pick) => pick.note).map((pick) => pick.note),
      canBack: picks.length > 0,
      canCancel: picks.length > 0,
    };
  }

  const step = () => (cachedStep ??= computeStep());

  function publish(events) {
    for (const event of events) {
      if (event.caption) history.push({ turn: state.turnCount, seat: event.seat ?? null, type: event.type, text: event.caption });
    }
    for (const listener of [...listeners]) listener(events, controller);
    return events;
  }

  const refuse = (why) => ({ ok: false, reason: why, events: [] });
  const done = (events = []) => ({ ok: true, reason: null, events });
  const notNow = () => refuse(makeReason('notYourTurn', 'It is not your turn.'));

  // Steps with only one possible answer are filled in, with a note saying why.
  function fillForced() {
    for (let asked = step(); asked.auto; asked = step()) {
      const forced = asked.choices.find((one) => one.id === asked.auto);
      picks.push({ step: asked.name, value: pickValue(asked.name, forced), auto: true, note: asked.note });
      changed();
    }
  }

  function takeSpot(number) {
    const by = seat();
    const placed = takeStartingSpot(state, by, number);
    changed();
    const events = draftEvents(state, by, placed);
    if (placed.done) events.push({ type: 'turnStarted', seat: by, turn: 1 });
    return publish(events);
  }

  function finishTurn(by, result) {
    const before = state;
    state = result.state;
    picks = [];
    rotation = 0;
    changed();
    return publish(turnEvents(before, state, by, result.action, result.record));
  }

  function findChoice(wanted) {
    const asked = step();
    if (wanted && typeof wanted === 'object') {
      const judged = controller.probe(wanted.x, wanted.y, wanted);
      return judged ? { found: judged.choice, why: judged.reason } : { found: null, why: null };
    }
    const found = asked.choices.find((one) => one.id === String(wanted)) ?? null;
    return { found, why: found ? found.reason : null };
  }

  const controller = {
    /** The engine's state. Read it, never change it. A new object after each turn. */
    get state() { return state; },
    get phase() { return phase(); },
    get waitingFor() { return waitingFor(); },
    get activeSeat() { return seat(); },
    get humanSeat() { return state.players.findIndex((player) => player.isHuman); },
    get step() { return step(); },
    get selection() { return selectionOf(picks); },
    get rotation() { return rotation; },
    get history() { return history; },
    get botRefusals() { return refusals; },

    /** Pieces chosen this turn but not confirmed, in the order they were placed. */
    get pending() {
      const sel = selectionOf(picks);
      const pieces = [];
      const at = ({ x, y }) => [y * state.board.width + x];
      if (sel.tower) pieces.push({ kind: 'tower', shape: 'round', ...sel.tower, cells: at(sel.tower) });
      for (const name of ['first', 'second']) {
        if (!sel[name]) continue;
        const { type, x, y, rotation: turned, cells } = sel[name];
        pieces.push({ kind: 'building', type, x, y, rotation: turned, cells });
      }
      if (sel.bury) {
        const { type, cells } = state.buildings.find((b) => b.id === sel.bury);
        pieces.push({ kind: 'beacon', buildingId: sel.bury, type, cells });
      }
      if (sel.squareTower) pieces.push({ kind: 'tower', shape: 'square', ...sel.squareTower, cells: at(sel.squareTower) });
      return pieces;
    },

    /** The four actions with their reasons, at any point of the human's turn. */
    actions() {
      return phase() === 'turn' && waitingFor() === 'human' ? actionChoices(state, seat()) : [];
    },

    /**
     * What each of the human's unscored settlements could be scored for now, with
     * the pieces chosen so far, plus `wanted` if given. Null off the human's turn.
     */
    worth(wanted) {
      if (waitingFor() !== 'human' || phase() !== 'turn') return null;
      if (wanted === undefined) return settlementWorth(state, seat(), picks);
      const { found } = findChoice(wanted);
      return found?.legal
        ? settlementWorth(state, seat(), [...picks, { step: step().name, value: pickValue(step().name, found) }])
        : null;
    },

    /** Each card in the human's hand: `legal`, `founding` (fits only so) and `why`. */
    cards() {
      return phase() === 'turn' && waitingFor() === 'human' ? cardChoices(state, seat()) : [];
    },

    /** While the first building is being placed: may a settlement still be founded first? */
    canFoundFirst() {
      if (waitingFor() !== 'human' || phase() !== 'turn' || step().name !== 'first') return false;
      const at = picks.findIndex((pick) => pick.step === 'found');
      if (at < 0 || picks[at].value !== 'no') return false;
      return nextStep(state, seat(), picks.slice(0, at)).choices.some((one) => one.id === 'yes' && one.legal);
    },

    /** Takes that up: the next step is the round tower. */
    foundFirst() {
      if (!controller.canFoundFirst()) return false;
      picks = [...picks.slice(0, picks.findIndex((pick) => pick.step === 'found')), { step: 'found', value: 'yes' }];
      rotation = 0;
      changed();
      fillForced();
      return true;
    },

    /** Judges a square for the current board step without choosing it. */
    probe(x, y, { rotation: turned = rotation, snap = true } = {}) {
      const asked = step();
      if (asked.kind !== 'board') return null;
      if (asked.name === 'draft') {
        const spot = asked.choices.find((one) => one.x === x && one.y === y);
        const piece = { ...asked.piece, x, y, cells: [y * state.board.width + x] };
        if (spot?.legal) return { legal: true, choice: spot, piece, reason: null };
        return { legal: false, choice: null, piece, reason: spot?.reason ?? makeReason('notASpot', DRAFT_REASONS.notASpot) };
      }
      return probeSquare(state, seat(), picks, asked, x, y, turned, snap);
    },

    rotate() {
      const rotations = step().piece?.rotations;
      if (rotations) rotation = rotations[(rotations.indexOf(rotation) + 1) % rotations.length] ?? rotations[0];
      return rotation;
    },

    /** What the turn so far, plus `wanted` if given, would do. Null if there is nothing to show. */
    preview(wanted) {
      if (waitingFor() !== 'human' || phase() !== 'turn') return null;
      if (wanted === undefined) return previewTurn(state, seat(), picks, step().name, null);
      const { found } = findChoice(wanted);
      return found?.legal ? previewTurn(state, seat(), picks, step().name, found) : null;
    },

    /** Answers the current step with a choice id, or with { x, y, rotation? } on the board. */
    choose(wanted) {
      if (waitingFor() !== 'human') return notNow();
      const { found, why } = findChoice(wanted);
      if (!found?.legal) return refuse(why ?? makeReason('notAChoice', 'That is not one of the choices.'));
      if (phase() === 'draft') return done(takeSpot(found.number));
      const { name } = step();
      picks.push({ step: name, value: pickValue(name, found) });
      changed();
      fillForced();
      return done();
    },

    /** Goes back to the last question the human answered. */
    back() {
      if (!picks.length) return false;
      while (picks.pop().auto);
      changed();
      return true;
    },

    /** Drops everything chosen this turn. */
    cancel() {
      const had = picks.length > 0;
      picks = [];
      changed();
      return had;
    },

    /** Plays the turn that has been put together. */
    confirm() {
      if (waitingFor() !== 'human' || phase() !== 'turn') return notNow();
      if (step().name !== 'confirm') return refuse(makeReason('notReady', step().prompt));
      return done(finishTurn(seat(), playSafely(state, seat(), toAction(state, seat(), picks))));
    },

    /** Plays one bot pick or one bot turn. Call it once each time the bots are to move. */
    playBot() {
      if (waitingFor() !== 'bot') return refuse(makeReason('notABot', 'No bot is waiting to play.'));
      const by = seat();
      const rng = botRngs[by];
      const bot = getBot(state.players[by].botType);
      const failures = [];
      const attempt = (fn) => {
        for (let i = 0; i < MAX_BOT_FAILURES; i += 1) {
          try {
            return fn();
          } catch (error) {
            refusals += 1;
            failures.push({ type: 'botRefused', seat: by, message: String(error?.message ?? error) });
          }
        }
        return null;
      };

      if (phase() === 'draft') {
        const number = attempt(() => {
          const picked = bot.chooseStart(stateForSeat(state, by, rng), by, rng);
          const code = draftRejection(state, by, picked);
          if (code) throw new Error(code);
          return picked;
        });
        const free = state.draft.spots.filter((spot) => spot.takenBy === null);
        const events = takeSpot(number ?? free[randomInt(rng, free.length)].number);
        return done([...publishFailures(failures), ...events]);
      }

      const result = attempt(() =>
        playSafely(state, by, bot.chooseAction(stateForSeat(state, by, rng), by, rng)))
        // The game must go on, so a bot that keeps failing plays a random legal turn.
        ?? playSafely(state, by, walkTurn(state, by, { choose: (node) => randomInt(rng, node.width) }).action);
      return done([...publishFailures(failures), ...finishTurn(by, result)]);
    },

    /** Calls `listener(events, controller)` after every change. Returns a function that stops it. */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    describeSquare: (x, y) => describeSquare(state, x, y),
    describeBeacon: (tier) => describeBeacon(state, tier),
    describeTrack: (player, type) => describeTrack(state, player, type),
    settlements: (player) => settlementsOf(state, player),

    /** Points so far for one player. The three sources add up to the score. */
    pointsBySource(player) {
      const sum = { buildings: 0, tokens: 0, beacons: 0, total: 0 };
      for (const { ownerId, scoreBreakdown: paid } of state.settlements) {
        if (ownerId !== player || !paid) continue;
        sum.buildings += paid.buildings;
        sum.tokens += paid.resources;
        sum.beacons += paid.bonus;
        sum.total += paid.total;
      }
      return sum;
    },

    /** Players in order, with shared ranks. Final once the phase is 'over'. */
    standings() {
      return finalStandings(state).map((row) => ({ ...row, seat: row.playerId, points: controller.pointsBySource(row.playerId) }));
    },

    /** Plain data for local storage. Pass it to `resumeController`. */
    save() {
      return JSON.parse(JSON.stringify({
        version: SAVE_VERSION, state, botRngs, picks, rotation, history, refusals,
      }));
    },
  };

  const publishFailures = (failures) => (failures.length ? publish(failures) : failures);
  return controller;
}

/**
 * Starts a game.
 *
 * players: [{ name?, colour?, type: 'human' | 'bot', level? }] in clockwise order, at most one human
 * seed: any string or number; the same seed and choices give the same game
 * firstPicker: optional seat that picks first in the draft
 * getBot: optional replacement for the bots in src/bots/index.js
 */
export function createController({ players, seed = String(Date.now()), firstPicker, getBot }) {
  if (players.filter((player) => player.type === 'human').length > 1) {
    throw new Error('Only one player may be human.');
  }
  const state = setUpGame(players, { seed, firstPicker });
  const botRngs = players.map((_, seat) => createRng(`${seed}|bot|${seat}`));
  return build({ state, botRngs }, { getBot });
}

/** Continues a game from `controller.save()`. Throws if the save cannot be read. */
export function resumeController(save, { getBot } = {}) {
  if (save?.version !== SAVE_VERSION || !save.state) throw new Error('This saved game cannot be opened.');
  return build(JSON.parse(JSON.stringify(save)), { getBot });
}
