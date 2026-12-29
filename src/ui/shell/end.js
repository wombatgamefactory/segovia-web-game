// The end screen: who won, and where every point came from.

import { el, openDialog, towerIcon } from './dom.js';
import { boardPicture } from './end-picture.js';
import { bestScoring, resultText } from './model.js';

const scoredText = (n) => `${n} ${n === 1 ? 'settlement' : 'settlements'} scored`;

export function openHistory(history) {
  openDialog('sh-history', 'Move history', (close) => [
    el('header', {}, el('h2', {}, 'Move history'),
      el('button', { type: 'button', class: 'btn quiet', onclick: close }, 'Close')),
    el('ol', { tabindex: '0' }, history.map((entry) => el('li', {}, entry.text))),
  ]);
}

/** options: { controller, onAgain, onSetup, onLook, onReport } */
export function endScreen({ controller, onAgain, onSetup, onLook, onReport }) {
  const { state } = controller;
  const rows = controller.standings();
  const text = resultText(rows, controller.humanSeat, state.endTrigger);
  const best = bestScoring(state);
  const button = (label, action, kind, onclick) =>
    el('button', { type: 'button', class: `btn ${kind}`, 'data-action': action, onclick }, label);

  return el('main', { class: 'sh-end' },
    el('div', { class: 'sh-caption' },
      el('h2', {}, 'The finished valley'),
      el('p', {}, `Turn ${state.turnCount}. ${text.end}`)),
    boardPicture(controller),
    el('section', { class: 'sh-result paper', 'aria-labelledby': 'sh-winner' },
      el('h1', { id: 'sh-winner' }, text.heading),
      el('p', { class: 'sh-why' }, text.line),
      text.note ? el('p', { class: 'sh-note' }, text.note) : null,
      el('table', {},
        el('thead', {}, el('tr', {}, ['Player', 'Buildings', 'Tokens', 'Beacon cards', 'Total VP'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, rows.map((row) => el('tr', { class: row.rank === 1 ? 'sh-win' : null, 'data-seat': row.seat },
          el('th', { scope: 'row' }, el('div', { class: 'sh-who' },
            towerIcon(state.players[row.seat].colour, 'square'),
            el('span', {}, row.seat === controller.humanSeat ? 'You' : row.name, el('small', {}, scoredText(row.settlementsScored))))),
          el('td', {}, String(row.points.buildings)),
          el('td', {}, String(row.points.tokens)),
          el('td', {}, String(row.points.beacons)),
          el('td', { class: 'sh-total' }, String(row.score)))))),
      el('div', { class: 'sh-best' },
        best ? el('div', {}, el('b', {}, 'Best single scoring: '), `${best.name}, ${best.score} VP for one settlement.`) : null,
        text.tie ? el('div', {}, el('b', {}, 'Tie-break used: '), text.tie) : null,
        el('div', {}, el('b', {}, 'Ties: '), `${text.rule[0].toLowerCase()}${text.rule.slice(1)}`)),
      el('div', { class: 'sh-buttons' },
        button('Play again', 'again', 'go', onAgain),
        button('Change set-up', 'setup', 'quiet', onSetup)),
      el('div', { class: 'sh-buttons sh-even' },
        button('Look round the board', 'look', 'quiet', onLook),
        button('Move history', 'history', 'quiet', () => openHistory(controller.history))),
      el('button', { type: 'button', class: 'sh-link', 'data-action': 'report', onclick: onReport }, 'Report a problem')));
}
