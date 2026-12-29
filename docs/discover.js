/* Discover. A world so big that you only see its horizon, and a name that walks over it. You scroll, it turns, and the next
   world comes up with its own ground: the moon for Moonwalk, a face for Rocks, a voice for Pallow, a folder for Manilla, a line for Something, a sack for Snapsack, a leap for Twelve, and for the next one, the office where it is made. */
const Discover = (() => {
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); }, mix = (a, b, k) => a + (b - a) * k, blend = (a, b, k) => a.map((v, i) => mix(v, b[i], k)), css = (c, o = 1) => `rgb(${c.map(Math.round).join(' ')} / ${o})`, pop = k => { k = clamp(k); return 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; };
/** A color by lightness, strength and angle, as the red, green and blue a canvas wants. */
function lch(l, c, h) {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180), L = (l + .3963377774 * a + .2158037573 * b) ** 3, M = (l - .1055613458 * a - .0638541728 * b) ** 3, S = (l - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + .2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - .3413193965 * S, -.0041960863 * L - .7034186147 * M + 1.707614701 * S].map(v => 255 * clamp(v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
}
const voice = (x, t) => Math.abs(Math.sin(t * 2.1 + x * .7) * Math.sin(t * 1.3 - x * .31)) * (.6 + .4 * Math.sin(t * .8 + x * .12)), sunny = h => h > 50 && h < 120, HUES = [84, 28, 350, 300, 262, 225, 172, 135];

// DotMoon's logo, 212 wide around its middle.
const LOGO = { moon: 'M90.55 33.35A96.5 96.5 0 1 1 -37.73 -88.82A95.5 95.5 0 0 0 90.55 33.35Z', dots: [[85.3,17.0,9.6],[62.6,24.1,9.6],[38.9,24.0,9.6],[16.3,16.8,9.6],[-3.1,3.3,9.6],[-17.6,-15.5,9.6],[-25.9,-37.7,9.6],[-27.1,-61.4,9.6],[-21.2,-84.4,9.6],[81.6,-6.0,8.0],[61.7,1.9,8.0],[40.4,1.9,8.0],[20.5,-6.0,8.0],[5.0,-20.8,8.0],[-3.9,-40.2,8.0],[-4.9,-61.6,8.0],[2.1,-81.8,8.0],[78.0,-29.1,6.5],[61.9,-18.7,6.5],[42.7,-18.1,6.5],[25.9,-27.2,6.5],[15.9,-43.6,6.5],[15.7,-62.7,6.5],[25.2,-79.4,6.5],[69.5,-54.2,5.1],[62.3,-39.0,5.1],[45.8,-35.9,5.1],[33.6,-47.5,5.1],[35.9,-64.2,5.1],[50.7,-72.1,5.1],[49.3,-51.8,3.9]] };

// The names as shapes, so that they can really bend: corners and curves, 100 units to a letter's size, from the left edge of the ink.
const SHAPES = {something:['S','o','me','t','h','i','n','g'],moonwalk:[[[0,0,0,34.9,0,69.7,8.5,69.7,17,69.7,26.7,43.7,36.5,17.6,35.5,17.6,34.4,17.6,44.2,43.7,54,69.7,62.4,69.7,70.9,69.7,70.9,34.9,70.9,0,65.1,0,59.3,0,59.3,28.1,59.3,56.2,59.8,56.1,60.3,56,50.7,31,41.1,6.1,35.5,6.1,29.8,6.1,20.2,31,10.5,56,11.1,56.1,11.6,56.2,11.6,28.1,11.6,0,5.8,0,0,0]],[[102.2,-0.9,95.2,-0.9,89.6,2.4,84,5.7,80.9,11.5,77.7,17.3,77.7,24.7,77.7,32.1,80.8,37.9,84,43.7,89.6,47,95.1,50.2,102.2,50.2,109.4,50.2,114.8,47,120.3,43.7,123.5,37.9,126.7,32.1,126.7,24.7,126.7,17.3,123.5,11.5,120.4,5.7,114.8,2.4,109.3,-0.9,102.2,-0.9],[102.3,8.9,106.4,8.9,109.4,10.8,112.4,12.7,114,16.3,115.6,19.9,115.6,24.7,115.6,29.6,114,33.2,112.4,36.7,109.4,38.6,106.4,40.5,102.3,40.5,98,40.5,95,38.6,92,36.6,90.4,33.1,88.8,29.6,88.8,24.7,88.8,19.9,90.4,16.3,92,12.7,95,10.8,98,8.9,102.3,8.9]],[[155.1,-0.9,148.1,-0.9,142.5,2.4,136.9,5.7,133.8,11.5,130.6,17.3,130.6,24.7,130.6,32.1,133.7,37.9,136.9,43.7,142.5,47,148,50.2,155.1,50.2,162.3,50.2,167.7,47,173.2,43.7,176.4,37.9,179.6,32.1,179.6,24.7,179.6,17.3,176.4,11.5,173.3,5.7,167.7,2.4,162.2,-0.9,155.1,-0.9],[155.2,8.9,159.3,8.9,162.3,10.8,165.3,12.7,166.9,16.3,168.5,19.9,168.5,24.7,168.5,29.6,166.9,33.2,165.3,36.7,162.3,38.6,159.3,40.5,155.2,40.5,150.9,40.5,147.9,38.6,144.9,36.6,143.3,33.1,141.7,29.6,141.7,24.7,141.7,19.9,143.3,16.3,144.9,12.7,147.9,10.8,150.9,8.9,155.2,8.9]],[[185.8,0,185.8,24.6,185.8,49.3,191.4,49.3,196.9,49.3,196.9,43.8,196.9,38.4,195.9,38.1,194.9,37.9,196.2,42.2,198.7,44.9,201.2,47.6,204.5,48.9,207.9,50.2,211.6,50.2,219.9,50.2,224.6,45.5,229.2,40.7,229.2,31.9,229.2,16,229.2,0,223.7,0,218.1,0,218.1,13.9,218.1,27.8,218.1,34.4,215.7,37.5,213.3,40.6,208.3,40.6,204.6,40.6,202.1,38.9,199.5,37.1,198.2,33.4,196.9,29.7,196.9,24,196.9,12,196.9,0,191.4,0,185.8,0]],[[247.9,0,240.4,24.6,232.9,49.3,238.8,49.3,244.7,49.3,249.1,33.1,253.5,17,258.5,33.1,263.5,49.3,268.3,49.3,273,49.3,278,33.2,283,17.2,287.4,33.2,291.9,49.3,297.8,49.3,303.7,49.3,296.2,24.6,288.6,0,283.6,0,278.6,0,273.5,16.8,268.3,33.6,263.2,16.8,258,0,253,0,247.9,0]],[[339.7,0,339.3,4.1,338.9,8.3,338.9,19.7,338.9,31.1,338.9,35.9,336,38.3,333.1,40.8,327.9,40.8,323.9,40.8,320.1,39.2,316.2,37.7,313,34.5,309.9,38.2,306.8,41.8,311.6,46.3,317,48.3,322.4,50.2,328.8,50.2,338.8,50.2,344.4,45.2,349.9,40.1,349.9,31.1,349.9,15.5,349.9,0,344.8,0,339.7,0],[324.4,-0.9,318.9,-0.9,314.7,1.1,310.4,3.1,308.1,6.7,305.7,10.3,305.7,15.1,305.7,19.2,307.4,22.2,309.2,25.2,312,26.9,314.4,28.4,317.6,29,320.8,29.7,324.3,29.7,332.1,29.7,339.8,29.7,339.8,25.5,339.8,21.4,332.9,21.4,325.9,21.4,324.1,21.4,322.3,21.1,320.5,20.7,319.1,19.8,318.1,19,317.5,17.8,316.8,16.6,316.8,15,316.8,11.8,319.3,9.9,321.7,8.1,325.8,8.1,329.4,8.1,332.4,9.7,335.3,11.3,337.1,14.1,338.9,16.9,338.9,20.4,340.6,17.7,342.3,14.9,341.1,9.7,338.5,6.1,335.9,2.6,332.3,0.8,328.7,-0.9,324.4,-0.9]],[[368.7,-0.9,363.9,-0.9,360.7,2.1,357.5,5,357.5,11.5,357.5,40.6,357.5,69.7,363.1,69.7,368.6,69.7,368.6,41.7,368.6,13.7,368.6,11.4,369.6,10.3,370.7,9.3,372.4,9.3,373.3,9.3,374.2,9.5,375.2,9.7,376.2,10,376.2,5.3,376.2,0.6,374.3,-0.2,372.3,-0.6,370.3,-0.9,368.7,-0.9]],[[414,0,406.5,11.7,399.1,23.5,394.9,18.9,390.7,14.2,390.7,21.3,390.7,28.3,400.8,38.8,410.8,49.3,417.9,49.3,425,49.3,416.1,40.1,407.2,30.9,417.2,15.5,427.2,0,420.6,0,414,0],[380.6,0,380.6,34.9,380.6,69.7,386.2,69.7,391.7,69.7,391.7,34.9,391.7,0,386.2,0,380.6,0]]],pallow:[[[0,0,0,34.9,0,69.7,11.9,69.7,23.8,69.7,35.7,69.7,41.7,64.7,47.8,59.6,47.8,49.4,47.8,39.1,41.6,33.8,35.5,28.4,23.8,28.4,19,28.4,14.2,28.4,14.2,14.2,14.2,0,7.1,0,0,0],[14.2,41.2,18.3,41.2,22.3,41.2,27.6,41.2,30.5,42.9,33.4,44.6,33.4,49.2,33.4,53.6,30.7,55.3,27.9,56.9,22.3,56.9,18.3,56.9,14.2,56.9,14.2,49,14.2,41.2]],[[82.6,0,82.1,3.3,81.6,6.6,81.6,18.9,81.6,31.2,81.6,35.2,78.9,37,76.3,38.8,72.1,38.8,68.2,38.8,64,37.3,59.7,35.8,56.7,33.4,53.5,38.1,50.3,42.9,55.9,47,61.4,48.6,66.9,50.3,73.3,50.3,83.6,50.3,89.4,45.2,95.2,40.1,95.2,31.2,95.2,15.6,95.2,0,88.9,0,82.6,0],[68.3,-1,62.9,-1,58.6,1,54.3,3,51.8,6.8,49.3,10.5,49.3,15.4,49.3,19.7,51.1,22.8,52.9,25.9,55.9,27.6,58.3,29,61.3,29.6,64.3,30.2,67.6,30.2,75.2,30.2,82.7,30.2,82.7,25.1,82.7,20.1,76.2,20.1,69.6,20.1,68.2,20.1,67,19.8,65.8,19.6,64.8,18.9,64,18.3,63.5,17.4,63.1,16.5,63.1,15.4,63.1,12.9,65.1,11.5,67,10,70.3,10,73.4,10,75.9,11.3,78.5,12.6,80,14.9,81.6,17.2,81.6,20.1,83.2,16.3,84.8,12.6,83.2,7.4,80.5,4.4,77.9,1.5,74.7,0.2,71.6,-1,68.3,-1]],{bar:100.9},{bar:121.4},[[165.5,-1,158.3,-1,152.6,2.3,146.9,5.6,143.6,11.5,140.4,17.3,140.4,24.7,140.4,32.2,143.6,38,146.9,43.8,152.5,47,158.2,50.3,165.5,50.3,172.7,50.3,178.3,47.1,184,43.8,187.2,38,190.5,32.2,190.5,24.7,190.5,17.3,187.3,11.5,184,5.6,178.4,2.3,172.7,-1,165.5,-1],[165.5,11,169.1,11,171.6,12.6,174.1,14.2,175.4,17.3,176.7,20.4,176.7,24.7,176.7,29.1,175.4,32.1,174.1,35.1,171.6,36.7,169.1,38.3,165.5,38.3,161.9,38.3,159.3,36.7,156.8,35.1,155.5,32.1,154.1,29.1,154.1,24.7,154.1,20.4,155.5,17.3,156.8,14.2,159.3,12.6,161.9,11,165.5,11]],[[206.5,0,198.8,24.6,191.1,49.3,198.4,49.3,205.7,49.3,209.5,35.2,213.4,21.1,217.4,35.2,221.4,49.3,227.2,49.3,233.1,49.3,237.1,35.3,241.1,21.3,245,35.3,248.9,49.3,256.2,49.3,263.6,49.3,255.8,24.6,248.1,0,242,0,235.9,0,231.6,14.9,227.3,29.7,223.1,14.9,218.9,0,212.7,0,206.5,0]]],manilla:[[[0,0,0,34.9,0,69.7,9.5,69.7,18.9,69.7,28.1,44.4,37.3,19.1,36.1,19.1,35,19.1,44.2,44.4,53.3,69.7,62.8,69.7,72.2,69.7,72.2,34.9,72.2,0,65.8,0,59.3,0,59.3,27.3,59.3,54.6,59.9,54.5,60.5,54.4,51.4,30.3,42.4,6.1,36.1,6.1,29.9,6.1,20.8,30.3,11.8,54.4,12.3,54.5,12.9,54.6,12.9,27.3,12.9,0,6.5,0,0,0]],[[112.1,0,111.6,3.7,111.1,7.4,111.1,19.3,111.1,31.1,111.1,35.5,108.4,37.7,105.6,39.8,100.9,39.8,97,39.8,92.9,38.3,88.9,36.7,85.8,33.9,82.6,38.1,79.5,42.4,84.7,46.6,90.1,48.4,95.6,50.3,101.9,50.3,112.1,50.3,117.8,45.2,123.5,40.1,123.5,31.1,123.5,15.6,123.5,0,117.8,0,112.1,0],[97.2,-1,91.8,-1,87.5,1,83.3,3,80.8,6.7,78.4,10.4,78.4,15.2,78.4,19.5,80.2,22.5,81.9,25.6,84.8,27.2,87.3,28.7,90.3,29.3,93.4,29.9,96.9,29.9,104.5,29.9,112.2,29.9,112.2,25.3,112.2,20.7,105.4,20.7,98.7,20.7,97.1,20.7,95.5,20.4,94,20.2,92.9,19.3,91.9,18.6,91.4,17.6,90.9,16.5,90.9,15.2,90.9,12.4,93.1,10.7,95.3,9,99,9,102.3,9,105,10.5,107.8,11.9,109.5,14.5,111.1,17,111.1,20.3,112.8,17,114.4,13.7,113.1,8.5,110.4,5.3,107.8,2,104.4,0.5,101,-1,97.2,-1]],[[130.6,0,130.6,24.6,130.6,49.3,136.8,49.3,143.1,49.3,143.1,43.7,143.1,38.1,142.1,38,141.1,37.9,142.4,42.4,144.9,45.1,147.4,47.8,150.7,49,154,50.3,157.5,50.3,165.9,50.3,170.6,45.5,175.4,40.8,175.4,32.2,175.4,16.1,175.4,0,169.1,0,162.9,0,162.9,13.8,162.9,27.6,162.9,33.8,160.7,36.6,158.5,39.5,153.8,39.5,150.2,39.5,147.8,37.8,145.5,36.2,144.3,32.7,143.1,29.2,143.1,23.6,143.1,11.8,143.1,0,136.8,0,130.6,0]],[[182.4,0,182.4,24.6,182.4,49.3,188.6,49.3,194.8,49.3,194.8,24.6,194.8,0,188.6,0,182.4,0],[182,56.9,182,63.3,182,69.7,188.7,69.7,195.3,69.7,195.3,63.3,195.3,56.9,188.7,56.9,182,56.9]],[[214,-1,208.9,-1,205.6,2.1,202.3,5.2,202.3,11.9,202.3,40.8,202.3,69.7,208.4,69.7,214.6,69.7,214.6,42,214.6,14.3,214.6,12.2,215.6,11.4,216.6,10.5,218.2,10.5,219,10.5,219.9,10.6,220.8,10.8,221.8,11.1,221.8,5.8,221.8,0.5,219.7,-0.3,217.6,-0.6,215.6,-1,214,-1]],[[237.3,-1,232.2,-1,228.9,2.1,225.6,5.2,225.6,11.9,225.6,40.8,225.6,69.7,231.7,69.7,237.9,69.7,237.9,42,237.9,14.3,237.9,12.2,238.9,11.4,239.9,10.5,241.5,10.5,242.3,10.5,243.2,10.6,244.1,10.8,245.1,11.1,245.1,5.8,245.1,0.5,243,-0.3,240.9,-0.6,238.9,-1,237.3,-1]],[[280.7,0,280.2,3.7,279.7,7.4,279.7,19.3,279.7,31.1,279.7,35.5,277,37.7,274.2,39.8,269.5,39.8,265.6,39.8,261.5,38.3,257.5,36.7,254.4,33.9,251.2,38.1,248.1,42.4,253.3,46.6,258.7,48.4,264.2,50.3,270.5,50.3,280.7,50.3,286.4,45.2,292.1,40.1,292.1,31.1,292.1,15.6,292.1,0,286.4,0,280.7,0],[265.8,-1,260.4,-1,256.1,1,251.9,3,249.4,6.7,247,10.4,247,15.2,247,19.5,248.8,22.5,250.5,25.6,253.4,27.2,255.9,28.7,258.9,29.3,262,29.9,265.5,29.9,273.1,29.9,280.8,29.9,280.8,25.3,280.8,20.7,274,20.7,267.3,20.7,265.7,20.7,264.1,20.4,262.6,20.2,261.5,19.3,260.5,18.6,260,17.6,259.5,16.5,259.5,15.2,259.5,12.4,261.7,10.7,263.9,9,267.6,9,270.9,9,273.6,10.5,276.4,11.9,278.1,14.5,279.7,17,279.7,20.3,281.4,17,283,13.7,281.7,8.5,279,5.3,276.4,2,273,0.5,269.6,-1,265.8,-1]]]};

// The moon, close. The map is Moonwalk's own: how steep the ground is, both ways, and how bright.
const MOON = `#version 300 es
precision highp float; precision highp sampler2D;
out vec4 result; uniform vec2 at; uniform float dpr, high, R, tilt, spin, there; uniform vec3 sun; uniform sampler2D east, north, bright;
float hash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float grain(vec2 p) { return noise(p) + .5 * noise(p * 2.1 + 7.) + .25 * noise(p * 4.3 + 3.); }
void main() {
  vec2 v = (vec2(gl_FragCoord.x, high - gl_FragCoord.y) / dpr - at) / R; float c = cos(tilt), s = sin(tilt); v = vec2(c * v.x + s * v.y, -s * v.x + c * v.y); v.y = -v.y;
  float r = length(v), px = 1. / (R * dpr); if (r > 1. + px) { result = vec4(0., 0., 0., 1.); return; }
  float z = sqrt(max(1. - r * r, 0.)), lat = asin(clamp(v.x, -1., 1.)), lon = atan(v.y, z) + spin; vec3 S = vec3(v, z);
  vec2 uv = vec2(lon / 6.2831853, .5 - lat / 3.14159265); float lod = log2(float(textureSize(east, 0).x) * px / 6.2831853) - .5 * log2(max(z, .04)); lod = max(lod, 0.);
  vec2 k = clamp((vec2(textureLod(east, uv, lod).r, textureLod(north, uv, lod).r) - .50196) * 2., -.985, .985), m = .55 * log((1. + k) / (1. - k)); float b = .35 + 1.05 * textureLod(bright, uv, lod).r;
  // Closer than the map goes, the ground is dust.
  vec2 q = vec2(lon, lat) * 150.; float e = .35, g = grain(q); vec2 d = vec2(grain(q + vec2(e, 0.)) - g, grain(q + vec2(0., e)) - g) / e; m += d * .16 * smoothstep(.05, .5, z); b *= .93 + .1 * g;
  vec3 E = normalize(vec3(0., S.z, -S.y) + 1e-5), N = cross(E, S), n = normalize(S - 1.3 * (m.x * E + m.y * N) * smoothstep(0., .2, z));
  float day = smoothstep(-.12, .3, dot(S, sun)), lam = max(dot(n, sun), 0.) * day, light = 1. - exp(-b * (pow(lam, .85) * 1.05 + .012) * 1.5);
  light += .05 * b * smoothstep(.32, .0, z) * smoothstep(1., .9995, r); result = vec4(vec3(light * .74) * clamp((1. - r) / px + .5, 0., 1.) * there, 1.);
}`;
class Moon {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false }); this.canvas = canvas; if (!gl) return; const p = gl.createProgram();
    for (const [kind, code] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, MOON]]) { const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return; gl.useProgram(p); this.u = Object.fromEntries(['at', 'dpr', 'high', 'R', 'tilt', 'spin', 'there', 'sun', 'east', 'north', 'bright'].map(n => [n, gl.getUniformLocation(p, n)]));
  }
  /** The map is only fetched when somebody comes near. */
  async load(done) {
    const { gl } = this; if (this.asked || !this.u) return; this.asked = true;
    try {
      const file = await (await fetch(innerWidth * devicePixelRatio > 1100 ? '/moon-land.webp' : '/moon-land-small.webp')).blob(), all = await createImageBitmap(file, { colorSpaceConversion: 'none' }), h = all.height / 3, pen = Object.assign(document.createElement('canvas'), { width: all.width, height: h }).getContext('2d');
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); ['east', 'north', 'bright'].forEach((name, i) => { pen.drawImage(all, 0, -h * i); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, pen.canvas); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.uniform1i(this.u[name], i); });
      this.ready = true; this.since = performance.now(); done();
    } catch { this.asked = false; }
  }
  draw(W, H, x, y, R, tilt, spin, sun) {
    if (!this.ready) return; const { gl, u, canvas } = this, d = Math.min(devicePixelRatio || 1, W > 760 ? 1.5 : 2), w = Math.round(W * d), h = Math.round(H * d); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const n = Math.hypot(...sun); gl.viewport(0, 0, w, h); gl.uniform2f(u.at, x, y); gl.uniform1f(u.dpr, d); gl.uniform1f(u.high, h); gl.uniform1f(u.R, R); gl.uniform1f(u.tilt, tilt); gl.uniform1f(u.spin, spin); gl.uniform1f(u.there, still ? 1 : soft((performance.now() - this.since) / 700)); gl.uniform3f(u.sun, sun[0] / n, sun[1] / n, sun[2] / n); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/* Something. A sentence, then only "me" is left of it, and that is pulled into one line until it is the logo. The rest of the name comes out around it. */
const Me = (() => {
  const INKS = [[255, 180, 46], [255, 127, 80], [255, 77, 141], [177, 138, 255], [46, 191, 255], [53, 221, 127]], N = 240, T = { sink: 1.7, fly: 1.85, wild: 2.05, land: 3.3, rest: 3.38, end: 4.5 };
  const LINE = 'M14 81C19 60 26 35 39 35C52 35 42 81 54 81C66 81 68 35 81 35C94 35 81 81 98 81C122 81 158 60 158 34C158 20 149 13 139 13C122 13 113 35 113 55C113 71 124 81 139 81C155 81 166 73 174 59';
  // The same two letters the plain way: an m, and an e. Between them there is nothing at first.
  const PLAIN = ['M20 81V38V54C20 42 28 37 36 37C46 37 50 43 50 54V81V54C50 42 58 37 66 37C76 37 80 43 80 54V81', 'M104 59H150C150 45 141 36 127 36C113 36 104 46 104 59C104 73 114 82 128 82C137 82 144 78 148 72'], CUT = .56;
  const walk = (d, n) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); const long = p.getTotalLength(); return Array.from({ length: n }, (_, i) => { const q = p.getPointAtLength(long * i / (n - 1)); return [q.x - 94, q.y - 81]; }); };
  let A, B; const first = Math.round(N * CUT), gap = 6; const load = () => { B = walk(LINE, N); const m = walk(PLAIN[0], first), e = walk(PLAIN[1], N - first - gap), a = m.at(-1), b = e[0]; A = [...m, ...Array.from({ length: gap }, (_, i) => [mix(a[0], b[0], (i + 1) / (gap + 1)), mix(a[1], b[1], (i + 1) / (gap + 1))]), ...e]; };
  const ink = x => { x = ((x % 6) + 6) % 6; const i = Math.floor(x); return css(blend(INKS[i], INKS[(i + 1) % 6], x - i)); }, slow = k => { k = clamp(k); return k < .5 ? 16 * k ** 5 : 1 - (2 - 2 * k) ** 5 / 2; };
  const spring = k => k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.exp(-6.2 * k) * Math.cos(k * 7.6) * (1 - k);
  /** The line at a moment. The two letters are pulled straight, one loop runs through, and it springs into the logo. */
  function shape(t, straight) {
    if (!A) load(); const k = clamp((t - T.wild) / (T.land - T.wild)); return A.map((a, i) => {
      const u = i / (N - 1), out = straight ? 1 : soft((k - u * .16) / .24), run = mix(-.2, 1.2, soft((k - .1) / .62)), turn = TAU * soft((u - run) / .34 + .5), back = spring((k - .44 - u * .22) / .34), b = B[i];
      const X = mix(-122, 122, u) + Math.sin(turn) * 32, Y = -14 - (1 - Math.cos(turn)) * 32, x = mix(a[0], X, out), y = mix(a[1], Y, out); return [mix(x, b[0], back), mix(y, b[1], back)];
    });
  }
  return { T, INKS, ink, shape, first, gap, slow, after: t => soft((t - T.land) / 1.1) };
})();

