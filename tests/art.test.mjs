// The picture list: complete, tidy and true to the files on disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { BUILDING_IDS } from '../src/engine/rules.js';
import { BEACON_CARDS } from '../src/game/beacons.js';
import { TOKEN_KINDS } from '../src/game/boards.js';
import { PLAYER_COLOURS } from '../src/game/setup.js';
import { ART, artUrl, loadArt, useManifest } from '../src/ui/art.js';

const folder = new URL('../assets/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', folder), 'utf8'));

test('every picture the game asks for is listed', () => {
  const needed = [
    ...BUILDING_IDS.map(ART.building),
    ...PLAYER_COLOURS.flatMap((colour) => [ART.tower('round', colour), ART.tower('square', colour)]),
    ...BEACON_CARDS.map((card) => ART.beaconCard(card.id)),
    ...TOKEN_KINDS.map((kind) => ART.token({ kind, flipped: false })),
    ART.token({ kind: 'well', flipped: true }),
    ...[2, 3, 4].map(ART.board),
    'beacon', 'card-back', 'table', 'logo', 'hero',
    'action-play-card', 'action-found', 'action-upgrade', 'action-score', 'action-discard',
  ];
  assert.deepEqual(needed.filter((id) => !manifest.images[id]), []);
});

// Width and height from the header of a WebP file.
function webpSize(data) {
  const kind = data.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
  if (kind === 'VP8L') {
    const bits = data.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
}

test('entries are complete, and ready pictures exist with the same spelling', () => {
  const files = new Set(readdirSync(folder));
  for (const [id, entry] of Object.entries(manifest.images)) {
    assert.match(id, /^[a-z0-9-]+$/);
    assert.match(entry.file, /^[a-z0-9-]+\.(webp|png|jpg|svg)$/);
    assert.match(entry.aspect, /^\d+:\d+$/);
    assert.ok(entry.label && entry.use && typeof entry.ready === 'boolean', id);
    if (!entry.ready) continue;
    assert.ok(files.has(entry.file) && existsSync(new URL(entry.file, folder)), `${id}: ${entry.file} is missing`);
    if (entry.file.endsWith('.webp')) {
      const size = webpSize(readFileSync(new URL(entry.file, folder)));
      assert.deepEqual(size, [entry.width, entry.height], `${entry.file} has another size`);
    }
    assert.ok(statSync(new URL(entry.file, folder)).size <= 500 * 1024, `${entry.file} is too large`);
  }
});

test('reading the list fetches no pictures', async () => {
  const kept = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return { ok: true, json: async () => manifest };
  };
  try {
    await loadArt();
  } finally {
    globalThis.fetch = kept;
  }
  assert.equal(asked.length, 1);
  assert.match(asked[0], /manifest\.json$/);
  assert.match(artUrl('hero'), /hero-v3\.webp$/);
});

test('a missing picture has no address, so a placeholder is drawn', () => {
  useManifest({ images: { a: { file: 'a.webp', ready: true }, b: { file: 'b.webp', ready: false } } });
  assert.match(artUrl('a'), /assets\/a\.webp$/);
  assert.equal(artUrl('b'), null);
  assert.equal(artUrl('unknown'), null);
});
