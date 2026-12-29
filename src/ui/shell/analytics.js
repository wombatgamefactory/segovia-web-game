// Anonymous usage events. Only listed parameters leave, and only as a number or
// a short word: no names, no free text, no game number.

import { ANALYTICS_NAME } from './config.js';

export const EVENT_NAMES = ['game_start', 'game_end', 'game_abandoned', 'rules_opened'];

export const ALLOWED_PARAMS = [
  'game_name', 'player_count', 'human_players', 'bot_players', 'bot_levels', 'rules_code',
  'duration_seconds', 'winner_seat_type', 'winning_score', 'winning_margin', 'tiebreak_used', 'human_rank',
];

const TOKEN = /^[A-Za-z0-9_,.+-]{1,60}$/;

export function clean(params = {}) {
  const out = {};
  for (const key of ALLOWED_PARAMS) {
    const value = params[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string' && TOKEN.test(value)) out[key] = value;
  }
  return out;
}

/** True on a developer's own machine, where nothing is ever sent. */
export function isLocal(place = globalThis.location) {
  if (!place) return true;
  return ['localhost', '127.0.0.1', '[::1]', ''].includes(place.hostname) || place.protocol === 'file:';
}

export function track(name, params, extra) {
  try {
    if (!EVENT_NAMES.includes(name) || isLocal() || typeof globalThis.gtag !== 'function') return;
    globalThis.gtag('event', name, { ...clean(params), ...extra });
  } catch {
    // Analytics may fail; the game may not.
  }
}

/** The parameters every event about one game carries. `players` is state.players. */
export function gameParams(players) {
  const bots = players.filter((player) => !player.isHuman);
  return {
    game_name: ANALYTICS_NAME,
    player_count: players.length,
    human_players: players.length - bots.length,
    bot_players: bots.length,
    bot_levels: bots.map((player) => player.botType).sort().join(',') || 'none',
    rules_code: 'std',
  };
}

/** The result of a finished game, from controller.standings(). */
export function resultParams(players, rows) {
  const winners = rows.filter((row) => row.rank === 1);
  const kind = (row) => (players[row.seat].isHuman ? 'human' : players[row.seat].botType);
  const kinds = new Set(winners.map(kind));
  const second = rows[winners.length];
  const me = rows.find((row) => players[row.seat].isHuman);
  return {
    winner_seat_type: winners.length > 1 || kinds.size !== 1 ? 'shared' : kind(winners[0]),
    winning_score: winners[0].score,
    winning_margin: second ? winners[0].score - second.score : 0,
    tiebreak_used: winners.length === 1 && second && second.score === winners[0].score ? 'yes' : 'no',
    human_rank: me?.rank,
  };
}
