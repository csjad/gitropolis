import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

const params = new URLSearchParams(location.search);
const LOW = params.get('quality') === 'low';
const $ = (id) => document.getElementById(id);

/* Two lighting rigs share one scene. "night" is the interactive default; "paper"
   is the print version — warm stock, long shadows, no grid, so the city reads as
   a physical model photographed on a table rather than a game viewport. */
const THEME_NAME = params.get('theme') === 'night' ? 'night' : 'paper';
const POSTER = params.get('poster') === '1';
const CAPTION = params.get('caption') || 'each building is a file · height is lines of code';
const THEME = THEME_NAME === 'paper' ? {
  bg: 0xf0ece3,
  fog: 0xf0ece3,
  fogDensity: 0.0018,
  ground: 0xe9e4d9,
  plate: 0xe2dccf,
  grid: null,
  hemiSky: 0xfff8ec,
  hemiGround: 0x7d7568,
  hemiIntensity: 0.62,
  sun: 0xfff4e2,
  sunIntensity: 2.55,
  fill: 0xd6dfeb,
  fillIntensity: 0.42,
  shadowBias: -0.00015,
  shadowNormalBias: 0.02,
  aoFrom: 0.74,
  aoSpan: 3.0,
  topGain: 1.06,
  sat: 0.07,
  light: 0.55,
  lightJitter: 0.06,
  colorGain: 1.0,
  exposure: 1.0,
  fov: 34,
  distance: 1.88,
  accent: 0xb06a3a,
} : {
  bg: 0x07080a,
  fog: 0x0b0d11,
  fogDensity: 0.0032,
  ground: 0x0d0f13,
  plate: 0x0b0d10,
  grid: 0x1c2027,
  hemiSky: 0x9db2d0,
  hemiGround: 0x17191d,
  hemiIntensity: 0.55,
  sun: 0xfff2e0,
  sunIntensity: 1.95,
  fill: 0x5b7aa8,
  fillIntensity: 0.55,
  shadowBias: -0.0004,
  shadowNormalBias: 0.08,
  aoFrom: 0.52,
  aoSpan: 2.4,
  topGain: 1.16,
  sat: 0.3,
  light: 0.4,
  lightJitter: 0.05,
  colorGain: 0.95,
  exposure: 1.02,
  fov: 40,
  distance: 1.64,
  accent: 0xe0a75e,
};

const state = {
  data: null,
  buildings: [],
  mesh: null,
  districts: null,
  selected: -1,
  hovered: -1,
  currentT: 0,
  minT: 0,
  maxT: 0,
  playing: false,
  introDone: false,
  introStart: 0,
};

const fmt = new Intl.NumberFormat('en-US');
const dateOf = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ------------------------------------------------------------------ scene */

const canvas = $('scene');
if (THEME_NAME === 'paper') document.body.classList.add('theme-paper');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LOW ? 1 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = THEME.exposure;
renderer.shadowMap.enabled = !LOW;
renderer.shadowMap.type = THEME_NAME === 'paper' ? THREE.VSMShadowMap : THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const BG = new THREE.Color(THEME.bg);
scene.background = BG;

const camera = new THREE.PerspectiveCamera(THEME.fov, 1, 0.5, 5000);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 6;
controls.screenSpacePanning = false;
controls.zoomSpeed = 0.9;

/* ---------------------------------------------------------------- loading */

