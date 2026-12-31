import { h } from './dom.ts';
import type { Last } from './engine.ts';
import { portrait, type Mood } from './faces.ts';
import type { SeatInfo } from './room.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const pick = (list: string[], n: number) => list[n % list.length];

/** O que o bicho comenta depois de jogar. */
export function remark(last: Last, opened: boolean, left: number, n: number): string {
  if (last.kind === 'pass') return pick(['Passo!', 'Sem jogada', 'Fico olhando'], n);
  if (last.kind === 'draw') return pick(['Comprei uma', 'Mais uma pra mão', 'Hum, nada ainda', 'Vou guardar esta', 'Pedrinha nova!'], n);
  if (left === 0) return 'Acabei!';
  if (opened) return pick(['Abri o jogo!', 'Cheguei na mesa!'], n);
  if (left <= 2) return pick(['Falta pouquinho!', 'Quase lá!'], n);
  const k = last.tiles.length;
  if (k === 1) return pick(['Encaixou!', 'Só uma, mas boa', 'Cabe aqui!'], n);
  if (k < 5) return pick([`Baixei ${k}!`, 'Olha que beleza', 'Dá licença…'], n);
  return pick([`${k} de uma vez!`, 'Que jogada!'], n);
}

/** Um jogador na tela: bicho, relógio em volta dele, pedras e pontos. */
export class Plaque {
  readonly el: HTMLElement;
  private face = h('span', { class: 'frame' });
  private ring: SVGCircleElement;
  private name = h('b');
  private note = h('small');
  private fan = h('span', { class: 'fan', 'aria-hidden': 'true' });
  private count = h('span', { class: 'count', title: 'Pedras na mão' });
  private score = h('span', { class: 'score', title: 'Pontos' });
  private bubble = h('span', { class: 'bubble', hidden: true });
  private timer: ReturnType<typeof setTimeout> | undefined;
  private clock: Animation | null = null;
  private shown = '';
  private mood: Mood = 'calm';
  private seat: number;

  constructor(tag: 'li' | 'div', seat: number) {
    this.seat = seat;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('class', 'ring');
    this.ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    for (const [k, v] of Object.entries({ cx: 32, cy: 32, r: 30, pathLength: 100 })) this.ring.setAttribute(k, String(v));
    svg.append(this.ring);
    this.el = h(tag, { class: `plaque p${seat}` },
      h('span', { class: 'seat-face' }, this.face, svg),
      h('span', { class: 'who' }, this.name, this.note),
      h('span', { class: 'hand' }, this.fan, this.count),
      this.score, this.bubble);
    this.el.dataset.seat = String(seat);
  }

  update(s: SeatInfo, p: { count: number; score: number }, note: string, now: boolean, mood: Mood) {
    this.name.textContent = s.name;
    this.note.textContent = note;
    this.score.textContent = `${p.score} pts`;
    this.el.classList.toggle('now', now);
    this.el.classList.toggle('offline', !s.online);
    if (this.count.textContent !== String(p.count)) {
      this.count.textContent = String(p.count);
      const n = Math.min(p.count, 7);
      this.fan.replaceChildren(...Array.from({ length: n }, (_, i) => h('i', { style: `rotate:${(i - (n - 1) / 2) * 5}deg` })));
    }
    // Só redesenha o bicho quando muda: senão ele nunca chegaria a piscar.
    if (this.shown !== `${s.face}`) this.face.replaceChildren(portrait(s.face, this.seat, mood));
    else if (this.mood !== mood) this.face.firstElementChild!.className = `portrait ${mood}`;
    this.shown = `${s.face}`;
    this.mood = mood;
  }

  say(text: string) {
    clearTimeout(this.timer);
    this.bubble.textContent = text;
    // Tirar e pôr recomeça a animação do balão.
    this.bubble.hidden = true;
    void this.bubble.offsetWidth;
    this.bubble.hidden = false;
    this.timer = setTimeout(() => (this.bubble.hidden = true), 2600);
  }

  /** O relógio em volta do bicho; `null` o apaga. Fica rosa nos últimos dez segundos. */
  tick(left: number | null, total: number) {
    this.clock?.cancel();
    this.clock = null;
    this.ring.style.visibility = left === null ? 'hidden' : 'visible';
    if (left === null) return;
    const late = Math.min(1, Math.max(0, (left - 10_000) / Math.max(left, 1)));
    this.clock = this.ring.animate([
      { strokeDashoffset: 100 - (100 * left) / total, stroke: late > 0 ? '#ffc93c' : '#ff7db4', offset: 0 },
      ...(late > 0 && late < 1 ? [{ stroke: '#ffc93c', offset: late }, { stroke: '#ff7db4', offset: Math.min(late + 0.001, 1) }] : []),
      { strokeDashoffset: 100, stroke: '#ff7db4', offset: 1 },
    ], { duration: Math.max(left, 1), fill: 'forwards' });
  }

  destroy() {
    clearTimeout(this.timer);
    this.clock?.cancel();
  }
}

/** Faixa que cruza a mesa quando chega a sua vez. */
export function banner(where: HTMLElement, text: string) {
  if (calm.matches) return;
  where.querySelector('.banner')?.remove();
  const el = h('div', { class: 'banner', 'aria-hidden': 'true' }, h('span', {}, text));
  where.append(el);
  setTimeout(() => el.remove(), 1500);
}

/** Folhas caindo, por cima de tudo, para quem ganhou. */
export function leaves() {
  if (calm.matches || !HTMLElement.prototype.showPopover) return;
  const el = h('div', { class: 'leaves', popover: 'manual', 'aria-hidden': 'true' });
  const colors = ['#ffc93c', '#5ecb8f', '#6fb3f5', '#ff7db4', '#fbf6e9'];
  for (let i = 0; i < 42; i++) {
    const leaf = h('i');
    leaf.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % 5]};--size:${14 + Math.random() * 18}px;--sway:${Math.random() * 160 - 80}px;--turn:${Math.random() * 900 - 450}deg;animation-duration:${2.6 + Math.random() * 2.2}s;animation-delay:${Math.random() * 1.1}s`;
    el.append(leaf);
  }
  document.body.append(el);
  el.showPopover();
  setTimeout(() => el.remove(), 6200);
}
