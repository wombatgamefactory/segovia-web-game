// Fails if anything that should not be public is in the files this repo would
// publish: tracked files, and new files that would be tracked. Also reads the
// commit authors and messages.
//
//   node tests/qa/sweep.mjs [folder]
//
// Some patterns are written with a one-letter class, such as Drop[b]ox, so that
// this file does not find itself.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(process.argv[2] ?? fileURLToPath(new URL('../../', import.meta.url)));
const STUDIO_EMAIL = 'info@wombatgamefactory.com';
const MAX_BYTES = 500 * 1024;
const BINARY = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.woff2', '.pdf', '.zip']);

const RULES = [
  ['local path', /(?<![A-Za-z0-9])[A-Za-z]:(?:\\{1,2}|\/(?!\/))(?=[\w .$~-]+)|(?<![\w.])\/(?:Users|home)\/\w|file:\/\/\/\w|Drop[b]ox|App[D]ata[\\/]|[C]ardboard/i],
  ['work-item number', /\b(?:tick[e]ts?|tas[k]s?)\s*#?\s*\d+\b|\btick[e]t\b|\b[I]ssues?\s+#?\d+\b|(?<![\w#-])T\d{1,2}[ab]?(?![\w-])/],
  ['internal document', /design-sp[e]c|\bap[i]\.md|cold-re[a]d|qa-rep[o]rt|bot-rep[o]rt|art-li[s]t\.md|art-she[e]t|art-on-boa[r]d|wayfin[d]er|segovia-web-d[o]cs|segovia-g[a]me[\\/]|segovia-rul[e]s|segovia-art-st[y]le|build-che[c]k|state-of-the-g[a]me|design-aud[i]t|CLAU[D]E|MEMORY\.[m]d|\bmock-?u[p]s?\b|(?<![\w-])(?!README\.|LICENSE\.)[\w-]+\.m[d]\b/],
  ['secret', /AIz[a][0-9A-Za-z_-]{30,}|\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|github_pa[t]_\w{20,}|AKI[A][0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|\bBearer\s+[A-Za-z0-9._-]{20,}|(?:api[_-]?key|client[_-]?secret|passw(?:or)?d|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["'][^"']{8,}["']/i],
  ['remark about the design', /play[- ]?t[e]st|unpro[v]en|unte[s]ted|never (?:been )?play[e]d|work in pro[g]ress|\bW[I]P\b|\bTO[D]O\b|\bFIX[M]E\b|not yet balan[c]ed|kenner[s]piel|\bDev[i]r\b|Kent[i]a|(?<![\w.])proto[t]ype(?![\w([])/i],
];
// Not failures: names inside the copied rules that a reader of the source will see.
const NOTED = [['name from the design work', /sugu[r]u|table-v[2]|straw-v[0]|prototype[P]airs|JUNE_BASE[L]INE|AS_PLA[Y]ED|_DEFER[R]ED/i]];

// The only places a rule is let through: lines that are themselves filters.
const ALLOWED = [
  { file: 'tools/sync-engine.mjs', line: /^const FORBIDDEN = / },
  { file: 'tests/shell.test.mjs', line: /assert\.doesNotMatch\(all, / },
];

const EMAIL = /[A-Za-z0-9._%+-]{2,}@[A-Za-z0-9-]{2,}(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

function listFiles() {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (resolve(top) === ROOT) {
      return execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
        .split('\0').filter(Boolean);
    }
  } catch { /* not a repository: walk the folder */ }
  const walk = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((one) => {
    if (one.name === '.git' || one.name === 'node_modules') return [];
    const path = join(folder, one.name);
    return one.isDirectory() ? walk(path) : [relative(ROOT, path).replaceAll('\\', '/')];
  });
  return walk(ROOT);
}

const findings = [];
const noted = new Map();
const report = (rule, where, what) => findings.push({ rule, where, what: what.trim().slice(0, 140) });

function scanLine(file, number, line) {
  const where = `${file}:${number}`;
  if (ALLOWED.some((one) => one.file === file && one.line.test(line.trim()))) return;
  for (const [rule, pattern] of RULES) {
    const hit = pattern.exec(line);
    if (hit) report(rule, where, `"${hit[0]}" in: ${line}`);
  }
  for (const address of line.match(EMAIL) ?? []) {
    if (address.toLowerCase() !== STUDIO_EMAIL) report('email address', where, address);
  }
  for (const [rule, pattern] of NOTED) {
    if (pattern.test(line)) noted.set(file, (noted.get(file) ?? 0) + 1);
  }
}

const files = listFiles().filter((file) => {
  try { return statSync(join(ROOT, file)).isFile(); } catch { return false; }
});

for (const file of files) {
  const path = join(ROOT, file);
  const bytes = statSync(path).size;
  if (bytes > MAX_BYTES) report('file over 500 KB', file, `${Math.round(bytes / 1024)} KB`);
  scanLine(file, 'name', file);
  const body = readFileSync(path);
  if (BINARY.has(extname(file).toLowerCase())) {
    // Compressed bytes make chance matches, so only long runs of text are read
    // (metadata, comments and the like).
    const runs = body.toString('latin1').match(/[\x20-\x7e]{8,}/g) ?? [];
    for (const run of runs) scanLine(file, 'metadata', run);
  } else {
    body.toString('utf8').split(/\r?\n/).forEach((line, i) => scanLine(file, i + 1, line));
  }
}

// Commit authors and messages are published with the repo.
let commits = 0;
if (files.length) {
  try {
    const log = execFileSync('git', ['log', '--all', '--format=%h%x1f%ae%x1f%ce%x1f%B%x1e'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const record of log.split('\x1e').map((one) => one.trim()).filter(Boolean)) {
      const [hash, author, committer, message] = record.split('\x1f');
      commits += 1;
      for (const address of [author, committer]) {
        if (!address.endsWith('@users.noreply.github.com') && address !== STUDIO_EMAIL) report('email address', `commit ${hash}`, address);
      }
      message.split('\n').forEach((line) => scanLine(`commit ${hash}`, 'message', line));
    }
  } catch { /* no history */ }
}

if (noted.size) {
  console.log('Noted, not failed (names from the design work, inside code):');
  for (const [file, count] of noted) console.log(`  ${file}: ${count} line(s)`);
}
for (const one of findings) console.error(`FAIL ${one.rule}: ${one.where}: ${one.what}`);
console.log(`${files.length} files and ${commits} commits read; ${findings.length} finding(s).`);
process.exitCode = findings.length ? 1 : 0;
