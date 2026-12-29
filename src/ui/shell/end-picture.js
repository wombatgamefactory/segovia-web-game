// The picture beside the result: the finished board itself, leaning back. The
// board code is the table's. Should it fail, the valley painting stands in.

import { artUrl } from '../art.js';
import { el } from './dom.js';

function painting() {
  const hero = artUrl('hero');
  return el('div', { class: 'sh-frame' },
    el('div', { class: 'sh-frame-art', role: 'img', 'aria-label': 'The valley', style: hero ? `background-image:url("${hero}")` : null }));
}

export function boardPicture(controller) {
  const picture = el('div', { class: 'sh-shot', role: 'img', 'aria-label': 'The finished board' });
  import('../table/picture.js')
    .then(({ finishedBoard }) => finishedBoard(picture, controller))
    .catch((error) => {
      console.warn('The finished board could not be drawn:', error);
      picture.replaceWith(painting());
    });
  return picture;
}
