/**
 * Arrasta pedras e combinações ao acaso, com mouse e com o dedo, e confere depois de cada gesto que nenhuma
 * pedra sumiu: todas na página, opacas, dentro da mesa ou da mão e sem outra por cima.
 *
 * Uso: `npm run e2e:acaso`. `SEMENTE=n` repete uma sequência e `GESTOS=n` muda quantos são.
 */
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const { port } = server.httpServer.address() as { port: number };
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const STEPS = Number(process.env.GESTOS ?? 70);
const failures: string[] = [];

function dice(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}
const run = (suit: number, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => suit * 13 + a + i - 1);
const FEW = [run(0, 1, 4), run(1, 5, 8), run(2, 9, 13), run(3, 3, 6), [52 + 8, 52 + 21, 52 + 34], [52 + 10, 52 + 23, 52 + 36], [52 + 2, 52 + 15, 52 + 28, 52 + 41]];

const MORE = [run(0, 5, 8), run(1, 9, 12), run(2, 1, 4), run(3, 7, 10), run(0, 10, 12), run(2, 5, 8)];

/** O que há de errado com as pedras na tela. */
const check = (p: Page) => p.evaluate(() => {
  const bad: string[] = [];
  const table = document.querySelector('.table')!;
  const scrolls = table.classList.contains('full');
  const seen: number[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('.game .tile[data-id]')) {
    const id = Number(el.dataset.id);
    seen.push(id);
    const home = el.closest('.table, .rack')!;
    const r = el.getBoundingClientRect();
    const h = home.getBoundingClientRect();
    if (Number(getComputedStyle(el).opacity) < 1 && !el.closest('.locked')) bad.push(`${id} apagada`);
    if (r.width < 10) bad.push(`${id} sem tamanho`);
    if (scrolls && home === table) {
      if (r.left < h.left || r.right > h.right) bad.push(`${id} fora da mesa`);
      continue;
    }
    if (r.left < h.left - 1 || r.right > h.right + 1 || r.top < h.top - 1 || r.bottom > h.bottom + 1) bad.push(`${id} fora do lugar ${JSON.stringify(r)}`);
    const over = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest<HTMLElement>('.tile');
    if (over !== el) bad.push(`${id} coberta por ${over?.dataset.id ?? 'algo'}`);
  }
  if (document.querySelector('.ghost')) bad.push('fantasma esquecido');
  return { bad, seen: seen.sort((a, b) => a - b).join() };
});
const still = (p: Page) => p.waitForFunction(() => !document.getAnimations().some((a) => (a.effect as KeyframeEffect).target instanceof HTMLButtonElement && a.playState === 'running'));