/* Snapsack. The world is a sack: a dark rim of cloth, a string through it, and a bow. Screenshots jump out of it and fall back in. */
const Sack = (() => {
  const CARDS = ['#8fd5ff', '#9fb0ff', '#ffd166', '#7be3b1', '#ffb3cc'], N = 61, y = new Float32Array(N), v = new Float32Array(N), bow = { a: 0, v: 0 };
  // Where the folds are, on a sack 1140 big: from, how it bends, to.
  const FOLDS = [[90, 566, 145, 598, 180, 650], [297, 450, 299, 545, 337, 618], [526, 381, 556, 432, 566, 487], [850, 371, 812, 432, 808, 505], [1202, 476, 1195, 575, 1146, 660], [1420, 620, 1368, 648, 1327, 698]]; let cards = [], next = .2, side = 0;
  const at = (a, half) => clamp((a / half + 1) / 2) * (N - 1), wave = (a, half) => { const p = at(a, half), i = Math.min(N - 2, Math.floor(p)), k = soft(p - i); return mix(y[i], y[i + 1], k); };
  /** Something goes in (down) or out (up). */
  const push = (a, power, half) => { const p = at(a, half); for (let i = 0; i < N; i++) v[i] += power * Math.exp(-(((i - p) / 2.6) ** 2)); bow.v += power * .0024; };
  const toss = (seen, hot) => { side = (side + .382 + Math.random() * .1) % 1; const a = mix(-.8, .8, side) * seen, way = a > 0 ? -1 : 1; cards.push({ a, to: way * mix(.05, .2, Math.random()) * seen, t: 0, long: mix(1.45, 1.95, Math.random()) * (hot ? .92 : 1), high: mix(.5, 1, Math.random()), spin: way * mix(2.4, 5.4, Math.random()), from: mix(-.5, .5, Math.random()), ink: CARDS[cards.count = ((cards.count ?? 0) + 1) % 5] }); };
  function step(dt, s) {
    const seen = Math.min(s.half, Math.asin(clamp(s.W / 2 / s.R))), steps = Math.max(1, Math.ceil(dt / .008)), d = dt / steps;
    for (let q = 0; q < steps; q++) { for (let i = 0; i < N; i++) v[i] += ((y[Math.max(0, i - 1)] + y[Math.min(N - 1, i + 1)] - 2 * y[i]) * 900 - y[i] * 130 - v[i] * 7.5) * d; for (let i = 0; i < N; i++) y[i] = clamp(y[i] + v[i] * d, -60, 60); bow.v += (-bow.a * 60 - bow.v * 3.2) * d; bow.a = clamp(bow.a + bow.v * d, -.9, .9); }
    if (s.hand && Math.abs(s.hand.angle) < s.half) push(s.hand.angle, -260 * dt, s.half);
    if (Math.abs(s.turn) < .5 && (next -= dt) < 0) { toss(seen); next = mix(.35, .75, Math.random()); }
    for (const c of cards) { const was = c.t; c.t += dt / c.long; if (was === 0) push(c.a, -150, s.half); if (c.t >= .97 && was < .97) push(c.a + c.to, 190, s.half); } const { count } = cards; cards = cards.filter(c => c.t < 1); cards.count = count;
  }
  function draw(g, s) {
    const { R, H, W, half, phone, t } = s, k = clamp(W / 1440, .62, 1.25), seen = Math.min(half, Math.asin(clamp(W / 2 / R))); if (!still) step(s.dt || 0, s);
    const card = (a, r, turn, ink) => { const w = 92 * k * (phone ? 1.05 : 1), h = 60 * k * (phone ? 1.05 : 1), b = 5 * k; g.save(); g.rotate(a); g.translate(0, -r); g.rotate(turn); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(-w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b, 17 * k); g.fill(); g.fillStyle = ink; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 12 * k); g.fill(); g.fillStyle = '#ffffffb0'; g.beginPath(); g.roundRect(-w / 2 + 11 * k, -h / 2 + 11 * k, 21 * k, 8 * k, 4 * k); g.fill(); g.restore(); };
    if (still) [[-.62, .5, 0], [-.2, 1.35, 1], [.24, 1.1, 2], [.66, .4, 3]].forEach(([a, up, i]) => card(a * seen, R + up * H * .13, a * .8, CARDS[i]));
    else for (const c of cards) { const p = c.t, up = 4 * p * (1 - p); card(c.a + c.to * p, R - 60 * k + up * (60 * k + H * (phone ? .27 : .31) * c.high), c.from + c.spin * p, c.ink); }
    // The cloth, and its folds.
    g.fillStyle = '#291d13'; g.beginPath(); for (let i = 0; i <= 120; i++) { const a = mix(-half, half, i / 120) * 1.02, r = R - wave(a, half); g.lineTo(Math.sin(a) * r, -Math.cos(a) * r); } g.lineTo(0, 0); g.closePath(); g.fill();
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#3d2920'; g.lineWidth = 10 * Math.max(.7, k); for (const f of FOLDS) { const p = i => { const a = Math.atan2(f[i] - 720, 1451 - f[i + 1]) * (phone ? 1.05 * seen / .68 : 1), deep = (1140 - Math.hypot(f[i] - 720, 1451 - f[i + 1])) * (phone ? .74 : Math.max(.8, R / 1140)), r = R - deep - wave(a, half) * (i ? .45 : .8); return [Math.sin(a) * r, -Math.cos(a) * r]; }; g.beginPath(); g.moveTo(...p(0)); g.quadraticCurveTo(...p(2), ...p(4)); g.stroke(); }
  }
  /** The string runs a bit under the rim, never quite straight, and over the feet of the letters. On the right it is tied: one loop and two ends. */
  function string(g, { R, W, half, phone, t }) {
    const k = clamp(W / 1440, .62, 1.25), z = Math.max(.72, k), thread = a => { const r = R - (28 + 9 * Math.sin(a * 7.2 + 1.1 + Math.sin(t * .5) * .35) + 3.5 * Math.sin(t * .9 + a * 5)) * z - wave(a, half) * .82; return [Math.sin(a) * r, -Math.cos(a) * r]; }; g.strokeStyle = g.fillStyle = '#fe885a'; g.lineWidth = 13 * z; g.beginPath(); for (let i = 0; i <= 90; i++) g.lineTo(...thread(mix(-half, half, i / 90) * 1.02)); g.stroke();
    const knot = Math.asin(clamp(W * (phone ? .25 : .226) / R)), [x, yy] = thread(knot), q = z * (phone ? .86 : 1), sway = Math.sin(t * 1.1) * .035, a = bow.a; g.save(); g.translate(x, yy); g.rotate(knot * .3); g.scale(q, q); g.lineWidth = 13;
    const line = (turn, path) => { g.save(); g.rotate(turn); g.beginPath(); g.moveTo(0, 0); for (const c of path) g.bezierCurveTo(...c); g.stroke(); g.restore(); }; line(a * .5 + sway, [[58, -24, 134, 0, 128, 50], [122, 100, 62, 102, 36, 60], [24, 40, 12, 14, 0, 0]]); line(a * .9 - sway, [[-18, 24, -34, 54, -62, 74]]); line(a * 1.1 + sway * 1.4, [[16, 34, 34, 56, 32, 98]]); g.beginPath(); g.ellipse(0, 0, 17, 14, 0, 0, TAU); g.fill(); g.restore();
  }
  return { draw, string, wave, burst(s) { for (let i = 0; i < 7; i++) setTimeout(() => toss(s, true), i * 70); } };
})();

