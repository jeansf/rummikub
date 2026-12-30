import wasmUrl from './engine.wasm?url';

export type Tile = number;
export type Table = Tile[][];
/** Onde as pedras caem: num conjunto ou num espaço vazio antes do conjunto `at`. */
export type Spot = { set: { at: number; front: boolean } } | { new: { at: number } };
export interface Rules { deal: number; open: number }
export interface Last { player: number; kind: 'draw' | 'pass' | 'play'; tiles: Tile[] }
export interface Over { winner: number; delta: number[]; left: number[]; blocked: boolean }
/** A partida inteira, com as mãos de todos. Só existe no navegador de quem criou a sala. */
export interface Game {
  options: Rules;
  players: { hand: Tile[]; opened: boolean; score: number }[];
  table: Table;
  pool: Tile[];
  turn: number;
  round: number;
  serial: number;
  last: Last | null;
  over: Over | null;
}
/** A partida vista de um lugar. */
export interface View {
  you: number;
  hand: Tile[];
  players: { count: number; opened: boolean; score: number }[];
  table: Table;
  pool: number;
  turn: number;
  round: number;
  serial: number;
  options: Rules;
  last: Last | null;
  over: Over | null;
  hands: Tile[][] | null;
}

interface Exports {
  memory: WebAssembly.Memory;
  reserve(len: number): number;
  call(): number;
  reply(): number;
}

let wasm: Exports;

export async function loadEngine() {
  const bytes = await (await fetch(wasmUrl)).arrayBuffer();
  wasm = (await WebAssembly.instantiate(bytes)).instance.exports as unknown as Exports;
}

/** Regra desrespeitada; a mensagem é para mostrar à pessoa. */
export class RuleError extends Error {}

function ask<T>(op: string, body: object): T {
  const text = new TextEncoder().encode(JSON.stringify({ op, ...body }));
  const at = wasm.reserve(text.length);
  new Uint8Array(wasm.memory.buffer, at, text.length).set(text);
  const size = wasm.call();
  const out = JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.reply(), size))) as { ok: T } | { err: string };
  if ('err' in out) throw new RuleError(out.err);
  return out.ok;
}

const seed = () => Array.from(crypto.getRandomValues(new Uint32Array(2)));

export const engine = {
  start: (players: number, options: Rules) => ask<Game>('new', { players, options, seed: seed() }),
  next: (game: Game) => ask<Game>('next', { game, seed: seed() }),
  play: (game: Game, player: number, table: Table) => ask<Game>('play', { game, player, table }),
  draw: (game: Game, player: number) => ask<Game>('draw', { game, player }),
  bot: (game: Game, player: number, level: number) => ask<Table | null>('bot', { game, player, level }),
  /** Pedras da mão usadas numa mesa em montagem; reclama se ela não bater com a mesa de verdade. */
  draft: (game: Game, player: number, table: Table) => ask<Tile[]>('draft', { game, player, table }),
  view: (game: Game, player: number) => ask<View>('view', { game, player }),
  values: (table: Table) => ask<(number | null)[]>('values', { table }),
  place: (table: Table, ids: Tile[], spot: Spot) => ask<Table>('place', { table, ids, spot }),
  /** A mão separada em combinações prontas, começos de combinação e avulsas. */
  sort: (hand: Tile[]) => ask<Table>('sort', { hand }),
  hint: (table: Table, hand: Tile[], opened: boolean, open: number) => ask<Table | null>('hint', { table, hand, opened, open }),
};

export const JOKER = 104;
export const SUITS = ['Sol', 'Mata', 'Mar', 'Flor'];
export const isJoker = (t: Tile) => t >= JOKER;
export const numberOf = (t: Tile) => ((t % 52) % 13) + 1;
export const suitOf = (t: Tile) => Math.floor((t % 52) / 13);
export const nameOf = (t: Tile) => (isJoker(t) ? 'Curinga' : `${numberOf(t)} de ${SUITS[suitOf(t)]}`);
