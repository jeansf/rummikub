import { isJoker, nameOf, numberOf, suitOf, type Tile } from './engine.ts';
import { h } from './dom.ts';

/** Desenhos dos naipes: a forma, e não só a cor, diz qual é. */
const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="s0" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/><g stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7"/></g></symbol>
<symbol id="s1" viewBox="0 0 24 24"><path d="M11 2.5C3.5 6 3 15 11 21.5zM13 2.5C20.5 6 21 15 13 21.5z"/></symbol>
<symbol id="s2" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M2.5 8.5c3.2-4.5 6.3-4.5 9.5 0s6.3 4.5 9.5 0M2.5 16.5c3.2-4.5 6.3-4.5 9.5 0s6.3 4.5 9.5 0"/></g></symbol>
<symbol id="s3" viewBox="0 0 24 24"><circle cx="12" cy="6.7" r="4.5"/><circle cx="17.3" cy="12" r="4.5"/><circle cx="12" cy="17.3" r="4.5"/><circle cx="6.7" cy="12" r="4.5"/><circle cx="12" cy="12" r="2.6" fill="var(--glaze)"/></symbol>
<symbol id="joker" viewBox="0 0 40 40"><g fill="none" stroke-width="6.5"><path d="M4 18A14 14 0 0 1 18 4" stroke="var(--s0)"/><path d="M22 4a14 14 0 0 1 14 14" stroke="var(--s1)"/><path d="M36 22a14 14 0 0 1-14 14" stroke="var(--s2)"/><path d="M18 36A14 14 0 0 1 4 22" stroke="var(--s3)"/></g><path d="M20 12l2.4 5.6L28 20l-5.6 2.4L20 28l-2.4-5.6L12 20l5.6-2.4z" fill="#17263d"/></symbol>
</svg>`;

export function installSprite() {
  document.body.insertAdjacentHTML('afterbegin', SPRITE);
}

function icon(id: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}

export function face(t: Tile): (Node | string)[] {
  return isJoker(t) ? [icon('joker')] : [h('b', {}, String(numberOf(t))), icon(`s${suitOf(t)}`)];
}
export const tileClass = (t: Tile) => `tile ${isJoker(t) ? 'wild' : `s${suitOf(t)}`}`;

export function tileButton(t: Tile) {
  const el = h('button', { class: tileClass(t), type: 'button', 'aria-label': nameOf(t) }, ...face(t));
  el.dataset.id = String(t);
  return el;
}
/** Pedra só para olhar. */
export const tilePicture = (t: Tile) => h('span', { class: tileClass(t), role: 'img', 'aria-label': nameOf(t) }, ...face(t));
export const letterTile = (letter: string, suit: number) => h('span', { class: `tile s${suit} letter`, 'aria-hidden': 'true' }, h('b', {}, letter), icon(`s${suit}`));
