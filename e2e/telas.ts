/**
 * Fotos do jogo em cada tamanho de tela, para olhar o visual. Falha se algo vazar para o lado.
 *
 * Uso: `npm run e2e:telas`, com `SHOTS=pasta` para guardar as fotos.
 */
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const address = server.httpServer.address();
const site = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : ''}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const problems: string[] = [];
const SIZES = { pc: [1366, 768], estreito: [1024, 700], cel: [390, 844], pequeno: [360, 640], deitado: [844, 390] } as const;

try {
  await Promise.all(Object.entries(SIZES).map(async ([name, [width, height]]) => { for (const rivals of [1, 3]) {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.on('pageerror', (e) => problems.push(String(e.stack)));
    const shot = async (what: string) => {
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${rivals}-${what}.png` });
    };
    /** O que passa da borda da tela ou do próprio lugar. */
    const inside = async (p: Page, sel: string) => {
      const out = await p.locator(sel).evaluateAll((els) => els.filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1);
      }).map((e) => `${e.className} ${JSON.stringify(e.getBoundingClientRect())}`));
      assert.deepEqual(out, [], `${name}: fora da tela`);
    };
    await page.addInitScript((n) => {
      localStorage.setItem('rivais', String(n));
      localStorage.setItem('bicho', '0');
      localStorage.setItem('nome', 'Jean');
    }, rivals);
    await page.goto(site);
    await page.waitForSelector('.home');
    if (rivals === 1) await shot('inicio');
    await page.click('text=Jogar contra o computador');
    await page.waitForSelector('.game');
    let bubbles = 0;
    for (let turn = 0; turn < 60 && !(await page.locator('dialog .ranking').count()); turn++) {
      await page.waitForSelector('.game.mine .main:not(:disabled), dialog .ranking', { timeout: 30_000 });
      if (await page.locator('dialog .ranking').count()) break;
      if (turn === 0) await shot('vez');
      await page.waitForTimeout(turn < 8 ? 700 : 0);
      await inside(page, '.plaque, .pool, nav button, .tools button, .status, .rack .tile, .sorts button');
      if (turn === 7) await shot('mesa');
      if (await page.locator('dialog .ranking').count()) break;
      await page.click('text=Dica');
      await page.waitForTimeout(turn < 8 ? 300 : 0);
      if (turn === 7) await shot('jogada');
      // Metade das compras pelo monte, metade pelo botão.
      if (turn % 2 && (await page.locator('.pool.ready').count())) await page.click('.pool');
      else await page.click('.main');
      if (await page.locator('.bubble:not([hidden])').first().waitFor({ timeout: 2500 }).then(() => true, () => false)) {
        if (!bubbles++) {
          await page.waitForTimeout(350);
          await inside(page, '.bubble');
          await shot('balao');
        }
      }
    }
    await page.waitForSelector('dialog .ranking', { timeout: 30_000 });
    assert(bubbles > 0, 'ninguém comentou nada');
    await page.waitForTimeout(900);
    await shot('fim');
    console.log(`ok   ${name}, ${rivals} adversário(s)`);
    await page.context().close();
  } }));
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
  await server.close();
}
