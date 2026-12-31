// The landing and set-up page. It loads the hero picture, the sign, the
// textures and three small pictures of the game only.

import { BOT_LEVELS } from '../../bots/index.js';
import { artUrl } from '../art.js';
import { bookIcon, el, towerIcon } from './dom.js';
import { RULEBOOK_URL } from './config.js';
import { COLOURS, COLOUR_NAMES, PLAYER_COUNTS, chooseColour, rivalsInPlay } from './model.js';

// Each point has a small picture of the game itself.
const picture = (name) => new URL(`../../../assets/landing-${name}-v3.webp`, import.meta.url).href;
const POINTS = [
  ['build', 'One action', 'Build, settle, score or restock. Then it is their turn.'],
  ['beacons', 'A visible clock', 'Take the last beacon and the game ends.'],
  ['buried', 'Scoring costs', 'Each scoring buries one of your buildings.'],
];

/** options: { setup, saved, onStart, onResume, onHelp, onReport } */
export function landingPage({ setup, saved, onStart, onResume, onHelp, onReport }) {
  const hero = artUrl('hero');
  const logo = artUrl('logo');
  const panel = el('section', { class: 'sh-setup paper', 'aria-label': 'Set up a game' });

  const option = (key, pressed, onclick, attributes, ...content) => el('button', {
    type: 'button',
    'data-key': key,
    'aria-pressed': String(pressed),
    ...attributes,
    onclick: () => { onclick(); draw(); panel.querySelector(`[data-key="${key}"]`)?.focus(); },
  }, ...content);

  function draw() {
    const players = PLAYER_COUNTS.map((n) => option(`players-${n}`, setup.players === n, () => { setup.players = n; }, {}, String(n)));
    const colours = COLOURS.map((colour) => option(`colour-${colour}`, setup.colour === colour,
      () => chooseColour(setup, colour), { class: 'sh-swatch' }, towerIcon(colour), COLOUR_NAMES[colour]));
    const rivals = rivalsInPlay(setup).map((rival, i) => el('div', { class: 'sh-rival' },
      towerIcon(rival.colour),
      el('span', {}, rival.name),
      el('div', { class: 'sh-seg', role: 'group', 'aria-label': `How ${rival.name} plays` },
        BOT_LEVELS.map((level) => option(`rival-${i}-${level.id}`, rival.level === level.id,
          () => { rival.level = level.id; }, {}, level.name)))));
    const help = el('button', { type: 'button', class: 'btn quiet', onclick: onHelp }, bookIcon(), 'How to play');
    const begin = el('button', {
      type: 'button', class: `btn ${saved ? 'quiet' : 'go'}`, 'data-action': 'start', onclick: () => onStart(setup),
    }, saved ? 'Start a new game' : 'Start the game');
    const carryOn = saved
      ? el('button', { type: 'button', class: 'btn go', 'data-action': 'resume', onclick: onResume }, 'Carry on')
      : null;

    panel.replaceChildren(
      el('div', { class: 'sh-setup-head' }, el('h2', {}, 'Set up a game'),
        el('a', { class: 'sh-link', href: RULEBOOK_URL, target: '_blank', rel: 'noopener', 'data-action': 'rulebook' }, 'Rule book (PDF)')),
      el('div', { class: 'sh-row' }, el('span', {}, 'Players'), el('div', { class: 'sh-seg', role: 'group', 'aria-label': 'Players' }, players)),
      el('div', { class: 'sh-row' }, el('span', {}, 'Your colour'), el('div', { class: 'sh-seg', role: 'group', 'aria-label': 'Your colour' }, colours)),
      el('div', { class: 'sh-rivals' }, el('div', { class: 'sh-label' }, 'Rivals'), rivals),
      el('div', { class: `sh-start${saved ? ' sh-has-save' : ''}` }, carryOn, begin, help),
    );
  }
  draw();

  return el('main', { class: 'sh-land' },
    el('div', { class: 'sh-hero', role: 'img', 'aria-label': 'A castle, an aqueduct and a cathedral town at dusk, with signal fires burning on the hills', style: hero ? `background-image:url("${hero}")` : null }),
    logo ? el('img', { class: 'sh-sign', src: logo, alt: 'Segovia' }) : el('p', { class: 'sh-sign sh-sign-text' }, 'Segovia'),
    el('div', { class: 'sh-pitch' },
      el('h1', {}, 'Rival lords. One valley.', el('br'), 'Not enough beacons.'),
      el('p', { class: 'sh-lead' }, 'Crowd your settlements in among your rivals, then light a beacon to score each one before the beacons run out.'),
      el('div', { class: 'sh-points' }, POINTS.map(([name, title, text]) => el('div', {},
        el('i', { class: 'sh-vignette', 'aria-hidden': 'true', style: `background-image:url("${picture(name)}")` }),
        el('span', {}, el('b', {}, title), text))))),
    panel,
    el('footer', { class: 'sh-foot' },
      el('span', {}, '2 to 4 players, against computer rivals. © 2026 Dean Morris. All rights reserved.'),
      el('button', { type: 'button', class: 'sh-link', 'data-action': 'report', onclick: onReport }, 'Report a problem')));
}

/** The note for small screens, over the hero picture. */
export function phoneNote({ onContinue }) {
  const hero = artUrl('hero');
  const status = el('p', { class: 'sh-status', role: 'status' });
  const copy = async () => {
    const address = `${location.origin}${location.pathname}`;
    try {
      await navigator.clipboard.writeText(address);
      status.textContent = 'Link copied.';
    } catch {
      status.textContent = address;
    }
  };
  return el('div', { class: 'sh-phone', style: hero ? `background-image:url("${hero}")` : null },
    el('div', { class: 'paper' },
      el('p', {}, 'Segovia is best on a bigger screen. Open it on a laptop or tablet to see the whole board.'),
      el('button', { type: 'button', class: 'btn go', 'data-action': 'continue', onclick: onContinue }, 'Continue anyway'),
      el('button', { type: 'button', class: 'btn quiet', 'data-action': 'copy', onclick: copy }, 'Copy the link'),
      status));
}
