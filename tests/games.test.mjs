// 200 seeded bot games at each player count: all finish, no bot move is
// refused, and the events agree with the scores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { botGame } from './helpers.mjs';

const GAMES = 200;

for (const players of [2, 3, 4]) {
  test(`${GAMES} games with ${players} players`, (t) => {
    let turns = 0;
    const ends = {};
    for (let g = 0; g < GAMES; g += 1) {
      const ctl = botGame(players, `game-${players}-${g}`, g);
      const points = new Array(players).fill(0);
      const placed = { tiles: 0, towers: 0, beacons: 0, drawn: 0 };
      ctl.subscribe((events) => {
        for (const e of events) {
          if (e.type === 'points') points[e.seat] += e.vp;
          if (e.type === 'tilePlaced') placed.tiles += 1;
          if (e.type === 'towerPlaced') placed.towers += 1;
          if (e.type === 'beaconTaken') placed.beacons += 1;
          if (e.type === 'cardDrawn') placed.drawn += 1;
        }
      });
      const deck = ctl.state.deck.length;
      const tokens = ctl.state.resources.length;
      let steps = 0;
      while (ctl.phase !== 'over') {
        assert.ok(ctl.playBot().ok);
        steps += 1;
        assert.ok(steps < 400, `game ${g} does not end`);
      }
      const { state } = ctl;
      assert.equal(ctl.botRefusals, 0, `game ${g}: a bot move was refused`);
      assert.deepEqual(state.players.map((p) => p.score), points);
      assert.equal(state.buildings.length, placed.tiles);
      assert.equal(state.towers.length, placed.towers);
      assert.equal(state.beacons.placed.length, placed.beacons);
      assert.equal(deck - state.deck.length, placed.drawn);
      assert.equal(state.board.cells.filter((c) => c?.kind === 'resource').length, tokens);
      assert.ok(['lastBeaconClaimed', 'deckBackstop'].includes(state.endTrigger));
      ends[state.endTrigger] = (ends[state.endTrigger] ?? 0) + 1;
      turns += state.turnCount;
    }
    t.diagnostic(`${turns} turns, no refusals, endings ${JSON.stringify(ends)}`);
  });
}