function windowShader(material) {
  const aoFrom = THEME.aoFrom.toFixed(3);
  const aoSpan = THEME.aoSpan.toFixed(3);
  const topGain = THEME.topGain.toFixed(3);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGpWorld;\nvarying vec3 vGpNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec4 gpWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #else
          vec4 gpWorld = modelMatrix * vec4(transformed, 1.0);
        #endif
        vGpWorld = gpWorld.xyz;
        vGpNormal = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGpWorld;\nvarying vec3 vGpNormal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(${aoFrom}, 1.0, smoothstep(0.0, ${aoSpan}, vGpWorld.y));
        if (vGpNormal.y > 0.5) diffuseColor.rgb *= ${topGain};`);
  };
}

async function boot() {
  const res = await fetch('./city.json');
  if (!res.ok) throw new Error('city.json not found — run `gitropolis build` first');
  const data = await res.json();
  state.data = data;
  state.minT = data.first_commit || Math.min(...data.buildings.map((b) => b.first || 0));
  state.maxT = data.last_commit || Math.max(...data.buildings.map((b) => b.last || 0));
  state.currentT = state.maxT;

  document.title = `${data.name} · gitropolis`;
  $('repo-name').textContent = data.name;
  $('stats').innerHTML = `<b>${fmt.format(data.commits)}</b> commits · <b>${fmt.format(data.files)}</b> files · <b>${fmt.format(data.loc)}</b> lines`;
  $('meta').textContent = `${data.branch} @ ${data.head} · built ${dateOf(data.generated)}`;

  if (THEME_NAME === 'paper') document.body.classList.add('theme-paper');
  if (POSTER) {
    document.body.classList.add('poster-mode');
    $('poster').hidden = false;
    $('poster-name').textContent = data.name;
    $('poster-stats').innerHTML = [
      `${fmt.format(data.commits)} commits`,
      `${fmt.format(data.files)} files`,
      `${fmt.format(data.loc)} lines`,
      `${data.languages.length} languages`,
    ].join('<br>');
    $('poster-caption').textContent = CAPTION;
    $('poster-date').textContent = `${data.branch} @ ${data.head} · ${dateOf(data.last_commit)}`;
  }

  buildWorld(data);
  renderLegend(data);
  wireUI(data);
  if (POSTER) {
    state.introDone = true;
    setTime(state.maxT);
  } else {
    scheduleIntro();
  }

  const tParam = parseFloat(params.get('t'));
  if (!Number.isNaN(tParam)) {
    setTime(state.minT + (state.maxT - state.minT) * Math.max(0, Math.min(1, tParam)));
  }

  window.__gitropolis = { select, setTime, state, camera, controls };
}

/* ------------------------------------------------------------------ world */

let center = new THREE.Vector3();
let extent = 120;

function buildWorld(data) {
  const bs = data.buildings;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const b of bs) {
    minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x + b.w);
    minZ = Math.min(minZ, b.z); maxZ = Math.max(maxZ, b.z + b.d);
  }
  extent = Math.max(maxX - minX, maxZ - minZ, 1);
  center.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);

  const fogDensity = LOW ? THEME.fogDensity * 0.75 : THEME.fogDensity;
  scene.fog = new THREE.FogExp2(THEME.fog, fogDensity * (120 / extent));

  /* lights */
  const hemi = new THREE.HemisphereLight(THEME.hemiSky, THEME.hemiGround, THEME.hemiIntensity);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(THEME.sun, THEME.sunIntensity);
  sun.position.set(center.x - extent * 0.62, extent * 0.92, center.z + extent * 0.42);
  sun.target.position.set(center.x, 0, center.z);
  scene.add(sun.target);
  if (!LOW) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const s = extent * 0.78;
    sun.shadow.camera.left = -s;
    sun.shadow.camera.right = s;
    sun.shadow.camera.top = s;
    sun.shadow.camera.bottom = -s;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = extent * 3.2;
    sun.shadow.bias = THEME.shadowBias;
    sun.shadow.normalBias = THEME.shadowNormalBias;
    if (THEME_NAME === 'paper') { sun.shadow.radius = 5; sun.shadow.blurSamples = 10; }
    sun.shadow.camera.updateProjectionMatrix();
  }
  scene.add(sun);

  const fill = new THREE.DirectionalLight(THEME.fill, THEME.fillIntensity);
  fill.position.set(center.x + extent * 0.6, extent * 0.35, center.z - extent * 0.45);
  scene.add(fill);

  /* ground */
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(extent * 8, extent * 8),
    new THREE.MeshStandardMaterial({ color: THEME.ground, roughness: 1, metalness: 0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(center.x, 0, center.z);
  ground.receiveShadow = true;
  scene.add(ground);

  if (THEME.grid !== null) {
    const grid = new THREE.GridHelper(extent * 3.2, 54, THEME.grid, 0x131519);
    grid.position.set(center.x, 0.01, center.z);
    grid.material.transparent = true;
    grid.material.opacity = 0.38;
    scene.add(grid);
  }

  /* district plates */
  if (data.districts && data.districts.length) {
    const plateGeo = new THREE.BoxGeometry(1, 1, 1);
    const plateMat = new THREE.MeshStandardMaterial({ color: THEME.plate, roughness: 1, metalness: 0 });
    const plates = new THREE.InstancedMesh(plateGeo, plateMat, data.districts.length);
    const d = new THREE.Object3D();
    data.districts.forEach((dist, i) => {
      d.position.set(dist.x + dist.w / 2, 0.02, dist.z + dist.d / 2);
      d.scale.set(dist.w, 0.04, dist.d);
      d.updateMatrix();
      plates.setMatrixAt(i, d.matrix);
    });
    plates.instanceMatrix.needsUpdate = true;
    plates.receiveShadow = true;
    scene.add(plates);
  }

  /* buildings */
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.84,
    metalness: 0.04,
  });
  windowShader(mat);

  const mesh = new THREE.InstancedMesh(geo, mat, bs.length);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = !LOW;
  mesh.receiveShadow = false;
  scene.add(mesh);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  bs.forEach((b, i) => {
    b.index = i;
    b.grow = 0;
    b.visible = true;
    const radial = Math.hypot(b.x + b.w / 2 - center.x, b.z + b.d / 2 - center.z) / (extent * 0.72);
    b.delay = 0.15 + Math.min(1, radial) * 1.05;

    color.set(b.color || '#6a6e75');
    const hsl = {};
    color.getHSL(hsl);
    // One shared saturation/lightness band keeps a rainbow palette from
    // turning into confetti; only the hue carries the language.
    color.setHSL(hsl.h, THEME.sat, THEME.light + hash01(b.path) * THEME.lightJitter);
    b.baseColor = color.clone().multiplyScalar(THEME.colorGain);
    mesh.setColorAt(i, b.baseColor);
  });

  /* Tall buildings get a setback crown, which is what makes a skyline read
     as a skyline instead of a bar chart. */
  const tops = bs.filter((b) => b.h > 8.5);
  tops.forEach((b, i) => { b.top = i; });
  const topMesh = new THREE.InstancedMesh(geo, mat, Math.max(tops.length, 1));
  topMesh.count = tops.length;
  topMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  topMesh.castShadow = !LOW;
  tops.forEach((b, i) => {
    topMesh.setColorAt(i, b.baseColor.clone().multiplyScalar(1.09));
    dummy.position.set(b.x + b.w / 2, 0, b.z + b.d / 2);
    dummy.scale.set(0.0001, 0.0001, 0.0001);
    dummy.updateMatrix();
    topMesh.setMatrixAt(i, dummy.matrix);
  });
  if (tops.length) {
    topMesh.instanceMatrix.needsUpdate = true;
    topMesh.instanceColor.needsUpdate = true;
  }
  scene.add(topMesh);

  state.buildings = bs;
  state.mesh = mesh;
  state.topMesh = topMesh;
  state.tops = tops;

  bs.forEach((b) => writeInstance(b, 0.0001));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;

  /* outlines */
  const outlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
  state.hoverLine = new THREE.LineSegments(outlineGeo, new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.45,
  }));
  state.hoverLine.visible = false;
  state.selectedLine = new THREE.LineSegments(outlineGeo, new THREE.LineBasicMaterial({
    color: THEME.accent, transparent: true, opacity: 0.95,
  }));
  state.selectedLine.visible = false;
  scene.add(state.hoverLine, state.selectedLine);

  /* camera */
  onResize();
  let home = computeHome();
  if (POSTER) {
    /* Push the subject right of centre so the title block has room to breathe. */
    const dir = home.clone().sub(center).normalize();
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    const shift = right.multiplyScalar(-extent * 0.12);
    home.add(shift);
    state.posterShift = shift;
  }
  state.home = home;
  state.homeTarget = center.clone().add(state.posterShift || new THREE.Vector3());
  const target = state.homeTarget.clone();
  target.y = 2;
  if (POSTER) {
    camera.position.copy(home);
    controls.target.copy(target);
    controls.update();
  } else {
    camera.position.set(
      center.x + (home.x - center.x) * 1.9,
      home.y * 1.75,
      center.z + (home.z - center.z) * 1.9
    );
    camera.lookAt(center);
    controls.target.set(center.x, 2, center.z);
    controls.update();
    flyTo(home, target, 2100);
  }
  setTime(state.maxT);
}

function hash01(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function computeHome() {
  // Portrait screens need to pull back, otherwise the city overflows.
  const aspect = Math.max(camera.aspect || 1, 0.35);
  const boost = aspect < 1 ? Math.pow(1 / aspect, 0.55) : 1;
  const dist = extent * THEME.distance * boost;
  return new THREE.Vector3(
    center.x + dist * 0.6,
    center.y + dist * 0.47,
    center.z + dist * 0.64
  );
}

const tmpDummy = new THREE.Object3D();

function writeInstance(b, s) {
  const mesh = state.mesh;
  if (!mesh) return;
  const scale = Math.max(s, 0.0001);
  const cx = b.x + b.w / 2;
  const cz = b.z + b.d / 2;
  tmpDummy.position.set(cx, 0, cz);
  tmpDummy.scale.set(Math.max(b.w * scale, 0.0001), Math.max(b.h * scale, 0.0001), Math.max(b.d * scale, 0.0001));
  tmpDummy.updateMatrix();
  mesh.setMatrixAt(b.index, tmpDummy.matrix);

  if (b.top !== undefined && state.topMesh) {
    tmpDummy.position.set(cx, b.h * 0.84 * scale, cz);
    tmpDummy.scale.set(
      Math.max(b.w * 0.62 * scale, 0.0001),
      Math.max(b.h * 0.16 * scale, 0.0001),
      Math.max(b.d * 0.62 * scale, 0.0001)
    );
    tmpDummy.updateMatrix();
    state.topMesh.setMatrixAt(b.top, tmpDummy.matrix);
  }
}

/* ------------------------------------------------------------------ intro */

function scheduleIntro() {
  state.introStart = performance.now();
  const maxDelay = Math.max(...state.buildings.map((b) => b.delay), 1) + 1.1;
  setTimeout(() => { state.introDone = true; }, maxDelay * 1000 + 900);
}

const easeOut = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

/* ------------------------------------------------------------------ camera fly */

let fly = null;
function flyTo(pos, target, ms = 780) {
  fly = {
    p0: camera.position.clone(), p1: pos.clone(),
    t0: controls.target.clone(), t1: target.clone(),
    start: performance.now(), ms,
  };
}

/* ------------------------------------------------------------------ ui */

function mutedColor(hex) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, THEME.sat, THEME_NAME === 'paper' ? 0.6 : 0.48);
  return `#${c.getHexString()}`;
}

