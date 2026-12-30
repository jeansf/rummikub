import '@fontsource-variable/bricolage-grotesque/wght.css';
import './style.css';
import { Board } from './board.ts';
import { h, toast } from './dom.ts';
import { loadEngine } from './engine.ts';
import { home, lobby } from './screens.ts';
import { Guest, Host, savedRoom, Solo, type Hooks, type Session } from './net.ts';
import type { ServerMsg, Snapshot } from './room.ts';
import { installSprite } from './tile.ts';

const app = document.querySelector<HTMLElement>('#app')!;
const veil = h('div', { class: 'veil', hidden: true, role: 'status' });
document.body.append(veil);

let session: Session | null = null;
let board: Board | null = null;

const codeInLink = () => /^#([A-Z]{4})$/i.exec(location.hash)?.[1].toUpperCase() ?? '';
export const getName = () => localStorage.getItem('nome') ?? '';

const hooks: Hooks = {
  status(text) {
    veil.hidden = text === null;
    if (text) veil.replaceChildren(h('div', { class: 'spinner' }), h('p', {}, text), h('button', { onclick: () => quit() }, 'Cancelar'));
  },
  message(m: ServerMsg) {
    if (!session) return;
    if (m.t === 'error') return toast(m.text);
    if (m.t === 'out') {
      quit();
      return toast(m.text);
    }
    if (m.t === 'draft') return board?.setDraft(m.serial, m.table);
    show(m);
  },
};

function show(room: Snapshot) {
  if (room.code && codeInLink() !== room.code) history.replaceState(null, '', `#${room.code}`);
  if (!room.view) {
    board?.destroy();
    board = null;
    app.replaceChildren(lobby(room, (m) => session?.send(m), quit));
    return;
  }
  if (!board) {
    board = new Board((m) => session?.send(m), quit);
    app.replaceChildren(board.el);
  }
  board.update(room);
}

/** O navegador guarda quem é o papel desta aba, para retomar se a página recarregar. */
type Role = { kind: 'solo' | 'host' | 'guest'; code: string };
const setRole = (r: Role | null) => (r ? sessionStorage.setItem('papel', JSON.stringify(r)) : sessionStorage.removeItem('papel'));

function quit() {
  session?.close();
  session = null;
  board?.destroy();
  board = null;
  setRole(null);
  hooks.status(null);
  history.replaceState(null, '', location.pathname + location.search);
  front();
}

function begin(kind: Role['kind'], code = '', levels: number[] = []) {
  session?.close();
  const name = getName();
  const saved = kind === 'guest' ? null : savedRoom(code);
  setRole({ kind, code });
  if (kind === 'solo') session = new Solo(name || 'Você', levels, hooks, saved);
  else if (kind === 'host') session = new Host(name, hooks, saved);
  else session = new Guest(code, name, hooks);
}

function front() {
  app.replaceChildren(home(codeInLink(), {
    create: () => begin('host'),
    join: (code) => begin('guest', code),
    solo: (levels) => begin('solo', '', levels),
  }));
}

// A tela não apaga no meio da partida; no celular de quem criou a sala, isso derrubaria todo mundo.
async function stayAwake() {
  if (session && document.visibilityState === 'visible') await navigator.wakeLock?.request('screen').catch(() => {});
}
document.addEventListener('visibilitychange', () => void stayAwake());
document.addEventListener('click', () => void stayAwake(), { passive: true });

addEventListener('hashchange', () => {
  if (!session) front();
});

installSprite();
try {
  await loadEngine();
  front();
  const role = JSON.parse(sessionStorage.getItem('papel') ?? 'null') as Role | null;
  const save = role && (role.kind === 'guest' || JSON.parse(sessionStorage.getItem('mesa') ?? 'null'));
  const code = role?.code || (save && save !== true ? (save.code as string) : '');
  if (role && save && (!codeInLink() || codeInLink() === code)) begin(role.kind, code);
} catch (e) {
  console.error(e);
  app.replaceChildren(h('p', { class: 'fatal' }, 'Este navegador não conseguiu abrir o jogo. Atualize-o ou tente outro.'));
}
