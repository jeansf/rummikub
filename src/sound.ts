/** Sons feitos na hora: cerâmica batendo e avisos curtos. */
let ctx: AudioContext | null = null;
let muted = localStorage.getItem('mudo') === '1';

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('mudo', muted ? '1' : '0');
  return muted;
}
addEventListener('pointerdown', () => {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}, { capture: true });

function tone(freq: number, at: number, length: number, volume: number, type: OscillatorType = 'sine') {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length);
}

export const sound = {
  /** Pedra pousando: dois parciais desafinados, como louça. */
  clack(at = 0) {
    const f = 1500 + Math.random() * 300;
    tone(f, at, 0.07, 0.12, 'triangle');
    tone(f * 2.37, at, 0.04, 0.05);
    tone(190, at, 0.05, 0.12);
  },
  many: (n: number) => { for (let i = 0; i < Math.min(n, 6); i++) sound.clack(i * 0.07); },
  turn: () => { tone(587, 0, 0.3, 0.09); tone(880, 0.12, 0.45, 0.09); },
  /** Uma combinação se completou. */
  good: () => { tone(784, 0.05, 0.22, 0.05); tone(1175, 0.12, 0.32, 0.05); },
  wrong: () => tone(165, 0, 0.18, 0.1, 'triangle'),
  hurry: () => tone(988, 0, 0.08, 0.05),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.5, 0.09)),
  lose: () => [440, 370, 294].forEach((f, i) => tone(f, i * 0.16, 0.45, 0.07)),
};