/* Twelve. A cheetah takes the hill and the name on it at full speed. Its paws come down on the real edges of the letters. */
const Leap = (() => {
  function ground(g, s) {
    const { R, H, W, phone } = s, seen = Math.asin(clamp(W / 2 / R));
    // The sun, half behind the hills.
    g.save(); g.rotate(seen * (phone ? .5 : .56)); g.fillStyle = '#ffd05e'; g.beginPath(); g.arc(0, -R - H * .035, Math.min(H * .2, W * .24), 0, TAU); g.fill(); g.restore();
    const hill = (ink, deep, tall, a, b) => { g.fillStyle = ink; g.beginPath(); for (let i = 0; i <= 90; i++) { const q = mix(-s.half, s.half, i / 90) * 1.02, r = R - deep + tall * Math.sin(q * a + b); g.lineTo(Math.sin(q) * r, -Math.cos(q) * r); } g.lineTo(0, 0); g.closePath(); g.fill(); };
    hill('#f2682c', 0, 0, 1, 0); hill('#c93f1d', H * .085, H * .026, 5.2, .7);
  }
  const UP = 300, DOWN = 380, SPEED = 1320, fire = Cheetah.fire(); let cat = null, rest = 0, key = '', z = 1, laps = 0;
  /** It works in the flat plane of the picture, with the middle of the world at 0, 0. */
  function walk(g, s, app, dt) {
    const { R } = s, S = app.size / 100, one = app.letters, now = [s.W, s.H, app.size].join(); if (!app.font) return; if (now !== key || !s.play) { key = now; cat = null; rest = .5; laps = 0; fire.clear(); } if (!s.play && !still) return; if (!still && (rest -= dt) > 0) return;
    if (!cat) {
      z = S * (s.phone ? .37 : .3); const font = px => app.font.replace(/[\d.]+px/, px + 'px'), tops = one.map(l => { g.font = app.font; return Cheetah.edge(l.char, g.measureText(l.char).width, 100, font); });
      const spot = (i, u, v) => { const a = one[i].a + app.shift, r = app.base + (v + one[i].up * 7) * S; return [(Math.cos(a) * u * S + Math.sin(a) * r) / z, (Math.sin(a) * u * S - Math.cos(a) * r) / z]; }, low = x => -Math.sqrt(Math.max(0, R * R / z / z - x * x));
      const all = tops.flatMap((l, i) => l.map(([u, v], j) => { const [x, y] = spot(i, u, v), e = l[Math.max(0, j - 5)][1], f = l[Math.min(l.length - 1, j + 5)][1]; return { i, u, v, x, y, dear: (Math.max(...l.map(p => p[1])) - v) * S / z * 1.4 + Math.abs(e - f) * S / z * 2.5 + (j < 4 || j > l.length - 5 ? 20 : 0) }; })), a = Math.min(...all.map(p => p.x)), b = Math.max(...all.map(p => p.x)), edge = Math.min(s.W / 2, R * .98) / z + 220;
      const tall = []; for (let x = a; x <= b; x += 6) tall.push(Math.max(0, ...all.filter(p => Math.abs(p.x - x) < 30).map(p => low(p.x) - p.y))); const line = Cheetah.over(tall, 6);
      const high = x => { if (x < a - UP || x > b + DOWN) return 0; if (x < a) { const k = 1 + (x - a) / UP; return line[0] * (1 - (1 - k) ** 2) + 26 * Math.sin(k * Math.PI); } if (x < b) { const i = (x - a) / 6, n = Math.min(line.length - 1, Math.floor(i)); return mix(line[n], line[Math.min(line.length - 1, n + 1)], i % 1); } const k = (x - b) / DOWN; return line.at(-1) * (1 - k * k) + 20 * Math.sin(k * Math.PI); };
      const step = x => { if (x < a - UP * .62 || x > b + DOWN * .72) return { x, y: low(x) }; if (x < a - 22 || x > b + 22) return null; const p = all.reduce((m, p) => p.dear + Math.abs(p.x - x) < m.dear + Math.abs(m.x - x) ? p : m); return { ...p }; };
      const jump = a - UP - 180, first = UP - 172 + (tops[0].at(-1)[0] - tops[0][0][0]) * S / z / 2, off = b - 180, land = jump + 500 + first, close = (d, s) => Math.max(-.116 * s, d / Math.max(1, Math.round(d / s)) - s);
      cat = Cheetah({ path: x => low(x) - high(x), step, landed(p) { fire.print(p.x, p.y, (laps + 1) * .42 - .5, p.i >= 0 && (() => spot(p.i, p.u, p.v))); if (p.i >= 0) one[p.i].v -= 30; } }); cat.spot = spot; cat.edge = edge; cat.plan = (x, s) => { const over = Math.max(0, b + DOWN - 250 - x - s); return Math.abs(x - jump) < 40 ? land - x - s > -.116 * s ? land - x - s : over : x < jump ? close(jump - x, s) : x < off - 60 ? off - x < s * .8 ? over : close(off - x, s) : x < b + 120 ? Math.max(0, b + DOWN + 250 - x - s) : 0; }; cat.reset(jump - 500 * Math.max(1, Math.ceil((jump + edge) / 500))); if (still) for (let i = 0; i < 400 && cat.x < a + 260; i++) cat.tick(12);
    }
    const hold = () => { for (const { spot: p } of cat.feet) if (p?.i >= 0) [p.x, p.y] = cat.spot(p.i, p.u, p.v); }; if (!still) { const v = SPEED * (1 + laps * .4), all = Math.min(dt, .1) * v, n = Math.ceil(all / 40); cat.pace = v / 2750; for (let i = 0; i < n; i++) { hold(); cat.tick(all / n); } fire.feed(cat, laps * .42 - .1, Math.min(dt, .1)); } hold();
    g.save(); g.scale(z, z); cat.draw(g, { skin: '#fff6e2', shade: '#dfa55c', ink: '#1d1210' }); fire.draw(g, cat); g.restore(); if (cat.x > cat.edge + 160 + laps * 60) { cat = null; rest = Math.max(.9, 2.6 - laps * .4); laps++; fire.clear(); }
  }
  return { ground, walk };
})();

