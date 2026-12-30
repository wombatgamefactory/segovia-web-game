// The screens around the table, as far as they can be checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import vm from 'node:vm';
import { createController } from '../src/game/controller.js';
import { ALLOWED_PARAMS, clean, isLocal, track } from '../src/ui/shell/analytics.js';
import { PUBLISH_URL, SAVE_KEY } from '../src/ui/shell/config.js';
import { BUILDINGS, CARDS, EXAMPLE, PANELS, TWO_PLAYER_NOTE } from '../src/ui/shell/howto-content.js';
import { BEACON_CARDS } from '../src/game/beacons.js';
import { BUILDING_NAMES } from '../src/game/text.js';
import { choose, controllerFor, emptyTable, hand, tile, token, tower } from './helpers.mjs';
import {
  bestScoring, chooseColour, defaultSetup, playersFor, readSetup, resultText,
} from '../src/ui/shell/model.js';
import { discardSave, resumeSession, startSession } from '../src/ui/shell/session.js';
import { readSave } from '../src/ui/shell/store.js';

function memory() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function playToEnd(controller) {
  while (controller.phase !== 'over') {
    if (controller.waitingFor === 'bot') controller.playBot();
    else if (controller.step.name === 'confirm') controller.confirm();
    else {
      const legal = controller.step.choices.filter((one) => one.legal);
      const wanted = legal.find((one) => one.id === 'scoreSettlement') ?? legal.find((one) => one.id === 'playCard') ?? legal[0];
      controller.choose(wanted.id);
    }
  }
}

function deps() {
  const sent = [];
  let now = 0;
  return {
    sent,
    storage: memory(),
    seed: 'shell-test',
    clock: () => now,
    wait: (seconds) => { now += seconds * 1000; },
    track: (name, params) => sent.push({ name, params }),
  };
}

test('set-up: defaults, colour swap and the player list', () => {
  const setup = defaultSetup();
  assert.equal(setup.players, 4);
  assert.equal(setup.colour, 'red');
  assert.deepEqual(setup.rivals.map((r) => [r.name, r.level]), [['Loretta', 'relaxed'], ['Charles', 'relaxed'], ['Jean', 'relaxed']]);
  chooseColour(setup, 'black');
  assert.deepEqual([setup.colour, ...setup.rivals.map((r) => r.colour)], ['black', 'blue', 'red', 'white']);
  setup.players = 2;
  assert.equal(playersFor(setup).length, 2);
  assert.deepEqual(readSetup({ players: 9, colour: 'amber', rivals: [{ level: 'x' }] }), defaultSetup());
});

test('a game is saved, carried on, finished, and reported once', () => {
  for (const players of [2, 3, 4]) {
    const d = deps();
    const setup = { ...defaultSetup(), players };
    const first = startSession(setup, d);
    for (let i = 0; i < players + 3; i += 1) {
      if (first.controller.waitingFor === 'bot') first.controller.playBot();
      else {
        const { step } = first.controller;
        if (step.name === 'confirm') first.controller.confirm();
        else first.controller.choose(step.choices.find((one) => one.legal).id);
      }
    }
    d.wait(30);
    first.save();
    first.close();

    const second = resumeSession(d);
    assert.deepEqual(second.controller.state, first.controller.state);
    d.wait(12);
    playToEnd(second.controller);
    assert.equal(second.controller.botRefusals, 0);
    assert.equal(readSave(d.storage), null, 'a finished game is not offered again');
    assert.deepEqual(d.sent.map((e) => e.name), ['game_start', 'game_end']);

    const end = d.sent[1].params;
    assert.equal(end.duration_seconds, 42);
    assert.equal(end.player_count, players);
    assert.deepEqual(clean(end), end, 'every parameter is allowed and short');

    const rows = second.controller.standings();
    for (const row of rows) {
      assert.equal(row.points.buildings + row.points.tokens + row.points.beacons, row.score);
      assert.equal(row.points.total, row.score);
    }
    assert.ok(bestScoring(second.controller.state).score > 0);
    assert.ok(resultText(rows, 0, second.controller.state.endTrigger).heading.length > 3);
  }
});

