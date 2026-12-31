import { dialog, h, toast } from './dom.ts';
import { engine, isJoker, numberOf, suitOf, type Spot, type Table, type Tile, type View } from './engine.ts';
import { portrait, type Mood } from './faces.ts';
import { icon } from './icons.ts';
import { arrange as arrangeLines, compact, type Drop, type Lines } from './lines.ts';
import { banner, leaves, Plaque, remark } from './players.ts';
import { insert, organise, settle, type Grid, type Slots } from './rack.ts';
import type { ClientMsg, Snapshot } from './room.ts';
import { showRules } from './rules.ts';
import { isMuted, sound, toggleMute } from './sound.ts';
import { letterTile, tileButton, tilePicture } from './tile.ts';

type Work = { table: Table; hand: Tile[] };
/** Num espaço vazio, `drop` diz em que fileira. */
type Target = { set: { at: number; front: boolean } } | { new: { at: number }; drop: Drop } | { hand: number };
type Order = 'sets' | 'suit' | 'number';
interface Drag {
  ids: Tile[];
  id: number;
  x: number;
  y: number;
  touch: boolean;
  ghost: HTMLElement | null;
  /** Largura de cada pedra levada, e por onde anda o centro da primeira. */
  wide: number;
  at: { x: number; y: number };
  /** Do dedo ao centro da pedra. */
  dx: number;
  dy: number;
  /** Casas da mão antes de arrastar. */
  base: Slots;
  target: Target | null;
  /** Rola a mesa lotada quando a pedra chega perto da borda. */
  roll?: ReturnType<typeof setInterval>;
}
/** O contorno do que está sendo levado, na tela. */
type Box = { left: number; right: number; y: number; tall: number };

