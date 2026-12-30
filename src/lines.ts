import type { Table, Tile } from './engine.ts';

/**
 * As fileiras da mesa, na tela de cada pessoa. A partida só conhece a lista de conjuntos; aqui fica em que
 * fileira e em que ordem cada um aparece. Guardam-se as pedras, e não os conjuntos, porque estes se dividem
 * e se juntam: cada conjunto fica onde estava a maior parte das suas pedras.
 */
export type Lines = Tile[][];

/** Onde caem as pedras que acabaram de ser movidas. */
export interface Drop {
  ids: Tile[];
  line: number;
  /** Antes do conjunto que tem esta pedra; `null` é no fim da fileira. */
  before: Tile | null;
  /** Abre uma fileira nova na posição `line`. */
  fresh: boolean;
}

/** Distribui os conjuntos (pelos índices) nas fileiras. `choose` decide a dos que ninguém posicionou. */
export function arrange(table: Table, lines: Lines, drop: Drop | null, choose: (rows: number[][], set: number) => number): number[][] {
  const at = new Map<Tile, [number, number]>();
  lines.forEach((line, r) => line.forEach((t, p) => {
    if (!drop?.ids.includes(t)) at.set(t, [r, p]);
  }));
  const rows: { set: number; p: number }[][] = lines.map(() => []);
  const dropped: number[] = [];
  const lost: number[] = [];
  table.forEach((tiles, set) => {
    const votes = new Map<number, number[]>();
    for (const t of tiles) {
      const spot = at.get(t);
      if (spot) votes.set(spot[0], [...(votes.get(spot[0]) ?? []), spot[1]]);
    }
    const [row] = [...votes].sort((a, b) => b[1].length - a[1].length);
    if (row) rows[row[0]].push({ set, p: Math.min(...row[1]) });
    else (drop && tiles.some((t) => drop.ids.includes(t)) ? dropped : lost).push(set);
  });
  const out = rows.map((row) => row.sort((a, b) => a.p - b.p).map((x) => x.set));
  if (drop && dropped.length) {
    if (drop.fresh || !out[drop.line]) out.splice(drop.line, 0, dropped);
    else {
      const line = out[drop.line];
      const k = drop.before === null ? -1 : line.findIndex((s) => table[s].includes(drop.before!));
      line.splice(k < 0 ? line.length : k, 0, ...dropped);
    }
  }
  const full = out.filter((row) => row.length);
  for (const set of lost) {
    const r = choose(full, set);
    if (full[r]) full[r].push(set);
    else full.push([set]);
  }
  return full;
}

/** Mesa lotada: junta fileiras vizinhas, sem mudar a ordem, enquanto isso aumentar as pedras. */
export function compact(rows: number[][], size: (rows: number[][]) => number, enough: number): number[][] {
  let best = rows;
  let w = size(rows);
  while (w < enough && best.length > 1) {
    const tries = best.slice(1).map((_, i) => [...best.slice(0, i), [...best[i], ...best[i + 1]], ...best.slice(i + 2)]);
    const sizes = tries.map(size);
    const top = Math.max(...sizes);
    // Às vezes só a segunda junção abre espaço: no empate continua, desde que não piore.
    if (top < w) break;
    // No empate, o par mais curto.
    const count = (t: number[][], i: number) => t[i].length;
    const i = tries.map((_, k) => k).filter((k) => sizes[k] === top).sort((a, b) => count(tries[a], a) - count(tries[b], b))[0];
    best = tries[i];
    w = top;
  }
  return size(best) > size(rows) ? best : rows;
}
