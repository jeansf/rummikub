import { dialog, h } from './dom.ts';
import { tilePicture } from './tile.ts';

const t = (suit: number, n: number) => suit * 13 + n - 1;
const row = (...tiles: number[]) => h('div', { class: 'sample' }, ...tiles.map(tilePicture));

export function showRules() {
  const p = (text: string) => h('p', {}, text);
  const body = h('div', { class: 'rules' },
    p('Ganha a rodada quem baixar todas as pedras da mão. Cada pessoa começa com 14.'),
    h('h3', {}, 'O que vale na mesa'),
    p('Sequência: três ou mais números seguidos do mesmo naipe. O 13 não se liga ao 1.'),
    row(t(2, 4), t(2, 5), t(2, 6), t(2, 7)),
    p('Trinca ou quadra: o mesmo número em naipes diferentes.'),
    row(t(0, 9), t(1, 9), t(3, 9)),
    p('O curinga entra no lugar de qualquer pedra.'),
    row(t(1, 11), 104, t(1, 13)),
    h('h3', {}, 'A sua vez'),
    p('Baixe pelo menos uma pedra, ou compre uma do monte e passe a vez.'),
    p('A primeira baixa é a abertura: só com pedras da sua mão e somando os pontos combinados na sala (o normal é 30). O curinga soma o número que representa.'),
    p('Depois de abrir, a mesa é de todos: complete, divida e remonte os conjuntos como quiser. No fim da jogada, tudo o que estava na mesa continua nela e todo conjunto precisa estar válido.'),
    p('Se o tempo acabar, vale o que estiver montado. Se a mesa não estiver válida, ela volta como era e você compra uma pedra.'),
    h('h3', {}, 'Como mexer nas pedras'),
    p('Arraste a pedra para um conjunto ou para um espaço vazio da mesa. Ou toque para escolher uma ou mais e toque no destino.'),
    p('Dois toques numa pedra da mão a levam para onde ela encaixa, ou baixam a combinação pronta de que ela faz parte. Dois toques numa pedra da mesa escolhem o conjunto inteiro, que também anda se for arrastado pela alça de baixo.'),
    p('A mesa tem quantas fileiras você quiser: leve uma combinação para outra fileira, para o meio de duas ou para “Nova fileira”. Isso só muda a sua tela, então dá para arrumar a mesa até na vez dos outros.'),
    p('O jogo ordena cada conjunto, divide uma sequência quando entra uma pedra repetida e a religa quando a que faltava volta. O que não combina fica ao lado. Borda rosa tracejada é conjunto por terminar.'),
    p('A mão fica em até três prateleiras. Arrume por combinações, naipe ou número, ou arraste as pedras para a casa que quiser. A base amarela marca as combinações prontas.'),
    h('h3', {}, 'Pontos'),
    p('Quem perde desconta o que sobrou na mão: cada pedra vale o seu número e o curinga vale 30. Quem ganha recebe a soma. Se o monte acabar e ninguém mais jogar, ganha quem tiver menos pontos na mão, e cada um perde só a diferença.'),
  );
  const close = h('button', { class: 'primary', onclick: () => box.close() }, 'Entendi');
  const box = dialog('Como jogar', body, [close]);
}
