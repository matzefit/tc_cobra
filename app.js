// The point cloud of one drive, in 32 m tiles at three levels of detail, over an outline map. No build step; data: ./data
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

THREE.ColorManagement.enabled = false;                 // colours go through as they are written here
const DATA = './data/', FILES = ['full', 'mid'], COARSE = 2;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MOBILE = matchMedia('(max-width: 720px)').matches;
const BUDGET = +params.get('budget') || (MOBILE ? 3e6 : 14e6);   // points held above the coarse level
const DPR = Math.min(devicePixelRatio, 2), FOV = 55;
const STAGE = '#121418';
const V = window.__viewer = { ready: false, loading: 0, held: 0 };

// ---------------------------------------------------------------- loading
async function fetchBuf(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const buf = await r.arrayBuffer(), h = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (h[0] !== 0x1f || h[1] !== 0x8b) return buf;      // already unpacked by the host
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
/** a block of n points as build_viewer_data.py packs it: 12 bytes each, places, colours and temperatures as differences */
function decode(a, n) {
  const pos = new Uint16Array(3 * n), col = new Uint8Array(4 * n), val = new Uint8Array(2 * n);
  for (let k = 0; k < 3; k++) {
    const lo = 2 * k * n, hi = lo + n;
    for (let i = 0, v = 0, j = k; i < n; i++, j += 3) { const z = a[lo + i] | (a[hi + i] << 8); v = (v + ((z >>> 1) ^ -(z & 1))) & 0xffff; pos[j] = v; }
  }
  const o = 6 * n;
  for (let i = 0, g = 0, r = 0, b = 0, j = 0; i < n; i++, j += 4) {
    g = (g + a[o + i]) & 255; r = (r + a[o + n + i]) & 255; b = (b + a[o + 2 * n + i]) & 255;
    col[j] = (r + g) & 255; col[j + 1] = g; col[j + 2] = (b + g) & 255; col[j + 3] = a[o + 3 * n + i];
  }
  for (let i = 0, t = 0; i < n; i++) { t = (t + a[o + 4 * n + i]) & 255; val[2 * i] = t; val[2 * i + 1] = a[o + 5 * n + i]; }
  return { pos, col, val };
}

// ---------------------------------------------------------------- scene
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(DPR);
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(STAGE);
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.3, 8000);
camera.up.set(0, 0, 1);
const controls = new MapControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.12, zoomToCursor: true, maxPolarAngle: Math.PI * 0.497, minDistance: 1, maxDistance: 3000 });
let dirty = true;
controls.addEventListener('change', () => { dirty = true; });

