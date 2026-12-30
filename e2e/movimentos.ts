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

async function open(hand: number[], table: number[][], viewport = { width: 1200, height: 760 }, hasTouch = false) {
  const used = new Set([...hand, ...table.flat()]);
  const rest = Array.from({ length: 106 }, (_, i) => i).filter((t) => !used.has(t));
  const game = {
    options: { deal: 14, open: 30 }, table, pool: rest.slice(14), turn: 0, starter: 0, round: 1, serial: 5, passes: 0, last: null, over: null,
    players: [{ hand, opened: true, score: 0 }, { hand: rest.slice(0, 14), opened: true, score: 0 }],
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
const sets = (p: Page) => p.locator('.set').evaluateAll((els) => els.map((s) => [...s.querySelectorAll<HTMLElement>('.tile')].map((t) => Number(t.dataset.id))));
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

  // O conjunto inteiro pela alça.
  await still(p);
  const last = (await p.locator('.set').last().boundingBox())!;
  const first = (await p.locator('.set').first().boundingBox())!;
  await drag(p, { x: last.x + last.width / 2, y: last.y + last.height - 5 }, { x: first.x - 40, y: first.y + first.height / 2 });
  assert.deepEqual((await sets(p))[0], run(FLOR, 1, 3));
  ok('a alça leva o conjunto inteiro para onde foi solto');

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