test('leaving is told once per game, and replacing a saved game counts as leaving', () => {
  const d = deps();
  const one = startSession(defaultSetup(), d);
  one.leave({ closing: true });
  one.leave();
  one.close();
  discardSave(d);
  assert.deepEqual(d.sent.map((e) => e.name), ['game_start', 'game_abandoned']);
  assert.equal(readSave(d.storage), null);

  startSession(defaultSetup(), d).close();
  discardSave(d);
  assert.deepEqual(d.sent.map((e) => e.name).slice(2), ['game_start', 'game_abandoned']);
});

test('a damaged save is dropped', () => {
  const d = deps();
  d.storage.setItem(SAVE_KEY, '{"game":{"version":99,"state":{}}}');
  assert.equal(resumeSession(d), null);
  assert.equal(d.storage.getItem(SAVE_KEY), null);
  d.storage.setItem(SAVE_KEY, 'not json');
  assert.equal(resumeSession(d), null);
});

test('a game saved under the earlier rules is not offered', () => {
  const d = deps();
  startSession(defaultSetup(), d).close();
  const old = JSON.parse(d.storage.getItem(SAVE_KEY));
  assert.ok(readSave(d.storage));
  old.game.version = 1;
  d.storage.setItem(SAVE_KEY, JSON.stringify(old));
  assert.equal(readSave(d.storage), null);
  assert.equal(d.storage.getItem(SAVE_KEY), null);
});

test('blocked storage does not stop a game', () => {
  const blocked = () => { throw new Error('blocked'); };
  const session = startSession(defaultSetup(), { ...deps(), storage: { getItem: blocked, setItem: blocked, removeItem: blocked } });
  playToEnd(session.controller);
});

test('result wording', () => {
  const row = (seat, name, score, rank, scored = 2, built = 9) =>
    ({ seat, name, score, rank, settlementsScored: scored, buildingsPlaced: built });
  let text = resultText([row(2, 'Charles', 109, 1), row(3, 'Jean', 96, 2), row(0, 'You', 95, 3)], 0, 'lastBeaconClaimed');
  assert.equal(text.heading, 'Charles wins');
  assert.equal(text.line, 'You came third, 14 points behind.');
  assert.equal(text.tie, null);
  assert.equal(text.note, null);
  text = resultText([row(0, 'You', 90, 1), row(1, 'Loretta', 84, 2)], 0, 'x');
  assert.equal(text.heading, 'You win');
  assert.equal(text.line, 'You won by 6 points.');
  assert.equal(text.note, 'The cards ran out before the beacons.');
  text = resultText([row(3, 'Jean', 96, 1, 3), row(0, 'You', 96, 2, 2)], 0, 'lastBeaconClaimed');
  assert.equal(text.tie, 'Level on 96. Jean scored more settlements.');
  assert.equal(text.line, 'You came second, level on points.');
  text = resultText([row(3, 'Jean', 96, 1, 2, 12), row(0, 'You', 96, 2, 2, 9)], 0, 'lastBeaconClaimed');
  assert.equal(text.tie, 'Level on 96. Jean had more buildings on the board.');
  text = resultText([row(1, 'Charles', 80, 1), row(0, 'You', 80, 1), row(2, 'Jean', 70, 3)], 0, 'lastBeaconClaimed');
  assert.equal(text.heading, 'You and Charles share the win');
  text = resultText([row(1, 'Charles', 80, 1), row(3, 'Jean', 80, 1)], 0, 'lastBeaconClaimed');
  assert.equal(text.heading, 'Charles and Jean share the win');
});