const mat = new THREE.ShaderMaterial({
  uniforms: { uTr: { value: new THREE.Vector2(20, 45) }, uT: { value: new THREE.Vector2(15, 65.8) }, uPal: { value: Array.from({ length: 13 }, () => new THREE.Vector3()) }, uProj: { value: 1000 }, uSize: { value: 1 }, uMode: { value: 0 }, uAbove: { value: 1 }, uPick: { value: 0 }, uMin: { value: 1.3 * DPR }, uMax: { value: 46 * DPR } },
  vertexShader: /* glsl */`
attribute vec4 col; attribute vec2 val; uniform vec2 uTr, uT; uniform vec3 uPal[13]; uniform float uProj, uSize, uAbove, uMin, uMax, uPick; uniform int uMode;
varying vec3 vCol; varying vec3 vPos; varying vec2 vVal;
vec3 hot(float t) {
  vec3 a = vec3(.07, .05, .20), b = vec3(.34, .06, .43), c = vec3(.73, .21, .33), d = vec3(.98, .56, .04), e = vec3(.99, 1., .64);     // inferno, its dark end lifted
  t = clamp(t, 0., 1.) * 4.;
  return t < 1. ? mix(a, b, t) : t < 2. ? mix(b, c, t - 1.) : t < 3. ? mix(c, d, t - 2.) : mix(d, e, t - 3.);
}
vec3 ramp(float t) {
  vec3 a = vec3(.267, .004, .329), b = vec3(.231, .322, .545), c = vec3(.129, .569, .549), d = vec3(.369, .788, .384), e = vec3(.992, .906, .145);
  t = clamp(t, 0., 1.) * 4.;
  return t < 1. ? mix(a, b, t) : t < 2. ? mix(b, c, t - 1.) : t < 3. ? mix(c, d, t - 2.) : mix(d, e, t - 3.);
}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.);
  vPos = w.xyz; vVal = val;
  vec4 mv = viewMatrix * w;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(2. * col.a * .51 * uSize * uProj / -mv.z, uMin, uMax);      // col.a: radius in 2 mm steps, 0..1 stands for 0..0.51 m
  if (uAbove < .5 && w.z > .3) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; }
  float lum = dot(col.rgb, vec3(.299, .587, .114));
  vCol = uMode == 1 ? ramp(w.z / 40.) * (.45 + .75 * lum) : col.rgb;
  if (uMode == 2) vCol = val.x < .5 ? vec3(.10 + .22 * lum) : hot((uT.x + (val.x - 1.) / 254. * (uT.y - uT.x) - uTr.x) / (uTr.y - uTr.x));
  if (uMode == 3) { int k = int(val.y + .5); for (int i = 0; i < 13; i++) if (i == k) vCol = uPal[i] * (.55 + .6 * lum); }
  if (uMode == 4) vCol = vec3(.12 + .5 * lum);
}`,
  fragmentShader: /* glsl */`
uniform float uPick; varying vec3 vCol; varying vec3 vPos; varying vec2 vVal;
void main() { vec2 q = gl_PointCoord * 2. - 1.; if (dot(q, q) > 1.) discard; gl_FragColor = uPick > 1.5 ? vec4(vVal, 0., 1.) : uPick > .5 ? vec4(vPos, 1.) : vec4(vCol, 1.); }`,
});
const setU = (k, v) => { mat.uniforms[k].value = v; dirty = true; };

// edge shading: a point is drawn darker where something nearer stands beside it
const target = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
target.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
const post = new THREE.ShaderMaterial({
  uniforms: { tC: { value: target.texture }, tD: { value: target.depthTexture }, uPx: { value: new THREE.Vector2() }, uN: { value: 0.3 }, uF: { value: 8000 }, uOn: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */`
uniform sampler2D tC, tD; uniform vec2 uPx; uniform float uN, uF, uOn; varying vec2 vUv;
float lz(vec2 p) { float d = texture2D(tD, p).r; return d >= 1. ? 99. : log(uN * uF / (uF - d * (uF - uN))); }
void main() {
  vec4 c = texture2D(tC, vUv); float z = lz(vUv), s = 0.;
  if (uOn > .5 && z < 98.) {
    s += clamp(z - lz(vUv + vec2(uPx.x, 0.)), 0., .25); s += clamp(z - lz(vUv - vec2(uPx.x, 0.)), 0., .25);
    s += clamp(z - lz(vUv + vec2(0., uPx.y)), 0., .25); s += clamp(z - lz(vUv - vec2(0., uPx.y)), 0., .25);
  }
  gl_FragColor = vec4(c.rgb * exp(-2.1 * s), 1.);
}`, depthTest: false, depthWrite: false });
const postScene = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post));

const lineMats = [];
function resize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  target.setSize(w * DPR, h * DPR);
  post.uniforms.uPx.value.set(1.5 / w, 1.5 / h);
  setU('uProj', h * DPR / (2 * Math.tan(THREE.MathUtils.degToRad(FOV) / 2)));
  lineMats.forEach((m) => m.resolution.set(w, h));
}
addEventListener('resize', resize);
function render() {
  const d = camera.position.distanceTo(controls.target), n = Math.min(4, Math.max(0.15, 0.01 * d));
  if (Math.abs(n - camera.near) > 0.05 * n) { camera.near = n; camera.updateProjectionMatrix(); }
  post.uniforms.uN.value = camera.near; post.uniforms.uF.value = camera.far;
  renderer.setRenderTarget(target); renderer.render(scene, camera);
  renderer.setRenderTarget(null); renderer.render(postScene, postCam);
}