async function play(name: string, viewport: { width: number; height: number }, touch: boolean, seed: number, crowd = false) {
  const TABLE = crowd ? [...FEW, ...MORE] : FEW;
  const opened = seed % 3 > 0;
  const roll = dice(seed);
  const used = new Set(TABLE.flat());
  const rest = Array.from({ length: 106 }, (_, i) => i).filter((t) => !used.has(t)).map((t) => [roll(1e6), t]).sort((a, b) => a[0] - b[0]).map(([, t]) => t);
  const hand = rest.slice(0, 14);
  const game = {
    options: { deal: 14, open: 30 }, table: TABLE, pool: rest.slice(28), turn: 0, starter: 0, round: 1, serial: 5, passes: 0, last: null, over: null,
    players: [{ hand, opened, score: 0 }, { hand: rest.slice(14, 28), opened: true, score: 0 }],
  };
  const page = await (await browser.newContext({ viewport, hasTouch: touch })).newPage();
  page.on('pageerror', (e) => failures.push(`${name}/${seed}: ${e.stack}`));
  await page.addInitScript((g) => {
    if (sessionStorage.getItem('papel')) return;
    sessionStorage.setItem('eu', 'eu');
    sessionStorage.setItem('papel', JSON.stringify({ kind: 'solo', code: '' }));
    sessionStorage.setItem('mesa', JSON.stringify({ code: '', seats: [{ key: 'eu', name: 'Jean', bot: null }, { key: 'b', name: 'Lina', bot: 1 }], options: { open: 30, clock: 0, hints: true }, game: g }));
  }, game);
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForSelector('.game.mine');
  await still(page);
  const cdp = await page.context().newCDPSession(page);
  const finger = (type: string, at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: at ? [at] : [] });
  let whole = (await check(page)).seen;
  for (let step = 0; step < STEPS; step++) {
    if (!(await page.locator('.game.mine').count())) {
      // Passada a vez, a mesa e a mão são outras.
      // Enquanto o outro joga, segura uma pedra ou uma combinação até a mesa mudar.
      const held = await page.locator(roll(2) ? '.rack .tile' : '.set').first().boundingBox().catch(() => null);
      if (held && !touch) {
        await page.mouse.move(held.x + held.width / 2, held.y + held.height - 4);
        await page.mouse.down();
        await page.mouse.move(held.x + 90, held.y + 20, { steps: 4 });
      }
      await page.waitForSelector('.game.mine, dialog .ranking', { timeout: 30_000 });
      if (held && !touch) await page.mouse.up();
      if (await page.locator('dialog .ranking').count()) break;
      await still(page);
      whole = (await check(page)).seen;
    }
    const act = roll(24);
    let what: string;
    if (act === 0 && (await page.locator('.main:not(:disabled)').count())) {
      what = 'confirmar';
      await page.click('.main');
      await page.waitForTimeout(60);
      continue;
    }
    if (act === 1 && (await page.locator('text=Desfazer').isEnabled())) {
      what = 'desfazer';
      await page.click('text=Desfazer');
    } else {
      const tiles = await page.locator('.game .tile[data-id]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { id: Number((e as HTMLElement).dataset.id), x: r.x, y: r.y, w: r.width, h: r.height, hand: !!e.closest('.rack') }; }));
      const sets = await page.locator('.set').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.bottom - 4 }; }));
      const size = page.viewportSize()!;
      const seenOnes = tiles.filter((t) => t.y > 0 && t.y + t.h < size.height);
      const from = roll(4) === 0 ? sets[roll(sets.length)] : (({ x, y, w, h }) => ({ x: x + w * (0.2 + roll(60) / 100), y: y + h * (0.2 + roll(60) / 100) }))(seenOnes[roll(seenOnes.length)]);
      const goal = seenOnes[roll(seenOnes.length)];
      const to = roll(5) === 0 ? { x: roll(size.width), y: roll(size.height) } : { x: goal.x + goal.w * (roll(300) / 100 - 1), y: goal.y + goal.h * (roll(200) / 100 - 0.5) };
      what = `${JSON.stringify(from)} -> ${JSON.stringify(to)}`;
      const n = 3 + roll(5);
      const path = Array.from({ length: n }, (_, k) => ({ x: from.x + ((to.x - from.x) * (k + 1)) / n, y: from.y + ((to.y - from.y) * (k + 1)) / n }));
      // Às vezes sem esperar a animação anterior, como faz quem tem pressa.
      if (touch) {
        await finger('touchStart', from);
        for (const at of path) await finger('touchMove', at);
        await finger('touchEnd');
      } else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        for (const at of path) await page.mouse.move(at.x, at.y);
        await page.mouse.up();
      }
    }
    if (roll(3) === 0) continue;
    await still(page);
    await page.waitForTimeout(20);
    if (!(await page.locator('.game.mine').count())) continue;
    const now = await check(page);
    if (now.seen !== whole) now.bad.push(`pedras mudaram: ${whole} | ${now.seen}`);
    if (now.bad.length) {
      failures.push(`${name}/${seed} gesto ${step} ${what}: ${now.bad.slice(0, 4).join('; ')}`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/acaso-${name}-${seed}-${step}.png` });
      if (failures.length > 12) break;
      whole = now.seen;
    }
  }
  await page.context().close();
}

try {
  const first = Number(process.env.SEMENTE ?? 1);
  for (let seed = first; seed < first + (process.env.SEMENTE ? 1 : 4); seed++) {
    await Promise.all([
      play('pc', { width: 1280, height: 760 }, false, seed),
      play('cel', { width: 390, height: 844 }, true, seed),
      play('deitado', { width: 844, height: 390 }, true, seed),
      play('lotada', { width: 360, height: 640 }, true, seed, true),
      play('pc-lotada', { width: 1024, height: 700 }, false, seed, true),
    ]);
  }
  assert.deepEqual(failures, []);
  console.log('ok   nenhuma pedra sumiu');
} finally {
  await browser.close();
  await server.close();
}
