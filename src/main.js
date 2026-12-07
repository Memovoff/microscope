import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Specimen, SPECIMEN_SIZE, DROP_RADIUS } from './specimen.js';
import { Bench } from './bench.js';
import { Optics } from './optics.js';
import {
  OBJECTIVES,
  MODALITIES,
  FILTERS,
  objectiveById,
  resolutionUm,
  depthOfFieldUm,
  scaleBarMm,
  formatLength,
  clampPan,
} from './optics-math.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const MODE_INDEX = { bf: 0, df: 1, ph: 2, fl: 3 };

const state = {
  view: 'bench',
  objectiveId: '10',
  modality: 'bf',
  filter: 'all',
  focus: 0,
  aperture: 0.7,
  wavelength: 550,
  chromatic: 0.18,
  spherical: 0.08,
  excitation: 0.9,
  bleach: 1,
  drift: false,
  paused: false,
  installed: 5,
  pan: { x: 0, y: 0 },
  autoFocus: false,
};

let benchDirty = true;
let specimenDirty = true;
let mapDirty = true;
let lastMap = 0;
let uiClock = 0;
let toastTimer = 0;

const app = $('app');
const canvas = $('scene');
const toastEl = $('toast');

/* ------------------------------------------------------------------ */
/* renderer                                                             */
/* ------------------------------------------------------------------ */

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
});
const DPR = Math.min(window.devicePixelRatio || 1, 1.6);
renderer.setPixelRatio(DPR);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

/* ------------------------------------------------------------------ */
/* specimen                                                             */
/* ------------------------------------------------------------------ */

const sim = new Specimen((Math.random() * 1e6) | 0);
state.pan = clampPan({ x: sim.hotspot.x, y: sim.hotspot.y }, objectiveById(state.objectiveId).fov);

const transCanvas = document.createElement('canvas');
const fluorCanvas = document.createElement('canvas');
transCanvas.width = transCanvas.height = SPECIMEN_SIZE;
fluorCanvas.width = fluorCanvas.height = SPECIMEN_SIZE;
const transCtx = transCanvas.getContext('2d');
const fluorCtx = fluorCanvas.getContext('2d');

const transTexture = new THREE.CanvasTexture(transCanvas);
transTexture.colorSpace = THREE.NoColorSpace;
transTexture.minFilter = THREE.LinearMipmapLinearFilter;
transTexture.magFilter = THREE.LinearFilter;
transTexture.generateMipmaps = true;
transTexture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy?.() ?? 1);

const fluorTexture = new THREE.CanvasTexture(fluorCanvas);
fluorTexture.colorSpace = THREE.NoColorSpace;
fluorTexture.minFilter = THREE.LinearMipmapLinearFilter;
fluorTexture.magFilter = THREE.LinearFilter;
fluorTexture.generateMipmaps = true;

const optics = new Optics(renderer, SPECIMEN_SIZE);
optics.setTextures(transTexture, fluorTexture);

function drawSpecimen() {
  const obj = objectiveById(state.objectiveId);
  sim.draw(transCtx, fluorCtx, { cx: state.pan.x, cy: state.pan.y, fov: obj.fov });
  transTexture.needsUpdate = true;
  fluorTexture.needsUpdate = true;
  specimenDirty = false;
}

const fieldPx = () => 0.804 * Math.min(window.innerWidth, window.innerHeight);

/* ------------------------------------------------------------------ */
/* bench                                                                */
/* ------------------------------------------------------------------ */

const bench = new Bench(renderer, $('bench-labels'));
bench.onEyepiece = () => setView('eye');
bench.onObjective = () => cycleObjective();
bench.onStage = () => autoFocus();
bench.onHover = (id) => {
  const hints = {
    lamp: 'Источник света. Длина волны задаёт цвет луча и предел разрешения.',
    condenser: 'Конденсор и ирисовая диафрагма. Апертура меняет контраст и глубину резкости.',
    stage: 'Столик с каплей. Клик — навести резкость.',
    objective: 'Объектив. Клик — следующий по увеличению.',
    eyepiece: 'Окуляр 10×. Клик — посмотреть внутрь.',
  };
  const el = $('hover-hint');
  if (!el) return;
  el.textContent = id ? hints[id] ?? '' : 'Наведите на узел скамьи. Клик по окуляру открывает вид.';
};

