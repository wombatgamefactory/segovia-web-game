// Everything around the game table: landing page, How to play, the end screen,
// saving and problem reports. The table itself is mounted through mountTable.

import { loadArt } from '../art.js';
import { track, gameParams } from './analytics.js';
import { ANALYTICS_NAME, PHONE_KEY, SETUP_KEY } from './config.js';
import { el } from './dom.js';
import { endScreen } from './end.js';
import { openHowTo } from './howto.js';
import { landingPage, phoneNote } from './landing.js';
import { readSetup } from './model.js';
import { openReport, watchErrors } from './report.js';
import { discardSave, resumeSession, startSession } from './session.js';
import { readJson, readSave, writeJson } from './store.js';

function addStyles() {
  const files = ['../shared/theme.css', './shell.css'];
  return Promise.all(files.map((file) => new Promise((done) => {
    const link = el('link', { rel: 'stylesheet', href: new URL(file, import.meta.url).href });
    link.addEventListener('load', done);
    link.addEventListener('error', done);
    document.head.append(link);
  })));
}

// One slow or stalled request must never leave the page blank, so the wait has a limit.
const atMost = (ms, work) => Promise.race([work, new Promise((done) => { setTimeout(done, ms); })]);

export async function mountShell(root) {
  watchErrors();
  await atMost(4000, Promise.all([addStyles(), loadArt()]));
  document.body.classList.add('sh-on');

  let session = null;
  let table = null;
  let tableHost = null;
  let screen = 'landing';
  let turnOfScreen = 0;
  let setup = readSetup(readJson(SETUP_KEY));

  const report = () => openReport(() => ({ controller: session?.controller ?? null, screen }));
  const help = () => {
    track('rules_opened', session ? gameParams(session.controller.state.players) : { game_name: ANALYTICS_NAME });
    openHowTo({ onReport: report });
  };

  function closeTable() {
    turnOfScreen += 1;
    try {
      table?.destroy();
    } catch (error) {
      console.error(error);
    }
    table = null;
    tableHost = null;
    session?.close();
    session = null;
  }

  function showLanding() {
    closeTable();
    screen = 'landing';
    const view = landingPage({
      setup,
      saved: Boolean(readSave()),
      onStart: begin,
      onResume: () => {
        session = resumeSession();
        if (session) showTable();
        else showLanding();
      },
      onHelp: help,
      onReport: report,
    });
    root.replaceChildren(view);
    scrollTo(0, 0);
    if (innerWidth < 700 && !phoneAccepted()) {
      const note = phoneNote({
        onContinue: () => {
          try { sessionStorage.setItem(PHONE_KEY, '1'); } catch { /* ask again next time */ }
          view.inert = false;
          note.remove();
        },
      });
      view.inert = true;
      root.append(note);
    }
  }

  function phoneAccepted() {
    try {
      return sessionStorage.getItem(PHONE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function begin(chosen) {
    setup = readSetup(chosen);
    writeJson(SETUP_KEY, setup);
    closeTable();
    discardSave();
    session = startSession(setup);
    showTable();
  }

  async function showTable() {
    screen = 'table';
    const mine = ++turnOfScreen;
    // The table replaces this line as soon as its code and style sheet are in.
    tableHost = el('div', { class: 'sh-table' }, el('p', { class: 'sh-opening', role: 'status' }, 'Setting the table…'));
    root.replaceChildren(tableHost);
    scrollTo(0, 0);
    try {
      const { mountTable } = await import('../table/index.js');
      if (mine !== turnOfScreen) return;
      table = mountTable(tableHost, session.controller, {
        onFinish: showEnd,
        onExit: () => {
          session.save();
          showLanding();
        },
        onHelp: help,
      });
    } catch (error) {
      console.error(error);
      tableHost.replaceChildren(el('div', { class: 'sh-failed paper' },
        el('p', {}, 'The game table could not be opened. Please reload the page.'),
        el('button', { type: 'button', class: 'btn quiet', onclick: showLanding }, 'Back')));
    }
  }

  // The table stays mounted, hidden, so the board can be looked at again.
  function showEnd() {
    if (screen !== 'table') return;
    screen = 'end';
    const { controller } = session;
    const back = el('button', {
      type: 'button', class: 'btn go sh-back', 'data-action': 'result',
      onclick: () => {
        screen = 'end';
        tableHost.hidden = true;
        back.hidden = true;
        view.hidden = false;
      },
    }, 'Back to the result');
    const view = endScreen({
      controller,
      onAgain: () => begin(setup),
      onSetup: showLanding,
      onLook: () => {
        screen = 'look';
        view.hidden = true;
        tableHost.hidden = false;
        back.hidden = false;
        dispatchEvent(new Event('resize'));
      },
      onReport: report,
    });
    back.hidden = true;
    tableHost.hidden = true;
    root.append(view, back);
    scrollTo(0, 0);
  }

  addEventListener('pagehide', () => {
    if (screen === 'table') session?.leave({ closing: true });
    session?.save();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') session?.save();
  });
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyB') {
      event.preventDefault();
      if (!document.querySelector('.sh-report[open]')) report();
    }
  });

  showLanding();
}
