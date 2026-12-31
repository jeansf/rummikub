import { Peer, type DataConnection } from 'peerjs';
import { myFace } from './faces.ts';
import { cleanName, Room, type Client, type ClientMsg, type Save, type ServerMsg } from './room.ts';

/**
 * Ligação entre os jogadores, sem servidor próprio. Quem cria a sala atende num endereço feito do código
 * dela, e os outros se ligam direto a esse navegador por WebRTC. O serviço público do PeerJS só
 * apresenta um ao outro; as jogadas não passam por ele.
 */
const PREFIX = 'cobogo-mesa-1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const BEAT = 2500;
const DEAD = 12_000;
const DIAL = 9000;
const MAX_LINKS = 12;

type Up = ClientMsg | { t: 'hello'; key: string; name: string; face?: number } | { t: 'ping' };
type Down = ServerMsg | { t: 'ping' };

export interface Session {
  send(m: ClientMsg): void;
  close(): void;
}
export interface Hooks {
  message(m: ServerMsg): void;
  /** Aviso de ligação; `null` quando está tudo bem. */
  status(text: string | null): void;
}

// ---- quem sou eu ----

/**
 * A identidade fica na aba, para que duas abas sejam duas pessoas. Uma cópia no navegador deixa quem
 * fechou a aba voltar ao mesmo lugar pelo link, desde que a aba antiga não esteja mais viva.
 */
export function identity(code: string): string {
  const mine = sessionStorage.getItem('eu');
  if (mine) return mine;
  const past = JSON.parse(localStorage.getItem('eu') ?? 'null') as { key: string; code: string; at: number } | null;
  const key = past && past.code === code && Date.now() - past.at > 6000 ? past.key : crypto.randomUUID();
  sessionStorage.setItem('eu', key);
  return key;
}
function remember(code: string) {
  const key = sessionStorage.getItem('eu');
  if (key) localStorage.setItem('eu', JSON.stringify({ key, code, at: Date.now() }));
}

// ---- mesa guardada (só na aba de quem criou) ----

export const savedRoom = (code: string): Save | null => {
  const save = JSON.parse(sessionStorage.getItem('mesa') ?? 'null') as Save | null;
  return save?.code === code ? save : null;
};
const keep = (save: Save) => sessionStorage.setItem('mesa', JSON.stringify(save));

// ---- ligação ----

class Link {
  heard = Date.now();
  budget = 40;
  onMessage: (m: never) => void = () => {};
  onClose: () => void = () => {};
  private conn: DataConnection;
  private over = false;

  constructor(conn: DataConnection) {
    this.conn = conn;
    conn.on('data', (raw) => {
      this.heard = Date.now();
      if (typeof raw !== 'string' || raw.length > 20_000) return;
      let msg: unknown;
      try { msg = JSON.parse(raw); } catch { return; }
      if (typeof msg === 'object' && msg !== null && !this.over) this.onMessage(msg as never);
    });
    conn.on('close', () => this.close());
    conn.on('error', () => this.close());
  }
  send(m: Up | Down) {
    if (this.conn.open) void this.conn.send(JSON.stringify(m));
  }
  close() {
    if (this.over) return;
    this.over = true;
    this.onClose();
    this.conn.close();
  }
}

/** Mantém o endereço no serviço. As ligações já abertas não dependem disso. */
function stay(peer: Peer) {
  peer.on('disconnected', () => setTimeout(() => {
    if (!peer.destroyed && peer.disconnected) peer.reconnect();
  }, 3000));
}

/** Fala com a sala que roda aqui mesmo. As mensagens viram cópias, como se viessem da rede. */
function localClient(key: string, hooks: Hooks): Client {
  return { key, send: (m) => queueMicrotask(() => hooks.message(structuredClone(m))) };
}

/** Treino: só a sala, sem rede. */
export class Solo implements Session {
  private room: Room;
  private me: Client;
  constructor(name: string, levels: number[], hooks: Hooks, saved?: Save | null) {
    this.room = new Room('', keep, saved);
    this.me = localClient(identity(''), hooks);
    this.room.join(this.me, name, myFace());
    if (saved) return;
    this.send({ t: 'options', options: { open: 30, clock: 0, hints: true } });
    for (const level of levels) this.send({ t: 'bot', level });
    this.send({ t: 'start' });
  }
  send(m: ClientMsg) {
    this.room.handle(this.me, m);
  }
  close() {
    this.room.close();
    sessionStorage.removeItem('mesa');
  }
}

export class Host implements Session {
  private room: Room | null = null;
  private me: Client | null = null;
  private peer: Peer | null = null;
  private links = new Set<Link>();
  private beat: ReturnType<typeof setInterval> | undefined;
  private closed = false;
  private hooks: Hooks;
  private name: string;

  constructor(name: string, hooks: Hooks, saved?: Save | null) {
    this.name = name;
    this.hooks = hooks;
    hooks.status(saved ? 'Reabrindo a sala…' : 'Abrindo a sala…');
    this.open(saved ?? null, 0);
  }