test('analytics: only listed numbers and short words, and nothing from this machine', () => {
  assert.deepEqual(clean({ player_count: 3, name: 'Alan', bot_levels: 'relaxed,sharp', winner_seat_type: 'two words' }),
    { player_count: 3, bot_levels: 'relaxed,sharp' });
  assert.ok(!ALLOWED_PARAMS.some((key) => /name$/.test(key) && key !== 'game_name'));
  for (const hostname of ['localhost', '127.0.0.1', '[::1]']) assert.ok(isLocal({ hostname, protocol: 'http:' }));
  assert.ok(isLocal({ hostname: '', protocol: 'file:' }));
  assert.ok(!isLocal({ hostname: 'www.wombatgamefactory.com', protocol: 'https:' }));
  let calls = 0;
  globalThis.gtag = () => { calls += 1; };
  globalThis.location = { hostname: 'localhost', protocol: 'http:' };
  track('game_start', {});
  assert.equal(calls, 0);
  globalThis.location = { hostname: 'www.wombatgamefactory.com', protocol: 'https:' };
  track('game_start', {});
  assert.equal(calls, 1);
  delete globalThis.gtag;
  delete globalThis.location;
});

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('the page loads outside scripts only away from this machine', () => {
  const inline = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotMatch(page, /<script[^>]+src=/);
  const run = (hostname, protocol, ...answers) => {
    const added = [];
    const heard = {};
    // In a browser, window is the global object itself.
    const context = vm.createContext({
      location: { hostname, protocol },
      document: { addEventListener: (name, act) => { heard[name] = act; }, createElement: () => ({}), head: { appendChild: (s) => { added.push(s.src); s.onload?.(); } } },
    });
    context.window = context;
    vm.runInContext(inline, context);
    for (const [name, detail] of answers) heard[name]({ detail });
    return added;
  };
  assert.deepEqual(run('localhost', 'http:'), []);
  assert.deepEqual(run('127.0.0.1', 'http:'), []);
  assert.deepEqual(run('', 'file:'), []);
  // The banner itself holds the Google tag back. Metricool waits for the answer.
  const live = (...answers) => run('www.wombatgamefactory.com', 'https:', ...answers);
  const loaded = ['cookieyes_banner_load', { categories: { analytics: false } }];
  const yes = ['cookieyes_consent_update', { accepted: ['necessary', 'analytics'] }];
  const no = ['cookieyes_consent_update', { accepted: ['necessary'] }];
  assert.match(live().join(' '), /cookieyes.*googletagmanager/);
  for (const answers of [[], [loaded], [loaded, no]]) assert.doesNotMatch(live(...answers).join(' '), /metricool/);
  assert.equal(live(loaded, yes, yes).filter((src) => /metricool/.test(src)).length, 1);
  assert.match(live(['cookieyes_banner_load', { categories: { analytics: true } }]).join(' '), /metricool/);
});

