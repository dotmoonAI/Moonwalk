// What is different on a phone: where things sit, how Android is asked for things, and letting it in.
// It runs before ui.js, which draws the same interface on Windows.
{
  const facts = JSON.parse(Native.facts());
  const $ = s => document.querySelector(s);
  const W = () => innerWidth, H = () => innerHeight;
  const wide = most => Math.min(W() - 24, most);

  // ---------- asking Android ----------

  const waiting = new Map(), ears = [];
  let count = 0;
  window.phoneReply = (id, worked, value) => {
    const [done, fail] = waiting.get(id);
    waiting.delete(id);
    if (!worked) return fail(value);
    done(value?.bytes64 !== undefined ? Uint8Array.from(atob(value.bytes64), c => c.charCodeAt(0)).buffer : value);
  };
  window.phoneEvent = payload => ears.forEach(f => f({ payload }));
  const ask = (name, args = {}) => new Promise((done, fail) => { waiting.set(++count, [done, fail]); Native.call(count, name, JSON.stringify(args)); });
  function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  }

  /** During the setup there is no app behind the glass, only the photo. */
  async function photo(w, h) {
    const image = new Image();
    image.src = 'sunset.jpg';
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = canvas.getContext('2d');
    const k = Math.max(w / image.width, h / image.height);
    g.drawImage(image, (w - image.width * k) / 2, (h - image.height * k) / 2, image.width * k, image.height * k);
    const from = g.getImageData(0, 0, w, h).data, out = new Uint8Array(8 + from.length);
    new Uint32Array(out.buffer, 0, 2).set([w, h]);
    for (let i = 0; i < from.length; i += 4) out.set([from[i + 2], from[i + 1], from[i], 255], 8 + i);
    return out.buffer;
  }

  let place = null, placed = 0;
  /** Where you are, to about ten kilometres. It never makes you wait. */
  function look() {
    if (!phone.allowed.place || phone.weather === false) { place = null; placed = 0; return; }
    if (Date.now() - placed < 30 * 60_000) return;
    placed = Date.now();
    ask('place').then(p => { place = { lat: Math.round(p.lat * 10) / 10, lon: Math.round(p.lon * 10) / 10 }; }, () => { placed = 0; });
  }
  async function around() {
    look();
    const now = { time: new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) };
    try { const b = await navigator.getBattery(); now.battery = `${Math.round(b.level * 100)}%${b.charging ? ', charging' : ''}`; } catch {}
    if (place) now.place = place;
    return now;
  }

  async function invoke(name, args) {
    if (args instanceof Uint8Array) return ask(name, { bytes64: base64(args) });
    if (args?.bytes) return ask(name, { ...args, bytes: undefined, bytes64: base64(args.bytes) });
    if (name === 'behind') {
      const [w, h] = [Math.round(W() / 4), Math.round(H() / 4)];
      return phone.setup ? photo(w, h) : ask('behind', { width: w, height: h });
    }
    if (name === 'ask' || name === 'warm') return ask(name, { ...args, around: await around() });
    const answer = await ask(name, args);
    if (name === 'start') { phone.allowed = answer.allowed; phone.weather = answer.settings.weather; look(); }
    if (name === 'set' && args.name === 'weather') { phone.weather = args.value; placed = 0; look(); }
    return answer;
  }
  window.__TAURI__ = { core: { invoke }, event: { listen: (_, f) => ears.push(f) } };
  window.shortcutWorks = true;

  // ---------- where things sit ----------

  /** The front camera, if it is a small hole near the middle. Some phones describe it from the top edge down. */
  function hole() {
    const c = facts.camera;
    if (!c || c.w > 64 || Math.abs(c.x - W() / 2) > 40) return null;
    const size = Math.min(c.w, c.h);
    return { x: c.x, y: c.y + c.h / 2 - size / 2, size };
  }
  /** How far the little island can grow each way before it touches a camera in the corner. */
  function clear() {
    const c = facts.camera;
    return !c || Math.abs(c.x - W() / 2) <= 40 || c.y > 80 ? W() : Math.abs(c.x - W() / 2) - c.w / 2 - 8;
  }
  const phone = window.PHONE = {
    setup: facts.setup, intro: facts.intro, allowed: facts.allowed, weather: true, hidden: false,
    /** The middle of the little island at rest. */
    rest() {
      const c = hole();
      if (c) return [c.x, c.y];
      const notch = facts.camera && Math.abs(facts.camera.x - W() / 2) <= 40;
      return [W() / 2, notch ? facts.bar + 20 : Math.max(facts.bar / 2, 20)];
    },
    mode(name) {
      const cam = hole()?.size || 0, row = Math.max(32, cam + 8);
      $('#bar').style.setProperty('--cam', `${cam ? cam + 12 : 0}px`);
      return {
        idle: { w: cam + 96, row, r: row / 2 },
        status: { w: Math.min(wide(440), 2 * clear()), row: row + 4, r: row / 2 + 2 },
        words: { w: wide(440), row: 46, r: 28, gap: 8 },
        ask: { w: wide(440), row: 46, r: 28, gap: 8 },
        island: { w: wide(480), row: 62, r: 31, gap: 8 },
        listening: { w: wide(480), row: 62, r: 31, gap: 8, above: 48 },
      }[name];
    },
    place(m, h) {
      if (m.gap === undefined) {
        const [x, y] = phone.rest(), up = phone.hidden ? 120 : 0;
        return [x - m.w / 2, y - m.row / 2 - up, x + m.w / 2, y + m.row / 2 - up];
      }
      const top = facts.bar + m.gap + (m.above || 0);
      return [W() / 2 - m.w / 2, top, W() / 2 + m.w / 2, top + h];
    },
    wide,
    /** The setup is a card at the bottom, where your thumb is. */
    card(name) {
      const tall = Math.min(H() - facts.bar - facts.low - 40, name === 'intro' || name === 'gift' ? Math.max(500, H() * .66) : $(`#${name}`).scrollHeight);
      const low = H() - facts.low - 14;
      return [12, low - tall, W() - 12, low];
    },
    /** Places in the introduction, measured from what is really there. */
    cell(column) {
      const box = $('#dentist'), week = $('#week');
      return [week.offsetLeft + box.offsetLeft + box.offsetWidth * .5 + (column - 3) * (box.offsetWidth + 7), week.offsetTop + box.offsetTop + 34];
    },
  };
  document.documentElement.classList.toggle('setup', facts.setup);

  // ---------- the parts of the page only a phone has ----------

  const make = html => document.createRange().createContextualFragment(html);
  $('#leave').before(make('<p class="fine">By signing in you let Moonwalk send what you ask to its AI.</p>'));
  $('#main').append(make(`<section id="allow" class="view">
    <h2>Let me in</h2>
    <p>Moonwalk reads what’s on your screen and taps for you, only when you ask. What it reads goes to its AI to work out the next step.</p>
    <div id="keys-to-the-house">
      <button data-allow="screen"><span>See and tap the screen<small>Turn on Moonwalk in the list</small></span><i></i></button>
      <button data-allow="mic"><span>Hear you<small>Or just type</small></span><i></i></button>
      <button data-allow="place"><span>Know your weather<small>Roughly where you are, if you like</small></span><i></i></button>
    </div>
    <button id="onwards" disabled>Continue</button>
    <button id="stuck" aria-expanded="false">Is the switch greyed out?</button>
    <div id="unstick" hidden><p>Phones do that to apps from outside a store. Tap the grey switch once. Then open my app info, tap the three dots at the top, and choose “Allow restricted settings”.</p><button data-allow="info">Open app info</button></div>
  </section>`));
  document.body.append(make('<svg id="finger" aria-hidden="true"><path/><circle/></svg>'));
  $('#p-options [data-set=wake]').before(make('<button role="switch" data-set="weather"><span>Know the weather here</span><i></i></button>'));
  $('#p-memory .by').textContent = 'Saved on this phone. My AI reads it when I work.';
  // A keyboard plugged into the phone types into the box, instead of landing on the moon first.
  for (const b of document.querySelectorAll('#moon,#open')) b.tabIndex = -1;
  $('#text').enterKeyHint = 'send';
  $('#text').autocapitalize = 'sentences';

  /** Called by ui.js once it is up, with what this file needs from it. */
  phone.join = ui => {
    const finger = ui.cursorIn($('#finger')), { invoke: call } = ui;
    let out = false, news = () => {};

    /** Shows what is allowed so far. Resolves once it may use the screen and you want to go on. */
    phone.ask = () => new Promise(go => {
      const fill = () => {
        document.querySelectorAll('#keys-to-the-house button').forEach(b => { const yes = phone.allowed[b.dataset.allow]; b.classList.toggle('yes', yes); b.disabled = yes; });
        $('#onwards').disabled = !phone.allowed.screen;
      };
      const settle = () => ui.flow(ui.A, phone.card('allow'), 36, .8);
      news = fill;
      fill();
      ui.show($('#main'), 'allow');
      settle();
      document.querySelectorAll('[data-allow]').forEach(b => { b.onclick = () => call('allow', { what: b.dataset.allow }).catch(() => {}); });
      $('#stuck').onclick = () => { const open = $('#unstick').hidden; $('#unstick').hidden = !open; $('#stuck').ariaExpanded = String(open); settle(); if (open) $('#unstick').scrollIntoView({ behavior: 'smooth', block: 'end' }); };
      $('#onwards').onclick = () => { news = () => {}; go(); };
    });

    /** The keyboard, when you want to type. */
    let bringing = false;
    phone.typing = async () => {
      if (bringing) return;
      bringing = true;
      await call('focus').catch(() => {});
      $('#text').focus();
      await call('keyboard').catch(() => {});
      bringing = false;
    };
    // However the finger leaves the box: a slow press is no click, but it means the same.
    for (const what of ['click', 'pointerup', 'pointercancel', 'contextmenu']) $('#text').addEventListener(what, () => phone.typing());

    // The same goes for every button: held a little longer it is still pressed, unless the finger slid off it.
    let held = null;
    addEventListener('contextmenu', e => { held = e.target.closest('button'); if (held) e.preventDefault(); }, true);
    for (const what of ['pointerdown', 'click', 'pointercancel']) addEventListener(what, () => { held = null; }, true);
    addEventListener('pointerup', e => {
      const b = held;
      if (b && b.contains(document.elementFromPoint(e.clientX, e.clientY))) setTimeout(() => { if (held === b) b.click(); }, 60);
    }, true);

    phone.switches = () => {
      $('[data-set=weather]').ariaChecked = String(phone.weather && phone.allowed.place);
    };
    $('[data-set=weather]').addEventListener('click', () => { if (phone.weather && !phone.allowed.place) call('allow', { what: 'place' }); });

    // A touch anywhere else puts it away.
    addEventListener('pointerdown', e => { if (!phone.setup && !e.target.closest('#main,#drop,#orb')) ui.away(); });
    $('#words').addEventListener('click', () => { if (ui.mode() === 'words') ui.closeIsland(); });

    const move = (x, y, ms) => { $('#finger').style.transition = `translate ${ms}ms cubic-bezier(.3,.7,.2,1),opacity .25s`; $('#finger').style.translate = `${x}px ${y}px`; };
    /** Events only a phone has. Says whether it was one. */
    phone.heard = p => {
      switch (p.kind) {
        case 'allowed':
          phone.allowed = p.allowed;
          if (p.blocked) call('allow', { what: 'info' });
          look(); news(); phone.switches();
          return true;
        case 'turned':
          Object.assign(facts, { bar: p.bar, low: p.low, camera: p.camera });
          requestAnimationFrame(ui.again);
          return true;
        case 'cursor':
          // It leaves the island as the moon, and grows its point on the way.
          if (!out) { out = true; move(...phone.rest(), 0); $('#finger').getBoundingClientRect(); $('#finger').style.opacity = 1; finger.aim(1, 380); move(p.x, p.y, 420); } else move(p.x, p.y, 250);
          return true;
        case 'tap': finger.tap(); return true;
        case 'rest':
          if (out) { out = false; finger.aim(0, 320); move(...phone.rest(), 360); setTimeout(() => { if (!out) $('#finger').style.opacity = 0; }, 260); }
          return true;
        case 'hidden': phone.hidden = p.yes; if (['idle', 'status'].includes(ui.mode())) ui.again(); return true;
        case 'outside': ui.away(); return true;
        case 'back': ui.back(); return true;
        case 'hello': ui.hello(); return true;
      }
      return false;
    };
  };
}
