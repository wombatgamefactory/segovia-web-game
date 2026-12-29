// Set-up choices and the wording of the result. No page code in this file.

import { BOT_LEVELS } from '../../bots/index.js';

export const COLOURS = ['red', 'blue', 'black', 'white'];
export const COLOUR_NAMES = { red: 'Red', blue: 'Blue', black: 'Black', white: 'White' };
export const RIVAL_NAMES = ['Loretta', 'Charles', 'Jean'];
export const PLAYER_COUNTS = [2, 3, 4];

export const levelIds = () => BOT_LEVELS.map((level) => level.id);

/** Four players, you are red, every rival at the first level. */
export function defaultSetup() {
  const level = BOT_LEVELS[0].id;
  return {
    players: 4,
    colour: 'red',
    rivals: RIVAL_NAMES.map((name, i) => ({ name, colour: COLOURS[i + 1], level })),
  };
}

/** A stored set-up made safe to use: anything odd falls back to the default. */
export function readSetup(stored) {
  const setup = defaultSetup();
  if (!stored || typeof stored !== 'object') return setup;
  if (PLAYER_COUNTS.includes(stored.players)) setup.players = stored.players;
  if (COLOURS.includes(stored.colour)) chooseColour(setup, stored.colour);
  setup.rivals.forEach((rival, i) => {
    const level = stored.rivals?.[i]?.level;
    if (levelIds().includes(level)) rival.level = level;
  });
  return setup;
}

/** Takes a colour for yourself. A rival who had it gets your old one. */
export function chooseColour(setup, colour) {
  if (!COLOURS.includes(colour)) return setup;
  const holder = setup.rivals.find((rival) => rival.colour === colour);
  if (holder) holder.colour = setup.colour;
  setup.colour = colour;
  return setup;
}

export const rivalsInPlay = (setup) => setup.rivals.slice(0, setup.players - 1);

/** The `players` list for createController. You sit first. */
export function playersFor(setup) {
  return [
    { type: 'human', colour: setup.colour },
    ...rivalsInPlay(setup).map((rival) => ({ type: 'bot', name: rival.name, colour: rival.colour, level: rival.level })),
  ];
}

const ORDINALS = ['first', 'second', 'third', 'fourth'];

const joined = (words) => (words.length < 3
  ? words.join(' and ')
  : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

const points = (n) => `${n} ${n === 1 ? 'point' : 'points'}`;

/**
 * Everything the end screen says. `rows` are controller.standings(), `humanSeat`
 * is -1 with no human, `trigger` is state.endTrigger.
 */
export function resultText(rows, humanSeat, trigger) {
  const winners = rows.filter((row) => row.rank === 1);
  const top = winners[0];
  const me = rows.find((row) => row.seat === humanSeat);
  const iWon = Boolean(me) && me.rank === 1;

  let heading;
  if (winners.length === 1) heading = iWon ? 'You win' : `${top.name} wins`;
  else {
    const names = winners.map((row) => (row.seat === humanSeat ? 'You' : row.name));
    names.sort((a, b) => Number(b === 'You') - Number(a === 'You'));
    heading = `${joined(names)} share the win`;
  }

  // How a level score was settled, if it was.
  let tie = null;
  if (winners.length > 1) tie = `Level on ${top.score}, with the same scored settlements and buildings.`;
  else if (rows[1] && rows[1].score === top.score) {
    const subject = iWon ? 'You' : top.name;
    const what = top.settlementsScored > rows[1].settlementsScored ? 'scored more settlements' : 'had more buildings on the board';
    tie = `Level on ${top.score}. ${subject} ${what}.`;
  }

  let line = '';
  if (me && iWon) {
    const next = rows.find((row) => row.rank > 1);
    if (winners.length === 1 && next && next.score < me.score) line = `You won by ${points(me.score - next.score)}.`;
    else if (winners.length === 1) line = 'You won on the tie-break.';
    else line = `You finished on ${points(me.score)}.`;
  } else if (me) {
    const behind = top.score - me.score;
    line = behind > 0
      ? `You came ${ORDINALS[me.rank - 1]}, ${points(behind)} behind.`
      : `You came ${ORDINALS[me.rank - 1]}, level on points.`;
  }

  return {
    heading,
    line,
    tie,
    rule: 'Most scored settlements, then most buildings on the board.',
    note: trigger && trigger !== 'lastBeaconClaimed' ? 'The cards ran out before the beacons.' : null,
    end: trigger === 'lastBeaconClaimed' ? 'The last beacon has been taken.' : 'Every hand is empty.',
  };
}

/** The biggest single scoring of the game, or null if nobody scored. */
export function bestScoring(state) {
  let best = null;
  for (const settlement of state.settlements) {
    if (!settlement.locked) continue;
    if (!best || settlement.score > best.score) best = settlement;
  }
  if (!best) return null;
  const player = state.players[best.ownerId];
  return { name: player.isHuman ? 'You' : player.name, score: best.score };
}