/* Rocks. The world is one of them, so close that you only see the top of his head. His eyes go where you go. */
const Face = (() => {
  let x = 0, y = 0, shut = 0, next = 2, spin = 0;
  const eyes = (g, away, w, h, lid) => { g.fillStyle = '#17171a'; for (const side of [-1, 1]) { g.beginPath(); g.ellipse(side * away, 0, w, Math.max(w * .16, h * (1 - lid)), 0, 0, TAU); g.fill(); } };
  function ground(g, s) {
    const { R, H, W, phone, dt, t } = s, seen = Math.asin(clamp(W / 2 / R)), to = s.hand ? clamp(s.hand.angle / seen, -1, 1) : Math.sin(t * .5) * .55 * soft(Math.sin(t * .23) * 3), k = 1 - Math.exp(-(dt || 0) * 8); x += (to - x) * k; y += ((s.hand ? -.4 : .1 * Math.sin(t * .4)) - y) * k;
    if ((next -= dt || 0) < 0) { shut = 1; next = 2.2 + Math.random() * 3.4; } shut = Math.max(0, shut - (dt || 0) * 5.5); g.fillStyle = '#f4f4f4'; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    const w = phone ? W * .078 : Math.min(W * .058, H * .1); g.save(); g.translate(x * W * .028, -R + H * (phone ? .125 : .255) + y * H * .016); eyes(g, phone ? W * .165 : W * .335, w, w * 1.16, Math.sin(shut * Math.PI)); g.restore();
  }
  /** The o in the name is one of them too. He rolls in place when you come close. */
  const o = (g, near, dt) => { spin += ((near > .3 ? TAU : 0) - spin) * (1 - Math.exp(-dt * 5)); g.fillStyle = '#f4f4f4'; g.beginPath(); g.arc(0, -26.500, 28, 0, TAU); g.fill(); g.save(); g.translate(0, -26.500); g.rotate(spin); g.translate(x * 6, y * 5 - 2); eyes(g, 9.500, 5.400, 6.300, Math.sin(shut * Math.PI)); g.restore(); };
  return { ground, o };
})();