const composer = new EffectComposer(renderer);
composer.setPixelRatio(DPR);
composer.addPass(new RenderPass(bench.scene, bench.camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.62, 0.55, 0.72);
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.setSize(window.innerWidth, window.innerHeight);

/* ------------------------------------------------------------------ */
/* parameters                                                           */
/* ------------------------------------------------------------------ */

function buildParams() {
  const obj = objectiveById(state.objectiveId);
  const drift = state.drift ? Math.sin(sim.time * 1.3) * 0.05 + Math.sin(sim.time * 3.1 + 0.7) * 0.022 : 0;
  const f = clamp(state.focus + drift, -1.2, 1.2);
  return {
    objective: obj,
    modality: MODE_INDEX[state.modality],
    filter: FILTERS[state.filter].weights,
    aperture: state.aperture,
    wavelength: state.wavelength,
    focus: f,
    defocus: Math.min(1, Math.abs(f)),
    chromatic: state.chromatic,
    spherical: state.spherical,
    excitation: state.excitation,
    bleach: state.bleach,
    time: sim.time,
  };
}

function focusUm() {
  const obj = objectiveById(state.objectiveId);
  return state.focus * depthOfFieldUm(obj.na, state.wavelength) * 4;
}

function fmtUm(v) {
  if (Math.abs(v) < 0.05) return '0.0 мкм';
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} мкм`;
}

/* ------------------------------------------------------------------ */
/* minimap                                                              */
/* ------------------------------------------------------------------ */

const MAP_COLORS = {
  paramecium: '#7af2c0',
  euglena: '#b7e07a',
  diatom: '#e8c98a',
  rotifer: '#cfd8e8',
  amoeba: '#9ad1c0',
  bacterium: 'rgba(107, 215, 255, 0.55)',
  detritus: 'rgba(171, 158, 120, 0.45)',
  fiber: 'rgba(150, 170, 150, 0.3)',
  bubble: 'rgba(210, 240, 255, 0.4)',
};
const MAP_RADIUS = {
  paramecium: 3,
  euglena: 1.8,
  diatom: 1.5,
  rotifer: 2.4,
  amoeba: 2.4,
  bacterium: 0.5,
  detritus: 0.9,
  fiber: 0.7,
  bubble: 1,
};
const LEGEND = [
  ['paramecium', 'Парамеции'],
  ['euglena', 'Эвглены'],
  ['diatom', 'Диатомеи'],
  ['rotifer', 'Коловратки'],
  ['bacterium', 'Бактерии'],
  ['detritus', 'Детрит'],
];

const mapCanvas = $('minimap');
const mapCtx = mapCanvas.getContext('2d');
const legendEl = $('legend');
const legendCounts = {};
for (const [type, label] of LEGEND) {
  const li = document.createElement('li');
  li.style.setProperty('--dot', MAP_COLORS[type]);
  li.innerHTML = `<i></i>${label}<b>0</b>`;
  legendEl.appendChild(li);
  legendCounts[type] = li.querySelector('b');
}

function fieldCounts(fov) {
  const counts = { paramecium: 0, euglena: 0, diatom: 0, rotifer: 0, bacterium: 0, detritus: 0 };
  const hx = fov / 2;
  const hy = fov / 2;
  for (const it of sim.items) {
    if (Math.abs(it.x - state.pan.x) > hx || Math.abs(it.y - state.pan.y) > hy) continue;
    if (counts[it.type] !== undefined) counts[it.type] += 1;
  }
  return counts;
}

function drawMinimap() {
  const rect = mapCanvas.getBoundingClientRect();
  if (rect.width < 2) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = rect.width;
  const h = rect.height;
  if (mapCanvas.width !== Math.round(w * dpr) || mapCanvas.height !== Math.round(h * dpr)) {
    mapCanvas.width = Math.round(w * dpr);
    mapCanvas.height = Math.round(h * dpr);
  }
  const ctx = mapCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const scale = (Math.min(w, h) / 2) * 0.9 / DROP_RADIUS;

  // flocs
  for (const f of sim.flocs) {
    ctx.beginPath();
    ctx.arc(cx + f.x * scale, cy + f.y * scale, Math.max(2, f.r * scale), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(126, 186, 132, 0.08)';
    ctx.fill();
  }

  // living contents
  for (let i = 0; i < sim.items.length; i++) {
    const it = sim.items[i];
    if (it.type === 'bacterium' && i % 3 !== 0) continue;
    const color = MAP_COLORS[it.type];
    if (!color) continue;
    ctx.beginPath();
    ctx.arc(cx + it.x * scale, cy + it.y * scale, MAP_RADIUS[it.type] ?? 0.8, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  // drop rim
  ctx.beginPath();
  ctx.arc(cx, cy, DROP_RADIUS * scale, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(160, 220, 205, 0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // current field of view
  const obj = objectiveById(state.objectiveId);
  const fw = Math.max(3, obj.fov * scale);
  ctx.beginPath();
  ctx.rect(cx + (state.pan.x - obj.fov / 2) * scale, cy + (state.pan.y - obj.fov / 2) * scale, fw, fw);
  ctx.fillStyle = 'rgba(255, 183, 107, 0.09)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 183, 107, 0.85)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // objective reticle in the field
  ctx.beginPath();
  ctx.moveTo(cx + state.pan.x * scale - 3, cy + state.pan.y * scale);
  ctx.lineTo(cx + state.pan.x * scale + 3, cy + state.pan.y * scale);
  ctx.moveTo(cx + state.pan.x * scale, cy + state.pan.y * scale - 3);
  ctx.lineTo(cx + state.pan.x * scale, cy + state.pan.y * scale + 3);
  ctx.strokeStyle = 'rgba(255, 183, 107, 0.9)';
  ctx.stroke();

  const counts = fieldCounts(obj.fov);
  for (const [type] of LEGEND) legendCounts[type].textContent = String(counts[type]);
}

mapCanvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const rect = mapCanvas.getBoundingClientRect();
  const w = rect.width;
  const h = rect.height;
  const scale = (Math.min(w, h) / 2) * 0.9 / DROP_RADIUS;
  const mmX = (e.clientX - rect.left - w / 2) / scale;
  const mmY = (e.clientY - rect.top - h / 2) / scale;
  const obj = objectiveById(state.objectiveId);
  state.pan = clampPan({ x: mmX, y: mmY }, obj.fov);
  specimenDirty = true;
  mapDirty = true;
  lastMap = 0;
});

/* ------------------------------------------------------------------ */
/* UI construction                                                      */
/* ------------------------------------------------------------------ */

const objectivesEl = $('objectives');
for (const obj of OBJECTIVES) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'obj-btn';
  btn.dataset.id = obj.id;
  btn.style.setProperty('--obj-color', obj.ring);
  btn.innerHTML = `<b>${obj.mag}<i>×</i></b><small>NA ${obj.na}</small>`;
  btn.addEventListener('click', () => setObjective(obj.id));
  objectivesEl.appendChild(btn);
}

const modesEl = $('modes');
for (const m of Object.values(MODALITIES)) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mode-btn';
  btn.dataset.mode = m.id;
  btn.title = m.label;
  btn.innerHTML = `<b>${m.short}</b><span>${m.hint}</span>`;
  btn.addEventListener('click', () => setModality(m.id));
  modesEl.appendChild(btn);
}

const filtersEl = $('filters');
for (const f of Object.values(FILTERS)) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'filter-btn';
  btn.dataset.filter = f.id;
  btn.style.setProperty('--filter-color', f.color);
  btn.textContent = f.label;
  btn.addEventListener('click', () => {
    state.filter = f.id;
    updateUI();
  });
  filtersEl.appendChild(btn);
}

const ASSEMBLY = [
  ['lamp', 'Источник света'],
  ['condenser', 'Конденсор'],
  ['stage', 'Столик с каплей'],
  ['objective', 'Объектив'],
  ['eyepiece', 'Окуляр'],
];
const assemblyEl = $('assembly-list');
for (let i = 0; i < ASSEMBLY.length; i++) {
  const li = document.createElement('li');
  li.dataset.step = String(i);
  li.innerHTML = `${ASSEMBLY[i][1]}<span>0${i + 1}</span>`;
  li.addEventListener('click', () => {
    if (i !== state.installed || state.installed >= 5) return;
    state.installed += 1;
    bench.setInstalled(state.installed);
    benchDirty = true;
    if (state.installed === 5) toast('Оптика собрана. Смотрите в окуляр.');
    updateUI();
  });
  assemblyEl.appendChild(li);
}

/* ------------------------------------------------------------------ */
/* UI state                                                             */
/* ------------------------------------------------------------------ */

function updateEyeScale() {
  const obj = objectiveById(state.objectiveId);
  const bar = scaleBarMm(obj.fov);
  const dia = fieldPx();
  const px = Math.max(20, (bar / obj.fov) * dia);
  $('eye-scale').querySelector('i').style.width = `${px.toFixed(1)}px`;
  $('eye-scale-label').textContent = formatLength(bar);
}

function updateUI() {
  const obj = objectiveById(state.objectiveId);
  const dof = depthOfFieldUm(obj.na, state.wavelength);
  const res = resolutionUm(obj.na, state.wavelength);
  const bar = scaleBarMm(obj.fov);
  const focus = focusUm();

  for (const b of objectivesEl.children) b.classList.toggle('is-active', b.dataset.id === obj.id);
  for (const b of modesEl.children) b.classList.toggle('is-active', b.dataset.mode === state.modality);
  for (const b of filtersEl.children) b.classList.toggle('is-active', b.dataset.filter === state.filter);

  $('objective-mag').textContent = obj.label;
  $('objective-na').textContent = obj.na.toFixed(2);
  $('mode-hint').textContent = MODALITIES[state.modality].hint;
  $('mode-badge').textContent = MODALITIES[state.modality].short;
  $('fl-block').hidden = state.modality !== 'fl';

  $('r-mag').textContent = `${obj.mag * 10}×`;
  $('r-na').textContent = obj.na.toFixed(2);
  $('r-res').textContent = `${res.toFixed(2)} мкм`;
  $('r-dof').textContent = `${dof.toFixed(1)} мкм`;
  $('r-fov').textContent = formatLength(obj.fov);

  $('bar-fill').style.width = `${Math.min(100, (bar / obj.fov) * 100)}%`;
  $('bar-label').textContent = formatLength(bar);

  $('focus').value = String(state.focus);
  $('aperture').value = String(state.aperture);
  $('wavelength').value = String(state.wavelength);
  $('chroma').value = String(state.chromatic);
  $('spherical').value = String(state.spherical);
  $('excitation').value = String(state.excitation);

  $('focus-out').textContent = fmtUm(focus);
  $('focus-state').textContent = Math.abs(state.focus) < 0.08 ? 'в фокусе' : 'расфокус';
  $('ap-out').textContent = `${Math.round(state.aperture * 100)}%`;
  $('wl-out').textContent = `${state.wavelength} нм`;
  $('chroma-out').textContent = state.chromatic.toFixed(2);
  $('spherical-out').textContent = state.spherical.toFixed(2);
  $('exc-out').textContent = state.excitation.toFixed(2);

  $('eye-obj').textContent = obj.label;
  $('eye-na').textContent = `NA ${obj.na.toFixed(2)} · окуляр 10×`;
  $('eye-mode').textContent = MODALITIES[state.modality].label;
  $('eye-lambda').textContent =
    state.modality === 'fl'
      ? `λ ${state.wavelength} нм · выцветание ${Math.round((1 - state.bleach) * 100)}%`
      : `λ ${state.wavelength} нм`;
  $('eye-focus').textContent = `фокус ${fmtUm(focus)}`;

  const paused = state.paused;
  $('btn-pause').textContent = paused ? 'Продолжить' : 'Пауза';
  $('live-dot')?.classList.toggle('is-paused', paused);

  const locked = state.installed < 5;
  $('tab-eye').classList.toggle('is-locked', locked);
  $('btn-look').classList.toggle('is-locked', locked);
  $('tab-eye').setAttribute('aria-disabled', String(locked));
  $('btn-look').setAttribute('aria-disabled', String(locked));

  for (let i = 0; i < assemblyEl.children.length; i++) {
    const li = assemblyEl.children[i];
    li.classList.toggle('is-done', i < state.installed);
    li.classList.toggle('is-next', i === state.installed && state.installed < 5);
  }
  $('assembly-state').textContent = locked ? `собрано ${state.installed}/5` : 'готова';
  $('btn-assemble').textContent = locked ? 'Собрать всё' : 'Разобрать';

  $('map-zoom').textContent = obj.label;
  mapDirty = true;
  updateEyeScale();
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2600);
}

/* ------------------------------------------------------------------ */
/* actions                                                              */
/* ------------------------------------------------------------------ */

function setObjective(id) {
  if (state.objectiveId === id) return;
  state.objectiveId = id;
  state.pan = clampPan(state.pan, objectiveById(id).fov);
  specimenDirty = true;
  benchDirty = true;
  updateUI();
}

function cycleObjective() {
  const i = OBJECTIVES.findIndex((o) => o.id === state.objectiveId);
  setObjective(OBJECTIVES[(i + 1) % OBJECTIVES.length].id);
}

function setModality(id) {
  if (state.modality === id) return;
  state.modality = id;
  if (id === 'fl') {
    state.bleach = Math.max(state.bleach, 0.35);
    if (state.bleach < 0.7) toast('Флуорофоры частично выцвели — нажмите «восстановить».');
  }
  benchDirty = true;
  updateUI();
}

function autoFocus() {
  state.autoFocus = true;
  toast('Навожу резкость…');
}

function setView(view) {
  if (view === 'eye' && state.installed < 5) {
    toast('Сначала соберите оптику.');
    return;
  }
  state.view = view;
  app.dataset.view = view;
  $('tab-bench').classList.toggle('is-active', view === 'bench');
  $('tab-eye').classList.toggle('is-active', view === 'eye');
  $('eyepiece-ui').setAttribute('aria-hidden', String(view !== 'eye'));
  bench.setActive(view === 'bench');
  if (view === 'eye') {
    state.pan = clampPan(state.pan, objectiveById(state.objectiveId).fov);
    specimenDirty = true;
    updateEyeScale();
  }
  updateUI();
}

function resetDrop() {
  sim.reset((Math.random() * 1e6) | 0);
  state.pan = clampPan({ x: sim.hotspot.x, y: sim.hotspot.y }, objectiveById(state.objectiveId).fov);
  state.bleach = 1;
  state.focus = 0;
  specimenDirty = true;
  benchDirty = true;
  updateUI();
  toast('Новая капля');
}

function capturePhoto() {
  if (state.installed < 5) {
    toast('Сначала соберите оптику.');
    return;
  }
  if (state.view !== 'eye') {
    setView('eye');
    requestAnimationFrame(() => requestAnimationFrame(capturePhoto));
    return;
  }

  drawSpecimen();
  optics.render(buildParams());

  const gl = renderer.domElement;
  const side = Math.floor(0.804 * Math.min(gl.width, gl.height));
  const out = document.createElement('canvas');
  out.width = side;
  out.height = side;
  const ctx = out.getContext('2d');
  const sx = (gl.width - side) / 2;
  const sy = (gl.height - side) / 2;
  ctx.drawImage(gl, sx, sy, side, side, 0, 0, side, side);

  const obj = objectiveById(state.objectiveId);
  const bar = scaleBarMm(obj.fov);
  const barPx = (bar / obj.fov) * side;
  const pad = side * 0.075;
  const font = Math.max(11, Math.round(side * 0.014));
  ctx.font = `${font}px ui-monospace, Consolas, monospace`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(235, 245, 240, 0.88)';
  ctx.fillText(`МИКРО · ${obj.mag}× · ${MODALITIES[state.modality].short} · λ ${state.wavelength} нм`, pad, pad);
  ctx.strokeStyle = 'rgba(235, 245, 240, 0.75)';
  ctx.lineWidth = Math.max(1, side * 0.0016);
  const by = side - pad;
  ctx.beginPath();
  ctx.moveTo(side / 2 - barPx / 2, by);
  ctx.lineTo(side / 2 + barPx / 2, by);
  ctx.moveTo(side / 2 - barPx / 2, by - font * 0.45);
  ctx.lineTo(side / 2 - barPx / 2, by + font * 0.45);
  ctx.moveTo(side / 2 + barPx / 2, by - font * 0.45);
  ctx.lineTo(side / 2 + barPx / 2, by + font * 0.45);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillText(formatLength(bar), side / 2, by - font * 1.15);

  out.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `micro-${obj.mag}x-${state.modality}-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Снимок сохранён');
  }, 'image/png');
}

