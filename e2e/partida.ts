/**
 * Duas pessoas numa sala, em navegadores separados: convite, mão escondida, arrastar, desfazer, queda e
 * volta de cada lado, e a rodada até o fim. O serviço que apresenta os navegadores é imitado aqui; a
 * ligação entre eles é WebRTC de verdade. Com `REAL=1`, usa também o serviço de verdade.
 *
 * Uso: `npm run e2e`. `CHROME=caminho` escolhe o navegador e `SITE=endereço` testa uma página publicada.
 */
import assert from 'node:assert/strict';
import { chromium, type Page, type WebSocketRoute } from 'playwright';
import { preview } from 'vite';

const server = process.env.SITE ? null : await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const address = server?.httpServer.address();
const site = process.env.SITE ?? `http://127.0.0.1:${typeof address === 'object' && address ? address.port : ''}/`;
// Sem servidor de nomes local (mDNS), duas abas da mesma máquina não se achariam.
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
const problems: string[] = [];

/** O mesmo que o PeerServer faz: um endereço por ligação e recados de um para outro. */
const book = new Map<string, WebSocketRoute>();
function broker(ws: WebSocketRoute) {
  const id = new URL(ws.url()).searchParams.get('id')!;
  if (book.has(id)) {
    ws.send(JSON.stringify({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } }));
    return void ws.close();
  }
  book.set(id, ws);
  ws.send(JSON.stringify({ type: 'OPEN' }));
  ws.onClose(() => void (book.get(id) === ws && book.delete(id)));
  ws.onMessage((raw) => {
    const m = JSON.parse(String(raw)) as { type: string; dst: string };
    if (m.type === 'HEARTBEAT') return;
    const to = book.get(m.dst);
    if (to) to.send(JSON.stringify({ ...m, src: id }));
    else if (m.type !== 'LEAVE') ws.send(JSON.stringify({ type: 'EXPIRE', src: m.dst, dst: id }));
  });
}

async function person(path = '') {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 760 } })).newPage();
  if (!process.env.REAL) await page.routeWebSocket(/peerjs/, broker);
  page.on('pageerror', (e) => problems.push(String(e.stack)));
  await page.goto(site + path);
  await page.waitForSelector('.home');
  return page;
}
const ok = (what: string) => console.log(`ok   ${what}`);
const mine = (p: Page) => p.locator('.game.mine').count();
const ids = (p: Page, where: string) => p.locator(`${where} .tile[data-id]`).evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.id)));
/** Espera as pedras pousarem: no meio da animação elas não estão onde vão ficar. */
const settled = (p: Page) => p.waitForFunction(() => !document.querySelector('.game')!.getAnimations({ subtree: true }).some((a) => (a.effect as KeyframeEffect).target instanceof HTMLButtonElement && a.playState === 'running'));
const turnOf = async (people: Page[]) => {
  for (let i = 0; i < 200; i++) {
    for (const p of people) if ((await mine(p)) && (await p.locator('.main:not(:disabled)').count())) return p;
    await people[0].waitForTimeout(50);
  }
  throw new Error('ninguém tem a vez');
};

