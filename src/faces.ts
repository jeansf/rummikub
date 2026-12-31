import { h } from './dom.ts';

/** Os bichos do jogo, em formas simples. Cada um tem olhos que piscam e mudam com o humor. */
export type Mood = 'calm' | 'think' | 'happy' | 'sad';

const DARK = '#2b2230';
/** Olhos nos quatro humores; o CSS mostra um por vez. */
const eyes = (x: number, y: number, r = 3.4, color = DARK, shine = '#fff') => {
  const pair = (f: (cx: number) => string) => f(32 - x) + f(32 + x);
  return `<g class="open">${pair((c) => `<circle cx="${c}" cy="${y}" r="${r}" fill="${color}"/><circle cx="${c + r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.34}" fill="${shine}"/>`)}</g>
<g class="up">${pair((c) => `<circle cx="${c}" cy="${y}" r="${r * 1.2}" fill="#fff"/><circle cx="${c + r * 0.35}" cy="${y - r * 0.45}" r="${r * 0.68}" fill="${DARK}"/>`)}</g>
<g class="smile" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round">${pair((c) => `<path d="M${c - r} ${y + 1}q${r} ${-r * 1.5} ${r * 2} 0"/>`)}</g>
<g class="down" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round">${pair((c) => `<path d="M${c - r} ${y}q${r} ${r * 1.1} ${r * 2} 0"/>`)}</g>`;
};