  private open(saved: Save | null, tries: number) {
    if (this.closed) return;
    const code = saved?.code ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');
    const peer = new Peer(PREFIX + code, { debug: 0, config: ICE });
    this.peer = peer;
    let settled = false;
    const again = (ms: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(slow);
      peer.destroy();
      // Página recarregada: o serviço demora um pouco para soltar o endereço antigo.
      if (tries < (saved ? 40 : 4)) setTimeout(() => this.open(saved, tries + 1), ms);
      else if (!this.closed) this.hooks.message({ t: 'out', text: 'Não deu para abrir a sala. Confira a internet e tente de novo.' });
    };
    const slow = setTimeout(() => again(500), 12_000);
    peer.on('error', () => again(saved ? 2000 : 400));
    peer.on('open', () => {
      if (settled || this.closed) return;
      settled = true;
      clearTimeout(slow);
      this.begin(code, saved);
    });
    peer.on('connection', (c) => this.answer(c));
    stay(peer);
  }

  private begin(code: string, saved: Save | null) {
    this.room = new Room(code, keep, saved);
    this.me = localClient(identity(code), this.hooks);
    this.room.join(this.me, this.name, myFace());
    this.hooks.status(null);
    this.beat = setInterval(() => {
      remember(code);
      for (const l of this.links) {
        l.budget = 40;
        if (Date.now() - l.heard > DEAD) l.close();
        else l.send({ t: 'ping' });
      }
    }, BEAT);
  }

  private answer(conn: DataConnection) {
    if (this.links.size >= MAX_LINKS) return conn.close();
    const link = new Link(conn);
    let client: Client | null = null;
    this.links.add(link);
    link.onClose = () => {
      this.links.delete(link);
      if (client) this.room?.drop(client);
    };
    link.onMessage = (m: Up) => {
      if (m.t === 'ping' || !this.room || --link.budget < 0) return;
      if (m.t !== 'hello') return void (client && this.room.handle(client, m));
      if (client || typeof m.key !== 'string' || m.key.length > 64 || m.key === this.me!.key) return;
      const guest: Client = { key: m.key, send: (x) => link.send(x) };
      const refused = this.room.join(guest, cleanName(m.name), m.face);
      if (refused) link.send({ t: 'out', text: refused });
      else client = guest;
    };
  }

  send(m: ClientMsg) {
    if (this.room && this.me) this.room.handle(this.me, m);
  }
  close() {
    this.closed = true;
    clearInterval(this.beat);
    this.room?.close();
    for (const l of this.links) l.send({ t: 'out', text: 'Quem criou a sala encerrou o jogo.' });
    sessionStorage.removeItem('mesa');
    setTimeout(() => this.peer?.destroy(), 400);
  }
}

export class Guest implements Session {
  private peer: Peer | null = null;
  private link: Link | null = null;
  private closed = false;
  private seated = false;
  private tries = 0;
  private beat: ReturnType<typeof setInterval>;
  private code: string;
  private name: string;
  private hooks: Hooks;

  constructor(code: string, name: string, hooks: Hooks) {
    this.code = code;
    this.name = name;
    this.hooks = hooks;
    identity(code);
    hooks.status('Entrando na sala…');
    this.beat = setInterval(() => {
      if (this.seated) remember(code);
      if (!this.link) return;
      if (Date.now() - this.link.heard > DEAD) this.link.close();
      else this.link.send({ t: 'ping' });
    }, BEAT);
    this.dial();
  }

  private dial() {
    if (this.closed) return;
    // Endereço novo a cada tentativa: o antigo pode ter ficado preso numa rede que mudou.
    this.peer?.destroy();
    const peer = new Peer(crypto.randomUUID(), { debug: 0, config: ICE });
    this.peer = peer;
    let done = false;
    const fail = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      peer.destroy();
      this.retry();
    };
    const timer = setTimeout(fail, DIAL);
    peer.on('error', fail);
    peer.on('open', () => {
      if (done) return;
      const conn = peer.connect(PREFIX + this.code, { reliable: true });
      conn.on('open', () => {
        if (done || this.closed) return;
        done = true;
        clearTimeout(timer);
        this.meet(new Link(conn));
      });
      conn.on('error', fail);
      conn.on('close', fail);
    });
  }

  private meet(link: Link) {
    this.link = link;
    link.onClose = () => {
      if (this.link !== link) return;
      this.link = null;
      this.retry();
    };
    link.onMessage = (m: Down) => {
      if (m.t === 'ping') return;
      if (m.t === 'out') this.close(false);
      if (m.t === 'room') {
        this.seated = true;
        this.tries = 0;
        this.hooks.status(null);
      }
      this.hooks.message(m);
    };
    link.send({ t: 'hello', key: identity(this.code), name: this.name, face: myFace() });
  }

  private retry() {
    if (this.closed) return;
    this.tries++;
    if (!this.seated && this.tries >= 4) {
      this.close();
      return this.hooks.message({ t: 'out', text: `Não achei a sala ${this.code}. Confira o código e se quem criou está com o jogo aberto.` });
    }
    this.hooks.status(this.seated ? 'A ligação caiu. Tentando voltar…' : 'Entrando na sala…');
    setTimeout(() => this.dial(), Math.min(1000 * this.tries, 4000));
  }

  send(m: ClientMsg) {
    this.link?.send(m);
  }
  close(tell = true) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.beat);
    if (tell) this.link?.send({ t: 'leave' });
    setTimeout(() => this.peer?.destroy(), 400);
  }
}