function renderLegend(data) {
  const el = $('legend');
  el.innerHTML = data.languages.slice(0, 6).map((l) =>
    `<div class="row"><span>${l.name}</span><i style="background:${mutedColor(l.color)}"></i></div>`
  ).join('');
}

function visibleCount() {
  const t = state.currentT;
  return state.buildings.filter((b) => b.first <= t).length;
}

function setTime(t) {
  state.currentT = Math.max(state.minT, Math.min(state.maxT, t));
  const span = Math.max(1, state.maxT - state.minT);
  const p = (state.currentT - state.minT) / span;
  $('time').value = String(Math.round(p * 1000));
  $('date-label').textContent = dateOf(state.currentT);
  $('growth-label').textContent = `${fmt.format(visibleCount())} / ${fmt.format(state.buildings.length)} buildings`;
}

function select(i, focus = false) {
  if (state.selected >= 0 && state.mesh) {
    const prev = state.buildings[state.selected];
    state.mesh.setColorAt(prev.index, prev.baseColor);
  }
  state.selected = i;
  if (i < 0) {
    $('panel').hidden = true;
    state.selectedLine.visible = false;
    state.mesh.instanceColor.needsUpdate = true;
    return;
  }
  const b = state.buildings[i];
  const c = b.baseColor.clone().lerp(new THREE.Color(THEME.accent), 0.55);
  state.mesh.setColorAt(b.index, c);
  state.mesh.instanceColor.needsUpdate = true;

  $('panel').hidden = false;
  $('panel-lang').textContent = b.lang;
  $('panel-lang').style.setProperty('--swatch', b.color);
  $('panel-path').innerHTML = escapeHtml(b.path).replace(/\//g, '/<wbr>');
  $('panel-facts').innerHTML = [
    ['lines', fmt.format(b.loc)],
    ['commits', fmt.format(b.commits)],
    ['churn', fmt.format(b.churn)],
    ['first seen', dateOf(b.first)],
    ['last change', dateOf(b.last)],
    ['author', b.author || '—'],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

  placeLine(state.selectedLine, b, 1.012);
  state.selectedLine.visible = true;

  if (focus) {
    const target = new THREE.Vector3(b.x + b.w / 2, b.h * 0.45, b.z + b.d / 2);
    const dist = Math.max(44, Math.min(130, b.h * 5 + 34));
    const dir = new THREE.Vector3(0.66, 0.5, 0.62).normalize();
    flyTo(target.clone().add(dir.multiplyScalar(dist)), target);
  }
}

function placeLine(line, b, k = 1.01) {
  line.position.set(b.x + b.w / 2, b.h / 2, b.z + b.d / 2);
  line.scale.set(b.w * k, b.h * k, b.d * k);
}

function wireUI(data) {
  const input = $('search');
  const results = $('results');

  const search = (q) => {
    q = q.trim().toLowerCase();
    if (!q) { results.classList.remove('open'); results.innerHTML = ''; return; }
    const hits = [];
    for (const b of state.buildings) {
      if (b.path.toLowerCase().includes(q)) hits.push(b);
      if (hits.length >= 8) break;
    }
    results.innerHTML = hits.map((b) =>
      `<div class="result" data-i="${b.index}"><span>${escapeHtml(b.path)}</span><span>${fmt.format(b.loc)}</span></div>`
    ).join('') || '<div class="result">no match</div>';
    results.classList.add('open');
  };

  input.addEventListener('input', () => search(input.value));
  input.addEventListener('focus', () => { if (input.value) search(input.value); });
  results.addEventListener('click', (ev) => {
    const row = ev.target.closest('.result');
    if (!row || !row.dataset.i) return;
    const i = Number(row.dataset.i);
    select(i, true);
    results.classList.remove('open');
    input.blur();
  });

  $('panel-close').addEventListener('click', () => select(-1));

  $('time').addEventListener('input', (ev) => {
    stopPlay();
    state.introDone = true;
    const p = Number(ev.target.value) / 1000;
    setTime(state.minT + (state.maxT - state.minT) * p);
  });

  $('play').addEventListener('click', () => {
    if (state.playing) { stopPlay(); return; }
    if (state.currentT >= state.maxT - 1) setTime(state.minT);
    state.playing = true;
    state.playStart = performance.now();
    state.playFrom = state.currentT;
    $('play').classList.add('playing');
    $('play').innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12"><rect x="2" y="1" width="3" height="10" fill="currentColor"/><rect x="7" y="1" width="3" height="10" fill="currentColor"/></svg>';
  });

  $('reset').addEventListener('click', () => {
    flyTo(state.home, state.homeTarget, 900);
  });

  const posterBtn = $('poster-btn');
  if (posterBtn) posterBtn.addEventListener('click', () => {
    const url = new URL(location.href);
    url.searchParams.set('poster', '1');
    url.searchParams.set('theme', 'paper');
    window.open(url.toString(), '_blank', 'noopener');
  });

  /* picking */
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (ev) => {
    down = { x: ev.clientX, y: ev.clientY };
  });
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!down) return;
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
    down = null;
    if (moved > 5) return;
    const hit = pick(ev.clientX, ev.clientY);
    if (hit >= 0) select(hit, false);
    else select(-1);
  });

  let mouseX = 0, mouseY = 0, mouseDirty = false;
  renderer.domElement.addEventListener('pointermove', (ev) => {
    mouseX = ev.clientX; mouseY = ev.clientY; mouseDirty = true;
  });
  renderer.domElement.addEventListener('pointerleave', () => {
    state.hovered = -1;
    state.hoverLine.visible = false;
    $('tooltip').hidden = true;
  });
  state.pointer = () => ({ x: mouseX, y: mouseY, dirty: mouseDirty });
  state.clearPointerDirty = () => { mouseDirty = false; };

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') select(-1);
    if (ev.key === '/' && document.activeElement !== input) {
      ev.preventDefault();
      input.focus();
    }
  });
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function stopPlay() {
  state.playing = false;
  $('play').classList.remove('playing');
  $('play').innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 1l9 5-9 5z" fill="currentColor"/></svg>';
}

