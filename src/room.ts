import { engine, RuleError, type Game, type Table, type View } from './engine.ts';

/**
 * A sala, com as regras de quem senta, joga e espera. Roda só no navegador de quem a criou, que
 * é o árbitro: confere toda jogada e manda a cada um apenas o que ele pode ver.
 */

export interface Options {
  /** Pontos da primeira baixa. */
  open: number;
  /** Segundos por jogada; 0 é sem limite. */
  clock: number;
  hints: boolean;
}
export type ClientMsg =
  | { t: 'draft'; serial: number; table: Table }
  | { t: 'play'; serial: number; table: Table }
  | { t: 'draw'; serial: number }
  | { t: 'options'; options: Options }
  | { t: 'bot'; level: number }
  | { t: 'kick'; seat: number }
  | { t: 'face'; face: number }
  | { t: 'start' }
  | { t: 'next' }
  | { t: 'lobby' }
  | { t: 'leave' };
export interface SeatInfo { name: string; face: number; bot: boolean; host: boolean; online: boolean }
export interface Snapshot {
  t: 'room';
  code: string;
  me: number;
  seats: SeatInfo[];
  options: Options;
  view: View | null;
  /** Tempo que resta para a jogada, em ms. */
  left: number | null;
}
export type ServerMsg = Snapshot | { t: 'draft'; serial: number; table: Table } | { t: 'error'; text: string } | { t: 'out'; text: string };

interface Seat { key: string; name: string; face?: number; bot: number | null }
export interface Save { code: string; seats: Seat[]; options: Options; game: Game | null }
export interface Client { key: string; send(m: ServerMsg): void }

export const MAX_SEATS = 4;
/** Quantos bichos há para escolher; ver `faces.ts`. */
const FACES = 8;
const BOTS = ['Lina', 'Athos', 'Burle', 'Tomie'];
/** Tempo para quem caiu voltar antes de o computador jogar por ele. */
const GRACE = 25_000;

export const cleanName = (s: unknown) => String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16) || 'Visitante';

function validTable(t: unknown): t is Table {
  return Array.isArray(t) && t.length <= 106 && t.every((s) => Array.isArray(s) && s.length <= 106 && s.every((n) => Number.isInteger(n) && n >= 0 && n < 106));
}

export class Room {
  readonly code: string;
  private seats: Seat[] = [];
  private options: Options = { open: 30, clock: 90, hints: true };
  private game: Game | null = null;
  private clients = new Map<string, Client>();
  private gone = new Map<string, number>();
  private draft: Table | null = null;
  private deadline: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private onSave: (s: Save) => void;
  private closed = false;