test('the share tags use the published address', () => {
  const addresses = [...page.matchAll(/(?:canonical" href|og:url" content|og:image" content|twitter:image" content)="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(addresses.length, 4);
  for (const address of addresses) assert.ok(address.startsWith(PUBLISH_URL), address);
});

const wordsOf = (panel) => [...panel.text, panel.note ?? ''].join(' ').split(/\s+/).filter(Boolean).length;

test('How to play is short: at most eight panels of about 60 words', () => {
  assert.ok(PANELS.length <= 8);
  for (const panel of PANELS) assert.ok(wordsOf(panel) <= 65, `${panel.id}: ${wordsOf(panel)} words`);
});

test('How to play covers the rules a newcomer needs', () => {
  const all = PANELS.flatMap((panel) => [...panel.text, panel.note ?? '']).join(' ').replaceAll('**', '');
  for (const phrase of [
    'round tower', 'square tower', 'Corners do not count', 'exactly one of your settlements',
    'at most one of each building type', 'or any two cards', 'both buildings', 'After any of these, draw 1 card', 'draw back up to 3',
    'one of the card’s two buildings', 'The other building goes up a step',
    '6 with two players, 8 with three and 11 with four', 'never for ones already scored',
    'worth nothing', 'still counts for the last two cards', 'V for the table view', 'P for a clean picture',
  ]) assert.ok(all.includes(phrase), phrase);
  assert.doesNotMatch(all, /orthogonal|suguru|playtest|award/i);
  // "Token" means only the round tokens on the board.
  assert.doesNotMatch(all, /beacon token/i);
});

test('How to play figures agree with the game', () => {
  const ctl = createController({ players: [{ type: 'human' }, { type: 'bot', level: 'relaxed' }] });
  const { curves } = ctl.state.config.tracks;
  assert.deepEqual(BUILDINGS.map((one) => [one.type, one.name, one.value]),
    Object.keys(BUILDING_NAMES).map((type) => [type, BUILDING_NAMES[type], curves[type][0]]));
  assert.deepEqual(CARDS.map((card) => [card.id, card.name, card.pays.split(' VP')[0]]),
    BEACON_CARDS.map((card) => [card.id, card.name, String(card.vp)]));
  assert.deepEqual(CARDS.map((card) => card.pays), [
    '3 VP', '3 VP per token touching', '4 VP per rival settlement touching',
    '4 VP per building type', '7 VP per Alcázar, Aqueduct or Cathedral',
  ]);
  for (const [players, beacons] of [[2, 6], [3, 8], [4, 11]]) {
    const state = createController({ players: Array.from({ length: players }, () => ({ type: 'bot', level: 'relaxed' })) }).state;
    assert.equal(state.beacons.tiers.reduce((sum, tier) => sum + tier.tokensTotal, 0), beacons);
    assert.deepEqual(state.beacons.tiers.map((tier) => [tier.cardId, tier.minSettlementSize]),
      CARDS.slice(0, players === 2 ? 4 : 5).map((card) => [card.id, card.needs]));
  }
  assert.match(TWO_PLAYER_NOTE, /first four/);
});

// The position drawn on the scoring page, built and scored in the game itself.
test('the scoring example in How to play is what the game pays', () => {
  const state = emptyTable(3);
  tower(state, 0, ...EXAMPLE.roundTower);
  for (const [type, x, y] of EXAMPLE.buildings) tile(state, 0, type, x, y);
  for (const [x, y, value] of EXAMPLE.tokens) token(state, x, y, value);
  hand(state, 0, [EXAMPLE.bury, 'veraCruz']);
  const ctl = controllerFor(state);
  const [settlement] = ctl.settlements(0);
  assert.equal(settlement.size, 4);
  const buried = ctl.state.buildings.find((one) => one.type === EXAMPLE.bury);
  const tier = BEACON_CARDS.find((card) => card.id === EXAMPLE.card).tier;
  const [x, y] = EXAMPLE.squareTower;
  choose(ctl, 'scoreSettlement', settlement.id, 'h01', String(tier), buried.id, { x, y });

  const preview = ctl.preview();
  assert.equal(preview.exact, true);
  const of = (source) => preview.lines.filter((line) => line.source === source).map((line) => line.vp);
  const sum = (list) => list.reduce((total, vp) => total + vp, 0);
  const shown = EXAMPLE.sum.map(([, vp]) => vp);
  assert.deepEqual(of('building').sort(), shown.slice(0, 4).sort());
  assert.equal(sum(of('token')), shown[4]);
  assert.deepEqual(of('token').sort(), EXAMPLE.tokens.map(([, , value]) => value).sort());
  assert.deepEqual(of('beacon'), [shown[5]]);
  assert.equal(preview.total, EXAMPLE.total);
  assert.equal(sum(shown), EXAMPLE.total);
  assert.ok(EXAMPLE.total >= 35 && EXAMPLE.total <= 45);
  assert.equal(ctl.confirm().ok, true);
  assert.equal(ctl.state.players[0].score, EXAMPLE.total);
});

test('the front page has three small pictures of the game', () => {
  for (const name of ['build', 'beacons', 'buried']) {
    const size = statSync(new URL(`../assets/landing-${name}-v2.webp`, import.meta.url)).size;
    assert.ok(size > 1000 && size <= 40 * 1024, `${name}: ${size} bytes`);
  }
});
