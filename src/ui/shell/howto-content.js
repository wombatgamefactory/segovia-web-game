// The words and figures of How to play, one idea to a panel. They follow the
// rules of the game exactly; change them only when the rules change. The tests
// build the scoring example in the game and check every figure here against it.

export const PANELS = [
  {
    id: 'aim',
    tab: 'The aim',
    title: 'Score the most points',
    text: [
      'You are a rival lord. Place buildings beside your rivals, then score a settlement by lighting a beacon.',
      'Most points when the beacons run out wins.',
      'A **round tower** starts a settlement. A **square tower** closes it, once it scores.',
      'First, everyone puts a round tower on a numbered square. Each player has a colour and a shape.',
    ],
  },
  {
    id: 'buildings',
    tab: 'Buildings',
    title: 'The five buildings',
    text: [
      'Each card shows two of these. The points are what one is worth to you at the start.',
      'Starting a new settlement raises one of these values. It counts for settlements you score later, never for ones already scored.',
    ],
  },
  {
    id: 'turn',
    tab: 'Your turn',
    title: 'Do one of four things',
    text: [
      '**Build:** play a card and place both of its buildings.',
      '**Settle:** play a card to start a new settlement and raise a value.',
      '**Score:** discard a card showing a building in your settlement, or any two cards.',
      'After any of these, draw **1 card**, however many you spent.',
      '**Restock:** or spend the turn on your hand. Discard any cards, then draw back up to 3.',
    ],
  },
  {
    id: 'touching',
    tab: 'Placing',
    title: 'Two of a kind never touch',
    text: [
      'Touching means sharing a side. Corners do not count.',
      'No two buildings of the same type may touch, whoever owns them.',
      'Place both buildings, left one first. Each must touch exactly one of your settlements.',
      'A settlement holds at most one of each building type.',
    ],
  },
  {
    id: 'settling',
    tab: 'Settling',
    title: 'Start a new settlement',
    text: [
      'Place a round tower. It must touch a rival building, but no tower and none of your own buildings.',
      'Build **one** of the card’s two buildings against it. You choose which.',
      'The **other** building goes up a step on its track, so it is worth more to you.',
    ],
  },
  {
    id: 'pays',
    tab: 'Scoring',
    title: 'What a scoring pays',
    text: [
      'Add your value for each building, the round tokens touching the settlement or its square tower, and the beacon card’s bonus.',
      'A token pays its number the first time, then 1 to anyone.',
    ],
  },
  {
    id: 'costs',
    tab: 'The cost',
    title: 'Bury one, then lock',
    text: [
      'Your beacon goes on one building of the type you paid for. That building is buried: it loses its own value.',
      'Then place a **square tower** beside the settlement, touching no other tower.',
      'The settlement is locked for good: no more buildings, and it never scores again.',
    ],
  },
  {
    id: 'beacons',
    tab: 'Beacons',
    title: 'The beacons are the clock',
    text: [
      'The last beacon taken ends the game: 6 with two players, 8 with three and 11 with four.',
      'Settlements never scored are worth nothing.',
      'A buried building still counts for the last two cards, and for the number needed.',
    ],
    note: 'Keys: V for the table view, P for a clean picture.',
  },
];

/** The five buildings: shape in squares (across, down) and value at the start. */
export const BUILDINGS = [
  { type: 'alcazar', name: 'Alcázar', across: 2, down: 2, value: 7 },
  { type: 'aqueduct', name: 'Aqueduct', across: 3, down: 1, value: 5 },
  { type: 'cathedral', name: 'Cathedral', across: 2, down: 1, value: 3 },
  { type: 'veraCruz', name: 'Vera Cruz', across: 1, down: 1, value: 2 },
  { type: 'market', name: 'Market', across: 1, down: 1, value: 2 },
];

/** The five beacon cards, and how many buildings each needs. */
export const CARDS = [
  { id: 'watchfire', name: 'Watchfire', needs: 1, pays: '3 VP' },
  { id: 'resource-access', name: 'Resource Access', needs: 2, pays: '3 VP per token touching' },
  { id: 'rival-proximity', name: 'Rival Proximity', needs: 3, pays: '4 VP per rival settlement touching' },
  { id: 'architectural-diversity', name: 'Architectural Diversity', needs: 4, pays: '4 VP per building type' },
  { id: 'grand-structures', name: 'Grand Structures', needs: 5, pays: '7 VP per Alcázar, Aqueduct or Cathedral' },
];

export const TWO_PLAYER_NOTE = 'Two-player games use the first four.';

/** The scoring shown in How to play, on a grid 7 across and 3 down. */
export const EXAMPLE = {
  columns: 7,
  rows: 3,
  roundTower: [1, 0],
  // In an order the game allows: each touches what is already there.
  buildings: [['market', 1, 1], ['alcazar', 2, 0], ['cathedral', 2, 2], ['aqueduct', 4, 1]],
  squareTower: [4, 2],
  tokens: [[4, 0, 5], [5, 2, 4]],
  bury: 'market',
  card: 'architectural-diversity',
  sum: [
    ['Alcázar', 7],
    ['Aqueduct', 5],
    ['Cathedral', 3],
    ['Market (buried)', 0],
    ['Tokens: 5 + 4', 9],
    ['Architectural Diversity: 4 types × 4', 16],
  ],
  total: 40,
};
