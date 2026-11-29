// Synthesized WebAudio sound for Rooftop Rumble — no audio files.
// Every effect is an oscillator or filtered noise burst, created lazily
// on the first user gesture so browsers allow the AudioContext.
let ctx = null;
let enabled = true;

export function setEnabled(v) { enabled = v; }
export function isEnabled() { return enabled; }

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  } catch { /* audio unavailable: the game stays silent, never crashes */ }
}

function tone(freq, dur, type, vol, slideTo) {
  if (!enabled || !ctx) return;
  try {
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch { /* ignore */ }
}

function noise(dur, vol, freq) {
  if (!enabled || !ctx) return;
  try {
    const t = ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t);
  } catch { /* ignore */ }
}

export const sfx = {
  punch() { noise(0.09, 0.5, 900); tone(160, 0.09, 'square', 0.22, 70); },
  kick() { noise(0.13, 0.55, 600); tone(110, 0.14, 'square', 0.25, 55); },
  block() { tone(1200, 0.06, 'triangle', 0.2, 900); noise(0.05, 0.2, 3000); },
  whiff() { noise(0.07, 0.12, 1800); },
  jump() { tone(280, 0.12, 'sine', 0.12, 520); },
  special() { tone(320, 0.35, 'sawtooth', 0.2, 1200); noise(0.3, 0.18, 2500); },
  ko() { noise(0.6, 0.6, 400); tone(90, 0.55, 'sawtooth', 0.3, 35); tone(440, 0.4, 'square', 0.1, 880); },
  round() { tone(660, 0.12, 'square', 0.18); setTimeout(() => tone(880, 0.2, 'square', 0.18), 130); },
  select() { tone(520, 0.07, 'triangle', 0.2, 760); },
};
