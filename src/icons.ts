/** Ícones de traço, feitos para os botões do jogo. */
const PATHS = {
  book: 'M12 6.500C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.500V5c-3-.5-6 0-8 1.500zm0 0V19',
  sound: 'M4 10v4h3.500l4.5 4V6L7.5 10zM15.5 9.500a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10',
  mute: 'M4 10v4h3.500l4.5 4V6L7.5 10zM16 10l4.5 4.500M20.5 10L16 14.5',
  door: 'M13 4H6v16h7M10 12h10M16.5 8.500L20 12l-3.5 3.5',
  lamp: 'M9 17.500h6M10 20.500h4M12 3.500a6 6 0 0 0-3.5 10.900c.6.5.9 1.2.9 2h5.200c0-.8.3-1.5.9-2A6 6 0 0 0 12 3.500z',
  undo: 'M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3',
  restart: 'M5 12a7 7 0 1 0 2.3-5.200M7.5 3v4h4',
};

export function icon(name: keyof typeof PATHS) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