/* ------------------------------------------------------------------ */
/* events                                                               */
/* ------------------------------------------------------------------ */

$('tab-bench').addEventListener('click', () => setView('bench'));
$('tab-eye').addEventListener('click', () => setView('eye'));
$('btn-look').addEventListener('click', () => setView('eye'));
$('btn-photo').addEventListener('click', capturePhoto);
$('btn-focus').addEventListener('click', autoFocus);
$('btn-pause').addEventListener('click', () => {
  state.paused = !state.paused;
  updateUI();
});
$('btn-reset').addEventListener('click', resetDrop);
$('btn-bleach').addEventListener('click', () => {
  state.bleach = 1;
  updateUI();
  toast('Флуорофоры восстановлены');
});

$('btn-assemble').addEventListener('click', () => {
  if (state.installed >= 5) {
    state.installed = 0;
    state.paused = false;
    bench.setInstalled(0);
    benchDirty = true;
    setView('bench');
    toast('Соберите прибор по порядку: лампа → конденсор → столик → объектив → окуляр.');
  } else {
    state.installed = 5;
    bench.setInstalled(5);
    benchDirty = true;
    toast('Оптика собрана.');
  }
  updateUI();
});

$('focus').addEventListener('input', (e) => {
  state.focus = Number(e.target.value);
  state.autoFocus = false;
  benchDirty = true;
  updateUI();
});
$('aperture').addEventListener('input', (e) => {
  state.aperture = Number(e.target.value);
  benchDirty = true;
  updateUI();
});
$('wavelength').addEventListener('input', (e) => {
  state.wavelength = Number(e.target.value);
  benchDirty = true;
  updateUI();
});
$('chroma').addEventListener('input', (e) => {
  state.chromatic = Number(e.target.value);
  updateUI();
});
$('spherical').addEventListener('input', (e) => {
  state.spherical = Number(e.target.value);
  updateUI();
});
$('excitation').addEventListener('input', (e) => {
  state.excitation = Number(e.target.value);
  updateUI();
});
$('drift').addEventListener('change', (e) => {
  state.drift = e.target.checked;
});

