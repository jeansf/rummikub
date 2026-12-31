import { dialog, h } from './dom.ts';
import type { Tile } from './engine.ts';
import type { Options } from './room.ts';
import { tilePicture } from './tile.ts';

const [SOL, MATA, MAR, FLOR] = [0, 1, 2, 3];
const CURINGA = 104;
const t = (suit: number, n: number): Tile => suit * 13 + n - 1;
const run = (suit: number, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => t(suit, a + i));

const p = (text: string) => h('p', {}, text);
const row = (tiles: Tile[]) => h('div', { class: 'sample' }, ...tiles.map(tilePicture));
/** Exemplo com pedras: `good` diz se vale. */
const example = (good: boolean, tiles: Tile[], text: string) =>
  h('li', { class: good ? 'good' : 'bad' }, h('span', { class: 'verdict' }, good ? 'Vale' : 'Não vale'), row(tiles), h('small', {}, text));
const examples = (...items: Node[]) => h('ul', { class: 'examples' }, ...items);
const part = (title: string, ...body: Node[]) => h('section', {}, h('h3', {}, title), ...body);
const steps = (...items: [string, string][]) => h('ol', { class: 'steps' }, ...items.map(([title, text]) => h('li', {}, h('div', {}, h('b', {}, title), p(text)))));
const pairs = (...items: [string, string][]) => h('dl', { class: 'gestures' }, ...items.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));

type Rules = Pick<Options, 'open' | 'clock' | 'hints'>;

const goal = () => [
  part('Fique sem pedras antes dos outros', p('Cada pessoa começa com 14 pedras. Na sua vez, você baixa combinações na mesa ou compra uma pedra. Quem baixar a última ganha a rodada.')),
  part('As pedras',
    p('São 106: números de 1 a 13 em quatro naipes, cada pedra repetida duas vezes, e dois curingas.'),
    h('ul', { class: 'suits' }, ...['Sol', 'Mata', 'Mar', 'Flor'].map((name, s) => h('li', {}, tilePicture(t(s, 7)), name)), h('li', {}, tilePicture(CURINGA), 'Curinga'))),
];

const combos = () => [
  part('Sequência', p('Três ou mais números seguidos, do mesmo naipe.'), examples(
    example(true, run(MAR, 4, 7), 'Quatro seguidas do Mar'),
    example(false, [t(SOL, 12), t(SOL, 13), t(SOL, 1)], 'O 13 não se liga ao 1'))),
  part('Trinca e quadra', p('O mesmo número, em três ou quatro naipes diferentes.'), examples(
    example(true, [t(SOL, 9), t(MATA, 9), t(FLOR, 9)], 'Três naipes'),
    example(false, [t(SOL, 9), t(MATA, 9), t(MATA, 9)], 'Mata aparece duas vezes'))),
  part('Curinga', p('Fica no lugar de qualquer pedra. Na mesa, pode ser trocado de lugar, mas não volta para a mão de ninguém.'), examples(
    example(true, [t(MATA, 11), CURINGA, t(MATA, 13)], 'Aqui ele é o 12 da Mata'))),
];

const turn = (rules?: Rules) => {
  const clock = rules?.clock;
  return [
    steps(
      ['Baixe ou compre', 'Baixe pelo menos uma pedra da mão. Se não der ou não quiser, compre uma do monte e a vez passa.'],
      ['Monte à vontade', 'Enquanto não confirmar, você pode desfazer cada movimento ou recomeçar a jogada.'],
      ['Confirme', 'Todas as combinações da mesa precisam estar completas. O botão só acende quando estiver tudo certo.'],
    ),
    clock === 0
      ? part('Sem relógio', p('Nesta partida não há limite de tempo por jogada.'))
      : part(clock ? `${clock} segundos por jogada` : 'Se o tempo acabar', p('Quando o tempo acaba, vale o que estiver montado. Se a mesa não estiver completa, ela volta como era e você compra uma pedra.')),
  ];
};

const opening = (rules?: Rules) => {
  const open = rules?.open ?? 30;
  return [
    open
      ? part(`A primeira baixa soma ${open} pontos`,
        p(`Sua primeira jogada na mesa usa só pedras da sua mão e precisa somar ${open} pontos ou mais${rules ? '' : '. Quem cria a sala pode mudar esse valor'}. Cada pedra vale o seu número, e o curinga, o número que representa.`),
        ...(open === 30 ? [examples(example(true, [t(SOL, 10), t(MAR, 10), t(FLOR, 10)], '10 + 10 + 10 = 30'), example(false, run(MATA, 4, 6), '4 + 5 + 6 = 15, ainda faltam 15'))] : []),
        p('Dá para somar mais de uma combinação na mesma jogada.'))
      : part('A primeira baixa é livre', p('Nesta sala não há mínimo de pontos, mas a primeira jogada usa só pedras da sua mão.')),
    part('Depois disso, a mesa é de todos',
      p('Complete, divida e remonte qualquer combinação. Só não pode levar pedra da mesa para a mão. Exemplo: você tem o 7 do Sol e o 7 da Flor.'),
      h('div', { class: 'before-after' },
        h('div', {}, h('small', {}, 'Antes'), row(run(MAR, 4, 7))),
        h('div', {}, h('small', {}, 'Depois: o 7 do Mar sai e forma a trinca'), h('div', { class: 'two' }, row(run(MAR, 4, 6)), row([t(SOL, 7), t(MAR, 7), t(FLOR, 7)]))))),
  ];
};