  constructor(code: string, onSave: (s: Save) => void, saved?: Save | null) {
    this.code = code;
    this.onSave = onSave;
    if (saved) {
      this.seats = saved.seats;
      this.options = saved.options;
      this.game = saved.game;
      for (const s of this.seats) this.gone.set(s.key, Date.now());
      this.newTurn();
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  // ---- entrar e sair ----

  /** Devolve o motivo, se não der para entrar. */
  join(client: Client, name: string, face?: unknown): string | null {
    let seat = this.seats.find((s) => s.key === client.key);
    if (!seat) {
      if (this.game) return 'A partida já começou. Peça para chamarem você na próxima.';
      if (this.seats.length >= MAX_SEATS) return 'A sala está cheia.';
      seat = { key: client.key, name: '', bot: null };
      seat.face = this.freeFace(face);
      this.seats.push(seat);
    }
    const wanted = cleanName(name);
    let unique = wanted;
    for (let n = 2; this.seats.some((s) => s !== seat && s.name === unique); n++) unique = `${wanted} ${n}`;
    seat.name = unique;
    // A mesma pessoa em outra aba: vale a mais nova.
    const old = this.clients.get(client.key);
    if (old && old !== client) old.send({ t: 'out', text: 'O jogo foi aberto em outra aba.' });
    this.clients.set(client.key, client);
    this.gone.delete(client.key);
    this.changed();
    if (this.draft && this.game) client.send({ t: 'draft', serial: this.game.serial, table: this.draft });
    this.schedule();
    return null;
  }

  /** O bicho pedido ou, se alguém já é ele, o próximo livre. Sem pedido, sorteia. */
  private freeFace(wanted: unknown, except?: Seat) {
    const first = Number.isInteger(wanted) && (wanted as number) >= 0 ? (wanted as number) % FACES : Math.floor(Math.random() * FACES);
    let face = first;
    while (this.seats.some((s) => s !== except && s.face === face)) face = (face + 1) % FACES;
    return face;
  }

  drop(client: Client) {
    if (this.clients.get(client.key) !== client) return;
    this.clients.delete(client.key);
    this.gone.set(client.key, Date.now());
    this.changed();
    this.schedule();
    // Na sala de espera, quem não volta logo perde o lugar.
    setTimeout(() => {
      if (this.game || this.closed || this.clients.has(client.key)) return;
      this.seats = this.seats.filter((s) => s.key !== client.key);
      this.changed();
    }, 10_000);
  }

  private leave(client: Client) {
    const seat = this.seats.find((s) => s.key === client.key);
    this.clients.delete(client.key);
    if (!seat) return;
    if (this.game) {
      // No meio da partida o computador fica com as pedras.
      seat.bot = 1;
      seat.key = crypto.randomUUID();
    } else this.seats.splice(this.seats.indexOf(seat), 1);
    this.changed();
    this.schedule();
  }

  // ---- pedidos ----

  handle(client: Client, msg: ClientMsg) {
    try {
      this.obey(client, msg);
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      client.send({ t: 'error', text: e.message });
    }
  }

  private obey(client: Client, msg: ClientMsg) {
    const me = this.seats.findIndex((s) => s.key === client.key);
    if (me < 0) return;
    const host = me === 0;
    const g = this.game;
    const mine = g !== null && !g.over && g.turn === me && 'serial' in msg && msg.serial === g.serial;
    switch (msg.t) {
      case 'draft':
        if (!mine || !validTable(msg.table)) return;
        engine.draft(g, me, msg.table);
        this.draft = msg.table;
        for (const c of this.clients.values()) if (c !== client) c.send({ t: 'draft', serial: g.serial, table: msg.table });
        return;
      case 'play':
        if (mine && validTable(msg.table)) this.advance(engine.play(g, me, msg.table));
        return;
      case 'draw':
        if (mine) this.advance(engine.draw(g, me));
        return;
      case 'leave':
        return this.leave(client);
      case 'face':
        if (g) return;
        this.seats[me].face = this.freeFace(msg.face, this.seats[me]);
        return this.changed();
    }
    if (!host) return;
    switch (msg.t) {
      case 'options': {
        if (g) return;
        const o = msg.options;
        if (![0, 30, 50].includes(o?.open) || ![0, 45, 90, 150].includes(o.clock)) return;
        this.options = { open: o.open, clock: o.clock, hints: o.hints === true };
        break;
      }
      case 'bot': {
        if (g || this.seats.length >= MAX_SEATS || ![0, 1, 2].includes(msg.level)) return;
        const name = BOTS.find((b) => !this.seats.some((s) => s.name === b)) ?? 'Robô';
        this.seats.push({ key: crypto.randomUUID(), name, face: this.freeFace(null), bot: msg.level });
        break;
      }
      case 'kick': {
        const seat = this.seats[msg.seat];
        if (g || !seat || msg.seat === 0) return;
        this.seats.splice(msg.seat, 1);
        this.clients.get(seat.key)?.send({ t: 'out', text: 'Você foi retirado da sala.' });
        this.clients.delete(seat.key);
        break;
      }
      case 'start':
        if (g || this.seats.length < 2) return;
        return this.advance(engine.start(this.seats.length, { deal: 14, open: this.options.open }));
      case 'next':
        if (!g?.over) return;
        return this.advance(engine.next(g));
      case 'lobby':
        if (!g?.over) return;
        this.game = null;
        // Quem saiu no meio não volta: libera o lugar que o computador guardava.
        this.seats = this.seats.filter((s) => s.bot !== null || this.clients.has(s.key));
        this.newTurn();
        break;
      default:
        return;
    }
    this.changed();
  }

  // ---- vez, relógio e computador ----

  private advance(game: Game) {
    this.game = game;
    this.newTurn();
    this.changed();
  }

  private newTurn() {
    this.draft = null;
    const running = this.game && !this.game.over && this.options.clock > 0;
    this.deadline = running ? Date.now() + this.options.clock * 1000 : null;
    this.schedule();
  }

  /** Marca a próxima coisa que acontece sozinha: o computador jogar ou o tempo acabar. */
  private schedule() {
    clearTimeout(this.timer);
    const g = this.game;
    if (!g || g.over || this.closed) return;
    const seat = this.seats[g.turn];
    if (seat.bot !== null) {
      this.timer = setTimeout(() => this.auto(seat.bot!), 1100 + Math.random() * 900);
      return;
    }
    const back = this.clients.has(seat.key) ? Infinity : (this.gone.get(seat.key) ?? Date.now()) + GRACE;
    const until = Math.min(this.deadline ?? Infinity, back);
    if (until === Infinity) return;
    this.timer = setTimeout(() => (this.clients.has(seat.key) ? this.expire() : this.auto(1)), Math.max(1200, until - Date.now()));
  }

  private auto(level: number) {
    const g = this.game!;
    const table = engine.bot(g, g.turn, level);
    this.advance(table ? engine.play(g, g.turn, table) : engine.draw(g, g.turn));
  }

  /** Acabou o tempo: vale o que estiver montado, se for válido; senão, compra. */
  private expire() {
    const g = this.game!;
    let next: Game | null = null;
    try {
      if (this.draft) next = engine.play(g, g.turn, this.draft);
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
    }
    this.advance(next ?? engine.draw(g, g.turn));
  }

  // ---- avisar ----

  private changed() {
    if (this.closed) return;
    const seats = this.seats.map((s, i) => ({ name: s.name, face: s.face ?? i, bot: s.bot !== null, host: i === 0, online: s.bot !== null || this.clients.has(s.key) }));
    const left = this.deadline === null ? null : Math.max(0, this.deadline - Date.now());
    this.seats.forEach((s, me) => {
      const view = this.game ? engine.view(this.game, me) : null;
      this.clients.get(s.key)?.send({ t: 'room', code: this.code, me, seats, options: this.options, view, left });
    });
    this.onSave({ code: this.code, seats: this.seats, options: this.options, game: this.game });
  }
}
