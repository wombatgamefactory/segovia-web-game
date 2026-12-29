// Plays bots against each other and reports win rates and thinking time.
//
//   node tools/tournament.mjs [--games 300] [--workers 8] [--pair sharp:relaxed]...
//        [--players 2] [--seed cup] [--tune '{"rival":0}'] [--out results.json]
//
// Each pair is "tested:opponent". With more than two players the other seats
// are all the opponent. Seats rotate evenly, and game g of a pair always has
// the same seed, so any run can be repeated. --tune changes the weights of the
// tested bot. A win shared by k players counts as 1/k.

import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createController } from '../src/game/controller.js';
import { getBot } from '../src/bots/index.js';
import { makeBot } from '../src/bots/player.js';
import { climbers } from './climber.mjs';

function botFor(id, tune) {
  if (id.startsWith('climb')) return climbers[id];
  if (id === 'tested') {
    const base = getBot(tune.base ?? 'sharp');
    return makeBot('tested', 'Tested', { ...base.weights, ...tune });
  }
  return getBot(id);
}

function playGame({ tested, opponent, players, seed, g, tune }) {
  const seat = g % players;
  const ids = Array.from({ length: players }, (_, i) => (i === seat ? (tune ? 'tested' : tested) : opponent));
  const times = [];
  const bots = ids.map((id) => botFor(id, tune));
  const ctl = createController({
    seed: `${seed}-${g}`,
    firstPicker: Math.floor(g / players) % players,
    players: ids.map((id) => ({ type: 'bot', level: id })),
    getBot: (id) => {
      const bot = bots[ids.indexOf(id)];
      return {
        ...bot,
        chooseAction: (...args) => {
          const start = performance.now();
          const action = bot.chooseAction(...args);
          times.push([id, performance.now() - start]);
          return action;
        },
      };
    },
  });
  let steps = 0;
  while (ctl.phase !== 'over' && steps < 500) {
    ctl.playBot();
    steps += 1;
  }
  const winners = ctl.standings().filter((row) => row.rank === 1).map((row) => row.seat);
  const mine = ctl.state.players[seat];
  return {
    win: winners.includes(seat) ? 1 / winners.length : 0,
    finished: ctl.phase === 'over',
    refusals: ctl.botRefusals,
    score: mine.score,
    other: ctl.state.players.reduce((sum, p) => sum + (p.id === seat ? 0 : p.score), 0) / (players - 1),
    scorings: mine.settlementsScored,
    end: ctl.state.endTrigger,
    times,
  };
}

async function runPair(job, games, workers) {
  const results = new Array(games);
  let next = 0;
  let done = 0;
  const started = performance.now();
  await Promise.all(Array.from({ length: Math.min(workers, games) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: job });
    const feed = () => {
      if (next < games) worker.postMessage(next++);
      else worker.terminate().then(resolve);
    };
    worker.on('message', ({ g, result }) => {
      results[g] = result;
      done += 1;
      if (done % Math.max(1, Math.round(games / 5)) === 0) {
        console.log(`  ${done}/${games} games, ${((performance.now() - started) / 1000).toFixed(0)} s`);
      }
      feed();
    });
    worker.on('error', reject);
    feed();
  })));
  return results;
}

function summarise(name, results, tested) {
  const n = results.length;
  const sum = (fn) => results.reduce((total, r) => total + fn(r), 0);
  const times = (id) => results.flatMap((r) => r.times.filter(([who]) => who === id).map(([, ms]) => ms)).sort((a, b) => a - b);
  const mine = times(tested);
  const at = (q) => (mine.length ? mine[Math.min(mine.length - 1, Math.floor(q * mine.length))] : 0);
  return {
    pair: name,
    games: n,
    winRate: +(sum((r) => r.win) / n * 100).toFixed(1),
    score: +(sum((r) => r.score) / n).toFixed(1),
    opponentScore: +(sum((r) => r.other) / n).toFixed(1),
    scorings: +(sum((r) => r.scorings) / n).toFixed(2),
    refusals: sum((r) => r.refusals),
    unfinished: sum((r) => (r.finished ? 0 : 1)),
    deckEndings: sum((r) => (r.end === 'deckBackstop' ? 1 : 0)),
    decisionMs: { median: +at(0.5).toFixed(1), p99: +at(0.99).toFixed(1), max: +at(1).toFixed(1) },
  };
}

if (!isMainThread) {
  parentPort.on('message', (g) => {
    parentPort.postMessage({ g, result: playGame({ ...workerData, g }) });
  });
} else {
  const args = process.argv.slice(2);
  const one = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? fallback : args[i + 1];
  };
  const pairs = args.flatMap((arg, i) => (arg === '--pair' ? [args[i + 1]] : []));
  if (!pairs.length) pairs.push('sharp:relaxed');
  const games = Number(one('games', 300));
  const workers = Math.min(8, Number(one('workers', 8)));
  const players = Number(one('players', 2));
  const seed = one('seed', 'cup');
  const tune = one('tune', null) && JSON.parse(one('tune'));
  const out = one('out', join(tmpdir(), 'segovia-tournament.json'));

  const report = [];
  for (const pair of pairs) {
    const [tested, opponent] = pair.split(':');
    console.log(`${pair}, ${players} players`);
    const results = await runPair({ tested, opponent, players, seed, tune }, games, workers);
    report.push(summarise(pair, results, tune ? 'tested' : tested));
    console.log(JSON.stringify(report.at(-1)));
    writeFileSync(out, JSON.stringify({ players, seed, tune, report }, null, 2));
  }
  console.log(`Written to ${out}`);
}
