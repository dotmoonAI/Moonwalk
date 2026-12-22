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
// An idle audio engine still costs power, so put it to sleep. On older Linux, waking it freezes everything and it stays deaf, so there it gets a new one.
const linux = /Linux/.test(navigator.platform) && !/Android/.test(navigator.userAgent);
let decoding = 0;
const rest = () => setTimeout(() => {
  if (voice || users.size || decoding || !context) return;
  if (!linux) return context.suspend();
  context.close();
  context = out = ears = null;
}, 400);
async function decode(bytes) {
  decoding++;
  try { return await audio().decodeAudioData(bytes); } finally { decoding--; rest(); }
}

const recorded = name => fetch(`voice/${name}.mp3`).then(r => r.arrayBuffer());
let source = recorded;
/** Where the lines come from, when it isn't the recordings in voice/. */
export function recordings(from) { source = from || recorded; clips.clear(); }

export async function load(name) {
  if (!clips.has(name)) {
    const clip = source(name).then(decode);
    clips.set(name, clip);
    clip.catch(() => { if (clips.get(name) === clip) clips.delete(name); }); // worth another try later
  }
  return clips.get(name);
}

/** Plays a clip and resolves when it ends or is interrupted. */
export async function play(clip) {
  hush();
  const buffer = typeof clip === 'string' ? await load(clip) : await decode(clip);
  const source = audio().createBufferSource();
  source.buffer = buffer;
  source.connect(out);
  await within(buffer.duration, new Promise(done => { voice = source; source.onended = done; source.start(); }));
  if (voice === source) voice = null;
  rest();
}
/** Without speakers a sound never ends, so nobody waits much longer than it lasts. */
const within = (seconds, sound) => Promise.race([sound, new Promise(done => setTimeout(done, (seconds + 1) * 1000))]);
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
  await within(me.at - audio().currentTime, me.over);
  if (voice === me) { me.stop(); dry(me); }
}
export const hush = () => { const old = voice; voice = null; try { old?.stop(); } catch {} };
export const talking = () => !!voice;
export const hearing = () => !!(trying || mic && (shown || mic.going));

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
  try { await ctx.audioWorklet.addModule('mic.js'); } catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; }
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
/** Closes the microphone, also one that is still opening. */
function drop() {
  feed?.then(f => f.close(), () => {}).then(rest);
  feed = null;
}
function leave(user) {
  users.delete(user);
  if (users.size) return;
  drop();
}
function reconnect() {
  drop();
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

/** So long a pause is a chance for it to do or say something. */
const BREATH = .16;
/** So long means you are done, for now. */
const STILL = .7;
/** Going on and on without a pause? Then it gets its turn anyway. */
const LONGEST = 5;
/** You are looking at it while it listens, so the waves show every sound. */
let shown = false;
export const attend = yes => { shown = yes; };

/**
 * Keeps the microphone open for as long as you two are talking, and says what happens. `on` has:
 * start: somebody begins to talk. sound: everything from just before that until it has been still for a while, piece by piece.
 * breath: a little pause. still: a long one.
 * `tell` says whether a piece of sound has a voice in it. Without it, how loud it is decides.
 */
export async function converse(on, tell) {
  stopListening();
  let noise = .004, echo = .01, going = false, parts = [], held = 0, before = [], run = 0, quiet = 0, since = 0, breathed = true, queue = Promise.resolve();
  const still = () => { if (!going) return; if (!breathed) on.breath(); going = me.going = false; run = 0; on.still(); };
  const me = mic = {
    rms: 0, going: false, still,
    end() { if (mic !== me) return; still(); mic = null; leave(me); },
    hear(data, hz) {
      me.rms = Math.max(loudness(data), me.rms * .5);
      parts.push(data);
      held += data.length / hz;
      if (held < .06) return;
      const time = held, loud = loudness(parts.map(loudness)), bytes = new Uint8Array(samples(parts, hz).buffer);
      parts = []; held = 0;
      queue = queue.then(() => piece(bytes, time, loud)).catch(() => {});
    },
  };
  async function piece(bytes, time, loud) {
    if (mic !== me) return;
    const louder = loud > Math.max(.012, noise * 3);
    let speech = tell ? await tell(bytes).catch(() => louder) : louder;
    if (mic !== me) return;
    if (!speech) noise += (loud - noise) * .1;
    // While it talks, a little of its own voice comes back through the microphone. Yours has to stand out.
    if (voice && !going) { speech &&= loud > Math.max(.02, echo * 2.2); echo += (loud - echo) * .12; }
    if (!going) {
      before.push(bytes);
      if (before.length > 9) before.shift();
      run = speech ? run + time : 0;
      if (run < (voice ? .25 : tell ? .05 : .12)) return;
      going = me.going = true; breathed = false; quiet = since = 0;
      on.start();
      for (const earlier of before.splice(0)) on.sound(earlier, true);
      return;
    }
    since += time;
    if (speech) { quiet = 0; breathed = false; } else quiet += time;
    on.sound(bytes, speech);
    if (!breathed && (quiet >= (tell ? BREATH : BREATH + .1) || since > LONGEST)) { breathed = true; since = 0; on.breath(); }
    if (quiet >= STILL) still();
  }
  try { parts.unshift(...(await join(me)).recent); } catch (e) { if (mic === me) mic = null; throw e; }
  return me;
}
export const stopListening = () => mic?.end();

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
export async function waitForName(check, busy = () => mic) {
  if (guard) leave(guard);
  guard = null;
  if (!check) return;
  let held = [], count = 0;
  const me = guard = {
    hear(data, rate) {
      if (voice || busy()) { held = []; count = 0; return; } // it doesn't answer to itself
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
