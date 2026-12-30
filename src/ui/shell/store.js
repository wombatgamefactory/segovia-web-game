// Local storage that never throws: a blocked or full store only means the game
// cannot be resumed.

import { SAVE_VERSION } from '../../game/controller.js';
import { SAVE_KEY } from './config.js';

export function readJson(key, storage = globalThis.localStorage) {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeJson(key, value, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key, storage) {
  try {
    (storage ?? globalThis.localStorage).removeItem(key);
  } catch {
    // Nothing to do.
  }
}

/** The unfinished game: { game, seconds, abandonSent }, or null. One from before a change of rules is dropped. */
export function readSave(storage) {
  const saved = readJson(SAVE_KEY, storage);
  if (!saved?.game?.state) return null;
  if (saved.game.version !== SAVE_VERSION) {
    clearSave(storage);
    return null;
  }
  return saved.game.state.gameOver ? null : saved;
}
export const writeSave = (record, storage) => writeJson(SAVE_KEY, record, storage);
export const clearSave = (storage) => removeKey(SAVE_KEY, storage);
