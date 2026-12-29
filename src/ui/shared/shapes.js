// Each player has a shape as well as a colour, so that nobody has to tell the
// colours apart. Paths are drawn in a 24 x 24 box.

export const SHAPES = {
  red: 'M12 2.5L21.5 12L12 21.5L2.5 12Z',
  blue: 'M12 3a9 9 0 1 0 .01 0Z',
  black: 'M4 4H20V20H4Z',
  white: 'M12 2.5L22 20.5H2Z',
};

export const SHAPE_NAMES = { red: 'diamond', blue: 'circle', black: 'square', white: 'triangle' };

const INK = '#2b211a';
const FILL = { red: '#b3262c', blue: '#1c5fae', black: '#29292e', white: '#fbf8f0' };

/** The shape's own colour where it lies on the player's colour, and its edge. */
export const markInk = (colour) => (colour === 'white' ? INK : '#ffffff');
export const markEdge = (colour) => (colour === 'white' ? '#ffffff' : INK);

/** The mark for a tower: the shape alone, with an edge. */
export const towerMark = (colour) => `<svg viewBox="0 0 24 24"><path d="${SHAPES[colour]}" fill="${markInk(colour)}" stroke="${markEdge(colour)}" stroke-width="2.4" paint-order="stroke"/></svg>`;

/** The mark for the corner of a tile: the shape on a plate of the player's colour. */
export const tileMark = (colour) => `<svg viewBox="-5 -5 34 34"><rect x="-5" y="-5" width="34" height="34" fill="${FILL[colour]}" stroke="${INK}" stroke-width="3"/><path d="${SHAPES[colour]}" fill="${markInk(colour)}"/></svg>`;

/** A small solid shape in the player's colour, for lists and the value tracks. */
export const dotMark = (colour) => `<svg viewBox="0 0 24 24"><path d="${SHAPES[colour]}" fill="${FILL[colour]}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/></svg>`;
