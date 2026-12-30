// The numbers that give each bot its character.

export const SHARP = {
  // What a settlement is worth.
  beacon: 1.3, //       how much the beacon card counts
  tokens: 0.5, //       how much tokens count
  ripe: 1, //         the part that could be scored today
  growth: 0.15, //     the part that could still be added
  growthDecay: 0.7, // each further building is less likely than the last
  growthTime: 2, //   beacons per player below which growth fades
  perBuilding: 3, //  worth of a building beyond its track value
  roomWanted: 3, //   open squares that count as plenty of room
  // What a position is worth.
  discount: 0.55, //  a point not yet scored, against one in hand
  shareBias: 0.5, //  extra scorings hoped for beyond an equal share
  spare: 0.1, //      weight of settlements with no likely beacon
  rival: 0.5, //      how much a rival's position matters
  crowd: 0.3, //      value of each side touching a rival, when shortlisting
  track: { alcazar: 0.5, aqueduct: 0.25, cathedral: 0.25, veraCruz: 0.25, market: 0.25 },
  bank: 1, //         points scored now
  cardCost: 1, //     spending a second card
  start: 3, //        starting a settlement, beyond what the position shows
  hand: 2, //         the first card still held after the turn
  handDecay: 0.6, //  each further card, against the one before
  endgame: true, //   end the game only when ahead
  // How hard it looks.
  beam: 8,
  startBeam: 3,
  spots: 10,
  finalists: 6,
  scoreFinalists: 4,
  // Carelessness.
  noise: 0.2,
  spotNoise: 0.5,
  slip: 0,
  slipRange: 1,
};

export const RELAXED = {
  ...SHARP,
  rival: 0,
  crowd: 0,
  endgame: false,
  beam: 4,
  startBeam: 2,
  spots: 4,
  finalists: 3,
  scoreFinalists: 2,
  noise: 4,
  spotNoise: 6,
  slip: 0.45,
  slipRange: 12,
};
