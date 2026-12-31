import { h, toast } from './dom.ts';
import { FACES, myFace, portrait } from './faces.ts';
import { showRules } from './rules.ts';
import type { ClientMsg, Options, Snapshot } from './room.ts';
import { MAX_SEATS } from './room.ts';
import { letterTile } from './tile.ts';

const LEVELS = ['Tranquilo', 'Esperto', 'Implacável'];

const wall = () => h('div', { class: 'wall', 'aria-hidden': 'true' }, h('i'), h('b'));
const logo = () => h('h1', { class: 'logo', 'aria-label': 'Cobogó' }, ...[...'COBOGÓ'].map((l, i) => letterTile(l, [3, 0, 2, 1, 3, 0][i])));

function choice<T>(label: string, items: [string, T][], value: T, pick: ((v: T) => void) | null) {
  return h('div', { class: 'choice', role: 'group', 'aria-label': label },
    h('span', {}, label),
    h('div', { class: 'segments' }, ...items.map(([text, v]) =>
      h('button', { type: 'button', class: v === value ? 'on' : '', 'aria-pressed': String(v === value), disabled: !pick, onclick: () => pick?.(v) }, text))));
}

export function home(code: string, go: { create(): void; join(code: string): void; solo(levels: number[]): void }) {
  const name = h('input', { id: 'nome', maxLength: 16, autocomplete: 'nickname', placeholder: 'Seu nome', value: localStorage.getItem('nome') ?? '' });
  const input = h('input', { id: 'codigo', class: 'code', maxLength: 4, autocomplete: 'off', autocapitalize: 'characters', placeholder: 'ABCD', value: code, 'aria-label': 'Código da sala' });
  const named = (f: () => void) => () => {
    const n = name.value.trim();
    if (!n) {
      name.focus();
      return toast('Escreva o seu nome para os outros saberem quem é.');
    }
    localStorage.setItem('nome', n);
    f();
  };
  const join = named(() => {
    const c = input.value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(c)) {
      input.focus();
      return toast('O código da sala tem quatro letras.');
    }
    go.join(c);
  });
  const faces = h('div', { class: 'faces', role: 'group', 'aria-label': 'Seu bicho' });
  const drawFaces = () => faces.replaceChildren(...FACES.map((f, i) => {
    const on = i === myFace();
    return h('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), 'aria-label': f.name, title: f.name, onclick: () => {
      localStorage.setItem('bicho', String(i));
      drawFaces();
      (faces.children[i] as HTMLElement).focus();
    } }, portrait(i, 0, on ? 'happy' : 'calm'));
  }));
  drawFaces();
  let level = Number(localStorage.getItem('nivel') ?? 1);
  let rivals = Number(localStorage.getItem('rivais') ?? 2);
  const training = h('div', { class: 'training' });
  const draw = () => training.replaceChildren(
    choice('Adversários', [['1', 1], ['2', 2], ['3', 3]], rivals, (v) => { rivals = v; draw(); }),
    choice('Nível', LEVELS.map((l, i) => [l, i] as [string, number]), level, (v) => { level = v; draw(); }),
    h('button', { class: 'wide', onclick: () => {
      localStorage.setItem('nivel', String(level));
      localStorage.setItem('rivais', String(rivals));
      if (name.value.trim()) localStorage.setItem('nome', name.value.trim());
      go.solo(Array(rivals).fill(level));
    } }, 'Jogar contra o computador'),
  );
  draw();
  const joinRow = h('form', { class: 'join', onsubmit: (e: Event) => { e.preventDefault(); join(); } },
    input, h('button', { class: code ? 'primary' : '' }, 'Entrar na sala'));
  const create = h('button', { class: `wide ${code ? '' : 'primary'}`, onclick: named(go.create) }, 'Criar uma sala');

  return h('main', { class: 'home' },
    wall(),
    h('section', { class: 'card' },
      logo(),
      h('p', { class: 'lead' }, code ? `Você foi chamado para a sala ${code}.` : 'Junte sequências e trincas, remonte a mesa e fique sem pedras antes dos outros.'),
      h('label', { for: 'nome' }, 'Seu nome e seu bicho'), name, faces,
      ...(code ? [joinRow, create] : [create, joinRow]),
      h('hr'),
      training,
      h('footer', {}, h('button', { class: 'link', onclick: () => showRules() }, 'Como jogar'), h('span', {}, `versão ${__VERSION__}`)),
    ));
}

