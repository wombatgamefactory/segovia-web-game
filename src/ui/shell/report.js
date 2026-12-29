// Problem reports: a file the player downloads and may email to the studio.
// Nothing is sent by the game itself.

import { BUILD, CONTACT_EMAIL, GAME_NAME, REPORTS_KEY } from './config.js';
import { el, openDialog } from './dom.js';
import { readJson, writeJson } from './store.js';

const KEPT = 10;
const errors = [];

export function watchErrors() {
  const note = (text) => {
    errors.push({ at: new Date().toISOString(), text: String(text).slice(0, 500) });
    if (errors.length > 30) errors.shift();
  };
  addEventListener('error', (event) => note(`${event.message} (line ${event.lineno})`));
  addEventListener('unhandledrejection', (event) => note(event.reason?.stack ?? event.reason));
}

/** A self-contained account of what was on screen. Never throws. */
export function buildReport(controller, words = {}, screen = '') {
  let game = null;
  try {
    game = controller ? controller.save() : null;
  } catch (error) {
    game = { error: String(error) };
  }
  return {
    id: `SEG-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`,
    build: BUILD,
    screen,
    address: `${globalThis.location?.origin ?? ''}${globalThis.location?.pathname ?? ''}`,
    browser: globalThis.navigator?.userAgent ?? '',
    window: { width: globalThis.innerWidth, height: globalThis.innerHeight },
    words,
    errors: errors.slice(),
    game,
  };
}

function download(report) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = el('a', { href: url, download: `${report.id}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** `context()` gives { controller, screen } as things stand now. */
export function openReport(context) {
  const { controller, screen } = context();
  const frozen = buildReport(controller, {}, screen);
  openDialog('sh-report', 'Report a problem', (close) => {
    const field = (label, control) => el('label', {}, label, control);
    const happened = el('textarea', { rows: 3, maxlength: 2000 });
    const expected = el('textarea', { rows: 2, maxlength: 2000 });
    const done = el('div', { role: 'status' });
    const form = el('form', {
      onsubmit: (event) => {
        event.preventDefault();
        const report = { ...frozen, words: { happened: happened.value.trim(), expected: expected.value.trim() } };
        writeJson(REPORTS_KEY, [...(readJson(REPORTS_KEY) ?? []), report].slice(-KEPT));
        download(report);
        const subject = encodeURIComponent(`${GAME_NAME} problem ${report.id}`);
        const body = encodeURIComponent(`Please attach the downloaded file ${report.id}.json.`);
        done.replaceChildren(
          el('p', {}, `Saved as ${report.id}.json. `,
            el('a', { href: `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}` }, `Email it to ${CONTACT_EMAIL}`),
            ' and attach the file.'));
      },
    },
    field('What happened?', happened),
    field('What did you expect?', expected),
    el('div', { class: 'sh-buttons' },
      el('button', { type: 'submit', class: 'btn go' }, 'Download report'),
      el('button', { type: 'button', class: 'btn quiet', onclick: close }, 'Close')),
    done);
    return [
      el('h2', {}, 'Report a problem'),
      el('p', {}, 'This saves a file with the game as it is now, including every hand. Nothing is sent by itself.'),
      form,
    ];
  });
}
