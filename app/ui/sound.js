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
const rest = () => setTimeout(() => { if (!voice && !users.size) context?.suspend(); }, 400);

const recorded = name => fetch(`voice/${name}.mp3`).then(r => r.arrayBuffer());
let source = recorded;
/** Where the lines come from, when it isn't the recordings in voice/. */
export function recordings(from) { source = from || recorded; clips.clear(); }

export async function load(name) {
  if (!clips.has(name)) {
    const clip = source(name).then(b => audio().decodeAudioData(b));
    clips.set(name, clip);
    clip.catch(() => { if (clips.get(name) === clip) clips.delete(name); }); // worth another try later
  }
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
/** Plays a voice while it is still being spoken, piece by piece: 16-bit sound, 24,000 samples a second. */
let pouring = null;
export function pour(bytes) {
  const ctx = audio(), pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
  if (!pcm.length) return;
  if (!pouring) {
    hush();
    const me = pouring = voice = { at: 0, left: new Set(), stop() { pouring = null; me.left.forEach(s => s.stop()); me.finish(); } };
    me.over = new Promise(done => { me.finish = done; });
  }
  const me = pouring, buffer = ctx.createBuffer(1, pcm.length, 24000), data = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) data[i] = pcm[i] / 32768;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(out);
  // A little behind, so a late piece doesn't leave a hole.
  me.at = Math.max(me.at, ctx.currentTime + (me.at ? .02 : .12));
  source.start(me.at);
  me.at += buffer.duration;
  me.left.add(source);
  source.onended = () => { me.left.delete(source); if (me.last && !me.left.size) dry(me); };
}
function dry(me) { if (pouring === me) pouring = null; if (voice === me) voice = null; me.finish(); rest(); }
/** That was the last piece. Resolves when all of it has been heard. */
export async function poured() {
  const me = pouring;
  if (!me) return;
  me.last = true;
  if (!me.left.size) dry(me);
  await me.over;
}
export const hush = () => { const old = voice; voice = null; try { old?.stop(); } catch {} };
export const talking = () => !!voice;
export const listening = () => !!mic;
export const hearing = () => !!(mic || trying);

const buffer = new Float32Array(512);
export function level() {
  let sum = 0;
  if (voice) { ears.getFloatTimeDomainData(buffer); for (const x of buffer) sum += x * x; }
  levels.moon += (Math.min(1, Math.sqrt(sum / 512) * 5) - levels.moon) * .35;
  levels.you += (Math.min(1, ((mic || trying)?.rms || 0) * 9) - levels.you) * .35;
  return levels;
}

// ---------- the microphone: one stream, shared by everyone who needs it ----------

let wanted = '';   // the microphone's name, or '' for whichever Windows prefers
let feed = null;   // the open stream, as a promise
const users = new Set();

/** Every microphone, by name. Windows' own "Default" copies are left out. */
export async function microphones() {
  const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId));
  return [...new Set(all.map(d => d.label).filter(Boolean))];
}

async function connect() {
  const id = wanted && (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'audioinput' && d.label === wanted)?.deviceId;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id && { deviceId: { exact: id } }) } });
  const ctx = audio();
  await ctx.audioWorklet.addModule('mic.js');
  const source = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'mic');
  source.connect(node);
  const me = {
    rate: ctx.sampleRate, recent: [],
    close() { node.port.onmessage = null; source.disconnect(); stream.getTracks().forEach(t => t.stop()); },
  };
  node.port.onmessage = ({ data }) => {
    me.recent.push(data);
    if (me.recent.length * data.length > me.rate * .4) me.recent.shift();
    for (const user of [...users]) user.hear(data, me.rate);
  };
  // Unplugged? Whoever is still listening moves to the microphone that is left.
  stream.getTracks()[0].onended = () => { if (users.size) reconnect(); };
  return me;
}
async function join(user) {
  users.add(user);
  feed ||= connect();
  const mine = feed;
  try { return await mine; } catch (e) { if (feed === mine) feed = null; users.delete(user); throw e; }
}
function leave(user) {
  users.delete(user);
  if (users.size) return;
  feed?.then(f => f.close(), () => {});
  feed = null;
  rest();
}
function reconnect() {
  const old = feed;
  old?.then(f => f.close(), () => {});
  feed = null;
  if (!users.size) return;
  const mine = feed = connect();
  mine.catch(() => { if (feed === mine) feed = null; });
}
export function useMicrophone(name) {
  if (name === wanted) return;
  wanted = name;
  if (feed) reconnect();
}