// ---------------------------------------------------------------- tiles
let IDX, tiles = [];
function points(d, t) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
  g.setAttribute('col', new THREE.BufferAttribute(d.col, 4, true));
  g.setAttribute('val', new THREE.BufferAttribute(d.val, 2));
  const s = 32, top = (t.top + 12) / IDX.scale;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(s / 2 / IDX.scale, s / 2 / IDX.scale, top / 2), Math.hypot(s / IDX.scale, top) / 2 + 200);
  const p = new THREE.Points(g, mat);
  p.position.set(...t.o); p.scale.setScalar(IDX.scale); p.updateMatrixWorld(); p.matrixAutoUpdate = false;
  return p;
}
function drop(t) {
  if (!t.fine) return;
  scene.remove(t.fine); t.fine.geometry.dispose(); V.held -= t.n[t.level];
  t.fine = null; t.level = COARSE; if (t.coarse) t.coarse.visible = true; dirty = true;
}
async function load(t, l) {
  t.busy = true; V.loading++;
  try {
    const d = decode(new Uint8Array(await fetchBuf(`${DATA}${FILES[l]}/${t.k}.bin.gz`)), t.n[l]);
    if (t.want !== l) return;
    drop(t);
    t.fine = points(d, t); t.level = l; V.held += t.n[l];
    scene.add(t.fine); t.coarse.visible = false; dirty = true;
  } catch (e) { console.error(e); t.failed = (t.failed || 0) + 1; } finally { t.busy = false; V.loading--; }
}
const frustum = new THREE.Frustum(), M4 = new THREE.Matrix4(), S3 = new THREE.Sphere();
/** which detail each tile should have: by how large its points' spacing looks from the camera, nearest and in view first, up to the budget */
function updateLOD() {
  if (!V.ready) return;
  const c = camera.position, proj = mat.uniforms.uProj.value / DPR, far0 = IDX.cells[0] * proj / 1.7, far1 = IDX.cells[1] * proj / 1.7;
  frustum.setFromProjectionMatrix(M4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const t of tiles) {
    const dx = Math.max(t.o[0] - c.x, 0, c.x - t.o[0] - 32), dy = Math.max(t.o[1] - c.y, 0, c.y - t.o[1] - 32), dz = Math.max(c.z - t.top, 0);
    t.d = Math.hypot(dx, dy, dz);
    S3.center.set(t.o[0] + 16, t.o[1] + 16, t.top / 2); S3.radius = 23 + t.top / 2;
    t.seen = frustum.intersectsSphere(S3); t.rank = t.d * (t.seen ? 1 : 3) + (t.seen ? 0 : 40);
  }
  const order = [...tiles].sort((a, b) => a.rank - b.rank);
  let sum = 0;
  for (const t of order) {
    const keep = t.level < COARSE ? 1.25 : 1;                       // what is loaded stays a little longer
    let l = t.d < far0 * (t.level === 0 ? keep : 1) ? 0 : t.d < far1 * keep ? 1 : COARSE;
    if (!t.seen && l < t.level) l = t.level;                        // nothing new behind the camera
    while (l < COARSE && sum + t.n[l] > BUDGET) l++;
    t.want = l; if (l < COARSE) sum += t.n[l];
  }
  for (const t of tiles) if (t.want === COARSE && t.fine) drop(t);
  for (const t of order) if (V.loading < 4 && t.want !== t.level && t.want < COARSE && !t.busy && !(t.failed > 2)) load(t, t.want);
  const left = tiles.filter((t) => t.want !== t.level).length;
  V.left = left;
  $('status').textContent = left ? `Loading detail, ${left} tiles left` : `${((V.held + tiles.reduce((s, t) => s + (t.fine ? 0 : t.n[2]), 0)) / 1e6).toFixed(1)} million points loaded`;
}

