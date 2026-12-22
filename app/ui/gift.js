// The opening of a gift edition: DotMoon's logo, tied with a ribbon. Untie it, the dots fly off, and its moon becomes Moonwalk's.
const { PI, sin, cos, min, max } = Math;
const span = (t, from, to) => min(1, max(0, (t - from) / (to - from)));
const smooth = t => t * t * (3 - 2 * t);
const out = t => 1 - (1 - t) ** 3;
/** Shoots a little past its goal and comes back. */
const spring = t => t <= 0 ? 0 : 1 - Math.exp(-6 * t) * cos(9.5 * t);
const mix = (a, b, t) => a + (b - a) * t;

/** Seconds: until the bow is tied, when the wrapping goes after the tap, and until the moon is in its place. */
export const TIED = 2.1, LEAVES = 2, LENGTH = 2.9;
const POPS = .62;

// The ribbon, in the logo's own measures. Like Apple's, it is cut out of the logo.
const X = -48, Y = 40, WIDTH = 7.5, K = .72;
const at = (x, y) => `${X + x * K} ${Y + y * K}`;
const RIBBON = {
  down: `M${X} -110V110`, across: `M-110 ${Y}H110`,
  left: `M${at(0, 0)}C${at(-44, -6)} ${at(-52, -29)} ${at(-38, -36)}C${at(-24, -42)} ${at(-10, -30)} ${at(0, 0)}`,
  right: `M${at(0, 0)}C${at(44, -6)} ${at(52, -29)} ${at(38, -36)}C${at(24, -42)} ${at(10, -30)} ${at(0, 0)}`,
  tailL: `M${at(0, 0)}C${at(-4, 14)} ${at(-12, 26)} ${at(-24, 35)}`,
  tailR: `M${at(0, 0)}C${at(4, 14)} ${at(12, 26)} ${at(24, 35)}`,
};

/** `count` points along a shape, evenly spaced. */
function outline(d, count) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const long = path.getTotalLength();
  return Array.from({ length: count }, (_, i) => { const p = path.getPointAtLength(i / count * long); return [p.x, p.y]; });
}
/** The same outline, starting where it matches the other one best, so one can turn into the other without a twist. */
function matched(shape, to) {
  let best = Infinity, answer;
  for (const way of [shape, [...shape].reverse()]) for (let shift = 0; shift < shape.length; shift += 2) {
    let far = 0;
    for (let i = 0; i < shape.length; i += 6) { const a = way[(i + shift) % shape.length], b = to[i]; far += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; }
    if (far < best) { best = far; answer = way.map((_, i) => way[(i + shift) % shape.length]); }
  }
  return answer;
}

/**
 * `logo` and `moon` are the two marks as SVG elements. Returns draw(t, opened, place):
 * seconds since it appeared, seconds since the tap (or null), and where the moon ends up: [x, y, size].
 */
export function gift(canvas, logo, moon) {
  const g = canvas.getContext('2d'), N = 360;
  const crescent = outline(logo.querySelector('path').getAttribute('d'), N);
  const dots = [...logo.querySelectorAll('circle')].map((c, i) => {
    const [x, y, r] = ['cx', 'cy', 'r'].map(k => +c.getAttribute(k));
    return { x, y, r, way: Math.atan2(y - 28, x + 28), far: 150 + 90 * ((i * .618) % 1), late: .12 * ((i * .382) % 1) };
  });
  const moonwalk = matched(outline(moon.querySelector('path').getAttribute('d'), N).map(([x, y]) => [(x - 500) * .238, (y - 500) * .238]), crescent);
  const ribbon = Object.fromEntries(Object.entries(RIBBON).map(([name, d]) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    return [name, { path: new Path2D(d), long: path.getTotalLength() }];
  }));
  /** Cuts part of a ribbon out, from one share of its length to another. */
  const cut = (name, from, to) => {
    if (to - from < .004) return;
    const { path, long } = ribbon[name];
    g.setLineDash([(to - from) * long, 2 * long]);
    g.lineDashOffset = -from * long;
    g.stroke(path);
  };

  return function draw(t, opened, [hx, hy, hs]) {
    const d = min(devicePixelRatio, 2), W = canvas.clientWidth, H = canvas.clientHeight, o = opened ?? -1;
    if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
    const S = min(1, W / 380, H / 560), free = max(0, o - POPS), home = smooth(span(o, LEAVES, LENGTH));
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, W, H);

    // It arrives, tightens when the bow is tied, wiggles now and then because it wants to be opened, and crouches before it bursts.
    const come = spring(t * 1.15), knot = t > 1.72 ? Math.exp(-9 * (t - 1.72)) * sin(24 * (t - 1.72)) : 0;
    const rest = (t - 3.4) % 3.2, itch = o < 0 && t > 3.4 && rest < .7 ? sin(rest * 27) * sin(PI * rest / .7) : 0;
    const crouch = smooth(span(o, .3, POPS)) * (1 - span(o, POPS, POPS + .05)), burst = spring(free * 1.05);
    const grown = mix(come * (1 - .05 * knot - .13 * crouch), 1, o > POPS ? min(1, burst + .87 * (1 - span(free, 0, .05))) : 0) * (o > POPS ? mix(.87, 1, burst) : 1);
    const turn = .05 * itch + (crouch > 0 ? .035 * sin(o * 70) * crouch : 0) - .22 * crouch + (o > POPS ? mix(-.22, 0, burst) : 0);
    const size = mix(grown * S * 1.05, hs / 200, home), float = 3 * sin(free * 2.6) * span(free, .9, 1.3) * (1 - home);

    g.save();
    g.translate(mix(W / 2, hx, home), mix(H * .36, hy, home) + float);
    g.rotate(turn);
    g.scale(size, size);
    g.fillStyle = '#fff';

    // DotMoon's moon, on its way to becoming Moonwalk's
    const change = min(1.06, spring(free * .95));
    g.beginPath();
    for (let i = 0; i < N; i++) g.lineTo(mix(crescent[i][0], moonwalk[i][0], change), mix(crescent[i][1], moonwalk[i][1], change));
    g.closePath();
    g.fill();
    const edge = 7 * (1 - min(1, change)); // the logo's own soft corners
    if (edge > .05) { g.setLineDash([]); g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.lineWidth = edge; g.stroke(); }

    // The dots, which are the wrapping paper
    g.beginPath();
    for (const p of dots) {
      const s = max(0, free - p.late), go = out(span(s, 0, .95)), r = p.r * (1 - smooth(span(s, .25, .95)));
      if (r < .1) continue;
      const x = p.x + cos(p.way + .5 * go) * p.far * go, y = p.y + sin(p.way + .5 * go) * p.far * go;
      g.moveTo(x + r, y); g.arc(x, y, r, 0, 2 * PI);
    }
    g.fill();

    // The ribbon: tied when it arrives, and pulled loose when you open it
    if (o < POPS) {
      g.globalCompositeOperation = 'destination-out';
      g.lineWidth = WIDTH; g.lineCap = 'round';
      const loose = smooth(span(o, 0, .34)), off = smooth(span(o, .22, .5));
      const loops = smooth(span(t, 1.15, 1.7)) * (1 - loose), tails = out(span(t, 1.5, 1.85));
      cut('down', off, smooth(span(t, .65, 1.05)));
      cut('across', off, smooth(span(t, .8, 1.2)));
      cut('left', 0, loops); cut('right', 0, loops);
      cut('tailL', loose, tails); cut('tailR', loose, tails);
    }
    g.restore();
  };
}
