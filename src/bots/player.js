// How a bot takes its turn. It looks one turn ahead and builds that turn one
// decision at a time: the card and each square, for a new settlement which
// building goes down and which goes up, and for a scoring the settlement, beacon card, buried building and square tower.

import {
  TOWER_TYPE_INDEX,
  legalPlacements,
  legalSquareTowerSquares,
  legalTowerPlacements,
  otherType,
} from '../engine/game.js';
import { BUILDING_IDS } from '../engine/rules.js';
import { random, randomInt } from '../engine/rng.js';
import {
  beaconBonus,
  createModel,
  forTokens,
  judge,
  settlementValue,
  shareOf,
  tokenSum,
  tryBuilding,
  tryTower,
  valueOfType,
} from './evaluate.js';

const WIN = 1e6;

// A little randomness so that equal choices do not always fall the same way.
const jitter = (model, rng) => (random(rng) - 0.5) * model.weights.noise;

function keepBest(list, count) {
  list.sort((a, b) => b.score - a.score);
  if (list.length > count) list.length = count;
  return list;
}

// How much a card is worth holding on to: the types it could pay for.
function cardWorth(model, card) {
  let worth = 0;
  for (let index = 0; index < model.sets.length; index += 1) {
    const set = model.sets[index];
    if (set.owner !== model.me || set.locked) continue;
    const pays = set.buildings.some((b) => b.type === card.first || b.type === card.second);
    if (pays) worth = Math.max(worth, set.buildings.length);
  }
  const stock = model.view.stock[model.me];
  for (const type of [card.first, card.second]) {
    if (stock[BUILDING_IDS.indexOf(type)] > 0) worth += 0.5;
  }
  return worth;
}

const leastUseful = (model, cards, count) => [...cards]
  .sort((a, b) => cardWorth(model, a) - cardWorth(model, b))
  .slice(0, count);

// A fast estimate of one placement, used to decide which are worth a full look.
function quick(model, play, undoList) {
  const index = play.settlementIndex;
  const before = settlementValue(model, index, false);
  undoList.push(tryBuilding(model, model.me, play));
  let score = settlementValue(model, index, false) - before;
  // Touching a rival's side of the board takes room from them.
  const { view } = model;
  for (const cell of play.cells) {
    for (let side = 0; side < 4; side += 1) {
      const next = view.nbr[cell * 4 + side];
      if (next >= 0 && view.owner[next] >= 0 && view.owner[next] !== model.me) score += model.weights.crowd;
    }
  }
  return score;
}

/** Every worthwhile way to place both buildings of `card`, best estimates only. */
function pairsFor(model, card, beam, rng) {
  const { state, view, me } = model;
  const firsts = [];
  for (const play of legalPlacements(state, me, card.first, { view })) {
    const undo = [];
    const score = quick(model, play, undo);
    undo.pop()();
    firsts.push({ play, score: score + jitter(model, rng) });
  }
  // The second building must still fit, so keep looking down the list until
  // enough first squares have turned out to work.
  firsts.sort((a, b) => b.score - a.score);
  const pairs = [];
  let worked = 0;
  for (const first of firsts) {
    if (worked >= beam) break;
    const off = tryBuilding(model, me, first.play);
    const seconds = [];
    for (const play of legalPlacements(state, me, card.second, { view })) {
      const undo = [];
      const score = quick(model, play, undo);
      undo.pop()();
      seconds.push({ play, score: score + jitter(model, rng) });
    }
    off();
    if (!seconds.length) continue;
    worked += 1;
    for (const second of keepBest(seconds, 2)) {
      pairs.push({ first: first.play, second: second.play, score: first.score + second.score });
    }
  }
  return pairs;
}

function spotScore(model, cell) {
  const { view } = model;
  let score = tokenSum(model, [cell]);
  for (let side = 0; side < 4; side += 1) {
    const next = view.nbr[cell * 4 + side];
    if (next >= 0 && view.kind[next] === -1) score += 1.5;
  }
  const x = cell % view.width;
  const y = (cell / view.width) | 0;
  let open = 0;
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= view.width || ny >= view.height) continue;
      const at = ny * view.width + nx;
      if (view.kind[at] === -1) open += 1;
      const token = model.tokens.get(at);
      if (token !== undefined) score += token * 0.25;
    }
  }
  return score + open * 0.4;
}

function playCandidates(model, base, rng, out) {
  const { state, me, weights } = model;
  const { hand } = state.players[me];
  const cards = hand.filter((card, i) => hand.findIndex((c) => c.first === card.first && c.second === card.second) === i);

  for (const card of cards) {
    const pairs = keepBest(pairsFor(model, card, weights.beam, rng), weights.finalists);
    for (const pair of pairs) {
      const offFirst = tryBuilding(model, me, pair.first);
      const offSecond = tryBuilding(model, me, pair.second);
      const score = judge(model) - base + jitter(model, rng);
      offSecond();
      offFirst();
      out.push({
        score,
        action: {
          kind: 'playCard',
          cardId: card.id,
          first: { type: pair.first.type, rotation: pair.first.rotation, x: pair.first.x, y: pair.first.y },
          second: { type: pair.second.type, rotation: pair.second.rotation, x: pair.second.x, y: pair.second.y },
          found: null,
        },
      });
    }
  }
}