// ---------------------------------------------------------------- map and route
const G = { map: new THREE.Group(), route: new THREE.Group(), gaps: new THREE.Group(), mark: new THREE.Group(), mrt: new THREE.Group() };
Object.values(G).forEach((g) => scene.add(g));
function flat(pos, idx, colour, order) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, depthWrite: false, side: THREE.DoubleSide }));
  m.renderOrder = order; G.map.add(m);
}
function drawMap() {
  const Z = -0.6, fill = (rings, colour, order) => {
    const pos = [], idx = [];
    for (const r of rings) {
      const v = []; for (let i = 0; i + 1 < r.length; i += 2) v.push(new THREE.Vector2(r[i], r[i + 1]));
      if (v.length > 3 && v[0].equals(v[v.length - 1])) v.pop(); if (v.length < 3) continue;
      const o = pos.length / 3; for (const p of v) pos.push(p.x, p.y, Z);
      for (const f of THREE.ShapeUtils.triangulateShape(v, [])) idx.push(o + f[0], o + f[1], o + f[2]);
    }
    flat(pos, idx, colour, order);
  };
  fill(IDX.map.water, '#1b2a38', -6);
  const half = [5, 3, 0.8], shade = ['#343a43', '#2a2f37', '#23272e'];                // widths for the drawing only
  for (const k of [2, 1, 0]) {
    const p = [], q = [];
    for (const s of IDX.map.streets) if (s.k === k) for (let i = 0; i + 3 < s.xy.length; i += 2) {
      const [x0, y0, x1, y1] = s.xy.slice(i, i + 4), l = Math.hypot(x1 - x0, y1 - y0) || 1, a = half[k] * (y1 - y0) / l, b = half[k] * (x1 - x0) / l, o = p.length / 3;
      p.push(x0 + a, y0 - b, Z, x1 + a, y1 - b, Z, x0 - a, y0 + b, Z, x1 - a, y1 + b, Z); q.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    flat(p, q, shade[k], -5 + 0.1 * (2 - k));
  }
  fill(IDX.map.buildings, '#2c3139', -4);
  const e = []; for (const r of IDX.map.buildings) for (let i = 0; i + 3 < r.length; i += 2) e.push(r[i], r[i + 1], Z, r[i + 2], r[i + 3], Z);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(e, 3));
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#4b535f', depthWrite: false })); l.renderOrder = -3; G.map.add(l);
}
function drawRoute() {
  const R = IDX.route, seg = [[], []];
  for (let i = 0; i + 1 < R.x.length; i++) seg[R.ok[i] ? 0 : 1].push(R.x[i], R.y[i], 0.5, R.x[i + 1], R.y[i + 1], 0.5);
  [['route', '#e8eaed', 1.6, 0.75], ['gaps', '#F28E2B', 4, 1]].forEach(([name, color, linewidth, opacity], i) => {
    if (!seg[i].length) return;
    const m = new LineMaterial({ color, linewidth, transparent: opacity < 1, opacity }); lineMats.push(m);
    G[name].add(new LineSegments2(new LineSegmentsGeometry().setPositions(seg[i]), m));
  });
}

// ---------------------------------------------------------------- mean radiant temperature: one square per place, 1.1 m over the ground
const HOT = [[.07, .05, .20], [.34, .06, .43], [.73, .21, .33], [.98, .56, .04], [.99, 1, .64]];
const hot = (t) => { t = Math.min(1, Math.max(0, t)) * 4; const i = Math.min(3, Math.floor(t)); return HOT[i].map((v, k) => v + (t - i) * (HOT[i + 1][k] - v)); };
let MRT = null;
async function drawMRT() {
  if (MRT) return; MRT = { at: new Map() };
  const n = IDX.mrt.n, b = await fetchBuf(`${DATA}mrt.bin.gz`), q = [0, 1, 2].map((k) => new Int16Array(b, 2 * n * k, n)), v = new Uint8Array(b, 6 * n, n), [m0, m1] = IDX.mrt.range;
  const pos = new Float32Array(12 * n), col = new Float32Array(12 * n), idx = new Uint32Array(6 * n), h = 0.47;
  for (let i = 0; i < n; i++) {
    const x = q[0][i] / 10, y = q[1][i] / 10, z = q[2][i] / 100, t = 15 + v[i] / 4, c = hot((t - m0) / (m1 - m0));
    MRT.at.set(`${Math.round(x)}_${Math.round(y)}`, t);
    [[-h, -h], [h, -h], [h, h], [-h, h]].forEach(([a, e], k) => { pos.set([x + a, y + e, z], 12 * i + 3 * k); col.set(c, 12 * i + 3 * k); });
    idx.set([0, 1, 2, 0, 2, 3].map((k) => 4 * i + k), 6 * i);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  G.mrt.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))); dirty = true;
}
const mrtAt = (x, y) => { let best = null, d = 1.5; if (MRT) for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) { const v = MRT.at.get(`${Math.round(x) + i}_${Math.round(y) + k}`), e = Math.hypot(i, k); if (v !== undefined && e < d) { d = e; best = v; } } return best; };

