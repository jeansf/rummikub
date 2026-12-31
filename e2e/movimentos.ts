/** Os movimentos da mesa e da mão, numa partida montada de propósito. Uso: `npm run e2e:movimentos`. */
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const { port } = server.httpServer.address() as { port: number };
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const problems: string[] = [];
const SOL = 0, MATA = 13, MAR = 26, FLOR = 39, OUTRA = 52, CORINGA = 104;
const run = (suit: number, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => suit + a + i - 1);

async function open(hand: number[], table: number[][], viewport = { width: 1200, height: 760 }, hasTouch = false, opened = true) {
  const used = new Set([...hand, ...table.flat()]);
  const rest = Array.from({ length: 106 }, (_, i) => i).filter((t) => !used.has(t));
  const game = {
    options: { deal: 14, open: 30 }, table, pool: rest.slice(14), turn: 0, starter: 0, round: 1, serial: 5, passes: 0, last: null, over: null,
    players: [{ hand, opened, score: 0 }, { hand: rest.slice(0, 14), opened: true, score: 0 }],
  };
  const page = await (await browser.newContext({ viewport, hasTouch })).newPage();
  page.on('pageerror', (e) => problems.push(String(e.stack)));
  await page.addInitScript((g) => {
    if (sessionStorage.getItem('papel')) return;
    sessionStorage.setItem('eu', 'eu');
    sessionStorage.setItem('papel', JSON.stringify({ kind: 'solo', code: '' }));
    sessionStorage.setItem('mesa', JSON.stringify({ code: '', seats: [{ key: 'eu', name: 'Jean', bot: null }, { key: 'b', name: 'Lina', bot: 1 }], options: { open: 30, clock: 0, hints: true }, game: g }));
  }, game);
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForSelector('.game.mine');
  await still(page);
  return page;
}
const still = (p: Page) => p.waitForFunction(() => !document.getAnimations().some((a) => (a.effect as KeyframeEffect).target instanceof HTMLButtonElement && a.playState === 'running'));
/** Na ordem da partida, que não é a da tela. */
const sets = (p: Page) => p.locator('.set').evaluateAll((els) => els.sort((a, b) => Number((a as HTMLElement).dataset.index) - Number((b as HTMLElement).dataset.index)).map((s) => [...s.querySelectorAll<HTMLElement>('.tile')].map((t) => Number(t.dataset.id))));
/** O primeiro número de cada conjunto, fileira por fileira. */
const lines = (p: Page) => p.locator('.line').evaluateAll((els) => els.map((l) => [...l.querySelectorAll('.set')].map((s) => Number(s.querySelector<HTMLElement>('.tile')!.dataset.id))));
const grip = async (p: Page, first: number) => {
  const r = (await p.locator(`.set:has(${tile(first).replace('.game ', '')})`).boundingBox())!;
  return { x: r.x + r.width / 2, y: r.y + r.height - 5 };
};
const middle = async (p: Page, sel: string) => {
  const r = (await p.locator(sel).boundingBox())!;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
async function drag(p: Page, from: string | { x: number; y: number }, to: string | { x: number; y: number }, shot = '') {
  await still(p);
  const a = typeof from === 'string' ? await middle(p, from) : from;
  const b = typeof to === 'string' ? await middle(p, to) : to;
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(b.x, b.y, { steps: 12 });
  if (shot && process.env.SHOTS) {
    await p.waitForTimeout(350);
    await p.screenshot({ path: `${process.env.SHOTS}/${shot}.png` });
  }
  await p.mouse.up();
  await still(p);
}
const tile = (t: number) => `.game .tile[data-id="${t}"]`;
const ok = (what: string) => console.log(`ok   ${what}`);

try {
  const hand = [SOL + 6, FLOR + 8, MATA + 0, ...run(FLOR, 1, 3), MAR + 10, CORINGA, MATA + 6, SOL + 12, MAR + 1, FLOR + 11];
  const trio = [SOL + 8, MATA + 8, MAR + 8];
  const p = await open(hand, [run(SOL, 4, 6), trio, run(MAR, 4, 8)]);

  await drag(p, tile(SOL + 6), tile(SOL + 5), 'arrastando');
  assert.deepEqual((await sets(p))[0], run(SOL, 4, 7));
  ok('arrastar para a sequência encaixa na ponta certa');

  await drag(p, tile(MATA + 0), tile(MATA + 8));
  assert.deepEqual((await sets(p)).slice(1, 3), [trio, [MATA + 0]]);
  ok('o que não combina fica ao lado e o conjunto continua pronto');

  await p.click('text=Desfazer');
  await p.locator(tile(FLOR + 8)).dblclick();
  await still(p);
  assert.deepEqual((await sets(p))[1], [...trio, FLOR + 8]);
  ok('dois toques levam a pedra para onde encaixa');
  await p.locator(tile(FLOR + 0)).dblclick();
  await still(p);
  assert.deepEqual((await sets(p)).at(-1), run(FLOR, 1, 3));
  ok('dois toques baixam a combinação pronta');

  // Tira o 6 do meio de 4-8, e devolve.
  const mesa = (await p.locator('.table').boundingBox())!;
  await drag(p, tile(MAR + 5), { x: mesa.x + mesa.width - 40, y: mesa.y + mesa.height - 30 });
  assert.deepEqual((await sets(p)).slice(2, 4), [run(MAR, 4, 5), run(MAR, 7, 8)]);
  assert(await p.locator('.main').isDisabled());
  await drag(p, tile(MAR + 5), tile(MAR + 4));
  assert((await sets(p)).some((s) => String(s) === String(run(MAR, 4, 8))));
  ok('tirar do meio separa; devolver religa');

  // Pela alça, a combinação vai para outra fileira, para o meio de duas ou para uma nova.
  await still(p);
  const total = (await sets(p)).length;
  const before = JSON.stringify(await sets(p));
  const box = async (k: number) => (await p.locator('.line').nth(k).boundingBox())!;
  const top = await box(0);
  await drag(p, await grip(p, FLOR + 0), { x: top.x + 60, y: top.y + top.height / 2 });
  assert.equal((await lines(p))[0][0], FLOR + 0, 'começo da primeira fileira');
  let count = (await lines(p)).length;
  await drag(p, await grip(p, FLOR + 0), '.new-line', 'fileira-nova');
  assert.deepEqual((await lines(p)).at(-1), [FLOR + 0]);
  assert.equal((await lines(p)).length, count + 1);
  const [one, two] = [await box(0), await box(1)];
  await drag(p, await grip(p, FLOR + 0), { x: one.x + 300, y: (one.y + one.height + two.y) / 2 }, 'entre-fileiras');
  assert.deepEqual((await lines(p))[1], [FLOR + 0]);
  assert.equal((await lines(p)).flat().length, total);
  assert.equal(JSON.stringify(await sets(p)), before, 'arrumar não é jogada');
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/fileiras.png` });
  ok('levar a combinação para outra fileira, para o meio de duas e para uma nova');

  // Pedra da mesa não vai para a mão; a da mão volta.
  await drag(p, tile(SOL + 3), '.rack');
  assert((await sets(p)).flat().includes(SOL + 3));
  await drag(p, tile(SOL + 6), '.rack');
  assert(!(await sets(p)).flat().includes(SOL + 6));
  ok('só volta para a mão o que saiu dela');

  // Arrumar a mão: soltar numa casa vazia deixa a pedra ali, e a jogada não muda isso.
  const shelf = (await p.locator('.shelf').last().boundingBox())!;
  await drag(p, tile(MAR + 10), { x: shelf.x + shelf.width - 40, y: shelf.y + shelf.height / 2 });
  const at = (await p.locator(tile(MAR + 10)).boundingBox())!;
  assert(Math.abs(at.x + at.width / 2 - (shelf.x + shelf.width - 40)) < at.width && at.y > shelf.y - 20);
  await p.click('text=Recomeçar');
  await still(p);
  assert.equal((await p.locator(tile(MAR + 10)).boundingBox())!.x, at.x);
  assert.equal(await p.locator('.rack .tile').count(), hand.length);
  ok('a pedra fica na casa em que foi solta');
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/mao.png` });

  // Fora da vez, e antes de abrir: a mesa continua arrumável, mas as combinações não mudam.
  const w = await open(hand, [run(SOL, 4, 6), trio, run(MAR, 4, 8)]);
  count = (await lines(w)).length;
  await w.click('.main');
  await w.waitForSelector('.game:not(.mine)');
  await still(w);
  await drag(w, await grip(w, SOL + 3), '.new-line');
  assert.deepEqual((await lines(w)).at(-1), [SOL + 3]);
  await w.waitForSelector('.game.mine', { timeout: 15_000 });
  await still(w);
  assert.equal((await lines(w)).findIndex((l) => l.includes(SOL + 3)) > 0, true);
  const kept = await lines(w);
  await w.reload();
  await w.waitForSelector('.game.mine');
  assert.deepEqual(await lines(w), kept);
  ok('arrumar a mesa na vez do outro, e a arrumação fica, até recarregando');

  // Mesa cheia: várias fileiras, tudo dentro da mesa, em cada tamanho de tela.
  const full = [...[0, 1, 2, 3].flatMap((s) => [run(s * 13, 1, 4), run(s * 13, 5, 8), run(s * 13, 9, 13)]), ...[1, 2, 3, 4, 5, 6].map((n) => [0, 1, 2].map((s) => OUTRA + s * 13 + n - 1))];
  for (const [name, viewport, max] of [['pc', { width: 1280, height: 760 }, 18], ['cel', { width: 390, height: 844 }, 12], ['deitado', { width: 844, height: 390 }, 10]] as const) {
    for (const n of [3, 6, max]) {
      const q = await open([104, 105], full.slice(0, n), viewport, name !== 'pc');
      const r = await q.evaluate(() => {
        const m = document.querySelector('.table')!.getBoundingClientRect();
        const all = [...document.querySelectorAll('.set')].map((e) => e.getBoundingClientRect());
        return { full: !!document.querySelector('.table.full'), rows: document.querySelectorAll('.line').length, out: all.filter((b) => b.left < m.left || b.right > m.right || (!document.querySelector('.table.full') && (b.top < m.top || b.bottom > m.bottom))).length, w: document.querySelector('.set .tile')!.getBoundingClientRect().width };
      });
      console.log(`ok   ${name}, ${n} combinações: ${r.rows} fileiras, pedra de ${r.w} px${r.full ? ', com rolagem' : ''}`);
      if (process.env.SHOTS) await q.screenshot({ path: `${process.env.SHOTS}/mesa-${name}-${n}.png` });
      assert(r.out === 0 && (n > 6 || !r.full), JSON.stringify(r));
    }
  }

  // Com o dedo: a pedra sobe um pouco para não ficar escondida, e a página não rola no lugar dela.
  const c = await open(hand, [run(SOL, 4, 6), trio], { width: 390, height: 844 }, true);
  const cdp = await c.context().newCDPSession(c);
  const finger = async (from: string, to: { x: number; y: number }) => {
    const a = await middle(c, from);
    const lift = (await c.locator(from).boundingBox())!.height * 0.6;
    const b = { x: to.x, y: to.y + lift };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let k = 1; k <= 12; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * k) / 12, y: a.y + ((b.y - a.y) * k) / 12 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await still(c);
  };
  await finger(tile(SOL + 6), await middle(c, tile(SOL + 5)));
  assert.deepEqual((await sets(c))[0], run(SOL, 4, 7));
  const spot = await middle(c, tile(MAR + 1));
  await finger(tile(FLOR + 11), spot);
  const landed = await middle(c, tile(FLOR + 11));
  assert(Math.hypot(landed.x - spot.x, landed.y - spot.y) < 4);
  assert.equal(await c.locator('.ghost').count(), 0);
  ok('arrastar com o dedo, para a mesa e dentro da mão');

  // Encostar já combina: ninguém precisa acertar o meio da combinação.
  const near = async (q: Page, moved: number, next: number, side: 1 | -1, away = 4) => {
    await still(q);
    const r = (await q.locator(`.set:has(${tile(next).replace('.game ', '')})`).boundingBox())!;
    const m = (await q.locator(tile(moved)).boundingBox())!;
    const y = r.y + r.height / 2 - 3;
    await drag(q, tile(moved), { x: side > 0 ? r.x + r.width + away + m.width / 2 : r.x - away - m.width / 2, y });
  };
  const joined = async (q: Page, tiles: number[]) => (await sets(q)).some((x) => String([...x].sort((a, b) => a - b)) === String(tiles));
  const e = await open([SOL + 6, SOL + 2, FLOR + 3, FLOR + 4, FLOR + 5, MAR + 0, MATA + 0, SOL + 0], [run(SOL, 4, 6), trio]);
  await near(e, SOL + 6, SOL + 5, 1);
  await near(e, SOL + 2, SOL + 5, -1);
  assert(await joined(e, run(SOL, 3, 7)), 'encostar dos dois lados');
  ok('encostar a pedra de um lado ou do outro da combinação já encaixa');

  // Uma por uma na mesa, em lugares separados, e depois juntas.
  const free = (await e.locator('.table').boundingBox())!;
  const loose = async (t: number) => {
    await drag(e, tile(t), { x: free.x + 60, y: free.y + free.height - 26 });
    assert(await joined(e, [t]), 'solta');
  };
  await loose(FLOR + 3);
  await loose(FLOR + 4);
  await near(e, FLOR + 4, FLOR + 3, 1);
  assert(await joined(e, run(FLOR, 4, 5)), 'duas soltas viram par');
  await loose(FLOR + 5);
  await near(e, FLOR + 5, FLOR + 4, 1);
  assert(await joined(e, run(FLOR, 4, 6)));
  ok('pedras soltas na mesa se juntam, mesmo antes de a combinação valer');

  // A combinação inteira, chegando pela esquerda: vale o que está encostando, não a primeira pedra.
  const g = await open([104], [run(SOL, 1, 3), run(SOL, 4, 6), trio]);
  await still(g);
  await drag(g, await grip(g, SOL + 0), '.new-line');
  assert.equal((await sets(g)).length, 3, 'só mudou de lugar');
  const now = (await g.locator(`.set:has(${tile(SOL + 3).replace('.game ', '')})`).boundingBox())!;
  const hold = await grip(g, SOL + 0);
  await drag(g, hold, { x: now.x - 45, y: now.y + now.height / 2 });
  assert(await joined(g, run(SOL, 1, 6)));
  ok('uma combinação encostada em outra vira uma só');

  // Juntar as duas deixa uma combinação a menos: a que vinha depois na fileira não pode atrapalhar.
  const v = await open([104, 105], [run(SOL, 1, 3), run(SOL, 4, 6), run(MAR, 1, 3), trio]);
  await still(v);
  const goal = (await v.locator(`.set:has(${tile(MAR + 0).replace('.game ', '')})`).boundingBox())!;
  await drag(v, await grip(v, SOL + 3), { x: goal.x - 4, y: goal.y + goal.height / 2 });
  await drag(v, await grip(v, SOL + 0), tile(SOL + 4));
  assert(await joined(v, run(SOL, 1, 6)));
  assert.equal(await v.locator('.held').count(), 0);
  await drag(v, tile(104), tile(MAR + 8));
  assert.equal(await v.locator('.held').count(), 0);
  ok('juntar combinações vizinhas não deixa pedra apagada');

  // Antes de abrir o jogo, explica em vez de largar a pedra solta.
  const f = await open([SOL + 6, MATA + 3], [run(SOL, 4, 6), trio], undefined, false, false);
  await drag(f, tile(SOL + 6), tile(SOL + 5));
  await f.waitForSelector('.toast >> text=Primeiro abra o jogo');
  assert.equal(await f.locator('.rack .tile').count(), 2);
  ok('antes de abrir, a pedra volta para a mão com a explicação');

  // Mesa lotada no celular: o que foi solto fica à vista, mesmo com rolagem.
  const small = { width: 360, height: 640 };
  for (const n of [9, 12, 15]) {
    const z = await open([OUTRA + MAR + 12, OUTRA + SOL + 12, 104, 105], full.slice(0, n), small);
    for (const [t, where] of [[104, 'fim'], [105, 'fim'], [OUTRA + MAR + 12, 'meio']] as const) {
      await still(z);
      const m = (await z.locator('.table').boundingBox())!;
      await drag(z, tile(t), { x: m.x + m.width / 2 + 7, y: where === 'fim' ? m.y + m.height - 12 : m.y + m.height / 2 });
      const r = (await z.locator(tile(t)).boundingBox())!;
      assert(r.y >= m.y - 1 && r.y + r.height <= m.y + m.height + 1, `${n} combinações: a pedra ${t} ficou fora da vista (${r.y} em ${m.y}-${m.y + m.height})`);
    }
  }
  ok('com a mesa lotada, a pedra solta continua à vista');
  assert.equal(await e.evaluate(() => String(getSelection())), '', 'arrastar não seleciona texto');

  // Mãos grandes, em telas de todo tamanho: até três prateleiras, tudo dentro da tela.
  const big = Array.from({ length: 28 }, (_, i) => (i * 37) % 104);
  for (const [name, viewport] of [['pc', { width: 1280, height: 760 }], ['cel', { width: 390, height: 844 }], ['deitado', { width: 844, height: 390 }]] as const) {
    const free = Array.from({ length: 104 }, (_, i) => i).filter((t) => !big.includes(t));
    const mesaCheia = [run(SOL, 1, 13), run(MAR + OUTRA, 1, 13)].map((s) => s.filter((t) => free.includes(t))).filter((s) => s.length);
    for (const [n, h] of [[14, big.slice(0, 14)], [28, big]] as const) {
      const q = await open([...h], mesaCheia.slice(0, 1), viewport, name !== 'pc');
      for (const order of ['Combinações', 'Naipe', 'Número']) {
        if (await q.locator('.sorts').isVisible()) await q.click(`.sorts >> text=${order}`);
        await still(q);
        const { rows, out, small, over } = await q.evaluate(() => {
          const r = [...document.querySelectorAll('.rack .tile')].map((e) => e.getBoundingClientRect());
          return {
            rows: new Set(r.map((b) => Math.round(b.top))).size,
            out: r.filter((b) => b.left < 0 || b.right > innerWidth || b.bottom > innerHeight).length,
            small: Math.min(...r.map((b) => b.width)),
            over: r.some((a, i) => r.some((b, j) => i < j && Math.abs(a.left - b.left) < a.width - 1 && Math.abs(a.top - b.top) < a.height - 1)),
          };
        });
        assert(rows <= 3 && out === 0 && !over, `${name} ${n} ${order}: ${JSON.stringify({ rows, out, over })}`);
        console.log(`ok   ${name}, ${n} pedras por ${order.toLowerCase()}: ${rows} fileiras, pedra de ${Math.round(small)} px`);
        if (process.env.SHOTS && order !== 'Número') await q.screenshot({ path: `${process.env.SHOTS}/${name}-${n}-${order[0]}.png` });
      }
    }
  }
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
  await server.close();
}