/** New settlements: the tower, one building of a card beside it, and the other going up. */
function startCandidates(model, base, rng, out, spotCount) {
  const { state, view, me, weights } = model;
  const { hand } = state.players[me];
  const cards = hand.filter((card, i) => hand.findIndex((c) => c.first === card.first && c.second === card.second) === i);
  const top = state.config.tracks.steps - 1;
  const spots = legalTowerPlacements(state, me, { view })
    .map((spot) => ({ spot, score: spotScore(model, spot.cell) + jitter(model, rng) }));
  for (const { spot } of keepBest(spots, spotCount)) {
    const offTower = tryTower(model, me, spot.cell);
    const fresh = model.sets.length - 1;
    const best = new Map();
    for (const type of new Set(cards.flatMap((card) => [card.first, card.second]))) {
      const places = legalPlacements(state, me, type, { view })
        .filter((play) => play.settlementIndex === fresh)
        .map((play) => {
          const undo = [];
          const score = quick(model, play, undo);
          undo.pop()();
          return { play, score };
        });
      best.set(type, keepBest(places, weights.startBeam));
    }
    for (const card of cards) {
      for (const type of [card.first, card.second]) {
        const raised = otherType(card, type);
        const up = model.tracks[me][raised] < top ? 1 : 0;
        model.tracks[me][raised] += up;
        for (const { play } of best.get(type)) {
          const off = tryBuilding(model, me, play);
          const score = judge(model) - base + weights.start - cardWorth(model, card) * 0.1 + jitter(model, rng);
          off();
          out.push({
            score,
            action: {
              kind: 'startSettlement',
              cardId: card.id,
              tower: { x: spot.x, y: spot.y },
              building: { type, rotation: play.rotation, x: play.x, y: play.y },
            },
          });
        }
        model.tracks[me][raised] -= up;
      }
    }
    offTower();
  }
}

// The cheapest way to pay for a scoring and bury the least valuable building.
function payments(model, set) {
  const { me } = model;
  const { hand } = model.state.players[me];
  const present = set.buildings.map((b) => b.type);
  const buried = new Map();
  const offer = (cards, converted, type, coverable) => {
    for (const victim of coverable) {
      const loss = valueOfType(model, me, victim);
      const cost = model.weights.cardCost * (cards.length - 1) + cardWorth(model, cards[0]) * 0.1;
      const best = buried.get(victim);
      if (best && best.cost <= cost) continue;
      buried.set(victim, {
        victim,
        loss,
        cost,
        payment: { cardIds: cards.map((c) => c.id), converted, type, coverableTypes: coverable },
      });
    }
  };
  for (const card of hand) {
    const coverable = [card.first, card.second].filter((type) => present.includes(type));
    if (coverable.length) offer([card], false, null, coverable);
  }
  if (hand.length >= 2) {
    const pair = leastUseful(model, hand, 2);
    for (const type of present) offer(pair, true, type, [type]);
  }
  return [...buried.values()].sort((a, b) => a.loss + a.cost - b.loss - b.cost)[0] ?? null;
}

// Would I win if the game ended with this scoring? Ties go to the tie-break.
function wouldWin(model, points) {
  const { state, me } = model;
  const placed = (id) => state.buildings.filter((b) => b.ownerId === id).length;
  const key = (p, extra, scored) => [p.score + extra, p.settlementsScored + scored, placed(p.id)];
  const mine = key(state.players[me], points, 1);
  return state.players.every((player) => {
    if (player.id === me) return true;
    const theirs = key(player, 0, 0);
    for (let i = 0; i < mine.length; i += 1) {
      if (mine[i] !== theirs[i]) return mine[i] > theirs[i];
    }
    return true;
  });
}

