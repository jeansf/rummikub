import type { Tile } from './engine.ts';

/** A mão em prateleiras: cada pedra ocupa uma casa, contada da esquerda para a direita e de cima para baixo. */
export type Slots = Map<Tile, number>;
export interface Grid { rows: number; cols: number; slots: Slots }

export const MAX_ROWS = 3;
const MAX_COLS = 24;

/** Põe os blocos em ordem nas prateleiras, sem partir nenhum que caiba inteiro. */
function pack(blocks: Tile[][], rows: number, cols: number, gap: number): Slots | null {
  const lines: Tile[][][] = [[]];
  let used = 0;
  for (const block of blocks) {
    for (let i = 0; i < block.length; i += cols) {
      const part = block.slice(i, i + cols);
      if (used && used + gap + part.length > cols) {
        lines.push([]);
        used = 0;
      }
      used += (used ? gap : 0) + part.length;
      lines.at(-1)!.push(part);
    }
  }
  if (lines.length > rows) return null;
  const slots: Slots = new Map();
  lines.forEach((line, r) => {
    let c = 0;
    for (const part of line) {
      for (const t of part) slots.set(t, r * cols + c++);
      c += gap;
    }
  });
  return slots;
}

type Fit = Grid & { w: number };

function largest(blocks: Tile[][], gap: number, minRows: number, size: (rows: number, cols: number) => number): Fit | null {
  let best: Fit | null = null;
  for (let rows = minRows; rows <= MAX_ROWS; rows++) {
    for (let cols = 6; cols <= MAX_COLS; cols++) {
      const slots = pack(blocks, rows, cols, gap);
      if (!slots) continue;
      const w = size(rows, cols);
      if (!best || w > best.w + 3) best = { rows, cols, slots, w };
      break;
    }
  }
  return best;
}

/**
 * A arrumação com as maiores pedras. Só usa mais uma prateleira se isso aumentar a pedra de verdade.
 * Em tela estreita, abre mão primeiro dos vãos entre os blocos e depois de não os partir.
 * `size` diz o tamanho que caberia; `room`, quantas colunas cabem nesse tamanho.
 */
export function organise(blocks: Tile[][], gap: number, minRows: number, size: (rows: number, cols: number) => number, room: (w: number) => number): Grid {
  let best = largest(blocks, gap, minRows, size);
  const flat = blocks.flat();
  for (const [other, enough] of [[blocks, 44], [flat.map((t) => [t]), 34]] as const) {
    if (best && best.w >= enough) break;
    const next = largest(other, 0, minRows, size);
    if (next && next.w > (best?.w ?? 0) + 3) best = next;
  }
  if (!best) {
    const cols = Math.ceil(flat.length / MAX_ROWS);
    return { rows: MAX_ROWS, cols, slots: pack([flat], MAX_ROWS, cols, 0)! };
  }
  // Colunas livres dos dois lados, para a pessoa ter onde separar pedras.
  const cols = Math.max(best.cols, room(best.w));
  const shift = Math.floor((cols - best.cols) / 2);
  const slots: Slots = new Map();
  for (const [t, s] of best.slots) slots.set(t, Math.floor(s / best.cols) * cols + (s % best.cols) + shift);
  return { rows: best.rows, cols, slots };
}

/** Põe `ids` a partir da casa `slot`, empurrando as vizinhas para o vão mais perto. `null` se não couber. */
export function insert(grid: Grid, hand: Tile[], ids: Tile[], slot: number): Slots | null {
  const total = grid.rows * grid.cols;
  const at: (Tile | null)[] = Array(total).fill(null);
  for (const t of hand) {
    const s = grid.slots.get(t);
    if (!ids.includes(t) && s !== undefined && s < total) at[s] = t;
  }
  const row = Math.floor(slot / grid.cols);
  const home = grid.slots.get(ids[0]);
  const start = Math.min(slot, Math.max(row * grid.cols, (row + 1) * grid.cols - ids.length));
  for (let k = 0; k < ids.length; k++) {
    const s = Math.min(start + k, total - 1);
    if (at[s] !== null) {
      // De preferência na mesma prateleira; no empate, para o lado de onde a pedra saiu.
      const cost = (f: number) => (Math.floor(f / grid.cols) === Math.floor(s / grid.cols) ? 0 : 1000) + Math.abs(f - s) - (f === home ? 0.5 : 0);
      const free = at.flatMap((t, f) => (t === null && !(f >= start && f < s) ? [f] : [])).sort((a, b) => cost(a) - cost(b))[0];
      if (free === undefined) return null;
      if (free > s) for (let f = free; f > s; f--) at[f] = at[f - 1];
      else if (free > start || k === 0) for (let f = free; f < s; f++) at[f] = at[f + 1];
      else {
        // O vão está antes das que acabei de pôr: só a vizinha muda de lugar.
        at[free] = at[s];
      }
    }
    at[s] = ids[k];
  }
  const slots: Slots = new Map(grid.slots);
  at.forEach((t, s) => t !== null && slots.set(t, s));
  return slots;
}

/** Dá casa a quem não tem ou perdeu a sua para outra pedra. `null` se faltar lugar. */
export function settle(grid: Grid, hand: Tile[]): Slots | null {
  const total = grid.rows * grid.cols;
  const taken = new Set<number>();
  const lost: Tile[] = [];
  for (const t of hand) {
    const s = grid.slots.get(t);
    if (s === undefined || s >= total || taken.has(s)) lost.push(t);
    else taken.add(s);
  }
  if (!lost.length) return grid.slots;
  const slots: Slots = new Map(grid.slots);
  const end = Math.max(-1, ...taken);
  for (const t of lost) {
    const near = grid.slots.get(t) ?? end + 1;
    let best = -1;
    for (let f = 0; f < total; f++) if (!taken.has(f) && (best < 0 || Math.abs(f - near) < Math.abs(best - near))) best = f;
    if (best < 0) return null;
    taken.add(best);
    slots.set(t, best);
  }
  return slots;
}
