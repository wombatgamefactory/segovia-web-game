// Every picture is asked for by id. An id whose picture is missing, or fails to
// load, gives a labelled placeholder of the right shape instead.
//
//   await loadArt();
//   parent.append(artElement('building-market'));
//   parent.append(artElement(ART.tower('round', 'red'), { className: 'my-tower' }));

const ASSETS = new URL('../../assets/', import.meta.url);

const BUILDING_ART = {
  alcazar: 'building-alcazar',
  aqueduct: 'building-aqueduct',
  cathedral: 'building-cathedral',
  veraCruz: 'building-vera-cruz',
  market: 'building-market',
};

/** Picture ids for things in the game. */
export const ART = {
  building: (type) => BUILDING_ART[type],
  tower: (shape, colour) => `tower-${shape}-${colour}`,
  token: (token) => (token.flipped ? 'token-flipped' : `token-${token.kind}`),
  beaconCard: (cardId) => `beacon-card-${cardId}`,
  board: (playerCount) => `board-${playerCount}p`,
};

let images = {};

/** Reads the list once, and no pictures: each one loads when it is first used. If it cannot be read, everything is a placeholder. */
export async function loadArt() {
  try {
    const response = await fetch(new URL('manifest.json', ASSETS));
    if (response.ok) images = (await response.json()).images ?? {};
  } catch {
    images = {};
  }
  return images;
}

/** For tests and for screens that already hold the manifest. */
export function useManifest(manifest) {
  images = manifest.images ?? {};
}

export function artEntry(id) {
  return images[id] ?? null;
}

/** The address of a picture, or null when a placeholder is needed. For CSS backgrounds. */
export function artUrl(id) {
  const entry = images[id];
  return entry?.ready ? new URL(entry.file, ASSETS).href : null;
}

export function placeholder(id, className = '') {
  const entry = images[id];
  const box = document.createElement('span');
  box.className = `art-placeholder ${className}`.trim();
  box.dataset.art = id;
  box.textContent = entry?.label ?? id;
  box.style.aspectRatio = (entry?.aspect ?? '1:1').replace(':', ' / ');
  return box;
}

export function artElement(id, { className = '', alt } = {}) {
  const url = artUrl(id);
  if (!url) return placeholder(id, className);
  const img = document.createElement('img');
  img.src = url;
  img.alt = alt ?? images[id].label;
  img.className = className;
  img.dataset.art = id;
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('error', () => img.replaceWith(placeholder(id, className)), { once: true });
  return img;
}