const loudness = data => { let sum = 0; for (const x of data) sum += x * x; return Math.sqrt(sum / data.length); };

/**
 * Listens until you pause. Resolves with the sound, or null if you said nothing.
 * With `flow` the sound goes out while you speak, a tenth of a second at a time, and nothing is kept here.
 * While you talk, `part` gets everything so far: at each small pause, or every couple of seconds.
 * `known` means the last part already had all of your words.
 */
export function listen(part, flow) {
  stopListening();
  return new Promise((done, fail) => {
    const parts = [];
    let sent = 0, busy = false, loud = false;
    const pass = () => { if (parts.length) flow(new Uint8Array(samples(parts.splice(0), rate).buffer), loud); loud = false; };
    let noise = .004, heard = 0, quiet = 0, total = 0, rate = RATE;
    const me = mic = {
      rms: 0,
      end(keep) {
        if (mic !== me) return;
        mic = null;
        leave(me);
        if (flow) { if (keep && heard > .25) pass(); return done(keep && heard > .25 ? {} : null); }
        done(keep && heard > .25 ? { sound: wav(parts, rate), known: sent > 0 && heard - sent < .04 } : null);
      },
      hear(data, hz) {
        rate = hz;
        const time = data.length / rate, rms = loudness(data);
        me.rms = Math.max(rms, me.rms * .5);
        const speech = rms > Math.max(.012, noise * 3);
        if (!speech) noise += (rms - noise) * .15;
        total += time;
        if (speech) { heard += time; quiet = 0; } else quiet += time;
        parts.push(data);
        // keep half a second from before you started
        if (heard < .1 && parts.length * time > .6) parts.shift();
        loud ||= speech;
        if (flow && heard >= .1 && parts.length * time >= .1) pass();
        const fresh = heard - sent;
        if (part && !busy && heard > .4 && (fresh > 1.8 || (fresh > .2 && quiet > .28))) {
          sent = heard;
          busy = true;
          part(flow ? null : wav(parts, rate)).finally(() => { busy = false; });
        }
        if ((heard > .25 && quiet > .75) || (heard <= .25 && total > 9) || total > 45) me.end(true);
      },
    };
    join(me).then(f => parts.unshift(...f.recent), e => { if (mic === me) mic = null; fail(e); });
  });
}
export const stopListening = (keep = false) => mic?.end(keep);

/** Shows how loud a microphone is, without recording anything. */
let trying = null;
export async function tryMicrophone(on) {
  if (!on) { if (trying) leave(trying); trying = null; return; }
  if (trying) return;
  const me = trying = { rms: 0, hear(data) { me.rms = Math.max(loudness(data), me.rms * .5); } };
  try { await join(me); } catch (e) { if (trying === me) trying = null; throw e; }
  if (trying !== me) leave(me);
}

/** Waits for "Hey Moonwalk". `check` gets a tenth of a second at a time, and it never leaves this computer. */
let guard = null;
export async function waitForName(check) {
  if (guard) leave(guard);
  guard = null;
  if (!check) return;
  let held = [], count = 0;
  const me = guard = {
    hear(data, rate) {
      if (voice || mic) { held = []; count = 0; return; } // it doesn't answer to itself
      held.push(data);
      count += data.length;
      if (count >= rate / 10) { check(new Uint8Array(samples(held, rate).buffer)); held = []; count = 0; }
    },
  };
  await join(me);
  if (guard !== me) leave(me);
}

/** Sound as 16-bit numbers, 16,000 a second. */
function samples(parts, rate) {
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  const step = rate / RATE, out = new Int16Array(Math.floor(all.length / step));
  for (let i = 0; i < out.length; i++) {
    // average the samples each new one replaces, which keeps hiss out
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j] || 0;
    out[i] = Math.max(-1, Math.min(1, sum / (to - from))) * 32767;
  }
  return out;
}
function wav(parts, rate) {
  const sound = samples(parts, rate), view = new DataView(new ArrayBuffer(44));
  const word = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + sound.byteLength, true); word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, 'data'); view.setUint32(40, sound.byteLength, true);
  const out = new Uint8Array(44 + sound.byteLength);
  out.set(new Uint8Array(view.buffer)); out.set(new Uint8Array(sound.buffer), 44);
  return out;
}
