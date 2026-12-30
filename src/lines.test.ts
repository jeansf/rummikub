import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrange, compact } from './lines.ts';

const last = (rows: number[][]) => rows.length;

test('conjunto levado para uma fileira nova, no meio ou no fim', () => {
  const table = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
  const lines = [[1, 2, 3, 4, 5, 6, 7, 8, 9]];
  assert.deepEqual(arrange(table, lines, { ids: [4, 5, 6], line: 1, before: null, fresh: true }, last), [[0, 2], [1]]);
  assert.deepEqual(arrange(table, lines, { ids: [7, 8, 9], line: 0, before: null, fresh: true }, last), [[2], [0, 1]]);
  assert.deepEqual(arrange(table, lines, { ids: [7, 8, 9], line: 0, before: 1, fresh: false }, last), [[2, 0, 1]]);
});

test('fileira que esvazia some; as outras não mudam', () => {
  const table = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
  assert.deepEqual(arrange(table, [[1, 2, 3], [4, 5, 6], [7, 8, 9]], { ids: [4, 5, 6], line: 2, before: null, fresh: false }, last), [[0], [2, 1]]);
});

test('pedaços de um conjunto dividido ficam na fileira dele', () => {
  assert.deepEqual(arrange([[1, 2], [3, 7, 8], [4, 5]], [[7, 8], [1, 2, 3, 4, 5]], null, last), [[1], [0, 2]]);
});

test('conjunto de outra pessoa vai para onde houver lugar', () => {
  assert.deepEqual(arrange([[1, 2, 3], [4, 5, 6]], [[1, 2, 3]], null, () => 0), [[0, 1]]);
  assert.deepEqual(arrange([[1, 2, 3], [4, 5, 6]], [[1, 2, 3]], null, last), [[0], [1]]);
});

test('mesa lotada junta vizinhas sem trocar a ordem, e só se adiantar', () => {
  const size = (rows: number[][]) => 60 - rows.length * 10;
  assert.deepEqual(compact([[0], [1], [2, 3], [4]], size, 40), [[0, 1], [2, 3, 4]]);
  assert.deepEqual(compact([[0], [1]], size, 40), [[0], [1]]);
  assert.deepEqual(compact([[0], [1]], () => 20, 40), [[0], [1]]);
});