// ---------------------------------------------------------------- picking: the points round one pixel drawn once more, their places as colour
const pickTarget = new THREE.WebGLRenderTarget(9, 9, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
function pick(x, y) {
  const show = Object.values(G).map((g) => g.visible), bg = scene.background; Object.values(G).forEach((g) => { g.visible = false; });
  scene.background = null; mat.uniforms.uPick.value = 1;
  camera.setViewOffset(innerWidth * DPR, innerHeight * DPR, Math.round(x * DPR) - 4, Math.round(y * DPR) - 4, 9, 9);
  const a = renderer.getClearAlpha(); renderer.setClearColor(0, 0); renderer.setRenderTarget(pickTarget); renderer.clear(); renderer.render(scene, camera);
  const b = new Float32Array(9 * 9 * 4), w = new Float32Array(9 * 9 * 4); renderer.readRenderTargetPixels(pickTarget, 0, 0, 9, 9, b);
  mat.uniforms.uPick.value = 2; renderer.clear(); renderer.render(scene, camera); renderer.readRenderTargetPixels(pickTarget, 0, 0, 9, 9, w);
  renderer.setRenderTarget(null); renderer.setClearColor(0, a); camera.clearViewOffset(); mat.uniforms.uPick.value = 0; scene.background = bg;
  Object.values(G).forEach((g, i) => { g.visible = show[i]; }); dirty = true;
  let best = null, bd = 1e9;
  for (let i = 0; i < 81; i++) if (b[4 * i + 3] > 0.5) { const e = Math.hypot(i % 9 - 4, Math.floor(i / 9) - 4); if (e < bd) { bd = e; best = new THREE.Vector3(b[4 * i], b[4 * i + 1], b[4 * i + 2]); best.val = [w[4 * i], w[4 * i + 1]]; } }
  return best;
}
const nearest = (x, y) => { const R = IDX.route; let k = 0, d = 1e9; for (let i = 0; i < R.x.length; i++) { const e = Math.hypot(R.x[i] - x, R.y[i] - y); if (e < d) { d = e; k = i; } } return [k, d]; };
const clock = (s) => new Date((IDX.t0 + s + 4 * 3600) * 1000).toISOString().slice(11, 19);                 // Dubai time
const latlon = (x, y) => [IDX.origin[0] + THREE.MathUtils.radToDeg(y / 6371008.8), IDX.origin[1] + THREE.MathUtils.radToDeg(x / 6371008.8 / Math.cos(THREE.MathUtils.degToRad(IDX.origin[0])))];
function closeInfo() { $('info').hidden = true; G.mark.clear(); dirty = true; }
function info(p) {
  const [k, d] = nearest(p.x, p.y), R = IDX.route, ll = latlon(p.x, p.y).map((v) => v.toFixed(6)).join(', ');
  $('info').innerHTML = `<button class="close" aria-label="Close">×</button><h3>${p.z < 0.3 ? 'Ground' : 'Above the ground'}</h3><table>
    <tr><td>Surface temperature</td><td>${p.val[0] < 0.5 ? 'not measured' : `${(IDX.T[0] + (p.val[0] - 1) / 254 * (IDX.T[1] - IDX.T[0])).toFixed(1)} °C`}</td></tr>
    <tr><td>Material</td><td>${IDX.materials[Math.round(p.val[1])].name}</td></tr>${mrtAt(p.x, p.y) === null ? '' : `
    <tr><td>Mean radiant temperature here</td><td>${mrtAt(p.x, p.y).toFixed(0)} °C</td></tr>`}
    <tr><td>Height above the road</td><td>${Math.abs(p.z) < 0.05 ? '0.0' : p.z.toFixed(1)} m</td></tr>
    <tr><td>Distance to the driven route</td><td>${d.toFixed(0)} m</td></tr>
    <tr><td>Car passed at</td><td>${clock(R.t[k])}, ${R.v[k]} km/h</td></tr>
    <tr><td>Position</td><td><a href="https://www.google.com/maps?q=${ll.replace(' ', '')}" target="_blank" rel="noopener">${ll}</a></td></tr></table>`;
  $('info').hidden = false; $('info').querySelector('.close').onclick = closeInfo;
  G.mark.clear();
  const r = Math.max(0.15, 0.012 * camera.position.distanceTo(p)), m = new THREE.Mesh(new THREE.RingGeometry(r, r * 1.35, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, side: THREE.DoubleSide }));
  m.position.copy(p); m.quaternion.copy(camera.quaternion); m.renderOrder = 10; G.mark.add(m); dirty = true;
}
let down = null, timer = 0;
renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; stop(); });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (down && e.button === 0 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { clearTimeout(timer); const { clientX: x, clientY: y } = e; timer = setTimeout(() => { const p = pick(x, y); p ? info(p) : closeInfo(); }, 260); }
  down = null;
});
renderer.domElement.addEventListener('dblclick', (e) => {
  clearTimeout(timer); const p = pick(e.clientX, e.clientY); if (!p) return;
  const away = camera.position.clone().sub(p), d = Math.max(18, 0.35 * away.length()); fly(p.clone().add(away.setLength(d)), p);
});