export function lobby(room: Snapshot, send: (m: ClientMsg) => void, leave: () => void) {
  const host = room.me === 0;
  const link = `${location.origin}${location.pathname}#${room.code}`;
  const invite = async () => {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: 'Cobogó', text: `Vem jogar Cobogó comigo! Sala ${room.code}`, url: link }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(link).then(() => toast('Link copiado.'), () => prompt('Copie o link da sala:', link));
  };
  const seats = Array.from({ length: MAX_SEATS }, (_, i) => {
    const s = room.seats[i];
    if (!s) return h('li', { class: 'seat empty' }, h('i', { class: 'vacant' }, '?'), h('span', {}, 'Lugar livre'));
    return h('li', { class: `seat p${i}${s.online ? '' : ' offline'}` },
      portrait(s.face, i, s.online ? 'calm' : 'sad'),
      h('span', {}, s.name, h('small', {}, s.bot ? 'computador' : i === room.me ? 'você' : s.host ? 'criou a sala' : s.online ? 'na sala' : 'sem ligação')),
      i === room.me && h('button', { class: 'link', onclick: () => {
        // Pula os que já têm dono.
        let face = s.face;
        do face = (face + 1) % FACES.length; while (room.seats.some((o) => o !== s && o.face === face));
        localStorage.setItem('bicho', String(face));
        send({ t: 'face', face });
      } }, 'Trocar bicho'),
      host && i > 0 && h('button', { class: 'link', 'aria-label': `Retirar ${s.name}`, onclick: () => send({ t: 'kick', seat: i }) }, 'Retirar'));
  });
  const set = <K extends keyof Options>(k: K) => (host ? (v: Options[K]) => send({ t: 'options', options: { ...room.options, [k]: v } }) : null);
  return h('main', { class: 'home' },
    wall(),
    h('section', { class: 'card lobby' },
      h('div', { class: 'side' },
      h('p', { class: 'lead' }, 'Código da sala'),
      h('h1', { class: 'logo', 'aria-label': room.code }, ...[...room.code].map((l, i) => letterTile(l, i))),
      h('button', { class: 'wide', onclick: invite }, 'Convidar pelo link'),
      h('ul', { class: 'seats' }, ...seats)),
      h('div', { class: 'side' },
      host && room.seats.length < MAX_SEATS && h('div', { class: 'choice' }, h('span', {}, 'Pôr computador'),
        h('div', { class: 'segments' }, ...LEVELS.map((l, level) => h('button', { onclick: () => send({ t: 'bot', level }) }, l)))),
      choice('Abertura', [['Livre', 0], ['30 pontos', 30], ['50 pontos', 50]], room.options.open, set('open')),
      choice('Tempo por jogada', [['45 s', 45], ['90 s', 90], ['150 s', 150], ['Sem limite', 0]], room.options.clock, set('clock')),
      choice('Dicas', [['Sim', true], ['Não', false]], room.options.hints, set('hints')),
      host
        ? h('button', { class: 'primary wide', disabled: room.seats.length < 2, onclick: () => send({ t: 'start' }) }, room.seats.length < 2 ? 'Esperando mais alguém' : 'Começar a partida')
        : h('p', { class: 'waiting' }, `${room.seats[0].name} vai começar a partida.`),
      h('footer', {}, h('button', { class: 'link', onclick: () => showRules(room.options) }, 'Como jogar'), h('button', { class: 'link', onclick: leave }, 'Sair da sala')),
      )));
}