try {
  const ana = await person();
  await ana.fill('#nome', 'Ana');
  await ana.click('text=Criar uma sala');
  await ana.waitForSelector('.lobby', { timeout: 20_000 });
  const code = new URL(ana.url()).hash;
  assert.match(code, /^#[A-Z]{4}$/);
  const bia = await person(code);
  await bia.fill('#nome', '<b>Bia</b>');
  await bia.click('text=Entrar na sala');
  await bia.waitForSelector('.lobby', { timeout: 30_000 });
  await ana.waitForSelector('.seat >> text=<b>Bia</b>');
  ok('entrar pelo link, com o nome tratado como texto');

  await ana.click('text=Sem limite');
  await ana.click('text=Começar a partida');
  await Promise.all([ana, bia].map((p) => p.waitForSelector('.game')));
  const [a, b] = [await ids(ana, '.rack'), await ids(bia, '.rack')];
  assert.equal(new Set([...a, ...b]).size, 28, 'mãos de 14 sem repetição');
  ok('distribuir 14 para cada um');

  // Arrastar uma pedra para a mesa: o outro vê; o botão não confirma jogada inválida; desfazer devolve.
  let now = await turnOf([ana, bia]);
  let other = now === ana ? bia : ana;
  await settled(now);
  const stone = now.locator('.rack .tile').first();
  const from = (await stone.boundingBox())!;
  const mesa = (await now.locator('.table').boundingBox())!;
  await now.mouse.move(from.x + 10, from.y + 10);
  await now.mouse.down();
  await now.mouse.move(mesa.x + 200, mesa.y + 90, { steps: 6 });
  await now.mouse.up();
  await now.waitForSelector('.set.broken .tile');
  await other.waitForSelector('.set.broken .tile');
  assert(await now.locator('.main').isDisabled());
  // Outra pelo toque: escolher na mão e tocar no conjunto.
  await settled(now);
  await now.locator('.rack .tile').first().click();
  await now.locator('.set .tile').first().click();
  assert.equal((await ids(now, '.table')).length, 2);
  await now.click('text=Recomeçar');
  assert.equal((await ids(now, '.rack')).length, 14);
  await other.waitForFunction(() => !document.querySelector('.table .tile'));
  ok('arrastar, tocar, ver a jogada do outro e recomeçar');

  await now.click('text=Comprar pedra');
  await other.waitForSelector('.game.mine');
  assert.equal((await ids(now, '.rack')).length, 15);
  ok('comprar passa a vez');

  // Cada lado recarrega a página e volta à mesma mão.
  for (const [who, p] of [['convidada', bia], ['dona da sala', ana]] as const) {
    const hand = (await ids(p, '.rack')).sort();
    await p.reload();
    await p.waitForSelector('.game', { timeout: 60_000 });
    assert.deepEqual((await ids(p, '.rack')).sort(), hand);
    await Promise.all([ana, bia].map((q) => q.waitForFunction(() => !document.querySelector('.offline') && document.querySelector<HTMLElement>('.veil')!.hidden, null, { timeout: 60_000 })));
    ok(`${who} recarrega e volta`);
  }

  let turns = 0;
  while (!(await ana.locator('dialog .ranking').count())) {
    assert(turns++ < 200, 'rodada sem fim');
    now = await turnOf([ana, bia]).catch(async (e) => {
      if (await ana.locator('dialog .ranking').count()) return ana;
      throw e;
    });
    if (await ana.locator('dialog .ranking').count()) break;
    other = now === ana ? bia : ana;
    await now.click('text=Dica');
    await now.click('.main');
    await now.waitForFunction(() => !document.querySelector('.game.mine') || document.querySelector('dialog'));
    if (await now.locator('.status', { hasText: 'Fim da rodada' }).count()) await ana.waitForSelector('dialog .ranking');
  }
  await bia.waitForSelector('dialog .ranking');
  assert.deepEqual((await ids(ana, '.table')).sort(), (await ids(bia, '.table')).sort());
  ok(`rodada até o fim em ${turns} jogadas, com a mesma mesa dos dois lados`);
  if (process.env.SHOT) await ana.screenshot({ path: process.env.SHOT });

  await ana.click('text=Próxima rodada');
  await bia.waitForSelector('text=Rodada 2');
  assert.equal((await ids(bia, '.rack')).length, 14);
  ok('próxima rodada');

  await bia.click('nav button[title="Sair"]');
  await bia.click('dialog >> text="Sair"');
  await bia.waitForSelector('.home');
  await ana.waitForFunction(() => !document.querySelector('.offline'));
  assert.deepEqual(problems, []);
  ok('sair sem erros na página');
} finally {
  await browser.close();
  await server?.close();
}