export const FACES: { name: string; back: string; art: string }[] = [
  { name: 'Capivara', back: '#9ed3a4', art: `
    <circle cx="17" cy="17" r="5.5" fill="#7d4f2c"/><circle cx="47" cy="17" r="5.5" fill="#7d4f2c"/>
    <path d="M13 31C13 17 21 12 32 12s19 5 19 19v14c0 10-8 15-19 15s-19-5-19-15z" fill="#b57b48"/>
    <path d="M18 43c0-7 6-10 14-10s14 3 14 10c0 9-5 14-14 14s-14-5-14-14z" fill="#8f5b34"/>
    <ellipse cx="27" cy="40" rx="2.2" ry="1.7" fill="${DARK}"/><ellipse cx="37" cy="40" rx="2.2" ry="1.7" fill="${DARK}"/>
    <path d="M32 44v4m-5 1q5 4 10 0" fill="none" stroke="${DARK}" stroke-width="2" stroke-linecap="round"/>${eyes(11, 28)}` },
  { name: 'Tucano', back: '#ffd27a', art: `
    <path d="M12 60V31C12 18 20 10 32 10s20 8 20 21v29z" fill="#26222f"/>
    <path d="M19 60V38c0-9 5-14 13-14s13 5 13 14v22z" fill="#fff6e0"/>
    <circle cx="21" cy="27" r="6.5" fill="#5cb8e8"/><circle cx="43" cy="27" r="6.5" fill="#5cb8e8"/>
    <path d="M22 35c0-5 4-8 10-8s10 3 10 8c0 10-4 20-10 20S22 45 22 35z" fill="#ff9424"/>
    <path d="M26 47c1 5 3 8 6 8s5-3 6-8c-3 2-9 2-12 0z" fill="#26222f"/><path d="M23 38q9 5 18 0" fill="none" stroke="#c9630a" stroke-width="1.8"/>${eyes(11, 27)}` },
  { name: 'Onça', back: '#8ecae6', art: `
    <circle cx="16" cy="17" r="7" fill="#e79a2b"/><circle cx="48" cy="17" r="7" fill="#e79a2b"/><circle cx="16" cy="17" r="3.2" fill="${DARK}"/><circle cx="48" cy="17" r="3.2" fill="${DARK}"/>
    <path d="M11 34c0-13 9-21 21-21s21 8 21 21c0 15-9 25-21 25S11 49 11 34z" fill="#f7b13c"/>
    <g fill="#7a4413"><circle cx="32" cy="18" r="2"/><circle cx="25" cy="20" r="1.7"/><circle cx="39" cy="20" r="1.7"/><circle cx="15.5" cy="38" r="1.9"/><circle cx="48.5" cy="38" r="1.9"/><circle cx="18" cy="45" r="1.7"/><circle cx="46" cy="45" r="1.7"/></g>
    <path d="M21 46c0-6 5-8 11-8s11 2 11 8-5 11-11 11-11-5-11-11z" fill="#fff3da"/>
    <path d="M28 40h8l-4 4.500z" fill="#d9607c"/><path d="M32 44v3m-5 1q2.5 3 5 0q2.5 3 5 0" fill="none" stroke="${DARK}" stroke-width="1.9" stroke-linecap="round"/>${eyes(10.5, 31)}` },
  { name: 'Arara', back: '#ffe08a', art: `
    <path d="M30 13c-2-5 1-8 5-9-1 3 0 5 3 7z" fill="#1b62ad"/>
    <path d="M11 60V32c0-13 9-21 21-21s21 8 21 21v28z" fill="#2583d8"/>
    <path d="M14 34c0-7 4-11 9-11 4 0 6 2 9 2s5-2 9-2c5 0 9 4 9 11s-4 12-9 12H23c-5 0-9-5-9-12z" fill="#fff6e0"/>
    <path d="M23 34c0-5 4-8 9-8s9 3 9 8c0 8-4 11-6 18-1 3-5 3-6 0-2-7-6-10-6-18z" fill="#33303d"/>
    <path d="M27 32q5-3 10 0" fill="none" stroke="#6b6678" stroke-width="2" stroke-linecap="round"/><path d="M15 52q6 5 12 6M49 52q-6 5-12 6" stroke="#ffc93c" stroke-width="4" stroke-linecap="round" fill="none"/>${eyes(13.5, 32, 2.9)}` },
  { name: 'Tatu', back: '#f4b393', art: `
    <path d="M18 24C10 18 10 8 14 6c5 1 9 8 9 15zM46 24c8-6 8-16 4-18-5 1-9 8-9 15z" fill="#a98a74"/><path d="M17 19c-3-4-3-8-2-9 3 2 4 5 5 8zM47 19c3-4 3-8 2-9-3 2-4 5-5 8z" fill="#e8b7a0"/>
    <path d="M13 32c0-11 8-18 19-18s19 7 19 18c0 13-10 28-19 28S13 45 13 32z" fill="#d9bfa6"/>
    <path d="M13 30c1-10 8-16 19-16s18 6 19 16c-6-4-12-5-19-5s-13 1-19 5z" fill="#8d705c"/><path d="M17 23q15-7 30 0M22 17.500q10-4 20 0" fill="none" stroke="#c4a68e" stroke-width="1.9"/>
    <ellipse cx="32" cy="46" rx="4.4" ry="3.2" fill="#5b4238"/><path d="M27 52q5 4 10 0" fill="none" stroke="#5b4238" stroke-width="1.9" stroke-linecap="round"/>${eyes(9, 36)}` },
  { name: 'Boto', back: '#7fd0c9', art: `
    <path d="M29 12c1-5 6-8 10-7-2 3-2 6 0 9z" fill="#e0799a"/>
    <path d="M10 34c0-14 9-23 22-23s22 9 22 23c0 16-10 26-22 26S10 50 10 34z" fill="#f59ab5"/>
    <path d="M18 45c2-7 7-10 14-10s12 3 14 10c-1 8-7 13-14 13s-13-5-14-13z" fill="#ffd3de"/>
    <path d="M20 44q12 10 24 0" fill="none" stroke="#a83f64" stroke-width="2.3" stroke-linecap="round"/><circle cx="16" cy="39" r="3.2" fill="#ee7899"/><circle cx="48" cy="39" r="3.2" fill="#ee7899"/>${eyes(11, 30)}` },
  { name: 'Preguiça', back: '#b9d86f', art: `
    <path d="M11 34c0-14 9-22 21-22s21 8 21 22c0 16-9 25-21 25S11 50 11 34z" fill="#8c7258"/>
    <path d="M15 35c0-9 7-15 17-15s17 6 17 15c0 12-7 20-17 20S15 47 15 35z" fill="#f0dfc0"/>
    <path d="M15 33c3-6 9-6 12-1 1 4-3 6-6 6-4 0-7 0-6-5zM49 33c-3-6-9-6-12-1-1 4 3 6 6 6 4 0 7 0 6-5z" fill="#6d5340"/>
    <ellipse cx="32" cy="41" rx="4" ry="2.8" fill="${DARK}"/><path d="M24 46q8 6 16 0" fill="none" stroke="${DARK}" stroke-width="2" stroke-linecap="round"/>${eyes(10, 33, 2.8, '#fff', DARK)}` },
  { name: 'Lobo-guará', back: '#c9b6f2', art: `
    <path d="M13 30L10 5c7 1 13 7 15 14zM51 30l3-25c-7 1-13 7-15 14z" fill="#d9632a"/><path d="M16 22l-2-11c4 2 7 5 8 9zM48 22l2-11c-4 2-7 5-8 9z" fill="#3a2a30"/>
    <path d="M12 32c2-11 10-16 20-16s18 5 20 16c0 8-7 12-11 19-2 5-5 9-9 9s-7-4-9-9c-4-7-11-11-11-19z" fill="#ef7d3a"/>
    <path d="M14 37c7 0 11 2 14 7h8c3-5 7-7 14-7-2 6-7 9-9 14-2 5-5 9-9 9s-7-4-9-9c-2-5-7-8-9-14z" fill="#fff1dc"/>
    <path d="M27.5 50c0-2.5 2-3.5 4.5-3.500s4.5 1 4.5 3.5-2 4.5-4.5 4.5-4.5-2-4.5-4.500z" fill="${DARK}"/>${eyes(9.5, 33)}` },
];

export const faceOf = (n: number | undefined, seat = 0) => FACES[n ?? seat] ?? FACES[seat] ?? FACES[0];

/** O retrato de um jogador. */
export function portrait(face: number | undefined, seat = 0, mood: Mood = 'calm') {
  const f = faceOf(face, seat);
  const el = h('span', { class: `portrait ${mood}`, role: 'img', 'aria-label': f.name });
  el.style.setProperty('--back', f.back);
  // Desenho nosso, fixo: nada do que vem da rede entra aqui.
  el.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true">${f.art}</svg>`;
  return el;
}

export function myFace() {
  const saved = Number(localStorage.getItem('bicho') ?? NaN);
  if (FACES[saved]) return saved;
  const drawn = Math.floor(Math.random() * FACES.length);
  localStorage.setItem('bicho', String(drawn));
  return drawn;
}
