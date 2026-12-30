// Every sentence the player reads: names, prompts, reasons and captions.

export const BUILDING_NAMES = {
  alcazar: 'Alcázar',
  aqueduct: 'Aqueduct',
  cathedral: 'Cathedral',
  veraCruz: 'Vera Cruz',
  market: 'Market',
};

const PLURALS = {
  alcazar: 'Alcázar fortresses',
  aqueduct: 'Aqueducts',
  cathedral: 'Cathedrals',
  veraCruz: 'Vera Cruz churches',
  market: 'Markets',
};

export const TOKEN_NAMES = {
  well: 'Well',
  mill: 'Mill',
  market: 'Market token',
  fortification: 'Fortification',
};

export const nameOf = (type) => BUILDING_NAMES[type];
export const pluralOf = (type) => PLURALS[type];

export function aBuilding(type) {
  return `${/^[AEIOU]/.test(BUILDING_NAMES[type]) ? 'an' : 'a'} ${BUILDING_NAMES[type]}`;
}

export function count(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function list(words, joiner = 'and') {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} ${joiner} ${words[words.length - 1]}`;
}

export function cardName(card) {
  return `${nameOf(card.first)} then ${nameOf(card.second)}`;
}

/** Player wording: "You" and "your" for the human, the name otherwise. */
export function who(state, seat) {
  const player = state.players[seat];
  const you = player.isHuman;
  return {
    you,
    name: you ? 'You' : player.name,
    owner: you ? 'your' : `${player.name}’s`,
    verb: (yours, theirs) => (you ? yours : theirs),
  };
}

export const PROMPTS = {
  draft: () => 'Choose a numbered square for your first settlement.',
  action: () => 'Choose one action.',
  card: () => 'Choose a card. You will place both of its buildings.',
  startCard: () => 'Choose a card. You will build one of its buildings, and the other goes up a step.',
  build: () => 'Choose which building to build. The other goes up a step on its track.',
  tower: () => 'Place a round tower. It must touch a rival building.',
  startBuilding: ({ type }) => `Place the ${nameOf(type)}. It must touch your new tower.`,
  first: ({ type }) => `Place the ${nameOf(type)}. It must touch one of your settlements.`,
  second: ({ type }) => `Now place the ${nameOf(type)}. It must touch one of your settlements.`,
  settlement: () => 'Choose a settlement to score.',
  payScore: () => 'Pay with a card showing a building in this settlement, or with any two cards.',
  beacon: () => 'Take a beacon from one of these cards.',
  bury: () => 'Choose the building to put the beacon on. It will score nothing.',
  squareTower: () => 'Place a square tower touching this settlement. It also claims the tokens it touches.',
  restock: () => 'Choose the cards to discard. Then you draw back up to 3.',
  discard: () => 'No action is possible. Choose a card to discard.',
  pass: () => 'You have no cards left. Pass your turn.',
  confirm: () => 'Check the result, then confirm.',
  over: () => 'The game is over.',
};

