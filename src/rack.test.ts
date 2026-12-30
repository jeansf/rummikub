import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insert, MAX_ROWS, organise, settle, type Grid } from './rack.ts';

const size = (width: number, height: number) => (rows: number, cols: number) => Math.min(58, Math.floor((width + 5) / cols) - 5, Math.floor(height / rows / 1.34) - 8);
const room = (width: number) => (w: number) => Math.floor((width + 5) / (w + 5));
const whole = (g: Grid, hand: number[]) => {
  const at = hand.map((t) => g.slots.get(t)!);
  assert(at.every((s) => s >= 0 && s < g.rows * g.cols), 'casa fora da grade');
  assert.equal(new Set(at).size, hand.length, 'duas pedras na mesma casa');
};

test('no máximo três prateleiras, sem partir bloco que cabe', () => {
  for (const width of [340, 800, 1150]) for (let n = 1; n <= 45; n++) {
    const hand = Array.from({ length: n }, (_, i) => i);
    const blocks: number[][] = [];
    for (let i = 0; i < n; i += 3) blocks.push(hand.slice(i, i + 3));
    const g = organise(blocks, 1, 2, size(width, 250), room(width));
    assert(g.rows <= MAX_ROWS);
    whole(g, hand);
    if (width > 700 && n <= 24) for (const b of blocks) assert.equal(new Set(b.map((t) => Math.floor(g.slots.get(t)! / g.cols))).size, 1);
  }
});

test('encaixar ao acaso não perde nem sobrepõe pedra', () => {
  let seed = 5;
  const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 20_000; k++) {
    const rows = 1 + roll(3);
    const cols = 6 + roll(8);
    const total = rows * cols;
    const hand = Array.from({ length: 1 + roll(total) }, (_, i) => i);
    const places = Array.from({ length: total }, (_, i) => i).sort(() => roll(3) - 1);
    const grid: Grid = { rows, cols, slots: new Map(hand.map((t, i) => [t, places[i]])) };
    const ids = hand.slice(0, 1 + roll(Math.min(4, hand.length)));
    const slot = roll(total);
    const slots = insert(grid, hand, ids, slot);
    assert(slots);
    whole({ ...grid, slots }, hand);
    if (ids.length === 1) assert.equal(slots.get(ids[0]), slot);
  }
});

test('puxar para o lado troca só as do caminho', () => {
  const grid: Grid = { rows: 1, cols: 8, slots: new Map([[1, 0], [2, 1], [3, 2], [4, 3]]) };
  const line = (s: Map<number, number>) => [...s].sort((a, b) => a[1] - b[1]).map(([t]) => t);
  assert.deepEqual(line(insert(grid, [1, 2, 3, 4], [1], 2)!), [2, 3, 1, 4]);
  assert.deepEqual(line(insert(grid, [1, 2, 3, 4], [4], 1)!), [1, 4, 2, 3]);
});

test('quem volta da mesa acha lugar', () => {
  const grid: Grid = { rows: 2, cols: 3, slots: new Map([[1, 0], [2, 0]]) };
  const slots = settle(grid, [1, 2, 3])!;
  whole({ ...grid, slots }, [1, 2, 3]);
  assert.equal(slots.get(1), 0);
  assert.equal(settle({ rows: 1, cols: 2, slots: new Map() }, [1, 2, 3]), null);
});