// ---------------------------------------------------------------- moving
let flight = null;
function fly(pos, tgt, s = 1.4) { stop(); G.mark.clear(); flight = { t: 0, s, p0: camera.position.clone(), q0: controls.target.clone(), p1: pos, q1: tgt }; }
function framed(pts, az, el, fill = 0.88) {
  const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el), back = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e));
  const right = new THREE.Vector3(0, 0, 1).cross(back).normalize(), up = back.clone().cross(right), ty = Math.tan(THREE.MathUtils.degToRad(FOV) / 2) * fill;
  const side = MOBILE ? 0 : 292 / innerWidth, tx = Math.tan(THREE.MathUtils.degToRad(FOV) / 2) * innerWidth / innerHeight * (1 - side) * fill;       // the free part right of the panel
  const A = new THREE.Vector3(...[0, 1].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2), 0); let d = 60;
  for (let k = 0; k < 40; k++) {
    let m = 0, r0 = 1e9, r1 = -1e9, u0 = 1e9, u1 = -1e9;
    for (const p of pts) { const q = new THREE.Vector3(p[0], p[1], 0).sub(A), z = d - q.dot(back), r = q.dot(right) / z, u = q.dot(up) / z; r0 = Math.min(r0, r); r1 = Math.max(r1, r); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
    m = Math.max((r1 - r0) / 2 / tx, (u1 - u0) / 2 / ty); A.addScaledVector(right, 0.7 * d * (r0 + r1) / 2).addScaledVector(up, 0.7 * d * (u0 + u1) / 2); A.z = 0; d *= Math.max(0.3, m) ** 0.7;
  }
  const shift = right.clone().multiplyScalar(-side * d * Math.tan(THREE.MathUtils.degToRad(FOV) / 2) * innerWidth / innerHeight);
  A.add(shift); return [A.clone().addScaledVector(back, d), A];
}
const span = (a, b) => { const q = []; for (let i = a; i <= b; i += 5) q.push([IDX.route.x[i], IDX.route.y[i]]); return q; };
const whole = () => framed(span(0, IDX.route.x.length - 1), 160, 42);
$('goto').onchange = (e) => { const s = IDX.sections[+e.target.value]; fly(...(e.target.value === '' ? whole() : framed(span(s.a, s.b), 160, 38))); if (e.target.value !== '') { at = s.a; showAt(); } };