const RATIO = 1.34;
/** Espaço entre as pedras da mão. */
const gap = () => (innerWidth <= 720 ? 3 : 5);
/** A menor pedra da mesa; abaixo disso ela rola. */
const MIN = 22;
/** Distância em que um conjunto ainda puxa o centro da pedra. */
const MAGNET = 16;
/** Folga entre as bordas em que a pedra conta como encostada. */
const TOUCH = 12;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class Board {
  readonly el: HTMLElement;
  private send: (m: ClientMsg) => void;
  private room!: Snapshot;
  private view: View | null = null;
  private work: Work = { table: [], hand: [] };
  private past: Work[] = [];
  private draft: Table | null = null;
  /** Rascunho que chegou enquanto se arrastava uma combinação da mesa. */
  private late: Table | null = null;
  private picked: Tile[] = [];
  private fresh = new Set<Tile>();
  private drag: Drag | null = null;
  private grid: Grid = { rows: 2, cols: 14, slots: new Map() };
  /** Como a mão se arruma sozinha; `null` depois que a pessoa a arruma do seu jeito. */
  private order: Order | null = (localStorage.getItem('ordem') as Order | null) ?? 'sets';
  private ready = new Set<Tile>();
  private rackWidth = 0;
  private tableSize = 56;
  /** Pela ordem da partida, que não é a da tela. */
  private setEls: HTMLElement[] = [];
  private lineEls: HTMLElement[] = [];
  private lines: Lines = [];
  private rows: number[][] = [];
  private tap: { id: Tile; at: number } | null = null;
  private sent = false;
  private tiles = new Map<Tile, HTMLButtonElement>();
  private hurry: ReturnType<typeof setTimeout> | undefined;
  private result: HTMLDialogElement | null = null;
  private resultTimer: ReturnType<typeof setTimeout> | undefined;
  private resize: ResizeObserver;

  /** Os combinados de pé na mesa, para festejar só os novos. */
  private done = new Set<string>();
  private plaques = new Map<number, Plaque>();

  private place = h('span');
  private pile = h('span', { class: 'pile' });
  private left = h('b');
  private pool = h('button', { class: 'pool', type: 'button', onclick: () => this.draw() }, this.pile, h('span', {}, this.left, ' no monte'));
  private rivals = h('ol', { class: 'rivals' });
  private me = h('div', { class: 'me' });
  private light = h('div', { class: 'light' });
  private table = h('div', { class: 'table' });
  private newLine = h('div', { class: 'new-line' }, 'Nova fileira');
  private mark = h('div', { class: 'mark', hidden: true });
  private status = h('p', { class: 'status', 'aria-live': 'polite' });
  private rack = h('div', { class: 'rack' });
  private sorts = h('div', { class: 'sorts' });
  private main = h('button', { class: 'primary main', onclick: () => this.commit() });
  private undo = h('button', { onclick: () => this.back(false) }, icon('undo'), 'Desfazer');
  private reset = h('button', { onclick: () => this.back(true) }, icon('restart'), 'Recomeçar');
  private hint = h('button', { onclick: () => this.suggest() }, icon('lamp'), 'Dica');

  constructor(send: (m: ClientMsg) => void, leave: () => void) {
    this.send = send;
    const navButton = (pic: Parameters<typeof icon>[0], text: string, onclick: () => void) => h('button', { class: 'link', title: text, 'aria-label': text, onclick }, icon(pic), h('span', {}, text));
    const mute = navButton('sound', 'Som', () => {
      toggleMute();
      drawMute();
    });
    const drawMute = () => {
      mute.firstElementChild!.replaceWith(icon(isMuted() ? 'mute' : 'sound'));
      mute.title = isMuted() ? 'Ligar o som' : 'Desligar o som';
      mute.setAttribute('aria-label', mute.title);
    };
    drawMute();
    const exit = () => {
      const box = dialog('Sair da partida?', h('p', {}, this.room.me === 0 && this.room.code ? 'Você criou a sala: se sair, a partida acaba para todos.' : this.room.code ? 'O computador continua com as suas pedras.' : 'A partida contra o computador será perdida.'), [
        h('button', { onclick: () => box.close() }, 'Continuar jogando'),
        h('button', { class: 'primary', onclick: () => { box.close(); leave(); } }, 'Sair'),
      ]);
    };
    this.el = h('main', { class: 'game' },
      h('header', {},
        h('div', { class: 'title' }, h('strong', { 'aria-label': 'Cobogó' }, ...[...'COBOGÓ'].map((l, i) => letterTile(l, [3, 0, 2, 1, 3, 0][i]))), this.place),
        h('nav', {}, navButton('book', 'Regras', () => showRules(this.room.options)), mute, navButton('door', 'Sair', exit))),
      h('div', { class: 'stage' }, this.rivals, this.pool),
      this.table,
      h('section', { class: 'dock' },
        h('div', { class: 'tools' }, this.me, this.status, this.hint, this.undo, this.reset, this.main),
        this.rack,
        this.sorts));
    this.el.addEventListener('pointerdown', this.down);
    this.el.addEventListener('dragstart', (e) => e.preventDefault());
    this.el.addEventListener('click', this.key);
    addEventListener('pointermove', this.moving);
    addEventListener('pointerup', this.up);
    addEventListener('pointercancel', this.cancel);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.table);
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
    this.plaques.forEach((p) => p.destroy());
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
    this.draft = this.late = null;
    // Quem arruma a mão na vez dos outros não perde a pedra que está segurando.
    if (newRound || this.drag?.ids.some((t) => !view.hand.includes(t))) this.cancel();
    this.picked = this.picked.filter((t) => !newRound && view.hand.includes(t));
    const had = new Set([...this.work.hand, ...(old?.hand ?? [])]);
    this.fresh = new Set(newRound ? [] : view.hand.filter((t) => !had.has(t)));
    this.work = { table: view.table.map((s) => [...s]), hand: [...view.hand] };
    this.done = this.complete();
    this.tableSize = 56;
    if (newRound) {
      this.result?.close();
      this.result = null;
      this.order ??= 'sets';
      this.lines = old ? [] : this.savedLines();
    }
    if (this.order && !this.drag) this.organise();
    this.render(undefined, null, true);
    // A mão pode ter mudado debaixo da pedra que se segura.
    if (this.drag) this.drag.base = this.grid.slots;
    this.tick(room.left);

    const last = view.last;
    if (last && !newRound) {
      if (last.kind === 'play') sound.many(last.tiles.length);
      if (last.kind === 'draw') {
        sound.clack();
        if (last.player !== view.you) this.fly(this.pile, this.plaques.get(last.player)?.el ?? null);
      }
      if (last.player !== view.you) {
        const p = view.players[last.player];
        this.plaques.get(last.player)?.say(remark(last, p.opened && !old!.players[last.player].opened, p.count, view.serial));
      }
    }
    if (this.mine) sound.turn();
    if (old && newRound) banner(this.el, `Rodada ${view.round}`);
    else if (this.mine) banner(this.el, 'Sua vez!');
    if (view.over) this.resultTimer = setTimeout(() => this.finish(), old && !newRound ? 1300 : 0);
  }

  setDraft(serial: number, table: Table) {
    if (!this.view || serial !== this.view.serial || this.mine) return;
    // Quem está arrumando a mesa vê a novidade quando soltar o conjunto.
    if (this.drag && !this.drag.ids.every((t) => this.work.hand.includes(t))) return void (this.late = table);
    this.draft = table;
    this.render();
  }

  private tick(left: number | null) {
    clearTimeout(this.hurry);
    const v = this.view!;
    this.plaques.forEach((p, i) => p.tick(i === v.turn && !v.over ? left : null, this.room.options.clock * 1000));
    if (left === null) return;
    if (this.mine && left > 10_000) this.hurry = setTimeout(() => {
      sound.hurry();
      toast('Faltam 10 segundos.');
    }, left - 10_000);
  }

  // ---- jogar ----

  private refuse(why: string) {
    toast(why);
    sound.wrong();
    return false;
  }

  /** Devolve se moveu. */
  private move(ids: Tile[], target: Target, from?: Map<Tile, DOMRect>): boolean {
    const { table, hand } = this.work;
    const old = new Set(this.view!.table.flat());
    const inHand = ids.every((t) => hand.includes(t));
    if ('hand' in target) {
      if (ids.some((t) => old.has(t))) return this.refuse('Pedra da mesa não vai para a mão.');
      if (!inHand && (!this.mine || this.sent)) return false;
      const all = [...hand, ...ids.filter((t) => !hand.includes(t))];
      const slots = insert(this.grid, all, ids, target.hand);
      if (slots) this.grid.slots = slots;
      this.order = null;
      this.ready.clear();
      sound.clack();
      if (inHand) {
        this.picked = [];
        this.render(from);
        return true;
      }
      this.past.push(this.work);
      // Sai da mesa para a mão: o que ficou para trás se arruma como se ela tivesse ido para longe.
      const next = engine.place(table, ids, { new: { at: table.length } }).filter((s) => !s.some((t) => ids.includes(t)));
      this.work = { table: next, hand: all };
      this.changed(from);
      return true;
    }
    if ('new' in target && this.whole(ids)) {
      // Só muda de lugar na minha tela: não é jogada, então vale até fora da vez.
      this.picked = [];
      sound.clack();
      this.render(from, target.drop);
      return true;
    }
    if (!this.mine) return this.refuse('Espere a sua vez para mexer nas combinações.');
    if (this.sent) return false;
    if (!this.opened && (ids.some((t) => old.has(t)) || ('set' in target && this.locked(target.set.at)))) {
      return this.refuse(this.view!.options.open ? `Primeiro abra o jogo com ${this.view!.options.open} pontos da sua mão.` : 'Primeiro abra o jogo com um conjunto só da sua mão.');
    }
    const next = engine.place(table, ids, spotOf(target));
    // Antes de trocar a mesa: `beside` lê as fileiras, que ainda são as de agora.
    const drop = 'new' in target ? target.drop : this.beside(ids, target.set.at);
    if (inHand || JSON.stringify(next) !== JSON.stringify(table)) this.past.push(this.work);
    this.work = { table: next, hand: hand.filter((t) => !ids.includes(t)) };
    sound.clack();
    this.changed(from, drop);
    return true;
  }

  /** Se as pedras formam um conjunto inteiro da mesa. */
  private whole(ids: Tile[]) {
    return this.shown().some((s) => s.length === ids.length && s.every((t) => ids.includes(t)));
  }

  /** Logo depois do conjunto `i`, na fileira dele: é onde fica o que não combinou. */
  private beside(ids: Tile[], i: number): Drop {
    const line = this.rows.findIndex((r) => r.includes(i));
    const next = this.rows[line]?.[this.rows[line].indexOf(i) + 1];
    return { ids, line, before: next === undefined ? null : (this.shown()[next].find((t) => !ids.includes(t)) ?? null), fresh: false };
  }

  /** As pedras encaixam ali e nada fica por terminar por causa delas? */
  private fits(ids: Tile[], target: Exclude<Target, { hand: number }>) {
    const next = engine.place(this.work.table, ids, spotOf(target)).filter((s) => s.some((t) => ids.includes(t)));
    return engine.values(next).every((v) => v !== null);
  }

  /** Alguma destas pedras fica junto das do conjunto `at`, valendo já ou não? */
  private joins(ids: Tile[], at: number, front: boolean) {
    const set = this.work.table[at];
    return engine.place(this.work.table, ids, { set: { at, front } }).some((s) => s.some((t) => ids.includes(t)) && s.some((t) => set.includes(t) && !ids.includes(t)));
  }

  /** Conjunto que já estava na mesa, para quem ainda não abriu o jogo. */
  private locked(i: number) {
    return !this.opened && this.view!.table.flat().includes(this.shown()[i][0]);
  }

  /** Dois toques na mão: a pedra vai sozinha para onde encaixa, ou baixa a combinação de que faz parte. */
  private autoPlace(id: Tile) {
    this.picked = [];
    if (!this.mine) return void this.refuse('Espere a sua vez para baixar pedras.');
    const { table, hand } = this.work;
    const values = engine.values(table);
    // Primeiro os conjuntos que estão esperando alguém.
    const order = table.map((_, i) => i).filter((i) => !this.locked(i)).sort((a, b) => Number(values[a] !== null) - Number(values[b] !== null));
    for (const at of order) {
      const spot = { set: { at, front: false } };
      if (this.fits([id], spot)) return void this.move([id], spot);
    }
    const sets = engine.sort(hand);
    const whole = engine.values(sets);
    const set = sets.find((s, i) => s.includes(id) && whole[i] !== null);
    if (set) {
      this.past.push(this.work);
      this.work = { table: [...table, set], hand: hand.filter((t) => !set.includes(t)) };
      sound.many(set.length);
      this.changed();
      return this.reveal(set[0]);
    }
    this.refuse('Essa pedra ainda não encaixa em nada.');
    this.paint();
  }

  private changed(from?: Map<Tile, DOMRect>, drop?: Drop) {
    this.picked = [];
    this.render(from, drop);
    const now = this.complete();
    const news = this.work.table.map((s, i) => (now.has(keyOf(s)) && !this.done.has(keyOf(s)) ? this.setEls[i] : null)).filter((el) => el !== null);
    news.forEach((el) => el.classList.add('complete'));
    if (news.length) sound.good();
    this.done = now;
    this.send({ t: 'draft', serial: this.view!.serial, table: this.work.table });
  }

  /** Os conjuntos válidos da mesa. */
  private complete() {
    const { table } = this.work;
    const values = engine.values(table);
    return new Set(table.filter((_, i) => values[i] !== null).map(keyOf));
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

  /** Toque no monte. */
  private draw() {
    if (!this.mine) return void this.refuse('Espere a sua vez para comprar.');
    if (this.placed().length) return void this.refuse('Desfaça a jogada para poder comprar.');
    this.commit();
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

  private sort(by: Order) {
    this.order = by;
    localStorage.setItem('ordem', by);
    this.fresh.clear();
    this.organise();
    this.render();
  }

  /** Arruma a mão nas prateleiras, do jeito escolhido ou, sem um, na ordem em que está. */
  private organise() {
    const { hand } = this.work;
    let order = this.order;
    if (order === 'sets' && !this.room.options.hints) order = 'suit';
    let blocks: Tile[][];
    this.ready.clear();
    if (order === 'sets') {
      const sets = engine.sort(hand);
      engine.values(sets).forEach((v, i) => v !== null && sets[i].forEach((t) => this.ready.add(t)));
      blocks = [...sets.filter((s) => s.length > 1), sorted(sets.filter((s) => s.length === 1).flat(), 'suit')];
    } else if (order === 'suit') {
      blocks = [0, 1, 2, 3, 4].map((n) => sorted(hand.filter((t) => (isJoker(t) ? 4 : suitOf(t)) === n), 'suit'));
    } else if (order === 'number') blocks = [sorted(hand, 'number')];
    else blocks = [[...hand].sort((a, b) => (this.grid.slots.get(a) ?? 999) - (this.grid.slots.get(b) ?? 999))];
    const apart = order === 'sets' || order === 'suit' ? 1 : 0;
    this.grid = organise(blocks.filter((b) => b.length), apart, innerHeight <= 480 ? 1 : 2, this.stoneSize, (w) => Math.floor((this.rackRoom() + gap()) / (w + gap())));
  }

  private rackRoom() {
    return (this.rack.clientWidth || 1000) - (innerWidth <= 720 ? 16 : 28);
  }
  private stoneSize = (rows: number, cols: number) =>
    Math.min(58, Math.floor((this.rackRoom() + gap()) / cols) - gap(), Math.floor((innerHeight * (innerHeight <= 480 ? 0.3 : 0.32)) / rows / RATIO) - 8);

  // ---- arrastar e tocar ----

  private tileAt(target: EventTarget | null): Tile | null {
    const el = (target as Element | null)?.closest?.<HTMLElement>('.game .tile[data-id]');
    return el ? Number(el.dataset.id) : null;
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0 || this.drag || !this.view) return;
    let ids: Tile[];
    const id = this.tileAt(e.target);
    const set = (e.target as Element).closest<HTMLElement>('.set');
    if (id !== null) ids = [id];
    else if (this.picked.length) return this.press(e);
    // Pela moldura, vai o conjunto inteiro.
    else if (set) ids = [...this.shown()[Number(set.dataset.index)]];
    else return;
    this.drag = { ids, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', ghost: null, wide: 0, at: { x: 0, y: 0 }, dx: 0, dy: 0, base: this.grid.slots, target: null };
  };

  /** Toque fora das pedras: leva as escolhidas para lá. */
  private press(e: PointerEvent) {
    if ((e.target as Element).closest('button')) return;
    const target = this.targetAt(e.clientX, e.clientY, this.picked);
    if (target) this.move([...this.picked], target);
  }

  private lift(d: Drag) {
    const id = d.ids[0];
    if (this.picked.includes(id)) d.ids = [id, ...this.picked.filter((t) => t !== id)];
    else this.picked = [];
    const r = this.tiles.get(id)!.getBoundingClientRect();
    // No toque a pedra sobe, para o dedo não a esconder.
    const inside = d.ids.length === 1 || this.picked.length > 0;
    d.dx = inside ? r.left + r.width / 2 - d.x : -Math.min(20, d.x - r.left);
    d.dy = (inside ? r.top + r.height / 2 - d.y : 0) - (d.touch ? r.height * 0.6 : 0);
    d.ghost = h('div', { class: 'ghost' }, ...d.ids.map(tilePicture));
    d.ghost.style.setProperty('--w', `${r.width}px`);
    document.body.append(d.ghost);
    d.wide = r.width;
    d.roll = setInterval(() => this.roll(d), 16);
    this.fresh.delete(id);
    this.table.classList.add('moving');
    this.paint();
    // Acende os conjuntos em que ela encaixa.
    if (this.mine && this.room.options.hints) this.setEls.forEach((el, i) => {
      if (this.locked(i) || d.ids.some((t) => this.work.table[i].includes(t))) return;
      el.classList.toggle('can', this.canTake(d.ids) && this.fits(d.ids, { set: { at: i, front: false } }));
    });
  }
  private canTake(ids: Tile[]) {
    return this.opened || !ids.some((t) => this.view!.table.flat().includes(t));
  }

  private moving = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      this.lift(d);
    }
    const x = e.clientX + d.dx;
    const y = e.clientY + d.dy;
    d.ghost!.style.transform = `translate(${x}px, ${y}px)`;
    d.at = { x, y };
    this.track(d);
  };

  private track(d: Drag) {
    const { x, y } = d.at;
    const target = this.targetAt(x, y, d.ids, { left: x - d.wide / 2, right: x - d.wide / 2 + d.ids.length * (d.wide + 2) - 2, y, tall: d.wide * RATIO });
    if (JSON.stringify(target) === JSON.stringify(d.target)) return;
    d.target = target;
    this.aim(target, d.ids);
    // Na mão, as vizinhas abrem espaço enquanto a pedra passa.
    const hand = this.work.hand;
    if (!d.ids.every((t) => hand.includes(t))) return;
    const open = target && 'hand' in target ? insert({ ...this.grid, slots: d.base }, hand, d.ids, target.hand) : null;
    this.shelve(open ?? d.base);
  }

  private roll(d: Drag) {
    if (!this.table.classList.contains('full')) return;
    const r = this.table.getBoundingClientRect();
    const edge = 26;
    const step = d.at.y > r.top - 20 && d.at.y < r.top + edge ? -5 : d.at.y > r.bottom - edge && d.at.y <= r.bottom + 6 ? 5 : 0;
    const before = this.table.scrollTop;
    this.table.scrollTop += step;
    if (this.table.scrollTop !== before) this.track(d);
  }

  private up = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (!d.ghost) return this.touch(d.ids, e.clientX, e.clientY);
    const from = this.drop(d);
    let moved = false;
    try {
      moved = !!d.target && this.move(d.ids, d.target, from);
    } finally {
      // Aconteça o que acontecer, a pedra solta volta a aparecer em algum lugar.
      if (!moved) {
        this.picked = [];
        this.render(from);
      }
    }
  };

  /** Tira a pedra da mão e diz onde ela estava, para a animação partir dali. */
  private drop(d: Drag) {
    const from = new Map<Tile, DOMRect>();
    [...d.ghost!.children].forEach((el, i) => from.set(d.ids[i], el.getBoundingClientRect()));
    d.ghost!.remove();
    clearInterval(d.roll);
    if (this.late) [this.draft, this.late] = [this.late, null];
    this.grid.slots = d.base;
    this.aim(null, []);
    this.setEls.forEach((el) => el.classList.remove('can'));
    this.table.classList.remove('moving');
    return from;
  }

  private cancel = (e?: PointerEvent) => {
    const d = this.drag;
    if (!d || (e && e.pointerId !== d.id)) return;
    this.drag = null;
    if (d.ghost) this.render(this.drop(d));
  };

  /** Teclado: Enter ou espaço numa pedra equivale ao toque. */
  private key = (e: MouseEvent) => {
    const id = e.detail === 0 ? this.tileAt(e.target) : null;
    if (id === null) return;
    const r = this.tiles.get(id)!.getBoundingClientRect();
    this.touch([id], r.right - 2, r.top + 2);
  };

  private touch(ids: Tile[], x: number, y: number) {
    if (this.view!.over) return;
    const id = ids[0];
    if (ids.length > 1) {
      this.picked = ids;
      return this.paint();
    }
    const double = this.tap?.id === id && Date.now() - this.tap.at < 350;
    this.tap = double ? null : { id, at: Date.now() };
    const { hand } = this.work;
    const set = this.shown().find((s) => s.includes(id));
    this.fresh.delete(id);
    if (double) {
      if (!set) return this.autoPlace(id);
      this.picked = [...set];
    } else if (this.picked.includes(id)) this.picked = this.picked.filter((t) => t !== id);
    else if (this.picked.length && set && !this.picked.every((t) => set.includes(t))) {
      const target = this.targetAt(x, y, this.picked);
      if (target) this.move([...this.picked], target);
      return;
    } else if (this.picked.length && !set && this.picked.some((t) => !hand.includes(t))) {
      this.move([...this.picked], { hand: this.grid.slots.get(id)! });
      return;
    } else this.picked = [...this.picked, id];
    this.paint();
  }

  /** O destino mais próximo do ponto: um conjunto, um vão da mesa ou uma casa da mão. */
  private targetAt(x: number, y: number, ids: Tile[], box: Box | null = null): Target | null {
    const mesa = this.table.getBoundingClientRect();
    if (y > mesa.bottom + 6) {
      const first = this.rack.querySelector('.shelf')!.getBoundingClientRect();
      const w = parseFloat(this.rack.style.getPropertyValue('--w')) + gap();
      const tall = this.rack.querySelectorAll('.shelf');
      const pitch = tall.length > 1 ? tall[1].getBoundingClientRect().top - first.top : first.height;
      const clamp = (n: number, top: number) => Math.max(0, Math.min(top - 1, Math.floor(n)));
      return { hand: clamp((y - first.top) / pitch, this.grid.rows) * this.grid.cols + clamp((x - first.left) / w, this.grid.cols) };
    }
    if (y < mesa.top - 20 || x < mesa.left || x > mesa.right) return null;
    const join = this.joining(ids, box ?? { left: x, right: x, y, tall: 0 });
    if (join) return join;
    const table = this.shown();
    const fresh = (line: number): Target => ({ new: { at: table.length }, drop: { ids, line, before: null, fresh: true } });
    const lines = this.lineEls.map((el) => el.getBoundingClientRect());
    if (!lines.length) return fresh(0);
    // Entre duas fileiras, ou antes e depois de todas, abre-se uma nova.
    const whole = this.whole(ids);
    const band = whole ? 13 : 5;
    if (y < lines[0].top + (whole ? 6 : -5)) return fresh(0);
    if (y > lines.at(-1)!.bottom + 1 || (whole && y > this.newLine.getBoundingClientRect().top)) return fresh(lines.length);
    for (let i = 1; i < lines.length; i++) if (Math.abs(y - (lines[i - 1].bottom + lines[i].top) / 2) <= band) return fresh(i);

    const line = Math.max(0, lines.findIndex((r) => y <= r.bottom));
    const row = this.rows[line];
    const boxes = row.map((i) => this.setEls[i].getBoundingClientRect());
    const into = (k: number): Target => ({ new: { at: table.length }, drop: { ids, line, before: row.slice(k).map((i) => table[i][0]).find((t) => !ids.includes(t)) ?? null, fresh: false } });
    let near = -1;
    let best = MAGNET;
    boxes.forEach((r, k) => {
      const far = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (far < best) [near, best] = [k, far];
    });
    if (near >= 0) {
      const at = row[near];
      const front = x < boxes[near].left + boxes[near].width / 2;
      const spot = { set: { at, front } };
      // Uma combinação sobre outra com que não se junta só troca de lugar. Antes de abrir, a pedra fica ao lado
      // das que já estavam, a não ser que coubesse nelas: aí ela volta para a mão, com a explicação.
      return whole || (this.mine && this.locked(at) && !this.fits(ids, spot)) ? into(front ? near : near + 1) : spot;
    }
    const next = boxes.findIndex((r) => r.top > y || (r.bottom >= y && r.left + r.width / 2 > x));
    return into(next < 0 ? boxes.length : next);
  }

  /** O conjunto em que as pedras se encaixam, entre os que elas tocam: vale a borda, e não só o centro. */
  private joining(ids: Tile[], box: Box): Target | null {
    if (!this.mine || this.sent || !this.canTake(ids)) return null;
    const { table } = this.work;
    const values = engine.values(table);
    const mid = (box.left + box.right) / 2;
    // Duas combinações prontas lado a lado podem ser só arrumação: para juntá-las é preciso pôr uma sobre a outra.
    const ready = this.whole(ids) && table.some((s, i) => values[i] !== null && s.every((t) => ids.includes(t)));
    let best: Target | null = null;
    let least = Infinity;
    this.setEls.forEach((el, at) => {
      if (this.locked(at) || ids.some((t) => table[at].includes(t))) return;
      const r = el.getBoundingClientRect();
      const gap = Math.max(r.left - box.right, box.left - r.right);
      const off = Math.abs(box.y - (r.top + r.bottom) / 2);
      const reach = ready && values[at] !== null ? -Math.min(14, (box.right - box.left) / 4) : box.tall ? TOUCH : MAGNET;
      if (gap > reach || off > (box.tall ? box.tall * 0.6 : r.height / 2)) return;
      const front = mid < r.left + r.width / 2;
      if (!this.joins(ids, at, front)) return;
      const spot = { set: { at, front } };
      // Entre dois possíveis, o mais perto; e uma combinação que passa a valer ganha de uma por terminar.
      const far = Math.max(r.left - mid, 0, mid - r.right) + off / 2 + (this.fits(ids, spot) ? 0 : 24);
      if (far < least) [best, least] = [spot, far];
    });
    return best;
  }

  private aim(t: Target | null, ids: Tile[]) {
    const spot = t && !('hand' in t) && ((this.mine && this.canTake(ids)) || ('new' in t && this.whole(ids))) && !('set' in t && this.locked(t.set.at)) ? t : null;
    const good = spot !== null && 'set' in spot && this.fits(ids, spot);
    this.setEls.forEach((el, i) => {
      const hit = !!spot && 'set' in spot && spot.set.at === i;
      el.classList.toggle('aim', hit);
      el.classList.toggle('good', hit && good);
    });
    this.rack.classList.toggle('aim', !!t && 'hand' in t);
    this.point(spot && 'new' in spot ? spot.drop : null);
  }

  /** O traço que mostra onde a combinação vai entrar. */
  private point(drop: Drop | null) {
    const end = !!drop?.fresh && drop.line === this.lineEls.length;
    this.newLine.classList.toggle('aim', end);
    this.mark.hidden = !drop || end;
    if (!drop || end) return;
    const mesa = this.table.getBoundingClientRect();
    const put = (left: number, top: number, width: number, height: number) =>
      Object.assign(this.mark.style, { left: `${left - mesa.left - this.table.clientLeft}px`, top: `${top - mesa.top - this.table.clientTop + this.table.scrollTop}px`, width: `${width}px`, height: `${height}px` });
    const line = this.lineEls[drop.line].getBoundingClientRect();
    if (drop.fresh) {
      const above = this.lineEls[drop.line - 1]?.getBoundingClientRect().bottom ?? line.top - 8;
      return void put(line.left, (above + line.top) / 2 - 2, line.width, 4);
    }
    const row = this.rows[drop.line];
    const table = this.shown();
    const i = row.find((n) => drop.before !== null && table[n].includes(drop.before));
    const r = this.setEls[i ?? row.at(-1)!].getBoundingClientRect();
    put(i === undefined ? r.right + 3 : r.left - 7, r.top, 4, r.height);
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

  /** Remonta mesa e mão e anima cada pedra de onde estava, ou de `from`, para onde foi. */
  private render(from?: Map<Tile, DOMRect>, drop: Drop | null = null, tidy = false) {
    const scrolled = this.table.scrollTop;
    const before = this.positions();
    from?.forEach((r, t) => before.set(t, r));
    // A mão primeiro: é ela que diz quanto sobra para a mesa.
    const slots = settle(this.grid, this.work.hand);
    if (slots) this.grid.slots = slots;
    else this.organise();
    this.paint();
    this.putShelves();
    const table = this.shown();
    this.rows = arrangeLines(table, this.lines, drop, (rows, set) => this.chooseLine(rows, set));
    if (tidy) this.rows = this.unfold(compact(this.rows, (rows) => this.largest(rows.map((row) => row.map((i) => table[i].length))), 36));
    this.lines = this.rows.map((row) => row.flatMap((i) => table[i]));
    this.saveLines();
    this.setEls = table.map((set, i) => {
      const el = h('div', { class: 'set' }, ...set.map((t) => this.tile(t)));
      el.dataset.index = String(i);
      return el;
    });
    this.lineEls = this.rows.map((row) => h('div', { class: 'line' }, ...row.map((i) => this.setEls[i])));
    this.mark.hidden = true;
    this.table.replaceChildren(this.light, ...this.lineEls, this.newLine, this.mark);
    this.paint();
    this.fit();
    this.table.scrollTop = scrolled;
    if (drop) this.reveal(drop.ids[0]);
    this.glide(before, true);
  }

  /** Com a mesa lotada, rola até a pedra: solta fora da vista, pareceria ter sumido. */
  private reveal(id: Tile) {
    const set = this.tiles.get(id)?.closest('.set')?.getBoundingClientRect();
    if (!set || !this.table.classList.contains('full')) return;
    const top = this.table.getBoundingClientRect().top + this.table.clientTop + 6;
    const bottom = top + this.table.clientHeight - 12;
    if (set.top < top) this.table.scrollTop -= top - set.top;
    else if (set.bottom > bottom) this.table.scrollTop += set.bottom - bottom;
  }

  /** A fileira de um conjunto que chegou: a primeira com folga; senão uma nova, se não encolher as pedras. */
  private chooseLine(rows: number[][], set: number) {
    const table = this.shown();
    const lengths = rows.map((row) => row.map((i) => table[i].length));
    const n = table[set].length;
    const W = this.table.clientWidth || 1000;
    const options = [...lengths, []].map((line, r) => {
      const next = r < lengths.length ? lengths.map((l, i) => (i === r ? [...l, n] : l)) : [...lengths, [n]];
      const w = this.largest(next);
      const width = [...line, n].reduce((sum, len) => sum + len * (w + 2) + 20, 0);
      const rank = r === lengths.length ? 1 : width <= W * 0.6 ? 0 : 1 + width / W;
      return { r, w, rank };
    });
    return options.sort((a, b) => b.w - a.w || a.rank - b.rank || a.r - b.r)[0].r;
  }

  private linesKey() {
    return `${this.room.code}/${this.view!.round}`;
  }
  private saveLines() {
    sessionStorage.setItem('fileiras', JSON.stringify({ key: this.linesKey(), lines: this.lines }));
  }
  private savedLines(): Lines {
    const saved = JSON.parse(sessionStorage.getItem('fileiras') ?? 'null') as { key: string; lines: Lines } | null;
    return saved?.key === this.linesKey() ? saved.lines : [];
  }

  private positions() {
    const at = new Map<Tile, DOMRect>();
    for (const [t, el] of this.tiles) if (el.isConnected) at.set(t, el.getBoundingClientRect());
    return at;
  }

  /** Só a mão mudou de lugar: não encosta na mesa. */
  private shelve(slots: Slots) {
    if (this.grid.slots === slots) return;
    const before = this.positions();
    this.grid.slots = slots;
    this.putShelves();
    this.glide(before, false);
  }

  private putShelves() {
    const { rows, cols, slots } = this.grid;
    this.rack.style.setProperty('--cols', String(cols));
    this.rack.style.setProperty('--rows', String(rows));
    this.rack.style.setProperty('--w', `${Math.max(this.stoneSize(rows, cols), 22)}px`);
    const shelves = [...this.rack.querySelectorAll('.shelf')];
    if (shelves.length !== rows) {
      shelves.forEach((s) => s.remove());
      this.rack.prepend(...Array.from({ length: rows }, (_, r) => h('div', { class: 'shelf', style: `grid-row:${r + 1}` })));
    }
    const hand = new Set(this.work.hand);
    for (const el of [...this.rack.querySelectorAll<HTMLElement>('.tile')]) if (!hand.has(Number(el.dataset.id))) el.remove();
    const order = [...hand].sort((a, b) => slots.get(a)! - slots.get(b)!);
    for (const t of order) {
      const el = this.tile(t);
      const s = slots.get(t)!;
      el.style.gridArea = `${Math.floor(s / cols) + 1} / ${(s % cols) + 1}`;
      // Durante o arrasto ninguém sai do lugar na página: no toque, isso soltaria a pedra.
      if (el.parentElement !== this.rack || !this.drag) this.rack.append(el);
    }
  }

  /** Leva cada pedra do lugar antigo ao atual. */
  private glide(before: Map<Tile, DOMRect>, arrivals: boolean) {
    if (calm.matches || !this.el.isConnected) return;
    const live = [...this.tiles].filter(([, el]) => el.isConnected);
    // Uma animação em curso falsearia a medida do destino.
    for (const [, el] of live) for (const a of el.getAnimations()) a.cancel();
    const hand = new Set(this.work.hand);
    const actor = this.draft ? this.view!.turn : this.view!.last?.player;
    const chip = this.plaques.get(actor ?? -1)?.el.getBoundingClientRect();
    const pile = this.pile.getBoundingClientRect();
    let wait = 0;
    const plans = live.flatMap(([t, el]) => {
      const to = el.getBoundingClientRect();
      const known = before.get(t);
      const from = known ?? (arrivals ? (hand.has(t) ? pile : chip) : undefined);
      if (!from) return [];
      const dx = from.left + from.width / 2 - to.left - to.width / 2;
      const dy = from.top + from.height / 2 - to.top - to.height / 2;
      const scale = known ? from.width / to.width : 0.5;
      const far = Math.hypot(dx, dy);
      if (far < 1 && Math.abs(scale - 1) < 0.01) return [];
      // As que chegam vêm uma de cada vez, para dar para acompanhar.
      return [{ el, dx, dy, scale, far, delay: known ? 0 : Math.min(wait++ * 45, 600) }];
    });
    for (const { el, dx, dy, scale, far, delay } of plans) {
      el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${scale})`, zIndex: 5 }, { transform: 'none', zIndex: 5 }],
        { duration: 170 + Math.min(far * 0.3, 210), delay, fill: 'backwards', easing: 'cubic-bezier(.2,.85,.25,1.04)' });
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
    this.place.textContent = `${this.room.code ? `Sala ${this.room.code}` : 'Treino'} · Rodada ${v.round}`;

    const table = this.shown();
    const values = engine.values(table);
    const base = new Set(v.table.flat());
    const placed = this.mine ? this.placed() : [];
    const points = table.reduce((sum, s, i) => sum + (base.has(s[0]) ? 0 : (values[i] ?? 0)), 0);
    const broken = values.some((x) => x === null);
    const sets = this.setEls;
    this.table.classList.toggle('moving', this.picked.length > 0 || !!this.drag?.ghost);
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
      c.toggle('ready', this.ready.has(t) && this.work.hand.includes(t));
      c.toggle('laid', !base.has(t) || (!placed.length && !this.draft && v.last?.kind === 'play' && v.last.tiles.includes(t)));
    }

    const orders: [string, Order][] = [['Combinações', 'sets'], ['Naipe', 'suit'], ['Número', 'number']];
    this.sorts.replaceChildren(h('span', {}, 'Arrumar por'), h('div', { class: 'segments' }, ...orders.filter(([, o]) => o !== 'sets' || this.room.options.hints).map(([text, o]) =>
      h('button', { class: o === this.order ? 'on' : '', 'aria-pressed': String(o === this.order), onclick: () => this.sort(o) }, text))));

    const lacking = !this.opened && placed.length > 0 && points < v.options.open;
    this.paintPlayers(placed.length ? (broken ? 'think' : 'happy') : 'calm');
    this.paintPile(placed.length > 0);
    let text: string;
    if (v.over) text = 'Fim da rodada';
    else if (!this.mine) text = `Vez de ${seats[v.turn].name}`;
    else if (broken) text = 'Complete as combinações tracejadas';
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

  /** As fichas ficam na página de uma vez para a outra: refeitas, perderiam o balão, o relógio e o piscar. */
  private paintPlayers(mine: Mood) {
    const v = this.view!;
    const { seats } = this.room;
    const n = seats.length;
    if (this.plaques.size !== n || !this.plaques.has(v.you) || this.me.firstElementChild !== this.plaques.get(v.you)!.el) {
      this.plaques.forEach((p) => p.destroy());
      this.plaques = new Map(seats.map((_, i) => [i, new Plaque(i === v.you ? 'div' : 'li', i)]));
      this.me.replaceChildren(this.plaques.get(v.you)!.el);
      this.rivals.replaceChildren(...Array.from({ length: n - 1 }, (_, k) => this.plaques.get((v.you + 1 + k) % n)!.el));
    }
    seats.forEach((s, i) => {
      const p = v.players[i];
      const now = v.turn === i && !v.over;
      const last = v.last?.player === i ? { draw: 'comprou', pass: 'passou', play: `baixou ${v.last.tiles.length}` }[v.last.kind] : '';
      const note = !s.online ? 'sem ligação' : now ? 'pensando…' : last || (p.opened ? 'já abriu' : 'não abriu');
      const mood: Mood = v.over ? (v.over.winner === i ? 'happy' : 'sad') : i === v.you ? mine : !s.online ? 'sad' : now ? 'think' : v.last?.player === i && v.last.kind === 'play' ? 'happy' : 'calm';
      this.plaques.get(i)!.update(s, i === v.you ? { count: this.work.hand.length, score: p.score } : p, note, now, mood);
    });
  }

  /** O monte baixa conforme as pedras saem. */
  private paintPile(busy: boolean) {
    const { pool } = this.view!;
    const layers = Math.min(5, Math.ceil(pool / 13));
    if (this.pile.childElementCount !== layers) this.pile.replaceChildren(...Array.from({ length: layers }, (_, i) => h('i', { class: 'tile back', style: `--i:${i}` })));
    this.left.textContent = String(pool);
    this.pool.classList.toggle('ready', this.mine && !this.sent && !busy && pool > 0);
    this.pool.disabled = !pool;
    this.pool.setAttribute('aria-label', `Comprar uma pedra do monte, que tem ${pool}`);
  }

  /** O maior tamanho de pedra com que tudo cabe na mesa. A mão se rearruma se a tela mudar de largura. */
  private fit() {
    if (!this.view) return;
    const width = this.rack.clientWidth + innerHeight / 10_000;
    if (width !== this.rackWidth && this.rack.clientWidth && !this.drag) {
      this.rackWidth = width;
      this.tableSize = 56;
      if (this.order || this.stoneSize(this.grid.rows, this.grid.cols) < 34) this.organise();
      this.putShelves();
      // Girou o celular ou mudou a janela: as fileiras de antes podem não servir.
      if (this.setEls.length) return this.render(undefined, null, true);
    }
    if (this.table.clientWidth <= 0) return;
    // Durante a jogada a pedra só diminui: crescer e encolher a cada movimento atrapalha a mira.
    const table = this.shown();
    const w = this.largest(this.rows.map((row) => row.map((i) => table[i].length)), this.tableSize);
    this.tableSize = Math.max(w, MIN);
    this.table.classList.toggle('full', w < MIN);
    this.table.style.setProperty('--w', `${this.tableSize}px`);
  }

  /** As medidas das molduras em style.css: tela normal, celular em pé e celular deitado. */
  private frames() {
    const low = innerHeight <= 480;
    const small = low || innerWidth <= 720;
    const [edge, frame, pad, space, between, spare] = small ? [20, 19, 10, 6, 5, low ? 16 : 47] : [32, 29, 14, 8, 8, 62];
    return { W: (this.table.clientWidth || 1000) - edge, H: (this.table.clientHeight || 400) - spare, frame, pad, space, between };
  }

  /** Divide a fileira onde ela dobraria com pedras de largura `w`. */
  private fold(line: number[], w: number): number[][] {
    const { W, pad, space } = this.frames();
    const out: number[][] = [];
    let x = 0;
    line.forEach((n) => {
      const size = n * (w + 2) - 2 + pad;
      if (!out.length || x + space + size > W) {
        out.push([n]);
        x = size;
      } else {
        out.at(-1)!.push(n);
        x += space + size;
      }
    });
    return out;
  }

  /** Cada dobra vira uma fileira de verdade, para dar para soltar entre elas. */
  private unfold(rows: number[][]) {
    const table = this.shown();
    const lengths = (row: number[]) => row.map((i) => table[i].length);
    const w = this.largest(rows.map(lengths));
    return rows.flatMap((row) => {
      let k = 0;
      return this.fold(lengths(row), w).map((part) => row.slice(k, (k += part.length)));
    });
  }

  /** A maior pedra com que estas fileiras cabem na mesa. Fileira comprida demais dobra em vez de encolher tudo. */
  private largest(lines: number[][], top = 56) {
    const { W, H, frame, pad, between } = this.frames();
    const longest = Math.max(0, ...lines.flat());
    for (let w = top; w >= MIN; w--) {
      const tall = lines.reduce((sum, line) => sum + this.fold(line, w).length * (Math.ceil(w * RATIO) + frame) + between, 0);
      if (longest * (w + 2) - 2 + pad <= W && tall <= H + between) return w;
    }
    return MIN - 1;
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
      portrait(seats[i].face, i, i === over.winner ? 'happy' : 'sad'),
      h('span', { class: 'who' }, h('b', {}, i === v.you ? 'Você' : seats[i].name), h('small', {}, hands[i].length ? `sobraram ${over.left[i]} pontos` : 'baixou tudo')),
      h('span', { class: 'delta' }, `${over.delta[i] > 0 ? '+' : ''}${over.delta[i]}`),
      h('strong', {}, `${v.players[i].score} pts`),
      h('div', { class: 'sample' }, ...sorted(hands[i], 'suit').map(tilePicture)))));
    const host = this.room.me === 0;
    const body = h('div', { class: 'outcome' }, h('div', { class: 'champion' }, portrait(seats[over.winner].face, over.winner, 'happy')), h('p', {}, over.blocked ? 'O monte acabou e ninguém mais jogou: ganha quem ficou com menos pontos na mão.' : `${won ? 'Você baixou' : `${seats[over.winner].name} baixou`} todas as pedras.`), list,
      !host && h('p', { class: 'waiting' }, `${seats[0].name} vai abrir a próxima rodada.`));
    const actions = host ? [
      !!this.room.code && h('button', { onclick: () => this.send({ t: 'lobby' }) }, 'Voltar à sala'),
      h('button', { class: 'primary', onclick: () => this.send({ t: 'next' }) }, 'Próxima rodada'),
    ].filter((b) => b !== false) : [];
    actions.unshift(h('button', { onclick: () => this.result?.close() }, 'Ver a mesa'));
    if (won) leaves();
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

const keyOf = (set: Tile[]) => [...set].sort((a, b) => a - b).join();
const spotOf = (t: Exclude<Target, { hand: number }>): Spot => ('set' in t ? { set: t.set } : { new: t.new });

function sorted(tiles: Tile[], by: 'suit' | 'number') {
  const key = (t: Tile) => (isJoker(t) ? 999 + t : by === 'suit' ? suitOf(t) * 20 + numberOf(t) : numberOf(t) * 5 + suitOf(t));
  return [...tiles].sort((a, b) => key(a) - key(b));
}
