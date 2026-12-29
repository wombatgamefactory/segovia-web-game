// One game from start to finish: saving it, and telling analytics that it
// started, finished or was left. No page code in this file.

import { createController, resumeController } from '../../game/controller.js';
import { gameParams, resultParams, track as sendEvent } from './analytics.js';
import { playersFor } from './model.js';
import { clearSave, readSave, writeSave } from './store.js';

export function newSeed() {
  const random = globalThis.crypto.getRandomValues(new Uint32Array(2));
  return `${random[0].toString(36)}-${random[1].toString(36)}`;
}

function wrap(controller, { seconds = 0, abandonSent = false }, { storage, track, clock }) {
  const since = clock();
  let finished = false;
  let abandoned = abandonSent;
  const played = () => seconds + Math.round((clock() - since) / 1000);
  const params = () => ({ ...gameParams(controller.state.players), duration_seconds: played() });

  function save() {
    if (finished || controller.phase === 'over') return;
    writeSave({ game: controller.save(), seconds: played(), abandonSent: abandoned }, storage);
  }

  const stop = controller.subscribe(() => {
    if (controller.phase !== 'over') {
      save();
      return;
    }
    if (finished) return;
    finished = true;
    clearSave(storage);
    track('game_end', { ...params(), ...resultParams(controller.state.players, controller.standings()) });
  });

  return {
    controller,
    save,
    /** The player has left an unfinished game. Told once per game. */
    leave({ closing = false } = {}) {
      if (finished || abandoned || controller.phase === 'over') return;
      abandoned = true;
      save();
      track('game_abandoned', params(), closing ? { transport_type: 'beacon' } : undefined);
    },
    close: stop,
  };
}

const defaults = (deps) => ({ storage: deps.storage, track: deps.track ?? sendEvent, clock: deps.clock ?? Date.now });

export function startSession(setup, deps = {}) {
  const ready = defaults(deps);
  const controller = createController({ players: playersFor(setup), seed: deps.seed ?? newSeed() });
  const session = wrap(controller, {}, ready);
  session.save();
  ready.track('game_start', gameParams(controller.state.players));
  return session;
}

/** The saved game carried on, or null if there is none or it cannot be read. */
export function resumeSession(deps = {}) {
  const ready = defaults(deps);
  const record = readSave(ready.storage);
  if (!record) return null;
  try {
    return wrap(resumeController(record.game), record, ready);
  } catch {
    clearSave(ready.storage);
    return null;
  }
}

/** Throws away the saved game, to start another in its place. */
export function discardSave(deps = {}) {
  const session = resumeSession(deps);
  if (session) {
    session.leave();
    session.close();
  }
  clearSave(deps.storage);
}