// along the route: 7 m above the road, 40 m a second over parts without points, 14 m a second elsewhere
let at = 0, playing = false;
const along = (i) => { const R = IDX.route, n = R.x.length - 1, k = Math.min(n - 1, Math.max(0, Math.floor(i))), f = Math.min(1, Math.max(0, i - k)); return [R.x[k] + f * (R.x[k + 1] - R.x[k]), R.y[k] + f * (R.y[k + 1] - R.y[k])]; };
const mean = (i) => { let x = 0, y = 0; for (let k = -4; k <= 4; k++) { const p = along(i + k * 1.5); x += p[0]; y += p[1]; } return [x / 9, y / 9]; };
function showAt() {
  const R = IDX.route, k = Math.min(R.x.length - 1, Math.round(at));
  $('along').value = 1000 * at / (R.x.length - 1); $('alongText').textContent = `${clock(R.t[k])}, ${(k * 2 / 1000).toFixed(2)} of ${((R.x.length - 1) * 2 / 1000).toFixed(1)} km, car at ${R.v[k]} km/h${R.ok[k] ? '' : ', no points yet'}`;
}
function ride() { const n = IDX.route.x.length - 1, p = mean(Math.max(0, at - 5)), q = mean(Math.min(n + 6, at + 14)); return [new THREE.Vector3(p[0], p[1], 7), new THREE.Vector3(q[0], q[1], 4)]; }
function stop() { playing = false; flight = null; $('play').textContent = 'Play'; $('play').setAttribute('aria-pressed', false); }
$('play').onclick = () => {
  if (playing) return stop();
  if (at >= IDX.route.x.length - 2) at = 0;
  const [p, q] = ride(); if (camera.position.distanceTo(p) > 5) { fly(p, q, 2); flight.then = true; } else playing = true;
  $('play').textContent = 'Pause'; $('play').setAttribute('aria-pressed', true); closeInfo();
};
$('along').oninput = (e) => { stop(); at = e.target.value / 1000 * (IDX.route.x.length - 1); showAt(); const [p, q] = ride(); camera.position.copy(p); controls.target.copy(q); dirty = true; };
$('top').onclick = () => { const t = controls.target, d = camera.position.distanceTo(t); fly(new THREE.Vector3(t.x, t.y - 0.01 * d, t.z + d), t.clone(), 1); };
$('compass').onclick = () => { const t = controls.target, v = camera.position.clone().sub(t); fly(new THREE.Vector3(t.x, t.y - Math.hypot(v.x, v.y), camera.position.z), t.clone(), 1); };

// ---------------------------------------------------------------- panel
const LAYERS = ['above', 'route', 'gaps', 'map', 'edl'];
function apply() {
  setU('uMode', +document.querySelector('input[name=mode]:checked').value); setU('uAbove', $('above').checked ? 1 : 0); setU('uSize', +$('size').value);
  for (const k of ['route', 'gaps', 'map']) G[k].visible = $(k).checked;
  post.uniforms.uOn.value = $('edl').checked ? 1 : 0; const m = mat.uniforms.uMode.value; ['legend', 'legendT', 'legendM', 'legendR'].forEach((k, i) => { $(k).hidden = m !== [1, 2, 3, 4][i]; }); G.mrt.visible = m === 4; if (m === 4) drawMRT().catch(console.error); dirty = true;
}
function legends() {
  const bar = (id, [a, b]) => { $(id).querySelector('.ticks').innerHTML = [0, 1, 2, 3, 4].map((k) => `<span>${Math.round(a + (b - a) * k / 4)}${k === 4 ? ' °C' : ''}</span>`).join(''); };
  bar('legendT', IDX.temp); bar('legendR', IDX.mrt.range); setU('uTr', new THREE.Vector2(...IDX.temp)); setU('uT', new THREE.Vector2(...IDX.T)); setU('uPal', IDX.materials.map((m) => new THREE.Vector3(...m.color)));
  const all = IDX.materials.reduce((s, m) => s + m.n, 0);
  $('legendM').innerHTML = [...IDX.materials.slice(1), IDX.materials[0]].filter((m) => m.n > 0.001 * all).map((m) => `<div class="row"><i class="sw" style="background:rgb(${m.color.map((v) => Math.round(255 * v)).join(',')})"></i> ${m.name}</div>`).join('');
}
document.querySelectorAll('input[name=mode]').forEach((e) => { e.onchange = apply; });
[...LAYERS, 'size'].forEach((k) => { $(k).oninput = apply; });
$('panelToggle').onclick = () => { const o = document.body.classList.toggle('open'); $('panelToggle').textContent = o ? 'Close' : 'Layers'; $('panelToggle').setAttribute('aria-expanded', o); };
$('link').onclick = () => {
  const r = (v) => v.toArray().map((x) => x.toFixed(1)).join(',');
  history.replaceState(null, '', `?${new URLSearchParams({ cam: r(camera.position), tgt: r(controls.target), mode: mat.uniforms.uMode.value, show: LAYERS.filter((k) => $(k).checked).join(',') })}`);
  navigator.clipboard?.writeText(location.href).then(() => { $('link').textContent = 'Link copied'; }, () => { $('link').textContent = 'Link is in the address bar'; });
  setTimeout(() => { $('link').textContent = 'Link to this view'; }, 1800);
};

