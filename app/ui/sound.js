// Moonwalk's voice, and yours.
const RATE = 16000;
let context, out, ears;
const clips = new Map();
const levels = { moon: 0, you: 0 };
let voice = null;
let mic = null;

function audio() {
  if (!context) {
    context = new AudioContext();
    out = context.createGain();
    ears = context.createAnalyser();
    ears.fftSize = 512;
    out.connect(ears).connect(context.destination);
  }
  if (context.state === 'suspended') context.resume();
  return context;
}
// An idle audio engine still costs power, so put it to sleep.
const rest = () => setTimeout(() => { if (!voice && !mic) context?.suspend(); }, 400);

export async function load(name) {
  if (!clips.has(name)) clips.set(name, fetch(`voice/${name}.mp3`).then(r => r.arrayBuffer()).then(b => audio().decodeAudioData(b)));
  return clips.get(name);
}

/** Plays a clip and resolves when it ends or is interrupted. */
export async function play(clip) {
  hush();
  const buffer = typeof clip === 'string' ? await load(clip) : await audio().decodeAudioData(clip);
  const source = audio().createBufferSource();
  source.buffer = buffer;
  source.connect(out);
  await new Promise(done => { voice = source; source.onended = done; source.start(); });
  if (voice === source) voice = null;
  rest();
}
export const hush = () => { const old = voice; voice = null; try { old?.stop(); } catch {} };
export const talking = () => !!voice;
export const listening = () => !!mic;

const buffer = new Float32Array(512);
export function level() {
  let sum = 0;
  if (voice) { ears.getFloatTimeDomainData(buffer); for (const x of buffer) sum += x * x; }
  levels.moon += (Math.min(1, Math.sqrt(sum / 512) * 5) - levels.moon) * .35;
  levels.you += ((mic ? Math.min(1, mic.rms * 9) : 0) - levels.you) * .35;
  return levels;
}

/** Listens until you pause. Resolves with a WAV, or null if you said nothing. */
export async function listen() {
  stopListening();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = audio();
  await ctx.audioWorklet.addModule('mic.js');
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'mic');
  source.connect(node);
  return new Promise(done => {
    const parts = [];
    let noise = .004, heard = 0, quiet = 0, total = 0;
    const end = keep => {
      if (mic !== me) return;
      mic = null;
      source.disconnect();
      node.port.onmessage = null;
      stream.getTracks().forEach(t => t.stop());
      rest();
      done(keep && heard > .25 ? wav(parts, ctx.sampleRate) : null);
    };
    const me = mic = { rms: 0, end };
    node.port.onmessage = ({ data }) => {
      const time = data.length / ctx.sampleRate;
      let sum = 0;
      for (const x of data) sum += x * x;
      const rms = Math.sqrt(sum / data.length);
      me.rms = Math.max(rms, me.rms * .9);
      const speech = rms > Math.max(.012, noise * 3);
      if (!speech) noise += (rms - noise) * .02;
      total += time;
      if (speech) { heard += time; quiet = 0; } else quiet += time;
      parts.push(data);
      // keep half a second from before you started
      if (!heard && parts.length * time > .5) parts.shift();
      if ((heard > .25 && quiet > .75) || (heard <= .25 && total > 9) || total > 45) end(true);
    };
  });
}
export const stopListening = (keep = false) => mic?.end(keep);

export function wav(parts, rate) {
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  const step = rate / RATE, n = Math.floor(all.length / step);
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const word = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    // average the samples each new one replaces, which keeps hiss out
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j] || 0;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 32767, true);
  }
  return new Uint8Array(view.buffer);
}
