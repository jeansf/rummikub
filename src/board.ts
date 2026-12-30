import { dialog, h, toast } from './dom.ts';
import { engine, isJoker, numberOf, suitOf, type Table, type Tile, type View } from './engine.ts';
import type { ClientMsg, Snapshot } from './room.ts';
import { showRules } from './rules.ts';
import { isMuted, sound, toggleMute } from './sound.ts';
import { tileButton, tilePicture } from './tile.ts';

type Work = { table: Table; hand: Tile[] };
type Target = { to: 'set'; index: number; front: boolean } | { to: 'new' } | { to: 'hand'; index: number };
interface Drag { ids: Tile[]; x: number; y: number; ghost: HTMLElement | null; id: number }

const RATIO = 1.34;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Board {
  readonly el: HTMLElement;
  private send: (m: ClientMsg) => void;
  private room!: Snapshot;
  private view: View | null = null;
  private work: Work = { table: [], hand: [] };
  private past: Work[] = [];
  private draft: Table | null = null;
  private picked: Tile[] = [];
  private fresh = new Set<Tile>();
  private drag: Drag | null = null;
  private tap: { id: Tile; at: number } | null = null;
  private sent = false;
  private tiles = new Map<Tile, HTMLButtonElement>();
  private clock: Animation | null = null;
  private hurry: ReturnType<typeof setTimeout> | undefined;
  private result: HTMLDialogElement | null = null;
  private resultTimer: ReturnType<typeof setTimeout> | undefined;
  private resize: ResizeObserver;

  private title = h('div', { class: 'title' });
  private pool = h('div', { class: 'pool' });
  private rivals = h('ol', { class: 'rivals' });
  private table = h('div', { class: 'table' });
  private status = h('p', { class: 'status', 'aria-live': 'polite' });
  private bar = h('div', { class: 'clock' }, h('i'));
  private rack = h('div', { class: 'rack' });
  private main = h('button', { class: 'primary main', onclick: () => this.commit() });
  private undo = h('button', { onclick: () => this.back(false) }, 'Desfazer');
  private reset = h('button', { onclick: () => this.back(true) }, 'Recomeçar');
  private hint = h('button', { onclick: () => this.suggest() }, 'Dica');

  constructor(send: (m: ClientMsg) => void, leave: () => void) {
    this.send = send;
    const mute = h('button', { class: 'link', onclick: () => (mute.textContent = toggleMute() ? 'Som desligado' : 'Som ligado') }, isMuted() ? 'Som desligado' : 'Som ligado');
    const exit = () => {
      const box = dialog('Sair da partida?', h('p', {}, this.room.me === 0 && this.room.code ? 'Você criou a sala: se sair, a partida acaba para todos.' : this.room.code ? 'O computador continua com as suas pedras.' : 'A partida contra o computador será perdida.'), [
        h('button', { onclick: () => box.close() }, 'Continuar jogando'),
        h('button', { class: 'primary', onclick: () => { box.close(); leave(); } }, 'Sair'),
      ]);
    };
    const order = (by: 'suit' | 'number') => () => this.sort(by);
    this.el = h('main', { class: 'game' },
      h('header', {}, this.title, this.pool, h('nav', {}, h('button', { class: 'link', onclick: showRules }, 'Regras'), mute, h('button', { class: 'link', onclick: exit }, 'Sair'))),
      this.rivals,
      this.table,
      h('section', { class: 'dock' },
        this.bar,
        h('div', { class: 'tools' }, this.status, this.hint, this.undo, this.reset, this.main),
        this.rack,
        h('div', { class: 'sorts' }, h('span', {}, 'Ordenar mão'), h('button', { onclick: order('suit') }, 'por naipe'), h('button', { onclick: order('number') }, 'por número'))));
    this.el.addEventListener('pointerdown', this.down);
    this.el.addEventListener('click', this.key);
    addEventListener('pointermove', this.moving);
    addEventListener('pointerup', this.up);
    addEventListener('pointercancel', this.cancel);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.el);
  }

  destroy() {
    removeEventListener('pointermove', this.moving);
    removeEventListener('pointerup', this.up);
    removeEventListener('pointercancel', this.cancel);
    this.resize.disconnect();
    this.cancel();
    clearTimeout(this.hurry);
    clearTimeout(this.resultTimer);
    this.result?.close();
  }

  private get mine() {
    return !!this.view && !this.view.over && this.view.turn === this.view.you;
  }
  private get opened() {
    return this.view!.players[this.view!.you].opened;
  }

  // ---- novidades do árbitro ----

  update(room: Snapshot) {
    const old = this.view;
    const view = room.view!;
    this.room = room;
    this.view = view;
    if (old?.serial === view.serial && old.round === view.round) {
      // Só mudou quem está ligado: a jogada em montagem continua.
      this.paint();
      this.tick(room.left);
      return;
    }
    const newRound = old?.round !== view.round;
    this.sent = false;
    this.past = [];
    this.draft = null;
    this.picked = [];
    this.cancel();
    const had = new Set(newRound ? [] : this.work.hand.concat(old?.hand ?? []));
    const hand = newRound ? [] : [...this.work.hand, ...old!.hand.filter((t) => !this.work.hand.includes(t))].filter((t) => view.hand.includes(t));
    const come = view.hand.filter((t) => !hand.includes(t));
    this.fresh = new Set(newRound ? [] : come.filter((t) => !had.has(t)));
    this.work = { table: view.table.map((s) => [...s]), hand: [...hand, ...come] };
    if (newRound) {
      this.result?.close();
      this.result = null;
      this.work.hand = sorted(this.work.hand, 'suit');
    }
    this.render();
    this.tick(room.left);

    const last = view.last;
    if (last && !newRound) {
      if (last.kind === 'play') sound.many(last.tiles.length);
      if (last.kind === 'draw') {
        sound.clack();
        if (last.player !== view.you) this.fly(this.pool, this.rivals.querySelector(`[data-seat="${last.player}"]`));
      }
    }
    if (this.mine) sound.turn();
    if (view.over) this.resultTimer = setTimeout(() => this.finish(), old && !newRound ? 1300 : 0);
  }

  setDraft(serial: number, table: Table) {
    if (!this.view || serial !== this.view.serial || this.mine) return;
    this.draft = table;
    this.render();
  }

  private tick(left: number | null) {
    this.clock?.cancel();
    clearTimeout(this.hurry);
    this.bar.hidden = left === null;
    if (left === null) return;
    const total = this.room.options.clock * 1000;
    this.clock = this.bar.firstElementChild!.animate([{ transform: `scaleX(${left / total})` }, { transform: 'scaleX(0)' }], { duration: Math.max(left, 1), fill: 'forwards' });
    if (this.mine && left > 10_000) this.hurry = setTimeout(() => {
      sound.hurry();
      toast('Faltam 10 segundos.');
    }, left - 10_000);
  }

  // ---- jogar ----

  /** Devolve se moveu. */
  private move(ids: Tile[], target: Target): boolean {
    const { table, hand } = this.work;
    const refuse = (why: string) => {
      toast(why);
      sound.wrong();
      return false;
    };
    const fromTable = ids.filter((t) => !hand.includes(t));
    if (target.to === 'hand' && !fromTable.length) {
      const before = hand.slice(0, target.index).filter((t) => !ids.includes(t));
      const after = hand.slice(target.index).filter((t) => !ids.includes(t));
      this.work.hand = [...before, ...ids, ...after];
      this.render();
      return true;
    }
    if (!this.mine) return refuse('Espere a sua vez para mexer na mesa.');
    if (this.sent) return false;
    const old = new Set(this.view!.table.flat());
    if (target.to === 'hand' && ids.some((t) => old.has(t))) return refuse('Pedra da mesa não vai para a mão.');
    if (!this.opened && (ids.some((t) => old.has(t)) || (target.to === 'set' && table[target.index].some((t) => old.has(t))))) {
      return refuse(this.view!.options.open ? `Primeiro abra o jogo com ${this.view!.options.open} pontos da sua mão.` : 'Primeiro abra o jogo com um conjunto só da sua mão.');
    }
    this.past.push({ table: table.map((s) => [...s]), hand: [...hand] });
    const next = table.flatMap((set, i) => {
      let now = set.filter((t) => !ids.includes(t));
      const hit = target.to === 'set' && target.index === i;
      if (hit) now = target.front ? [...ids, ...now] : [...now, ...ids];
      else if (now.length === set.length) return [set];
      return now.length ? engine.arrange(now) : [];
    });
    if (target.to === 'new') next.push(...engine.arrange(ids));
    const rest = hand.filter((t) => !ids.includes(t));
    if (target.to === 'hand') rest.splice(target.index, 0, ...ids);
    this.work = { table: next, hand: rest };
    sound.clack();
    this.changed();
    return true;
  }

  private changed() {
    this.picked = [];
    this.render();
    this.send({ t: 'draft', serial: this.view!.serial, table: this.work.table });
  }

  private back(all: boolean) {
    const to = all ? this.past[0] : this.past.at(-1);
    if (!to || this.sent) return;
    this.past = all ? [] : this.past.slice(0, -1);
    this.work = to;
    this.changed();
  }

  private placed() {
    return this.view!.hand.filter((t) => !this.work.hand.includes(t));
  }

  private commit() {
    if (!this.mine || this.sent) return;
    const serial = this.view!.serial;
    this.sent = true;
    // Se a resposta não vier (ligação ruim), o botão volta.
    setTimeout(() => {
      if (this.sent && this.view?.serial === serial) {
        this.sent = false;
        this.paint();
      }
    }, 2500);
    this.send(this.placed().length ? { t: 'play', serial, table: this.work.table } : { t: 'draw', serial });
    this.paint();
  }

  private suggest() {
    if (!this.mine || this.sent) return;
    const v = this.view!;
    const play = engine.hint(v.table, v.hand, this.opened, v.options.open);
    if (!play) return toast(this.opened ? 'Não há jogada: compre uma pedra.' : 'Ainda não dá para abrir: compre uma pedra.');
    this.past.push(this.work);
    const used = new Set(play.flat());
    this.work = { table: play, hand: this.work.hand.concat(this.placed()).filter((t) => !used.has(t)) };
    sound.many(3);
    this.changed();
  }

  private sort(by: 'suit' | 'number') {
    this.work.hand = sorted(this.work.hand, by);
    this.fresh.clear();
    this.render();
  }

  // ---- mão no jogo: arrastar e tocar ----

  private tileAt(target: EventTarget | null): Tile | null {
    const el = (target as Element | null)?.closest?.<HTMLElement>('.game .tile[data-id]');
    return el ? Number(el.dataset.id) : null;
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0 || this.drag) return;
    const id = this.tileAt(e.target);
    if (id === null) return void this.press(e);
    this.drag = { ids: [id], x: e.clientX, y: e.clientY, ghost: null, id: e.pointerId };
  };

  /** Toque fora das pedras: leva as escolhidas para lá. */
  private press(e: PointerEvent) {
    if (!this.picked.length || (e.target as Element).closest('button')) return;
    const target = this.targetAt(e.clientX, e.clientY);
    if (target) this.move([...this.picked], target);
  }

  private moving = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return;
      const id = d.ids[0];
      if (this.picked.includes(id)) d.ids = [...this.picked];
      else this.picked = [];
      const size = this.tiles.get(id)!.offsetWidth;
      d.ghost = h('div', { class: 'ghost' }, ...d.ids.map(tilePicture));
      d.ghost.style.setProperty('--w', `${size * 1.08}px`);
      document.body.append(d.ghost);
      this.paint();
    }
    d.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    this.aim(this.targetAt(e.clientX, e.clientY));
  };

  private up = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    this.aim(null);
    if (!d.ghost) return this.touch(d.ids[0], e.clientX, e.clientY);
    d.ghost.remove();
    const target = this.targetAt(e.clientX, e.clientY);
    if (!target || !this.move(d.ids, target)) this.paint();
    this.picked = [];
    this.paint();
  };

  private cancel = (e?: PointerEvent) => {
    if (!this.drag || (e && e.pointerId !== this.drag.id)) return;
    this.drag.ghost?.remove();
    this.drag = null;
    this.aim(null);
    this.paint();
  };

  /** Teclado: Enter ou espaço numa pedra equivale ao toque. */
  private key = (e: MouseEvent) => {
    const id = e.detail === 0 ? this.tileAt(e.target) : null;
    if (id === null) return;
    const r = this.tiles.get(id)!.getBoundingClientRect();
    this.touch(id, r.right - 2, r.top + 2);
  };

  private touch(id: Tile, x: number, y: number) {
    const double = this.tap?.id === id && Date.now() - this.tap.at < 350;
    this.tap = { id, at: Date.now() };
    const set = this.work.table.find((s) => s.includes(id));
    if (double && set) this.picked = [...set];
    else if (this.picked.includes(id)) this.picked = this.picked.filter((t) => t !== id);
    else if (this.picked.length && set && !this.picked.every((t) => set.includes(t))) {
      const target = this.targetAt(x, y);
      if (target) this.move([...this.picked], target);
      return;
    } else if (this.picked.length && !set && this.picked.some((t) => !this.work.hand.includes(t))) {
      this.move([...this.picked], { to: 'hand', index: this.work.hand.length });
      return;
    } else if (!this.view!.over) this.picked = [...this.picked, id];
    this.fresh.delete(id);
    this.paint();
  }

  private targetAt(x: number, y: number): Target | null {
    const el = document.elementFromPoint(x, y);
    if (!el || !this.el.contains(el)) return null;
    const set = el.closest<HTMLElement>('.set');
    if (set) {
      const first = set.querySelector('.tile')!.getBoundingClientRect();
      return { to: 'set', index: Number(set.dataset.index), front: x < first.left + first.width / 2 };
    }
    if (el.closest('.table')) return { to: 'new' };
    if (el.closest('.rack')) {
      const id = this.tileAt(el);
      if (id === null) return { to: 'hand', index: this.work.hand.length };
      const r = this.tiles.get(id)!.getBoundingClientRect();
      return { to: 'hand', index: this.work.hand.indexOf(id) + (x > r.left + r.width / 2 ? 1 : 0) };
    }
    return el.closest('.dock') ? { to: 'hand', index: this.work.hand.length } : null;
  }

  private aim(t: Target | null) {
    this.table.classList.toggle('aim', t?.to === 'new' && this.mine);
    this.rack.classList.toggle('aim', t?.to === 'hand');
    this.table.querySelectorAll<HTMLElement>('.set').forEach((s, i) => s.classList.toggle('aim', t?.to === 'set' && t.index === i && this.mine));
  }

  // ---- desenhar ----

  private shown(): Table {
    return this.draft && !this.mine ? this.draft : this.work.table;
  }

  private tile(t: Tile) {
    let el = this.tiles.get(t);
    if (!el) this.tiles.set(t, (el = tileButton(t)));
    return el;
  }

  /** Remonta mesa e mão e anima cada pedra de onde estava para onde foi. */
  private render() {
    const before = new Map<Tile, DOMRect>();
    for (const [t, el] of this.tiles) if (el.isConnected) before.set(t, el.getBoundingClientRect());
    this.paint();
    this.table.replaceChildren(...this.shown().map((set, i) => {
      const el = h('div', { class: 'set' }, ...set.map((t) => this.tile(t)));
      el.dataset.index = String(i);
      return el;
    }));
    this.rack.replaceChildren(...this.work.hand.map((t) => this.tile(t)));
    this.paint();
    this.fit();
    if (calm.matches || !this.el.isConnected) return;
    const last = this.view!.last;
    const rival = (this.mine ? null : this.view!.turn) ?? last?.player;
    const chip = this.rivals.querySelector(`[data-seat="${this.draft ? rival : last?.player}"]`)?.getBoundingClientRect();
    const pile = this.pool.getBoundingClientRect();
    for (const [t, el] of this.tiles) {
      if (!el.isConnected) continue;
      const to = el.getBoundingClientRect();
      const from = before.get(t) ?? (this.work.hand.includes(t) ? pile : chip);
      if (!from) continue;
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      const scale = before.has(t) ? from.width / to.width : 0.5;
      if (Math.abs(dx) + Math.abs(dy) < 1 && Math.abs(scale - 1) < 0.01) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${scale})`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], { duration: 300, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  }

  private fly(from: Element, to: Element | null) {
    if (!to || calm.matches || !this.el.isConnected) return;
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const el = document.body.appendChild(h('span', { class: 'tile back flying' }));
    el.animate([{ transform: `translate(${a.left}px, ${a.top}px)` }, { transform: `translate(${b.left + b.width / 2}px, ${b.top + 10}px) scale(.7)` }], { duration: 480, easing: 'ease-in-out' }).onfinish = () => el.remove();
  }

  /** Textos, realces e botões. Não muda a posição de nada. */
  private paint() {
    const v = this.view;
    if (!v) return;
    const { seats } = this.room;
    this.title.replaceChildren(h('strong', {}, 'Cobogó'), h('span', {}, this.room.code ? `Sala ${this.room.code}` : 'Treino'), h('span', {}, `Rodada ${v.round}`));
    this.pool.replaceChildren(h('i', { class: 'tile back' }), h('span', {}, h('b', {}, String(v.pool)), ' no monte'));

    const n = seats.length;
    const chips = Array.from({ length: n }, (_, k) => (v.you + k) % n).map((i) => {
      const p = v.players[i];
      const s = seats[i];
      const last = v.last?.player === i ? { draw: 'comprou', pass: 'passou', play: `baixou ${v.last.tiles.length}` }[v.last.kind] : '';
      const note = !s.online ? 'sem ligação' : last || (p.opened ? 'já abriu' : 'não abriu');
      const li = h('li', { class: `chip p${i}${v.turn === i && !v.over ? ' now' : ''}${s.online ? '' : ' offline'}` },
        h('i', { class: 'avatar' }, s.name[0].toUpperCase()),
        h('span', { class: 'who' }, h('b', {}, i === v.you ? 'Você' : s.name), h('small', {}, note)),
        h('span', { class: 'count', title: 'Pedras na mão' }, String(i === v.you ? this.work.hand.length : p.count)),
        h('span', { class: 'score', title: 'Pontos' }, `${p.score} pts`));
      li.dataset.seat = String(i);
      return li;
    });
    this.rivals.replaceChildren(...chips);

    const table = this.shown();
    const values = engine.values(table);
    const base = new Set(v.table.flat());
    const placed = this.mine ? this.placed() : [];
    const points = table.reduce((sum, s, i) => sum + (base.has(s[0]) ? 0 : (values[i] ?? 0)), 0);
    const broken = values.some((x) => x === null);
    const sets = this.table.children;
    for (let i = 0; i < sets.length && i < table.length; i++) {
      sets[i].classList.toggle('broken', values[i] === null);
      sets[i].classList.toggle('locked', this.mine && !this.opened && base.has(table[i][0]));
    }
    this.table.classList.toggle('bare', !table.length);
    for (const [t, el] of this.tiles) {
      const c = el.classList;
      c.toggle('picked', this.picked.includes(t));
      el.setAttribute('aria-pressed', String(this.picked.includes(t)));
      c.toggle('held', !!this.drag?.ghost && this.drag.ids.includes(t));
      c.toggle('fresh', this.fresh.has(t));
      c.toggle('laid', !base.has(t) || (!placed.length && !this.draft && v.last?.kind === 'play' && v.last.tiles.includes(t)));
    }

    const lacking = !this.opened && placed.length > 0 && points < v.options.open;
    let text: string;
    if (v.over) text = 'Fim da rodada';
    else if (!this.mine) text = `Vez de ${seats[v.turn].name}`;
    else if (broken) text = 'Complete os conjuntos de borda tracejada';
    else if (!this.opened && v.options.open) text = placed.length ? `Abertura: ${points} de ${v.options.open} pontos` : `Sua vez. Abra com ${v.options.open} pontos ou compre`;
    else if (placed.length) text = `${placed.length} ${placed.length === 1 ? 'pedra baixada' : 'pedras baixadas'}`;
    else text = this.past.length ? 'Baixe pelo menos uma pedra da mão' : v.pool ? 'Sua vez. Baixe pedras ou compre' : 'Sua vez. O monte acabou';
    this.status.textContent = text;
    this.el.classList.toggle('mine', this.mine);
    this.main.textContent = placed.length ? 'Confirmar jogada' : v.pool ? 'Comprar pedra' : 'Passar a vez';
    this.main.disabled = !this.mine || this.sent || (placed.length > 0 && (broken || lacking));
    this.undo.disabled = this.reset.disabled = !this.mine || this.sent || !this.past.length;
    this.hint.hidden = !this.room.options.hints;
    this.hint.disabled = !this.mine || this.sent;
  }

  /** O maior tamanho de pedra com que tudo cabe na mesa e na mão. */
  private fit() {
    const W = this.table.clientWidth - 24;
    const H = this.table.clientHeight - 24;
    if (W <= 0 || !this.view) return;
    const lengths = this.shown().map((s) => s.length);
    if (this.mine) lengths.push(3);
    let w = 56;
    for (; w > 23; w--) {
      let rows = 1;
      let x = 0;
      for (const len of lengths) {
        const size = len * (w + 2) + 24;
        if (x && x + size > W) {
          rows++;
          x = 0;
        }
        x += size;
      }
      if (rows * (w * RATIO + 24) <= H) break;
    }
    this.table.style.setProperty('--w', `${w}px`);

    const room = this.rack.clientWidth - 24;
    const n = Math.max(this.work.hand.length, 14);
    const size = (rows: number) => Math.min(58, Math.floor(room / Math.ceil(n / rows)) - 5, Math.floor((innerHeight * 0.34) / rows / RATIO));
    const best = [1, 2, 3, 4].reduce((a, b) => (size(b) > size(a) + 3 ? b : a));
    this.rack.style.setProperty('--w', `${Math.max(size(best), 24)}px`);
  }

  // ---- fim da rodada ----

  private finish() {
    const v = this.view;
    if (!v?.over || !v.hands || this.result) return;
    const { over, hands } = v;
    const { seats } = this.room;
    const won = over.winner === v.you;
    if (won) sound.win();
    else sound.lose();
    const order = seats.map((_, i) => i).sort((a, b) => v.players[b].score - v.players[a].score);
    const list = h('ol', { class: 'ranking' }, ...order.map((i) => h('li', { class: i === over.winner ? 'won' : '' },
      h('i', { class: `avatar p${i}` }, seats[i].name[0].toUpperCase()),
      h('span', { class: 'who' }, h('b', {}, i === v.you ? 'Você' : seats[i].name), h('small', {}, hands[i].length ? `sobraram ${over.left[i]} pontos` : 'baixou tudo')),
      h('span', { class: 'delta' }, `${over.delta[i] > 0 ? '+' : ''}${over.delta[i]}`),
      h('strong', {}, `${v.players[i].score} pts`),
      h('div', { class: 'sample' }, ...sorted(hands[i], 'suit').map(tilePicture)))));
    const host = this.room.me === 0;
    const body = h('div', {}, h('p', {}, over.blocked ? 'O monte acabou e ninguém mais jogou: ganha quem ficou com menos pontos na mão.' : `${won ? 'Você baixou' : `${seats[over.winner].name} baixou`} todas as pedras.`), list,
      !host && h('p', { class: 'waiting' }, `${seats[0].name} vai abrir a próxima rodada.`));
    const actions = host ? [
      !!this.room.code && h('button', { onclick: () => this.send({ t: 'lobby' }) }, 'Voltar à sala'),
      h('button', { class: 'primary', onclick: () => this.send({ t: 'next' }) }, 'Próxima rodada'),
    ].filter((b) => b !== false) : [];
    actions.unshift(h('button', { onclick: () => this.result?.close() }, 'Ver a mesa'));
    this.result = dialog(won ? 'Você ganhou a rodada!' : `${seats[over.winner].name} ganhou a rodada`, body, actions, () => {
      if (!this.view?.over || !this.el.isConnected) return;
      // Fechou para olhar a mesa: deixa um caminho de volta.
      const again = h('button', { class: 'primary reopen', onclick: () => {
        again.remove();
        this.result = null;
        this.finish();
      } }, 'Ver o resultado');
      this.el.append(again);
    });
  }
}

function sorted(tiles: Tile[], by: 'suit' | 'number') {
  const key = (t: Tile) => (isJoker(t) ? 999 + t : by === 'suit' ? suitOf(t) * 20 + numberOf(t) : numberOf(t) * 5 + suitOf(t));
  return [...tiles].sort((a, b) => key(a) - key(b));
}
