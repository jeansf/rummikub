type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Cria um elemento. Texto entra sempre como texto, nunca como HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k in el && k !== 'list') (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}

let box: HTMLElement | null = null;
export function toast(text: string) {
  box ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status' }));
  if ([...box.children].some((c) => c.textContent === text)) return;
  const el = h('div', { class: 'toast' }, text);
  box.append(el);
  setTimeout(() => el.remove(), 3600);
}

export function dialog(title: string, body: Node, actions: Node[], onClose?: () => void) {
  const el = h('dialog', { class: 'panel' }, h('h2', { tabIndex: -1, autofocus: true }, title), body, h('div', { class: 'actions' }, ...actions));
  el.addEventListener('close', () => {
    el.remove();
    onClose?.();
  });
  document.body.append(el);
  el.showModal();
  el.scrollTop = 0;
  return el;
}