/* eyepiece pan + wheel focus */
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state.view !== 'eye' || e.button !== 0) return;
  drag = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const obj = objectiveById(state.objectiveId);
  const dia = fieldPx();
  const k = obj.fov / Math.max(1, dia);
  state.pan = clampPan(
    { x: state.pan.x - (e.clientX - drag.x) * k, y: state.pan.y - (e.clientY - drag.y) * k },
    obj.fov,
  );
  specimenDirty = true;
  mapDirty = true;
  lastMap = 0;
  drag = { x: e.clientX, y: e.clientY };
});
const endDrag = () => {
  if (!drag) return;
  drag = null;
  canvas.style.cursor = state.view === 'eye' ? 'grab' : '';
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener(
  'wheel',
  (e) => {
    if (state.view !== 'eye') return;
    e.preventDefault();
    state.focus = clamp(state.focus + e.deltaY * 0.0007, -1, 1);
    state.autoFocus = false;
    benchDirty = true;
    updateUI();
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    state.paused = !state.paused;
    updateUI();
  } else if (e.key >= '1' && e.key <= '4') {
    setObjective(OBJECTIVES[Number(e.key) - 1].id);
  } else if (e.key === 'b' || e.key === 'B' || e.key === 'и' || e.key === 'И') {
    setModality('bf');
  } else if (e.key === 'd' || e.key === 'D' || e.key === 'в' || e.key === 'В') {
    setModality('df');
  } else if (e.key === 'p' || e.key === 'P' || e.key === 'з' || e.key === 'З') {
    setModality('ph');
  } else if (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') {
    setModality('fl');
  } else if (e.key === 'v' || e.key === 'V' || e.key === 'м' || e.key === 'М') {
    setView(state.view === 'eye' ? 'bench' : 'eye');
  } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
    resetDrop();
  } else if (e.key === 'a' || e.key === 'A' || e.key === 'ф' || e.key === 'Ф') {
    autoFocus();
  }
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bench.setSize(window.innerWidth, window.innerHeight);
  mapDirty = true;
  lastMap = 0;
  updateEyeScale();
});