/* Each world: how its name is written, and its ground. Everything is drawn around the middle of the world, with the horizon straight above it. */
const WORLDS = [
  { key: 'moonwalk', weight: 600, ink: '#fff' },
  { key: 'rocks', weight: 650, ink: '#f4f4f4', sky: () => '#3d5bff', ground: (g, s) => Face.ground(g, s) },
  { key: 'pallow', weight: 800, ink: '#000', sky: () => '#fff',
    // A voice stands under the horizon.
    ground(g, s) { const half = s.half, n = 2 * Math.round(half * s.R / (s.phone ? 30 : 50)) + 1, w = 2 * half * s.R / n * .46, deep = s.H * (s.phone ? .15 : .2); g.fillStyle = '#000'; for (let i = 0; i < n; i++) { const a = mix(-half, half, (i + .5) / n), near = s.hand ? Math.exp(-(((s.hand.angle - a) * s.R / w) ** 2) / 9) : 0, h = Math.max(w, deep * clamp(.12 + .8 * voice(Math.abs(i - (n - 1) / 2) * 1.1, s.t * 1.15) + .6 * near)); g.save(); g.rotate(a); g.beginPath(); g.roundRect(-w / 2, -s.R + s.gap, w, h, w / 2); g.fill(); g.restore(); } } },
  { key: 'manilla', weight: 700, ink: '#261900', sky: s => css(s.room),
    // One big folder, as round as the world, with things sticking out of it.
    ground(g, s) {
      const { R, H, W } = s, half = Math.asin(clamp(W * .46 / R)), h = HUES[s.hue], edge = H * (s.phone ? .075 : .1), base = lch(sunny(h) ? .82 : .7, .16, h), dark = blend(base, [0, 0, 0], .22);
      const sheet = (r, a, b) => { const c = Math.min(22, W * .03), x = Math.sin(a) * r, y = -Math.cos(a) * r, X = Math.sin(b) * r, Y = -Math.cos(b) * r, low = -R + H * 1.6; g.beginPath(); g.moveTo(x, low); g.lineTo(x, y + c); g.quadraticCurveTo(x, y, Math.sin(a + c / r) * r, -Math.cos(a + c / r) * r); g.arc(0, 0, r, a + c / r - Math.PI / 2, b - c / r - Math.PI / 2); g.quadraticCurveTo(X, Y, X, Y + c); g.lineTo(X, low); g.closePath(); };
      const back = R - s.gap * .6, front = R - s.gap - edge; g.fillStyle = css(dark); sheet(back, -half, -half * .42); g.fill(); sheet(back - edge * .3, -half, half); g.fill();
      const n = s.phone ? 5 : 7, wide = 2 * half * R / n; for (let i = 0; i < n; i++) { const a = mix(-half, half, (i + .5) / n) * .92, near = s.hand ? Math.exp(-(((s.hand.angle - a) * R / wide) ** 2) * 1.6) : 0, lift = s.lift[i] = mix(s.lift[i] ?? 0, near, .14), tall = edge * Math.min(1, .56 + .16 * Math.sin(Math.abs(i - (n - 1) / 2) * 2.2 + 1) + .04 * Math.sin(s.t * .9 + i * 1.7) + .4 * lift), w = wide * .94, c = HUES[(s.hue + 1 + i) % HUES.length], q = Math.min(16, w * .1); g.save(); g.rotate(a); g.translate(0, -front - tall); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(-w / 2, 0, w, tall + edge, q); g.fill(); g.fillStyle = css(lch(sunny(c) ? .84 : .74, .16, c)); g.beginPath(); g.roundRect(-w / 2 + q * .6, q * .6, w - q * 1.2, tall + edge - q * 1.2, q * .6); g.fill(); g.restore(); }
      g.fillStyle = css(blend(base, [255, 255, 255], .3)); sheet(front, -half, half); g.fill(); g.strokeStyle = '#ffffffa0'; g.lineWidth = 2; g.stroke();
    } },
  { key: 'something', weight: 650, ink: '#000', sky: () => '#fff',
    // Black ground, and one long line that never stops writing.
    ground(g, s) {
      const { R, H, half } = s; g.fillStyle = '#000'; g.beginPath(); g.arc(0, 0, R - s.gap, 0, TAU); g.fill(); const go = Me.after(s.play); if (go <= 0) return;
      const tall = H * (s.phone ? .045 : .07), pitch = tall * (s.phone ? 3.3 : 2.4) / R, r0 = R - H * (s.phone ? .53 : .545), n = 260, head = still ? half : -half + ((s.t * .16) % 2.6) * half * 1.15, long = half * 1.5; g.lineWidth = H * (s.phone ? .013 : .018); g.lineCap = g.lineJoin = 'round'; g.globalAlpha = go;
      const point = a => { const u = a / pitch * TAU, size = tall * (.72 + .28 * Math.sin(a * 5.3 + 1)); return [a + size * Math.sin(u) * 1.05 / R, r0 + size * Math.cos(u)]; };
      const from = Math.max(-half, head - long), to = Math.min(half, head); if (to > from) { g.strokeStyle = '#fff'; g.beginPath(); for (let j = 0; j <= n; j++) { const [a, r] = point(mix(from, to, j / n)); g.lineTo(Math.sin(a) * r, -Math.cos(a) * r); } g.stroke(); }
      g.globalAlpha = 1;
    } },
  { key: 'snapsack', weight: 700, ink: '#291d13', sky: () => '#fdd8c0', ground: (g, s) => Sack.draw(g, s) },
  { key: 'twelve', weight: 700, ink: '#1d1210', sky: () => '#ffb62e', ground: (g, s) => Leap.ground(g, s) },
  { key: 'next', weight: 600, ink: '#fff', outline: true, sky: () => '#1c1e24',
    // Nobody knows yet what it is. They are already building it.
    ground(g, s) {
      const { R, H, W, office } = s, high = H - s.horizon; g.save(); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip(); g.fillStyle = '#1a1b1f'; g.fillRect(-W, -R, 2 * W, 2 * R);
      // Its lights go on when it comes to the front.
      if (office?.ready && Math.abs(s.turn) < .65) {
        const wide = W * 1.18; office.draw(wide, high, Math.min(devicePixelRatio || 1, s.phone ? 2 : 1.5), s.t, s.dt, { look: s.look, still, wide: s.phone ? 3.4 : 3.5 }); g.globalAlpha = 1 - soft((Math.abs(s.turn) - .1) / .55); g.drawImage(office.canvas, -wide / 2, -R, wide, high); g.globalAlpha = 1;
        const away = clamp(Math.abs(s.turn) * 9); if (away > .01) for (const [x, y, X, Y] of [[-wide / 2, 0, -W * .34, 0], [wide / 2, 0, W * .34, 0], [0, -R + high, 0, -R + high * .7]]) { const f = g.createLinearGradient(x, y, X, Y); f.addColorStop(0, `rgb(26 27 31 / ${away})`); f.addColorStop(1, 'rgb(26 27 31 / 0)'); g.fillStyle = f; g.fillRect(-wide / 2 - 1, -R - 1, wide + 2, high + 2); }
        const f = g.createLinearGradient(0, -R + high, 0, -R + high * .72); f.addColorStop(0, '#0b0b0dcc'); f.addColorStop(1, '#0b0b0d00'); g.fillStyle = f; g.fillRect(-wide / 2, -R, wide, high);
      }
      g.restore();
    } },
];