function scoreCandidates(model, base, rng, out) {
  const { state, view, me, weights } = model;
  for (let index = 0; index < model.sets.length; index += 1) {
    const set = model.sets[index];
    if (set.owner !== me || set.locked || !set.buildings.length) continue;
    const size = set.buildings.length;
    const tiers = model.tiers.filter((slot) => slot.tokensRemaining > 0 && slot.minSettlementSize <= size);
    if (!tiers.length) continue;
    const squares = legalSquareTowerSquares(state, me, index, { view, cells: set.cells });
    if (!squares.length) continue;
    const paid = payments(model, set);
    if (!paid) continue;

    const buildings = set.buildings.reduce((sum, b) => sum + valueOfType(model, me, b.type), 0) - paid.loss;
    const options = [];
    for (const square of squares) {
      const cells = [...set.cells, square.cell];
      const tokens = tokenSum(model, cells);
      // Claiming a token also spoils it for the rivals beside it.
      let near = 0;
      for (let side = 0; side < 4; side += 1) {
        const next = view.nbr[square.cell * 4 + side];
        if (next >= 0 && view.owner[next] >= 0 && view.owner[next] !== me) near += weights.crowd;
      }
      for (const slot of tiers) {
        const points = buildings + tokens + beaconBonus(model, slot, set, cells);
        const seen = weights.beacon ? points : buildings + tokens;
        options.push({ square, cells, slot, points, score: seen + near + jitter(model, rng) });
      }
    }

    for (const option of keepBest(options, weights.scoreFinalists)) {
      const { square, cells, slot, points } = option;
      const action = {
        kind: 'scoreSettlement',
        settlementId: state.settlements[index].id,
        tier: slot.tier,
        payment: paid.payment,
        coveredBuildingId: buriedId(model, index, paid.victim),
        squareTower: { x: square.x, y: square.y },
        trackChoice: null,
      };
      if (model.beaconsLeft === 1 && weights.endgame) {
        const score = wouldWin(model, points) ? WIN + points : -WIN + points;
        out.push({ score, action });
        continue;
      }
      // Try the position this leaves behind.
      const myShare = shareOf(model) - 1;
      const claimed = [];
      forTokens(model, cells, (value, at) => claimed.push([at, value]));
      for (const [at] of claimed) model.tokens.set(at, state.config.resources.flippedValue);
      view.kind[square.cell] = TOWER_TYPE_INDEX;
      view.owner[square.cell] = me;
      set.locked = true;
      view.settlements[index].locked = true;
      slot.tokensRemaining -= 1;
      model.beaconsLeft -= 1;
      const after = judge(model, { myShare });
      model.beaconsLeft += 1;
      slot.tokensRemaining += 1;
      view.settlements[index].locked = false;
      set.locked = false;
      view.kind[square.cell] = -1;
      view.owner[square.cell] = -1;
      for (const [at, value] of claimed) model.tokens.set(at, value);
      out.push({ score: points * weights.bank + after - base - paid.cost + jitter(model, rng), action });
    }
  }
}

function buriedId(model, index, type) {
  const { state, view } = model;
  return state.buildings.find((b) => b.type === type && view.settlement[b.cells[0]] === index).id;
}

function chooseTurn(state, seat, rng, weights) {
  const model = createModel(state, seat, weights);
  const base = judge(model);
  const candidates = [];
  playCandidates(model, base, rng, candidates);
  startCandidates(model, base, rng, candidates, weights.spots);
  scoreCandidates(model, base, rng, candidates);

  // Nothing in the shortlist: look at every square for a new tower before giving up.
  if (!candidates.length) startCandidates(model, base, rng, candidates, Infinity);

  if (!candidates.length) {
    const { hand } = state.players[seat];
    if (state.deck.length) return { kind: 'restock', cardIds: hand.map((card) => card.id) };
    return { kind: 'discardPass', cardId: hand.length ? leastUseful(model, hand, 1)[0].id : null };
  }
  // Drawing a card or two instead of doing anything on the board.
  const { hand } = state.players[seat];
  const full = state.config.hand.drawTo;
  if (state.deck.length && hand.length < full) {
    candidates.push({ score: jitter(model, rng), action: { kind: 'restock', cardIds: [] } });
  }
  // What the hand is worth afterwards, each further card less than the last.
  for (const one of candidates) {
    const { kind, payment } = one.action;
    const spent = kind === 'restock' ? 0 : payment?.cardIds.length ?? 1;
    const held = kind === 'restock' ? full : Math.min(full, hand.length - spent + (state.deck.length ? 1 : 0));
    for (let i = 0; i < held; i += 1) one.score += weights.hand * weights.handDecay ** i;
  }
  candidates.sort((a, b) => b.score - a.score);
  // A careless bot sometimes settles for one of its next best ideas.
  if (weights.slip && random(rng) < weights.slip) {
    const fair = candidates.slice(0, weights.slipRange).filter((one) => one.score > -WIN / 2);
    if (fair.length) return fair[randomInt(rng, fair.length)].action;
  }
  return candidates[0].action;
}

// A starting square with tokens close by and room around it.
function chooseSpot(state, seat, rng, weights) {
  const model = createModel(state, seat, weights);
  const { view } = model;
  const spots = state.draft.spots.filter((spot) => spot.takenBy === null).map((spot) => {
    const cell = spot.y * view.width + spot.x;
    let score = 0;
    for (const token of state.resources) {
      const distance = Math.abs(token.x - spot.x) + Math.abs(token.y - spot.y);
      if (distance <= 4) score += token.value * (5 - distance) * 0.2;
    }
    for (const other of state.draft.spots) {
      if (other.takenBy === null) continue;
      const distance = Math.abs(other.x - spot.x) + Math.abs(other.y - spot.y);
      if (distance < 7) score -= (7 - distance) * 0.3;
    }
    return { number: spot.number, score: score + spotScore(model, cell) * 0.3 + random(rng) * weights.spotNoise };
  });
  return keepBest(spots, 1)[0].number;
}

export function makeBot(id, name, weights) {
  return {
    id,
    name,
    weights,
    chooseStart: (state, seat, rng) => chooseSpot(state, seat, rng, weights),
    chooseAction: (state, seat, rng) => chooseTurn(state, seat, rng, weights),
  };
}