const moves = (rules?: Rules) => [
  part('Pedras', pairs(
    ['Arrastar', 'Leva a pedra para uma combinação, para um espaço vazio da mesa ou para outra casa da mão.'],
    ['Tocar e tocar', 'Escolha uma ou mais pedras e depois toque no destino.'],
    ['Dois toques na mão', 'A pedra vai para onde encaixa, ou baixa a combinação pronta de que faz parte.'],
    ['Tocar no monte', 'Compra uma pedra e passa a vez, como o botão.'])),
  part('Combinações da mesa', pairs(
    ['Puxar pela alça', 'O risquinho embaixo leva a combinação inteira: para outra fileira, para o meio de duas ou para “Nova fileira”.'],
    ['Dois toques na mesa', 'Escolhe a combinação inteira.'],
    ['Quando arrumar', 'As fileiras são só da sua tela: dá para organizar até na vez dos outros.'])),
  part('O que as cores dizem', h('ul', { class: 'signs' },
    h('li', {}, h('i', { class: 'sign broken' }), 'Combinação por terminar'),
    ...(rules && !rules.hints ? [] : [
      h('li', {}, h('i', { class: 'sign can' }), 'A pedra que você segura encaixa aqui'),
      h('li', {}, h('i', { class: 'sign ready' }), 'Na mão: combinação pronta para baixar'),
    ]))),
  part('Sua mão', p('Arrume por combinações, naipe ou número com os botões de baixo. Se preferir do seu jeito, arraste: a pedra fica na casa em que você soltar.')),
];

const score = () => [
  part('No fim da rodada', p('Quem perdeu desconta o que sobrou na mão. Cada pedra vale o seu número e o curinga vale 30. Quem ganhou recebe a soma.'),
    h('table', { class: 'tally' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Exemplo'), h('th', {}, 'Sobrou na mão'), h('th', {}, 'Pontos'))),
      h('tbody', {}, ...([['Ana', [], '+43'], ['Bia', [t(MAR, 8), t(FLOR, 5)], '-13'], ['Caio', [CURINGA], '-30']] as [string, Tile[], string][]).map(([name, tiles, points]) =>
        h('tr', {}, h('td', {}, name), h('td', {}, tiles.length ? row(tiles) : 'nada, ganhou'), h('td', {}, points)))))),
  part('Se o monte acabar', p('O jogo continua enquanto alguém baixar. Quando todos passarem em seguida, ganha quem tiver menos pontos na mão, e cada um perde só a diferença para essa pessoa.')),
  part('Próximas rodadas', p('Os pontos se somam de uma rodada para a outra, e quem começa muda a cada vez.')),
];

/** `rules` são as da sala, para o texto falar do jogo que está na tela. */
export function showRules(rules?: Rules) {
  const tabs: [string, Node[]][] = [['Objetivo', goal()], ['Combinações', combos()], ['Sua vez', turn(rules)], ['Abertura', opening(rules)], ['Movimentos', moves(rules)], ['Pontos', score()]];
  const pages = tabs.map(([, body], i) => h('div', { class: 'page', id: `regra-${i}`, role: 'tabpanel', 'aria-labelledby': `aba-${i}`, tabIndex: 0 }, ...body));
  const buttons = tabs.map(([name], i) => h('button', { id: `aba-${i}`, type: 'button', role: 'tab', 'aria-controls': `regra-${i}`, onclick: () => open(i) }, name));
  const next = h('button', { class: 'primary', onclick: () => (at === tabs.length - 1 ? box.close() : open(at + 1, true)) });
  const back = h('button', { onclick: () => open(at - 1, true) }, 'Voltar');
  let at = 0;
  const open = (i: number, focus = false) => {
    at = i;
    pages.forEach((el, k) => (el.hidden = k !== i));
    buttons.forEach((el, k) => {
      el.setAttribute('aria-selected', String(k === i));
      el.tabIndex = k === i ? 0 : -1;
    });
    pages[i].scrollTop = 0;
    back.style.visibility = i ? 'visible' : 'hidden';
    next.textContent = i === tabs.length - 1 ? 'Entendi' : `Próximo: ${tabs[i + 1][0]}`;
    buttons[i].scrollIntoView?.({ block: 'nearest', inline: 'center' });
    if (focus) pages[i].focus({ preventScroll: true });
  };
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Partes das regras', onkeydown: (e: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    open((to + tabs.length) % tabs.length);
    buttons[at].focus();
  } }, ...buttons);
  const box = dialog('Como jogar', h('div', { class: 'rules' }, list, ...pages), [back, next]);
  box.classList.add('guide');
  box.querySelector('h2')!.after(h('button', { class: 'link close', 'aria-label': 'Fechar', onclick: () => box.close() }, 'Fechar'));
  open(0);
}