/** `alone` is for a page of its own: there is nothing to scroll there, somebody else opens a world and says how far it is up. */
return function (el, L, alone) {
  const hall = el.querySelector('.hall'), title = hall.querySelector('h2'), moon = new Moon(hall.querySelector('.moon')), g = hall.querySelector('.land').getContext('2d'); title.textContent = L.discover;
  const about = { moonwalk: L.about, rocks: L.rocks, pallow: L.pallow, manilla: L.manilla, something: L.something, snapsack: L.snapsack, twelve: L.twelve, next: L.more }, called = { moonwalk: 'Moonwalk', rocks: 'Rocks', pallow: 'Pallow', manilla: 'Manilla', something: 'Something', snapsack: 'Snapsack', twelve: 'Twelve', next: L.next };
  const ways = { moonwalk: `<a class="way" href="moonwalk.html"><svg><use href="#m"/></svg><span>${L.meet}</span></a><small>${L.free}</small>`, rocks: `<a class="way" href="/rocks"><span>${L.meet.replace('Moonwalk', 'Rocks')}</span></a><small>${L.android}</small>`, pallow: `<a class="way" href="/pallow"><i></i><span>${L.meet.replace('Moonwalk', 'Pallow')}</span></a><small>${L.free}</small>`, manilla: `<a class="way" href="/manilla"><span>${L.meet.replace('Moonwalk', 'Manilla')}</span></a><small>${L.free}</small>`, something: `<a class="way" href="/something"><span>${L.meet.replace('Moonwalk', 'Something')}</span></a><small>${L.free}</small>`, snapsack: `<a class="way" href="/snapsack"><svg viewBox="22 14 210 220"><path fill-rule="evenodd" d="M151.95 83.5C156.47 86.15 161.58 87.42 166.5 89.33C177.88 93.76 187.95 99.53 197.5 107.26C213.18 119.94 222.54 137.67 225.16 157.5C230.22 195.74 211.1 219.66 173.5 224.74C158.31 226.79 142.78 225.81 127.5 225.81C99.77 225.81 54.17 229.13 37.05 201.5C33.07 195.07 31.17 187.86 29.83 180.5C27.42 167.26 28.63 153.08 33.29 140.5C41.37 118.69 59.36 101.67 80.5 92.27C89.98 88.06 104.15 86.66 110.16 77.5C96.78 63.09 84.71 82.49 75.5 72.92C73.1 70.43 71.88 66.91 72.63 63.5C75.03 52.58 92.33 50.04 101.5 51.14C108.78 52.02 115.06 55.9 121.5 58.17C129.11 44.21 139.95 33.34 154.5 26.71C200.17 5.9 221.23 53.03 189.5 72.67C178.13 79.71 165.03 81.82 151.95 83.5ZM143.18 62.5C150.84 63.31 179.83 59.49 182.83 50.5C183.56 48.33 183.06 46.65 182.83 44.5C170.15 36.2 150.41 52.5 143.18 62.5Z"/></svg><span>${L.meet.replace('Moonwalk', 'Snapsack')}</span></a><small>${L.free}</small>`, twelve: `<small>${L.soon}</small>`, next: '' };
  const cut = text => Intl.Segmenter ? [...new Intl.Segmenter(document.documentElement.lang, { granularity: 'grapheme' }).segment(text)].map(s => s.segment) : [...text];
  const mark = new Path2D(), moonPart = new Path2D(LOGO.moon); mark.addPath(moonPart); for (const [x, y, r] of LOGO.dots) { mark.moveTo(x + r, y); mark.arc(x, y, r, 0, TAU); }
  /** The logo in one color and one piece, so that it can be see-through. */
  const stamp = ink => { const c = Object.assign(document.createElement('canvas'), { width: 212, height: 212 }), m = c.getContext('2d'); m.translate(106, 106); m.fillStyle = m.strokeStyle = ink; m.lineWidth = 7; m.lineJoin = 'round'; m.fill(mark); m.stroke(moonPart); return c; };
  const apps = WORLDS.map((world, i) => { const { key } = world, say = document.createElement('div'); say.className = 'say'; say.dataset.app = key; say.innerHTML = `<h3></h3><p></p>${ways[key]}`; say.querySelector('h3').textContent = called[key]; const p = say.querySelector('p'); p.textContent = about[key]; hall.append(say); const plain = key === 'something' || !SHAPES[key]; return { ...world, i, say, p, play: 0, letters: (SHAPES[key] ?? cut(called[key])).map(one => ({ shape: !plain && one, char: one, up: 0, v: 0 })), since: 0 }; });
  const LAST = apps.length - 1, LONG = LAST + 1.35, by = k => apps.find(a => a.key === k);

  let W = 0, H = 0, R = 0, STEP = 2, x0 = 0, y0 = 0, phone = false, T = still ? 1 : 0, seen = false, loop = 0, last = 0, clock = 0, hand = null, light = [0, 0], hue = 0, room = lch(.82, .165, 84), lift = [], office = null, wrote = -9, near = 0, goal = 0, up = 0;
  function measure() {
    W = hall.clientWidth; H = hall.clientHeight; phone = W <= 760; const d = Math.min(devicePixelRatio || 1, 2); g.canvas.width = Math.round(W * d); g.canvas.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0); x0 = W / 2;
    // The middle of the world stays below the screen, and a world is as wide as it takes to fill it.
    const horizon = H * (phone ? .37 : .365); R = phone ? H - horizon + W * .24 : Math.max(W * .8, H * 1.05); y0 = horizon + R; STEP = Math.min(Math.PI * .95, Math.max(1.95, 2 * Math.atan(W / 2 / Math.max(1, y0 - H)) + .14));
    const pen = measure.pen ??= document.createElement('canvas').getContext('2d');
    for (const app of apps) {
      app.font = `${app.weight} 100px ${getComputedStyle(hall).fontFamily}`; pen.font = app.font; let x = 0;
      for (const one of app.letters) {
        const { shape } = one;
        if (one.char === 'me') { app.thick = pen.measureText('x').actualBoundingBoxAscent / 62; const w = 176 * app.thick; one.from = x + 1; one.to = x + 1 + w; one.at = x + 1 + w / 2; one.tall = 60; x += w + 3; }
        else if (!shape) { const m = pen.measureText(one.char); one.from = x - m.actualBoundingBoxLeft; one.to = x + m.actualBoundingBoxRight; one.at = x + m.width / 2; one.tall = m.actualBoundingBoxAscent; x += m.width - 1; }
        else if (shape.bar !== undefined) { one.from = shape.bar; one.to = shape.bar + 15; one.at = shape.bar + 7.5; one.tall = 76; }
        else { const all = shape.flatMap(line => line.filter((_, i) => i % 4 === 0)); one.from = Math.min(...all); one.to = Math.max(...all); one.at = (one.from + one.to) / 2; }
      }
      const left = Math.min(...app.letters.map(l => l.from)), right = Math.max(...app.letters.map(l => l.to)), middle = (left + right) / 2, high = app.key === 'next' ? 74 : 78;
      // One half of a name is often heavier than the other (a wide M, a thin k). The letters give way a little, until both weigh the same.
      const L = (right - left) / 2; let mass = 0, pull = 0; for (const one of app.letters) { let area = 0; if (!one.shape || one.shape.bar !== undefined) area = (one.to - one.from) * (one.shape ? 70 : 40); else { for (const line of one.shape) for (let i = 0, n = line.length; i < n - 4; i += 4) area += (line[i] * line[i + 5] - line[i + 4] * line[i + 1]) / 2; area = Math.abs(area); } mass += area; pull += area * (one.at - middle); }
      const give = clamp(-pull / mass * .8, -.07 * L, .07 * L), even = x => x + give * (1 - ((x - middle) / L) ** 2); for (const one of app.letters) one.at = even(one.at);
      app.size = Math.min(2 * Math.asin(clamp(W * (phone ? .45 : .405) / R)) * R / (right - left) * 100, H * (phone ? .15 : .34), horizon * .86 / high * 100); const S = app.size / 100, base = R + app.size * (app.key === 'snapsack' ? -.02 : app.i ? .025 : -.015); app.hang = pen.measureText('g').actualBoundingBoxDescent * S * .94;
      // Each letter bends with the world. What counts for the middle is the ink that you see, at its foot and at its widest.
      let low = 0, far = 0; const see = (a, r) => { low = Math.min(low, Math.sin(a) * r); far = Math.max(far, Math.sin(a) * r); };
      for (const one of app.letters) {
        one.a = (one.at - middle) * S / R; one.path = null; if (!one.shape || one.shape.bar !== undefined) { see((one.from - middle) * S / R, base + one.tall * S); see((one.to - middle) * S / R, base + one.tall * S); continue; }
        const path = one.path = new Path2D(), put = (px, py) => { const r = base + py * S, t = (even(px) - one.at) * S / R; see(one.a + t, r); return [Math.sin(t) * r, -Math.cos(t) * r]; };
        for (const line of one.shape) { let [px, py] = line, p = put(px, py); path.moveTo(...p); for (let i = 2; i < line.length; i += 4) { const [cx, cy, ex, ey] = line.slice(i, i + 4), m = put((px + 2 * cx + ex) / 4, (py + 2 * cy + ey) / 4), e = put(ex, ey); path.quadraticCurveTo(2 * m[0] - (p[0] + e[0]) / 2, 2 * m[1] - (p[1] + e[1]) / 2, ...e); [px, py, p] = [ex, ey, e]; } path.closePath(); }
      }
      app.base = base; app.shift = -(low + far) / 2 / base * .85;
    }
    hall.style.setProperty('--top', horizon + H * (phone ? .13 : .11) + 'px');
  }
  /** Which world is in front, and how far it has turned. Each one rests for a while. */
  const place = () => { if (alone) return near; const t = Math.max(0, T - 1), n = Math.min(LAST, Math.floor(t)); return Math.min(LAST, n + soft((t - n - .24) / .72)); };
  const come = () => clamp(-el.getBoundingClientRect().top / Math.max(1, el.offsetHeight - H)) * LONG;
  const seek = i => { i = clamp(i, 0, LAST); if (alone) { if (i !== goal) { goal = i; alone.turned(apps[i].key); } if (still) { near = i; draw(0); } return; } if (still) { T = i + 1; return draw(0); } scrollTo({ top: el.offsetTop + (el.offsetHeight - H) * (i + 1.1) / LONG, behavior: 'smooth' }); };
  function step(t) {
    const dt = clamp((t - last) / 1000, 0, .034); last = t; clock += dt; if (!alone) T += clamp((come() - T) * (1 - Math.exp(-dt * 8)), -2 * dt, 2 * dt); else if (!grip?.held) near = Math.abs(goal - near) < .0004 ? goal : near + clamp((goal - near) * (1 - Math.exp(-dt * 5)), -2 * dt, 2 * dt);
    const to = hand ? [hand.x / W - .5, hand.y / H - .5] : [Math.sin(clock * .25) * .12, 0]; light = light.map((v, i) => v + (to[i] - v) * (1 - Math.exp(-dt * 3)));
    const h = HUES[hue]; room = blend(room, lch(sunny(h) ? .82 : .7, .165, h), 1 - Math.exp(-dt * 7)); draw(dt); loop = seen ? requestAnimationFrame(step) : 0;
  }
  function wake() { if (still) return draw(0); if (!loop && seen) { last = performance.now(); loop = requestAnimationFrame(step); } }

  function draw(dt) {
    const at = place(), rise = alone ? up : clamp(T), under = (1 - rise * (2 - rise)) * (H * (alone ? 1.04 : .93) - (y0 - R)), y = y0 + under, angle = hand ? Math.atan2(hand.x - x0, y - hand.y) : 0; g.clearRect(0, 0, W, H);
    title.style.visibility = rise < 1 ? 'visible' : 'hidden'; title.style.transform = `translateY(${under - (H * .93 - (y0 - R))}px)`;
    if (at < 1) { if (alone) moon.load(() => draw(0)); } if (at < 1) moon.draw(W, H, x0, y, R, -at * STEP, clock * .012 + T * .34, [light[0] * 1.1, -.2 - light[1] * .6, .62]);
    for (const app of apps) {
      const turn = (app.i - at) * STEP, on = Math.abs(turn) < STEP * .97; app.play = still ? 99 : !on ? 0 : app.play || Math.abs(turn) < .3 && rise >= 1 ? app.play + dt : 0; app.since = Math.abs(turn) < .3 && rise >= 1 ? app.since + dt : 0; app.say.style.visibility = on && Math.abs(turn) < 1.2 && rise > .5 ? 'visible' : 'hidden'; app.say.inert = Math.abs(turn) > .15 || rise < .98; if (!on) continue;
      app.say.style.transformOrigin = `${x0}px ${y0 - (parseFloat(hall.style.getPropertyValue('--top')) || 0)}px`; app.say.style.transform = `translateY(${under}px) rotate(${turn}rad)`; if (app.i === 0 || alone) app.say.style.opacity = soft(rise * 4 - 3);
      g.save(); g.translate(x0, y); g.rotate(turn); const scene = { W, H, R, phone, t: clock, room, hue, lift, office, dt, turn, play: app.play, look: light, horizon: y0 - R, gap: H * .018, half: STEP / 2, hand: hand && Math.abs(turn) < .1 ? { angle } : null };
      if (app.sky) { const far = Math.hypot(W, y) * 1.1, half = STEP / 2 + .001; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, far, -half - Math.PI / 2, half - Math.PI / 2); g.clip(); g.fillStyle = app.sky(scene); g.fillRect(-far, -far, 2 * far, 2 * far); app.ground(g, scene); }
      // DotMoon's logo stays in the corner while the worlds turn behind it, and each world gives it its own color.
      const size = phone ? 40 : 54, side = Math.max(20, Math.min(72, W * .044)); g.save(); g.rotate(-turn); g.translate(W - side - size / 2 - x0, side * (phone ? 1.1 : .62) + size / 2 - y); g.globalAlpha = .42 * soft(rise * 3 - 2); g.drawImage(app.mark ??= stamp(app.ui ?? app.ink), -size / 2, -size / 2, size, size); g.restore();
      if (app.key === 'something') reveal(app, dt, scene); else { name(app, dt, scene.hand, rise); if (app.key === 'twelve') Leap.walk(g, scene, app, dt); } if (app.key === 'snapsack') Sack.string(g, scene); g.restore();
    }
    write(by('pallow')); if (at > LAST - 2.6 || still) office ??= new Office(document.createElement('canvas'), '?', () => still && draw(0));
  }
  /** The name stands on the horizon, letter by letter. */
  function name(app, dt, hand, rise) {
    const S = app.size / 100, { base } = app; g.font = app.font; g.textAlign = 'center'; g.fillStyle = g.strokeStyle = app.ink; g.lineJoin = 'round'; let bar = 0;
    app.letters.forEach((one, i) => {
      const a = one.a + app.shift, near = hand ? Math.exp(-(((hand.angle - a) * R / app.size) ** 2) * 5) : 0; one.v += ((near - one.up) * 210 - one.v * 15) * dt; one.up += one.v * dt;
      const since = clock - (office?.struck ?? -9) - Math.abs(a) * .5, hop = app.key === 'next' && since > 0 && since < .42 ? Math.sin(since / .42 * Math.PI) * 5 * Math.exp(-Math.abs(a) * 3) : 0, born = app.i && !alone ? 1 : pop(clamp((rise - .52) * 3.4 - i * .09)); if (born <= .01) return;
      g.save();
      if (born !== 1) { g.beginPath(); g.rect(-2 * R, -2 * R, 4 * R, 4 * R); g.arc(0, 0, base, 0, TAU); g.clip('evenodd'); }
      g.rotate(a); g.translate(0, -(one.up * 7 + hop - (1 - born) * 95) * S + (app.key === 'snapsack' ? Sack.wave(a, STEP / 2) * .9 : 0));
      if (one.path) g.fill(one.path);
      else if (one.shape) { const t = clock * (bar ? 6.1 : 5.2) + bar * 2, live = .5 + .5 * Math.sin(t) * Math.sin(t * .37 + bar), h = (bar ? 60 + 16 * live : 76 - 18 * live) * S; bar++; g.beginPath(); g.roundRect(-7.5 * S, -base - h, 15 * S, h, 7.5 * S); g.fill(); }
      else if (app.key === 'rocks') { g.translate(0, -base); g.scale(S, S); if (one.char === 'o') Face.o(g, near, dt); else g.fillText(one.char, 0, 0); }
      else if (app.key === 'snapsack' || app.key === 'twelve') { g.translate(0, -base); g.scale(S, S); g.fillText(one.char, 0, 0); }
      else if (!app.outline) { g.translate(0, -base); g.scale(S, S); g.strokeStyle = '#fff'; g.lineWidth = 9; g.strokeText(one.char, 0, 0); g.fillText(one.char, 0, 0); }
      else { g.translate(0, -base); g.scale(S, S); g.lineWidth = 3.4; g.strokeText(one.char, 0, 0); g.fillStyle = '#1c1e24'; g.fillText(one.char, 0, 0); }
      g.restore();
    });
  }
  /** The sentence, the line, and the name around it. */
  function reveal(app, dt, s) {
    const t = app.play, { T } = Me, S = app.size / 100, { base } = app, q = app.thick * S, mid = app.letters.find(l => l.char === 'me'), land = R - s.gap; g.font = app.font; g.textAlign = 'center'; app.say.style.opacity = soft((t - T.rest - .5) / .6);
    const pen = measure.pen; pen.font = app.font; const [before, after] = L.remembers.split('{}').map(cut), has = !!after, fat = app.thick * 1.117, wide = 150 * fat, letters = []; let x = 0, when = .12;
    for (const c of before) { const w = pen.measureText(c).width; letters.push([c, x + w / 2, when]); x += w; when += .036; } const from = has ? when : 2, mine = x + 84 * fat; if (has) { x += wide; when += .3; for (const c of after) { const w = pen.measureText(c).width; letters.push([c, x + w / 2, when]); x += w; when += .036; } }
    const all = x, small = Math.min(S, (phone ? W * .84 : W * .66) / all, s.horizon * .5 / 100), k = small / S * 1.117, hang = Math.max(0, Math.max(...letters.map(([c]) => pen.measureText(c).actualBoundingBoxDescent)) - 3) * small;
    const above = () => { g.beginPath(); g.rect(-2 * R, -2 * R, 4 * R, 4 * R); g.arc(0, 0, land, 0, TAU); g.clip('evenodd'); };
    // The sentence is typed, and later sinks behind the horizon.
    if (t < T.fly + .9) { g.save(); above(); g.fillStyle = '#000'; letters.forEach(([c, x, when], i) => { const a = (x - all / 2) * small / R, born = pop((t - when) * 6), gone = clamp((t - T.sink - i * .014) / .42) ** 2; if (t < when || gone >= 1) return; g.save(); g.rotate(a + gone * (i % 2 ? .02 : -.02)); g.translate(0, -base - hang + ((1 - born) * 40 + gone * 160) * small); g.rotate(gone * (i % 2 ? .5 : -.5)); g.scale(small, small); g.fillText(c, 0, 0); g.restore(); }); g.restore(); }
    if (t < when + .1) { const last = letters.findLast(l => l[2] <= t), next = letters.find(l => l[2] > t), at = !last ? 0 : !next ? all : has && t >= from && t < from + .4 && last[2] < from ? mine + mix(-84, 62, (t - from) / .4) * fat : last[1] + pen.measureText(last[0]).width / 2; g.save(); g.rotate((at + 8 - all / 2) * small / R); g.fillStyle = '#000'; g.beginPath(); g.roundRect(-3 * small, -base - hang - 74 * small, 6 * small, 82 * small, 3 * small); g.fill(); g.restore(); }
    // So, and thing. The g stands on the ground like the others, it doesn't hang into it.
    const order = [1, 0, 9, 0, 1, 2, 3, 4]; app.letters.forEach((one, i) => {
      if (one === mid) return; const a = one.a + app.shift, near = s.hand ? Math.exp(-(((s.hand.angle - a) * R / app.size) ** 2) * 5) : 0, born = pop((t - T.rest - order[i] * .075) * 2.7); if (t < T.rest + order[i] * .075) return; one.v += ((near - one.up) * 210 - one.v * 15) * dt; one.up += one.v * dt;
      g.save(); if (t < T.end) above(); g.rotate(a); g.translate(0, -base - (one.char === 'g' ? app.hang : 0) - (one.up * 7 - (1 - born) * 105) * S); g.scale(S, S); g.fillStyle = '#000'; g.fillText(one.char, 0, 0); g.restore();
    });
    // "me": where it is in the sentence, then big in the middle, then where it belongs.
    if (t > from) {
      const slot = mid.a + app.shift, start = has ? (mine - all / 2) * small / R : 0, big = Math.min(2.1, s.horizon * .7 / (84 * q), W * .62 / (176 * q)), one = when => { const f = Me.slow((when - T.fly) / .62), l = clamp((when - T.land) / .55), e = l ? 1 + 2.2 * (l - 1) ** 3 + 1.2 * (l - 1) ** 2 : 0; return { a: mix(mix(start, 0, f), slot, e), k: mix(mix(k, big, f), 1, e), lift: has ? hang * (1 - f) : 0 }; };
      const near = s.hand ? Math.exp(-(((s.hand.angle - slot) * R / app.size) ** 2) * 2) : 0; mid.v += ((near - mid.up) * 210 - mid.v * 15) * dt; mid.up += mid.v * dt;
      const line = (when, color) => {
        const { a, k: z, lift } = one(when), pts = Me.shape(when, !has), size = q * z, shown = Math.ceil(clamp((when - from) / (has ? .4 : .3)) * pts.length), put = ([x, y]) => { const r = base + lift - y * size + mid.up * 7 * S, b = a + x * size / R; return [Math.sin(b) * r, -Math.cos(b) * r]; };
        g.beginPath(); let open = false; for (let i = 0; i < shown; i++) { if (has && when < T.wild && i >= Me.first && i < Me.first + Me.gap) { open = false; continue; } const p = put(pts[i]); open ? g.lineTo(...p) : g.moveTo(...p); open = true; } g.lineWidth = mix(11.5, 16, soft((when - T.fly) / .9)) * size; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = color; g.stroke();
      };
      line(t, '#000');
    }
  }
  /** Pallow's sentence is written while you look, the way Pallow writes. */
  function write(app) {
    if (still) return; const text = [...about.pallow], n = app.since ? Math.min(text.length, Math.floor(Math.max(0, Math.min(app.since, clock - wrote) - .2) * 26)) : 0; if (n === write.was) return; write.was = n;
    const rest = document.createElement('i'), mark = document.createElement('u'); rest.textContent = text.slice(n).join(''); app.p.replaceChildren(text.slice(0, n).join(''), mark, rest);
  }

  // Your hand can turn the world too: pull it to the side.
  let grip = null; const front = () => Math.round(place());
  hall.addEventListener('pointerdown', e => { if (e.button || e.target.closest('a') || (alone ? up : T) < .9) return; grip = { x: e.clientX, id: e.pointerId, top: scrollY, at: front(), moved: 0 }; });
  addEventListener('pointermove', e => { if (!grip || e.pointerId !== grip.id) return; grip.moved = e.clientX - grip.x; if (!grip.held && Math.abs(grip.moved) > 8) { grip.held = true; hall.classList.add('held'); try { hall.setPointerCapture(e.pointerId); } catch { /* It still turns. */ } } if (grip.held && alone) near = clamp(grip.at - grip.moved / (W * .9), -.12, LAST + .12); else if (grip.held && !still) scrollTo({ top: grip.top - grip.moved / (W * .9) * (el.offsetHeight - H) / LONG, behavior: 'instant' }); });
  const drop = e => { if (!grip || e.pointerId !== grip.id) return; const { held, moved, at } = grip; grip = null; hall.classList.remove('held'); if (held) seek(at + (Math.abs(moved) > Math.min(110, W * .16) ? -Math.sign(moved) : 0)); else if (e.type === 'pointerup') { const k = apps[at]?.key; if (k === 'manilla') hue = (hue + 1) % HUES.length; if (at === LAST) office?.poke(clock); if (k === 'snapsack') Sack.burst(Math.min(STEP / 2, Math.asin(clamp(W / 2 / R)))); if (k === 'pallow') wrote = clock; if (k === 'something') apps[at].play = .001; wake(); } };
  addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
  hall.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; const b = hall.getBoundingClientRect(); hand = { x: e.clientX - b.left, y: e.clientY - b.top }; }); hall.addEventListener('pointerleave', () => { hand = null; });
  let pushed = 0, lately = 0; hall.addEventListener('wheel', e => { const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : alone ? e.deltaY : 0; if (!by) return; e.preventDefault(); if (e.timeStamp - lately > 180) pushed = 0; lately = e.timeStamp; if (pushed === null) return; pushed += by; if (Math.abs(pushed) > 60) { seek(front() + Math.sign(pushed)); pushed = null; } }, { passive: false });
  addEventListener('keydown', e => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by || !seen || (alone ? up : T) < .5 || !alone && e.target.closest('input,textarea')) return; const b = el.getBoundingClientRect(); if (b.top > 8 || b.bottom < innerHeight - 8) return; e.preventDefault(); seek(front() + by); });

  measure(); draw(0); new ResizeObserver(() => { measure(); draw(0); }).observe(hall); document.fonts.ready.then(() => { measure(); draw(0); });
  if (alone) return { keys: apps.map(a => a.key), names: called, says: about, inks: Object.fromEntries(apps.map(a => [a.key, a.ui ?? a.ink])),
    show(key) { near = goal = apps.findIndex(a => a.key === key); for (const a of apps) a.play = a.since = 0; seen = true; draw(0); wake(); }, hide() { seen = false; },
    rise(v) { up = v; if (still) draw(0); }, seek: key => seek(apps.findIndex(a => a.key === key)) };
  new IntersectionObserver(([e]) => { if (e.isIntersecting) moon.load(() => draw(0)); }, { rootMargin: '120%' }).observe(el);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }).observe(el);
};
})();
