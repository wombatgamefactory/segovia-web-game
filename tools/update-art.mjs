// Marks each picture in assets/manifest.json as ready or not, by looking for
// its file, and lists what is still missing.
//
//   npm run art

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const folder = new URL('../assets/', import.meta.url);
const path = new URL('manifest.json', folder);
const manifest = JSON.parse(readFileSync(path, 'utf8'));
const files = new Set(readdirSync(folder));

for (const entry of Object.values(manifest.images)) entry.ready = files.has(entry.file);
writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);

const all = Object.entries(manifest.images);
const missing = all.filter(([, entry]) => !entry.ready);
const used = new Set([...all.map(([, entry]) => entry.file), 'manifest.json']);
console.log(`${all.length - missing.length} of ${all.length} pictures ready.`);
for (const [id, entry] of missing) console.log(`  missing: ${id} (${entry.file})`);
for (const file of files) if (!used.has(file)) console.log(`  not used: ${file}`);
