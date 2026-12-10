// Tiny Web Audio sound effects. No files to download; sound starts after the first tap.
let ctx;
let muted = false;
try { muted = localStorage.getItem('spark-arena-muted') === '1'; } catch { /* storage may be blocked */ }

function tone(freq, start, dur, type = 'sine', gain = 0.12) {
  if (muted) return;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  } catch { /* audio unavailable */ }
}

export const sound = {
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    try { localStorage.setItem('spark-arena-muted', muted ? '1' : '0'); } catch { /* ignore */ }
    if (!muted) this.tap();
  },
  tap: () => tone(660, 0, 0.08, 'triangle', 0.06),
  correct: () => { tone(660, 0, 0.12, 'triangle'); tone(990, 0.1, 0.2, 'triangle'); },
  wrong: () => { tone(220, 0, 0.18, 'sawtooth', 0.06); tone(180, 0.12, 0.22, 'sawtooth', 0.05); },
  tick: () => tone(1200, 0, 0.05, 'square', 0.03),
  go: () => { tone(523, 0, 0.12); tone(659, 0.1, 0.12); tone(784, 0.2, 0.25); },
  fanfare: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3, 'triangle', 0.1)),
  pop: () => tone(880, 0, 0.06, 'sine', 0.05),
};