/* ------------------------------------------------------------------ picking */

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function pick(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const objects = state.topMesh && state.tops.length ? [state.mesh, state.topMesh] : [state.mesh];
  const hits = raycaster.intersectObjects(objects, false);
  for (const hit of hits) {
    const b = hit.object === state.topMesh
      ? state.tops[hit.instanceId]
      : state.buildings[hit.instanceId];
    if (b && b.grow > 0.35) return b.index;
  }
  return -1;
}

/* ------------------------------------------------------------------ loop */

const clock = new THREE.Clock();

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (state.buildings.length && !POSTER) state.home = computeHome();
}

window.addEventListener('resize', onResize);

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (state.playing) {
    const span = Math.max(1, state.maxT - state.minT);
    const elapsed = (now - state.playStart) / 1000;
    const total = 26;
    const p = Math.min(1, elapsed / total);
    setTime(state.playFrom + span * p);
    if (p >= 1) stopPlay();
  }

  if (fly) {
    const k = easeOut((now - fly.start) / fly.ms);
    camera.position.lerpVectors(fly.p0, fly.p1, k);
    controls.target.lerpVectors(fly.t0, fly.t1, k);
    if (k >= 1) fly = null;
  }

  /* grow / shrink buildings */
  const t = state.currentT;
  const mesh = state.mesh;
  if (mesh) {
    let changed = false;
    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      let target;
      if (!state.introDone) {
        target = (now - state.introStart) / 1000 > b.delay ? 1 : 0;
      } else {
        target = b.first <= t ? 1 : 0;
      }
      if (Math.abs(b.grow - target) > 0.002) {
        b.grow += (target - b.grow) * Math.min(1, dt * 7);
        if (Math.abs(b.grow - target) <= 0.002) b.grow = target;
        writeInstance(b, b.grow);
        changed = true;
      }
    }
    if (changed) {
      mesh.instanceMatrix.needsUpdate = true;
      if (state.topMesh) state.topMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /* hover */
  const p = state.pointer ? state.pointer() : null;
  if (p && p.dirty && state.mesh) {
    const i = pick(p.x, p.y);
    state.clearPointerDirty();
    if (i !== state.hovered) {
      state.hovered = i;
      if (i >= 0) {
        const b = state.buildings[i];
        placeLine(state.hoverLine, b, 1.008);
        state.hoverLine.visible = true;
        $('tooltip').hidden = false;
        $('tooltip').textContent = `${b.path} · ${fmt.format(b.loc)} lines`;
      } else {
        state.hoverLine.visible = false;
        $('tooltip').hidden = true;
      }
    }
    if (i >= 0) {
      $('tooltip').style.left = `${p.x}px`;
      $('tooltip').style.top = `${p.y}px`;
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

/* ------------------------------------------------------------------ start */

boot().then(() => {
  const loading = $('loading');
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 600);
  animate();
}).catch((err) => {
  $('loading').innerHTML = `<span style="color:#c96b5a">${escapeHtml(err.message)}</span>`;
});