/* ------------------------------------------------------------------ */
/* loop                                                                 */
/* ------------------------------------------------------------------ */

let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  if (!state.paused) {
    sim.step(dt);
    specimenDirty = true;
  }

  if (state.autoFocus) {
    state.focus += (0 - state.focus) * Math.min(1, dt * 11);
    if (Math.abs(state.focus) < 0.002) {
      state.focus = 0;
      state.autoFocus = false;
      toast('Резкость наведена');
    }
    benchDirty = true;
    updateUI();
  }

  if (state.modality === 'fl' && !state.paused) {
    state.bleach = Math.max(0.08, state.bleach - dt * 0.014 * state.excitation);
    uiClock += dt;
    if (uiClock > 0.5) {
      uiClock = 0;
      $('eye-lambda').textContent = `λ ${state.wavelength} нм · выцветание ${Math.round((1 - state.bleach) * 100)}%`;
    }
  }

  const params = buildParams();

  if (state.view === 'eye') {
    if (specimenDirty) drawSpecimen();
    optics.render(params);
    if (mapDirty && now - lastMap > 380) {
      drawMinimap();
      mapDirty = false;
      lastMap = now;
    }
  } else {
    if (benchDirty) {
      bench.setParams(params);
      benchDirty = false;
    }
    bench.update(dt);
    composer.render();
  }

  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ */
/* boot                                                                 */
/* ------------------------------------------------------------------ */

bench.setSize(window.innerWidth, window.innerHeight);
bench.setParams(buildParams());
benchDirty = false;
updateUI();
setView('bench');
requestAnimationFrame(frame);

window.__micro = {
  state,
  sim,
  bench,
  optics,
  renderer,
  composer,
  setView,
  setObjective,
  setModality,
  setFocus: (v) => {
    state.focus = clamp(Number(v), -1, 1);
    state.autoFocus = false;
    benchDirty = true;
    updateUI();
  },
  markSpecimenDirty: () => {
    specimenDirty = true;
  },
  drawSpecimen,
  drawMinimap,
  renderNow: () => {
    const params = buildParams();
    if (state.view === 'eye') {
      drawSpecimen();
      optics.render(params);
      drawMinimap();
    } else {
      bench.setParams(params);
      bench.update(0);
      composer.render();
    }
  },
  capturePhoto,
};