// ---------------------------------------------------------------- start
async function main() {
  resize();
  IDX = await (await fetch(`${DATA}index.json`)).json();
  const R = IDX.route, km = (2 * (R.x.length - 1) / 1000).toFixed(1), miss = R.ok.reduce((s, v) => s + (v ? 0 : 2), 0);
  $('about').textContent = `Built from ${IDX.pieces.shown} of ${IDX.pieces.all} pieces of the drive (${(IDX.points[0] / 1e6).toFixed(0)} million points). The others failed the check or stand alone, and are left out: ${(miss / 1000).toFixed(1)} of ${km} km have no points nearby, drawn in orange.`;
  IDX.sections.forEach((s, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${clock(R.t[s.a]).slice(0, 5)}, ${(2 * (s.b - s.a) / 1000).toFixed(1)} km`; $('goto').append(o); });
  if (['1', '2', '3', '4'].includes(params.get('mode'))) document.querySelector(`input[name=mode][value="${params.get('mode')}"]`).checked = true;
  if (params.has('show')) { const on = params.get('show').split(','); LAYERS.forEach((k) => { $(k).checked = on.includes(k); }); }
  if (params.get('panel') === '0') ['panel', 'panelToggle'].forEach((k) => { $(k).style.display = 'none'; });
  drawMap(); drawRoute(); legends(); resize(); apply(); showAt();
  const num = (k) => new THREE.Vector3(...params.get(k).split(',').map(Number)), [p, q] = params.get('cam') && params.get('tgt') ? [num('cam'), num('tgt')] : whole();
  camera.position.copy(p); controls.target.copy(q); controls.update();
  $('status').textContent = 'Loading the whole drive';
  const all = new Uint8Array(await fetchBuf(`${DATA}coarse.bin.gz`)); let o = 0;
  tiles = IDX.tiles.map((t) => ({ ...t, level: COARSE, want: COARSE, fine: null, busy: false }));
  for (const t of tiles) { t.coarse = points(decode(all.subarray(o, o + 12 * t.n[2]), t.n[2]), t); o += 12 * t.n[2]; scene.add(t.coarse); }
  if (o !== all.length) throw new Error('the overview does not match its index');
  V.tiles = tiles; V.ready = true; dirty = true; updateLOD(); setInterval(updateLOD, 250);
}
const needle = $('compass').firstElementChild; let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (flight) {
    const f = flight; f.t = Math.min(1, f.t + dt / f.s); const e = f.t * f.t * (3 - 2 * f.t);
    camera.position.lerpVectors(f.p0, f.p1, e); controls.target.lerpVectors(f.q0, f.q1, e); dirty = true;
    if (f.t === 1) { flight = null; playing = !!f.then; }
  } else if (playing) {
    const R = IDX.route; at += dt * (R.ok[Math.round(at)] ? 7 : 20); if (at >= R.x.length - 1) { at = R.x.length - 1; stop(); }
    const [p, q] = ride(), s = 1 - Math.exp(-dt * 4); camera.position.lerp(p, s); controls.target.lerp(q, s); showAt(); dirty = true;
  }
  controls.update();
  if (!dirty) return;
  dirty = false;
  needle.style.transform = `rotate(${Math.atan2(camera.position.x - controls.target.x, controls.target.y - camera.position.y)}rad)`;
  render();
});
main().catch((e) => { $('status').textContent = `Could not load the data: ${e.message}`; console.error(e); });
