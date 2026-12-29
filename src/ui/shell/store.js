// Local storage that never throws: a blocked or full store only means the game
// cannot be resumed.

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

/** The unfinished game: { game, seconds, abandonSent }, or null. */
export function readSave(storage) {
  const saved = readJson(SAVE_KEY, storage);
  return saved?.game?.state && !saved.game.state.gameOver ? saved : null;
}
export const writeSave = (record, storage) => writeJson(SAVE_KEY, record, storage);
export const clearSave = (storage) => removeKey(SAVE_KEY, storage);
