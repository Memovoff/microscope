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
import {
  DEPTH_MM,
  effectiveNa,
  darkfieldQuality,
  coverslipAberration,
  stageClearance,
  kohlerScore,
  psfRadiusPx,
  noiseLevel,
  autofocusPlane,
  workingDistanceMm,
} from './physics.js';
import { SAMPLES, STAINS, sampleById, stainById } from './samples.js';
import { ATLAS, ATLAS_BY_TYPE } from './atlas.js';
import { Progress, loadDrop, saveDrop } from './progress.js';
import { browserStorage } from './storage.js';
import {
  distanceUm,
  speedUmPerSecond,
  pointerToMm,
  nearestItem,
  formatUm,
  formatSpeed,
} from './measurement.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const MODE_INDEX = { bf: 0, df: 1, ph: 2, fl: 3 };
const FIXED_STEP = 1 / 60;

/* ------------------------------------------------------------------ */
/* persistent notebook and the drop that kept living                    */
/* ------------------------------------------------------------------ */

const storage = browserStorage();
const progress = new Progress(storage);
const savedDrop = loadDrop(storage);
const initialSample = sampleById(savedDrop?.sample ?? 'pond').id;
const initialStain = stainById(savedDrop?.stain ?? 'none').id;
const initialObjective = OBJECTIVES.find((o) => o.id === savedDrop?.objectiveId)?.id ?? '10';
const initialModality = MODALITIES[savedDrop?.modality] ? savedDrop.modality : 'bf';
const initialSeed = savedDrop?.seed ?? (Math.random() * 1e6) | 0;

const state = {
  view: 'bench',
  objectiveId: initialObjective,
  modality: initialModality,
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
  autoFocusTarget: 0,
  sample: initialSample,
  stain: initialStain,
  condenserNa: 0.9,
  immersion: false,
  fieldDia: 0.9,
  kohlerX: 0.05,
  kohlerY: -0.03,
  exposure: 1,
  gain: 0.25,
  coverslip: 0.17,
  discoveryCooldown: 0,
};

let benchDirty = true;
let specimenDirty = true;
let renderDirty = true;
let mapDirty = true;
let lastMap = 0;
let uiClock = 0;
let toastTimer = 0;
let awaySeconds = 0;

const app = $('app');
const canvas = $('scene');
const toastEl = $('toast');

/* ------------------------------------------------------------------ */
/* renderer                                                             */
/* ------------------------------------------------------------------ */

const renderer = new THREE.WebGLRenderer({
  canvas,
  // The eyepiece is a single full-screen quad, so MSAA cannot help the optics
  // and only costs a multisampled buffer. Snapshots render on demand instead
  // of keeping a copy of every frame, which is also cheaper.
  antialias: false,
  alpha: false,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: false,
});
const MAX_SCALE = Math.min(window.devicePixelRatio || 1, 1.5);
let renderScale = MAX_SCALE;
renderer.setPixelRatio(renderScale);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

/* ------------------------------------------------------------------ */
/* specimen                                                             */
/* ------------------------------------------------------------------ */

const sim = new Specimen(initialSeed, state.sample);
if (savedDrop) {
  awaySeconds = clamp((Date.now() - savedDrop.savedAt) / 1000, 0, 7200);
  if (awaySeconds > 20) sim.fastForward(awaySeconds);
}
state.pan = savedDrop?.pan
  ? clampPan(savedDrop.pan, objectiveById(state.objectiveId).fov)
  : clampPan({ x: sim.hotspot.x, y: sim.hotspot.y }, objectiveById(state.objectiveId).fov);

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

const fieldPx = () => 0.804 * Math.min(window.innerWidth, window.innerHeight);

function focusDrift() {
  if (!state.drift) return 0;
  return (Math.sin(sim.time * 1.3) * 0.05 + Math.sin(sim.time * 3.1 + 0.7) * 0.022) * 0.12;
}

function planeMm(focus = state.focus) {
  return clamp(focus + focusDrift(), -1.2, 1.2) * DEPTH_MM;
}

function drawSpecimen() {
  const params = buildParams();
  const fluor = state.modality === 'fl';
  sim.draw(transCtx, fluor ? fluorCtx : null, {
    cx: state.pan.x,
    cy: state.pan.y,
    fov: params.objective.fov,
    plane: params.plane,
    depthBlur: params.depthBlur,
    stainTint: params.stainTint,
    fluor,
  });
  transTexture.needsUpdate = true;
  if (fluor) fluorTexture.needsUpdate = true;
  specimenDirty = false;
}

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
    condenser: 'Конденсор и ирисовая диафрагма. Для тёмного поля его NA должен быть шире объектива.',
    stage: 'Столик с каплей. Клик — навести резкость.',
    objective: 'Объектив. Клик — следующий по увеличению.',
    eyepiece: 'Окуляр 10×. Клик — посмотреть внутрь.',
  };
  const el = $('hover-hint');
  if (!el) return;
  el.textContent = id ? hints[id] ?? '' : 'Наведите на узел скамьи. Клик по окуляру открывает вид.';
};

const composer = new EffectComposer(renderer);
composer.setPixelRatio(renderScale);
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
  const f = clamp(state.focus + focusDrift(), -1.2, 1.2);
  const eff = effectiveNa(obj.na, state.condenserNa, { modality: state.modality, immersion: state.immersion });
  const df = darkfieldQuality(obj.na, state.condenserNa, state.immersion);
  const defocus = Math.min(1, Math.abs(f) * 0.12 + coverslipAberration(state.coverslip) * 0.25);
  return {
    objective: obj,
    modality: MODE_INDEX[state.modality],
    filter: FILTERS[state.filter].weights,
    aperture: state.aperture,
    wavelength: state.wavelength,
    focus: f,
    defocus,
    chromatic: state.chromatic,
    spherical: clamp(state.spherical + coverslipAberration(state.coverslip) * 0.35, 0, 1),
    excitation: state.excitation,
    bleach: state.bleach,
    time: sim.time,
    effectiveNa: eff,
    condenserNa: state.condenserNa,
    dfLeak: state.modality === 'df' ? df.leak : 0,
    kohlerX: state.kohlerX,
    kohlerY: state.kohlerY,
    fieldDia: state.fieldDia,
    psf: psfRadiusPx(eff, state.wavelength, defocus, obj.mag),
    exposure: state.exposure,
    noise: noiseLevel(state.gain, state.exposure),
    plane: f * DEPTH_MM,
    depthBlur: clamp(obj.mag / 22, 0.3, 2.4),
    stainTint: stainById(state.stain).tint,
  };
}

function physicsSummary() {
  const obj = objectiveById(state.objectiveId);
  const eff = effectiveNa(obj.na, state.condenserNa, { modality: state.modality, immersion: state.immersion });
  const df = darkfieldQuality(obj.na, state.condenserNa, state.immersion);
  const clear = stageClearance(state.objectiveId, planeMm(), state.coverslip);
  const kohler = kohlerScore(state.kohlerX, state.kohlerY, state.fieldDia);
  const wd = workingDistanceMm(state.objectiveId, state.coverslip);
  return {
    obj,
    eff,
    df,
    clear,
    kohler,
    wd,
    res: resolutionUm(eff, state.wavelength),
    dof: depthOfFieldUm(eff, state.wavelength),
    bar: scaleBarMm(obj.fov),
  };
}

function focusUm() {
  return state.focus * DEPTH_MM * 1000;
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
  tardigrade: '#f2c48a',
  stentor: '#8fb8ff',
  vorticella: '#c9d4f0',
  volvox: '#9fe07a',
  desmid: '#a8d98a',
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
  tardigrade: 2.2,
  stentor: 2.6,
  vorticella: 1.6,
  volvox: 2.6,
  desmid: 1.4,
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
  ['tardigrade', 'Тихоходки'],
  ['stentor', 'Стенторы'],
  ['volvox', 'Вольвоксы'],
  ['bacterium', 'Бактерии'],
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
  const counts = Object.fromEntries(LEGEND.map(([type]) => [type, 0]));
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

  for (const f of sim.flocs) {
    ctx.beginPath();
    ctx.arc(cx + f.x * scale, cy + f.y * scale, Math.max(2, f.r * scale), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(126, 186, 132, 0.08)';
    ctx.fill();
  }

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

  ctx.beginPath();
  ctx.arc(cx, cy, DROP_RADIUS * scale, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(160, 220, 205, 0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const obj = objectiveById(state.objectiveId);
  const fw = Math.max(3, obj.fov * scale);
  ctx.beginPath();
  ctx.rect(cx + (state.pan.x - obj.fov / 2) * scale, cy + (state.pan.y - obj.fov / 2) * scale, fw, fw);
  ctx.fillStyle = 'rgba(255, 183, 107, 0.09)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 183, 107, 0.85)';
  ctx.lineWidth = 1;
  ctx.stroke();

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

const sampleEl = $('sample');
for (const sample of Object.values(SAMPLES)) {
  const opt = document.createElement('option');
  opt.value = sample.id;
  opt.textContent = sample.label;
  sampleEl.appendChild(opt);
}
sampleEl.value = state.sample;

const stainEl = $('stain');
for (const stain of Object.values(STAINS)) {
  const opt = document.createElement('option');
  opt.value = stain.id;
  opt.textContent = stain.label;
  stainEl.appendChild(opt);
}
stainEl.value = state.stain;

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
/* measurement overlay                                                  */
/* ------------------------------------------------------------------ */

const measureCanvas = $('measure-layer');
const measureCtx = measureCanvas.getContext('2d');
const measure = { mode: null, drag: null, result: null, speed: null };

function sizeMeasureCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  measureCanvas.width = Math.round(window.innerWidth * dpr);
  measureCanvas.height = Math.round(window.innerHeight * dpr);
  measureCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawMeasureOverlay();
}

function eyePointer(e) {
  return { x: e.clientX, y: e.clientY };
}

function mmAt(px) {
  const obj = objectiveById(state.objectiveId);
  return pointerToMm(px.x, px.y, window.innerWidth, window.innerHeight, obj.fov, fieldPx());
}

function setMeasureMode(mode) {
  measure.mode = measure.mode === mode ? null : mode;
  measure.drag = null;
  if (!measure.mode) measure.speed = null;
  $('measure-state').textContent = measure.mode === 'ruler' ? 'линейка' : measure.mode === 'speed' ? 'скорость' : 'выкл';
  $('btn-ruler').classList.toggle('is-active', measure.mode === 'ruler');
  $('btn-speed').classList.toggle('is-active', measure.mode === 'speed');
  canvas.style.cursor = state.view !== 'eye' ? '' : measure.mode === 'ruler' ? 'crosshair' : measure.mode === 'speed' ? 'pointer' : 'grab';
  if (measure.mode === 'ruler') $('measure-result').textContent = 'Протяните линию по организму.';
  if (measure.mode === 'speed') $('measure-result').textContent = 'Кликните по плывущей клетке.';
  drawMeasureOverlay();
}

function beginMeasure(e) {
  const pt = eyePointer(e);
  if (measure.mode === 'ruler') {
    measure.drag = { start: pt, end: pt };
    measure.result = null;
    canvas.setPointerCapture?.(e.pointerId);
    drawMeasureOverlay();
    return true;
  }
  if (measure.mode === 'speed') {
    const obj = objectiveById(state.objectiveId);
    const point = mmAt(pt);
    const item = nearestItem(sim.items, point, obj.fov * 0.035, (it) => Boolean(ATLAS_BY_TYPE[it.type]));
    if (!item) {
      toast('Кликните ближе к организму.');
      return true;
    }
    measure.speed = { item, start: { x: item.x, y: item.y, t: sim.time }, result: null };
    $('measure-result').textContent = 'Слежу за организмом…';
    drawMeasureOverlay();
    return true;
  }
  return false;
}

function finishRuler() {
  if (!measure.drag) return;
  const { start, end } = measure.drag;
  measure.drag = null;
  if (Math.hypot(end.x - start.x, end.y - start.y) < 5) {
    drawMeasureOverlay();
    return;
  }
  const obj = objectiveById(state.objectiveId);
  const um = distanceUm(start, end, obj.fov, fieldPx());
  measure.result = { start, end, um };
  $('measure-result').textContent = `${formatUm(um)} · ${obj.label} · ${MODALITIES[state.modality].short}`;
  progress.recordMeasurement('length');
  toast(`Измерено: ${formatUm(um)}`);
  evaluateTasks();
  drawMeasureOverlay();
}

function updateSpeed() {
  const s = measure.speed;
  if (!s) return;
  if (s.item.dead) {
    measure.speed = null;
    drawMeasureOverlay();
    return;
  }
  const dt = sim.time - s.start.t;
  if (dt >= 1.2 && !s.result) {
    const um = speedUmPerSecond(s.item.x - s.start.x, s.item.y - s.start.y, dt);
    s.result = { um, dt };
    $('measure-result').textContent = `${formatSpeed(um)} · ${ATLAS_BY_TYPE[s.item.type]?.name ?? 'клетка'}`;
    progress.recordMeasurement('speed');
    toast(`Скорость: ${formatSpeed(um)}`);
    evaluateTasks();
  }
  if (dt > 4) measure.speed = null;
}

function measurementLabel(text, x, y) {
  const w = measureCtx.measureText(text).width + 16;
  measureCtx.fillStyle = 'rgba(4, 8, 12, 0.82)';
  measureCtx.fillRect(x - w / 2, y - 30, w, 19);
  measureCtx.strokeStyle = 'rgba(255, 183, 107, 0.35)';
  measureCtx.strokeRect(x - w / 2, y - 30, w, 19);
  measureCtx.fillStyle = '#ffb76b';
  measureCtx.textAlign = 'center';
  measureCtx.textBaseline = 'middle';
  measureCtx.fillText(text, x, y - 20.5);
}

function measureLine(start, end, label) {
  measureCtx.strokeStyle = 'rgba(255, 183, 107, 0.95)';
  measureCtx.lineWidth = 1;
  measureCtx.beginPath();
  measureCtx.moveTo(start.x, start.y);
  measureCtx.lineTo(end.x, end.y);
  measureCtx.stroke();
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  for (const p of [start, end]) {
    measureCtx.beginPath();
    measureCtx.moveTo(p.x - nx * 5, p.y - ny * 5);
    measureCtx.lineTo(p.x + nx * 5, p.y + ny * 5);
    measureCtx.stroke();
  }
  if (label) measurementLabel(label, (start.x + end.x) / 2, Math.min(start.y, end.y));
}

function drawMeasureOverlay() {
  measureCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  if (state.view !== 'eye') return;
  measureCtx.font = '10px ui-monospace, Consolas, monospace';
  measureCtx.textBaseline = 'middle';

  if (measure.drag) {
    const obj = objectiveById(state.objectiveId);
    const um = distanceUm(measure.drag.start, measure.drag.end, obj.fov, fieldPx());
    measureLine(measure.drag.start, measure.drag.end, formatUm(um));
  } else if (measure.result) {
    measureLine(measure.result.start, measure.result.end, formatUm(measure.result.um));
  }

  if (measure.speed) {
    const obj = objectiveById(state.objectiveId);
    const dia = fieldPx();
    const scale = dia / obj.fov;
    const it = measure.speed.item;
    const px = window.innerWidth / 2 + (it.x - state.pan.x) * scale;
    const py = window.innerHeight / 2 + (it.y - state.pan.y) * scale;
    measureCtx.strokeStyle = 'rgba(122, 242, 192, 0.9)';
    measureCtx.lineWidth = 1.2;
    measureCtx.beginPath();
    measureCtx.arc(px, py, 14, 0, Math.PI * 2);
    measureCtx.stroke();
    measureCtx.beginPath();
    measureCtx.arc(px, py, 2, 0, Math.PI * 2);
    measureCtx.fillStyle = 'rgba(122, 242, 192, 0.9)';
    measureCtx.fill();
    const speed = measure.speed.result?.um;
    measurementLabel(speed ? formatSpeed(speed) : '…', px, py - 20);
  }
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

function updateAtlasBadge() {
  const total = ATLAS.length;
  $('atlas-count').textContent = `${progress.discoveredCount}/${total}`;
  const tasks = `${progress.completedCount}/10`;
  $('btn-atlas').title = `Атлас ${progress.discoveredCount}/${total} · задания ${tasks}`;
}

function updateUI() {
  const p = physicsSummary();
  const obj = p.obj;
  const plane = focusUm();

  for (const b of objectivesEl.children) b.classList.toggle('is-active', b.dataset.id === obj.id);
  for (const b of modesEl.children) b.classList.toggle('is-active', b.dataset.mode === state.modality);
  for (const b of filtersEl.children) b.classList.toggle('is-active', b.dataset.filter === state.filter);

  $('objective-mag').textContent = obj.label;
  $('objective-na').textContent = obj.na.toFixed(2);
  $('mode-hint').textContent = MODALITIES[state.modality].hint;
  $('mode-badge').textContent = MODALITIES[state.modality].short;
  $('fl-block').hidden = state.modality !== 'fl';

  $('r-mag').textContent = `${obj.mag * 10}×`;
  $('r-na').textContent = p.eff.toFixed(2);
  $('r-res').textContent = `${p.res.toFixed(2)} мкм`;
  $('r-dof').textContent = `${p.dof.toFixed(1)} мкм`;
  $('r-fov').textContent = formatLength(obj.fov);
  $('r-cond').textContent = `${state.condenserNa.toFixed(2)}${state.immersion ? ' · oil' : ''}`;
  $('r-df').textContent = p.df.ok ? 'готов' : `утечка ${Math.round(p.df.leak * 100)}%`;
  $('r-kohler').textContent = `${Math.round(p.kohler * 100)}%`;
  $('r-wd').textContent = p.wd < 1 ? `${Math.round(p.wd * 1000)} мкм` : `${p.wd.toFixed(1)} мм`;
  $('r-noise').textContent = noiseLevel(state.gain, state.exposure).toFixed(3);

  $('bar-fill').style.width = `${Math.min(100, (p.bar / obj.fov) * 100)}%`;
  $('bar-label').textContent = formatLength(p.bar);

  $('focus').value = String(state.focus);
  $('aperture').value = String(state.aperture);
  $('wavelength').value = String(state.wavelength);
  $('chroma').value = String(state.chromatic);
  $('spherical').value = String(state.spherical);
  $('excitation').value = String(state.excitation);
  $('condenser').value = String(state.condenserNa);
  $('field-dia').value = String(state.fieldDia);
  $('kohler-x').value = String(state.kohlerX);
  $('kohler-y').value = String(state.kohlerY);
  $('exposure').value = String(state.exposure);
  $('gain').value = String(state.gain);
  $('immersion').checked = state.immersion;
  $('coverslip').value = String(state.coverslip);

  $('focus-out').textContent = fmtUm(plane);
  $('focus-state').textContent = p.clear.collision ? 'у стекла!' : Math.abs(state.focus) < 0.05 ? 'в плоскости' : 'глубина';
  $('ap-out').textContent = `${Math.round(state.aperture * 100)}%`;
  $('wl-out').textContent = `${state.wavelength} нм`;
  $('chroma-out').textContent = state.chromatic.toFixed(2);
  $('spherical-out').textContent = state.spherical.toFixed(2);
  $('exc-out').textContent = state.excitation.toFixed(2);
  $('cond-out').textContent = state.condenserNa.toFixed(2);
  $('field-out').textContent = `${Math.round(state.fieldDia * 100)}%`;
  $('kx-out').textContent = state.kohlerX.toFixed(2);
  $('ky-out').textContent = state.kohlerY.toFixed(2);
  $('exposure-out').textContent = `${state.exposure.toFixed(2)}×`;
  $('gain-out').textContent = state.gain.toFixed(2);
  $('noise-readout').textContent = noiseLevel(state.gain, state.exposure).toFixed(3);

  const sample = sampleById(state.sample);
  $('sample-state').textContent = sample.short;
  $('sample-note').textContent = sample.hint;
  $('stain').value = state.stain;
  $('df-state').textContent =
    state.modality === 'df' ? (p.df.ok ? 'DF готов' : 'нужен конденсор') : `конденсор ${state.condenserNa.toFixed(2)}`;

  $('eye-obj').textContent = obj.label;
  $('eye-na').textContent = `NA ${p.eff.toFixed(2)} · окуляр 10×`;
  $('eye-mode').textContent = MODALITIES[state.modality].label;
  $('eye-lambda').textContent =
    state.modality === 'fl'
      ? `λ ${state.wavelength} нм · выцветание ${Math.round((1 - state.bleach) * 100)}%`
      : `λ ${state.wavelength} нм · ${state.immersion ? 'масло' : 'воздух'}`;
  $('eye-focus').textContent = `плоскость ${fmtUm(plane)}`;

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
  $('measure-state').textContent = measure.mode === 'ruler' ? 'линейка' : measure.mode === 'speed' ? 'скорость' : 'выкл';
  $('btn-ruler').classList.toggle('is-active', measure.mode === 'ruler');
  $('btn-speed').classList.toggle('is-active', measure.mode === 'speed');
  updateAtlasBadge();
  mapDirty = true;
  renderDirty = true;
  updateEyeScale();
}

function toast(message) {
  toastQueue.push(message);
  if (!toastActive) showNextToast();
}

const toastQueue = [];
let toastActive = false;
function showNextToast() {
  const message = toastQueue.shift();
  if (!message) {
    toastActive = false;
    return;
  }
  toastActive = true;
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('is-visible');
    setTimeout(showNextToast, 220);
  }, 2100);
}

/* ------------------------------------------------------------------ */
/* actions                                                              */
/* ------------------------------------------------------------------ */

function clampFocusToStage() {
  const limit = workingDistanceMm(state.objectiveId, state.coverslip) / DEPTH_MM;
  if (Math.abs(state.focus) > limit) {
    state.focus = Math.sign(state.focus) * Math.max(0.05, Math.min(1.2, limit));
    toast('Объектив почти касается покровного стекла — фокус ограничен.');
  }
}

function setObjective(id) {
  if (state.objectiveId === id) return;
  state.objectiveId = id;
  state.pan = clampPan(state.pan, objectiveById(id).fov);
  clampFocusToStage();
  specimenDirty = true;
  benchDirty = true;
  measure.result = null;
  measure.speed = null;
  progress.recordObjective(id, state.immersion);
  updateUI();
  evaluateTasks();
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
  if (state.view === 'eye') progress.recordMode(id);
  benchDirty = true;
  updateUI();
  evaluateTasks();
}

function autoFocus() {
  state.autoFocusTarget = autofocusPlane(sim.items, state.pan, objectiveById(state.objectiveId).fov);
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
  canvas.style.cursor = view === 'eye' ? (measure.mode === 'ruler' ? 'crosshair' : measure.mode === 'speed' ? 'pointer' : 'grab') : '';
  if (view === 'eye') {
    state.pan = clampPan(state.pan, objectiveById(state.objectiveId).fov);
    specimenDirty = true;
    progress.recordMode(state.modality);
    updateEyeScale();
  } else {
    measure.drag = null;
  }
  updateUI();
  evaluateTasks();
  drawMeasureOverlay();
}

function resetDrop(sample = state.sample, seed = (Math.random() * 1e6) | 0) {
  sim.reset(seed, sample);
  state.sample = sample;
  state.pan = clampPan({ x: sim.hotspot.x, y: sim.hotspot.y }, objectiveById(state.objectiveId).fov);
  state.bleach = 1;
  state.focus = 0;
  state.autoFocus = false;
  state.discoveryCooldown = 0;
  measure.result = null;
  measure.speed = null;
  specimenDirty = true;
  benchDirty = true;
  sampleEl.value = sample;
  progress.recordSample(sample);
  saveDropState();
  updateUI();
  toast(`Новая проба: ${sampleById(sample).label}`);
}

function saveDropState() {
  saveDrop(storage, {
    seed: sim.seed,
    sample: state.sample,
    stain: state.stain,
    objectiveId: state.objectiveId,
    modality: state.modality,
    time: sim.time,
    pan: state.pan,
  });
}

/* ------------------------------------------------------------------ */
/* discovery and tasks                                                  */
/* ------------------------------------------------------------------ */

const dwell = new Map();
let discoveryTimer = 0;
let discoveredType = null;

function showDiscovery(entry) {
  discoveredType = entry.id;
  $('discovery-dot').style.background = entry.color;
  $('discovery-dot').style.boxShadow = `0 0 14px ${entry.color}`;
  $('discovery-name').textContent = `${entry.name} · ${entry.latin}`;
  $('discovery-fact').textContent = entry.fact;
  $('discovery-meta').textContent = `${entry.size} · ${entry.speed} · ${entry.food}`;
  $('discovery').hidden = false;
  clearTimeout(discoveryTimer);
  discoveryTimer = setTimeout(() => {
    $('discovery').hidden = true;
  }, 9000);
}

function updateDiscovery(dt) {
  if (state.view !== 'eye' || state.paused || state.discoveryCooldown > 0) return;
  const obj = objectiveById(state.objectiveId);
  const dia = fieldPx();
  if (dia < 60) return;
  const scale = dia / obj.fov;
  const radius = dia * 0.2;
  const plane = state.focus * DEPTH_MM;
  const seen = new Set();
  let found = null;

  for (const it of sim.items) {
    const entry = ATLAS_BY_TYPE[it.type];
    if (!entry || obj.mag < entry.minMag || progress.discovered.includes(it.type)) continue;
    if (Math.abs((it.z ?? 0) - plane) > 0.04) continue;
    const px = window.innerWidth / 2 + (it.x - state.pan.x) * scale;
    const py = window.innerHeight / 2 + (it.y - state.pan.y) * scale;
    if (Math.hypot(px - window.innerWidth / 2, py - window.innerHeight / 2) > radius) continue;
    seen.add(it.type);
    const value = (dwell.get(it.type) ?? 0) + dt;
    dwell.set(it.type, value);
    if (!found && value >= 2.1) found = entry;
  }

  for (const [type, value] of dwell) {
    if (!seen.has(type)) dwell.set(type, Math.max(0, value - dt * 2.4));
  }

  if (found) {
    const result = progress.discover(found.id);
    dwell.clear();
    state.discoveryCooldown = 2.2;
    updateAtlasBadge();
    if (result.isNew) {
      showDiscovery(found);
      toast(`В атласе новый организм: ${found.name}`);
      evaluateTasks();
    }
  }
}

function evaluateTasks() {
  const p = physicsSummary();
  const completed = progress.evaluate({
    view: state.view,
    installed: state.installed,
    objectiveId: state.objectiveId,
    modality: state.modality,
    immersion: state.immersion,
    darkfieldOk: p.df.ok,
    kohler: p.kohler,
  });
  for (const task of completed) toast(`Задание выполнено: ${task.title}`);
  if (completed.length) {
    updateAtlasBadge();
    atlasApi?.refresh();
  }
}

/* ------------------------------------------------------------------ */
/* atlas                                                                */
/* ------------------------------------------------------------------ */

let atlasApi = null;
async function openAtlas(tab = 'atlas') {
  try {
    if (!atlasApi) {
      const mod = await import('./atlas-ui.js');
      atlasApi = mod.mountAtlas({ progress });
    }
    atlasApi.open(tab);
  } catch (error) {
    console.error(error);
    toast('Не удалось открыть атлас.');
  }
}

$('btn-atlas').addEventListener('click', () => openAtlas('atlas'));
$('discovery-open').addEventListener('click', () => {
  $('discovery').hidden = true;
  openAtlas('atlas');
});
$('discovery-close').addEventListener('click', () => {
  $('discovery').hidden = true;
});

/* ------------------------------------------------------------------ */
/* snapshots                                                            */
/* ------------------------------------------------------------------ */

function renderSnapshot() {
  if (state.installed < 5 || state.view !== 'eye') return null;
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
  ctx.fillText(
    `МИКРО · ${sampleById(state.sample).short} · ${obj.mag}× · ${MODALITIES[state.modality].short} · λ ${state.wavelength} нм`,
    pad,
    pad,
  );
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
  return out;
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
  const out = renderSnapshot();
  if (!out) return;
  const obj = objectiveById(state.objectiveId);
  out.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `micro-${state.sample}-${obj.mag}x-${state.modality}-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Снимок сохранён');
  }, 'image/png');
}

function centralOrganism() {
  const obj = objectiveById(state.objectiveId);
  const dia = fieldPx();
  const scale = dia / obj.fov;
  const plane = state.focus * DEPTH_MM;
  let best = null;
  let bestScore = Infinity;
  for (const it of sim.items) {
    if (!ATLAS_BY_TYPE[it.type] || Math.abs((it.z ?? 0) - plane) > 0.04) continue;
    const px = (it.x - state.pan.x) * scale;
    const py = (it.y - state.pan.y) * scale;
    const d = Math.hypot(px, py);
    if (d > dia * 0.22) continue;
    const score = d - (it.size ?? 0) * scale * 0.35;
    if (score < bestScore) {
      best = it;
      bestScore = score;
    }
  }
  return best;
}

function saveToJournal() {
  if (state.installed < 5) {
    toast('Сначала соберите оптику.');
    return;
  }
  if (state.view !== 'eye') {
    setView('eye');
    requestAnimationFrame(() => requestAnimationFrame(saveToJournal));
    return;
  }
  const out = renderSnapshot();
  if (!out) return;
  const small = document.createElement('canvas');
  const side = Math.min(480, out.width);
  small.width = side;
  small.height = side;
  small.getContext('2d').drawImage(out, 0, 0, out.width, out.height, 0, 0, side, side);
  const dataUrl = small.toDataURL('image/jpeg', 0.72);
  if (!dataUrl || dataUrl.length < 100) {
    toast('Не удалось сохранить снимок.');
    return;
  }
  const obj = objectiveById(state.objectiveId);
  const organism = centralOrganism();
  const entry = progress.addJournal({
    type: organism?.type ?? null,
    label: organism ? ATLAS_BY_TYPE[organism.type].name : 'Наблюдение',
    sample: state.sample,
    sampleLabel: sampleById(state.sample).label,
    mode: state.modality,
    objective: obj.id,
    wavelength: state.wavelength,
    dataUrl,
  });
  if (!entry) {
    toast('Дневник заполнен.');
    return;
  }
  progress.recordPhoto(state.modality);
  toast(`В дневнике: ${entry.label}`);
  evaluateTasks();
  atlasApi?.refresh();
}

/* ------------------------------------------------------------------ */
/* events                                                               */
/* ------------------------------------------------------------------ */

$('tab-bench').addEventListener('click', () => setView('bench'));
$('tab-eye').addEventListener('click', () => setView('eye'));
$('btn-look').addEventListener('click', () => setView('eye'));
$('btn-photo').addEventListener('click', capturePhoto);
$('btn-journal').addEventListener('click', saveToJournal);
$('btn-focus').addEventListener('click', autoFocus);
$('btn-pause').addEventListener('click', () => {
  state.paused = !state.paused;
  updateUI();
});
$('btn-reset').addEventListener('click', () => resetDrop());
$('btn-new-drop').addEventListener('click', () => resetDrop());
$('btn-bleach').addEventListener('click', () => {
  state.bleach = 1;
  updateUI();
  toast('Флуорофоры восстановлены');
});
$('btn-ruler').addEventListener('click', () => setMeasureMode('ruler'));
$('btn-speed').addEventListener('click', () => setMeasureMode('speed'));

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

$('sample').addEventListener('change', (e) => {
  resetDrop(e.target.value, (Math.random() * 1e6) | 0);
});
$('stain').addEventListener('change', (e) => {
  state.stain = e.target.value;
  specimenDirty = true;
  saveDropState();
  updateUI();
  toast(stainById(state.stain).hint);
});

$('focus').addEventListener('input', (e) => {
  state.focus = Number(e.target.value);
  state.autoFocus = false;
  clampFocusToStage();
  benchDirty = true;
  specimenDirty = true;
  updateUI();
});
$('aperture').addEventListener('input', (e) => {
  state.aperture = Number(e.target.value);
  benchDirty = true;
  specimenDirty = true;
  updateUI();
});
$('wavelength').addEventListener('input', (e) => {
  state.wavelength = Number(e.target.value);
  benchDirty = true;
  specimenDirty = true;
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
$('condenser').addEventListener('input', (e) => {
  state.condenserNa = Number(e.target.value);
  updateUI();
  evaluateTasks();
});
$('field-dia').addEventListener('input', (e) => {
  state.fieldDia = Number(e.target.value);
  updateUI();
  evaluateTasks();
});
$('kohler-x').addEventListener('input', (e) => {
  state.kohlerX = Number(e.target.value);
  updateUI();
  evaluateTasks();
});
$('kohler-y').addEventListener('input', (e) => {
  state.kohlerY = Number(e.target.value);
  updateUI();
  evaluateTasks();
});
$('btn-kohler').addEventListener('click', () => {
  state.kohlerX = 0;
  state.kohlerY = 0;
  state.fieldDia = Math.max(state.fieldDia, 0.85);
  updateUI();
  toast('Кёлер отцентрован: свет ровный.');
  evaluateTasks();
});
$('immersion').addEventListener('change', (e) => {
  state.immersion = e.target.checked;
  if (state.immersion && state.objectiveId !== '100') toast('Масло нужно прежде всего для 100×.');
  if (!state.immersion && state.objectiveId === '100') toast('Без масла NA 1.25 недостижима: разрешение падает.');
  progress.recordObjective(state.objectiveId, state.immersion);
  updateUI();
  evaluateTasks();
});
$('coverslip').addEventListener('change', (e) => {
  state.coverslip = Number(e.target.value);
  clampFocusToStage();
  updateUI();
  evaluateTasks();
});
$('exposure').addEventListener('input', (e) => {
  state.exposure = Number(e.target.value);
  updateUI();
});
$('gain').addEventListener('input', (e) => {
  state.gain = Number(e.target.value);
  updateUI();
});
$('drift').addEventListener('change', (e) => {
  state.drift = e.target.checked;
});

/* eyepiece pan, focus wheel and measurements */
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state.view !== 'eye' || e.button !== 0) return;
  if (measure.mode && beginMeasure(e)) return;
  drag = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  if (measure.drag) {
    measure.drag.end = eyePointer(e);
    drawMeasureOverlay();
    return;
  }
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
  if (measure.drag) {
    finishRuler();
    return;
  }
  if (!drag) return;
  drag = null;
  canvas.style.cursor = state.view === 'eye' ? (measure.mode === 'ruler' ? 'crosshair' : measure.mode === 'speed' ? 'pointer' : 'grab') : '';
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', () => {
  measure.drag = null;
  endDrag();
});
canvas.addEventListener(
  'wheel',
  (e) => {
    if (state.view !== 'eye') return;
    e.preventDefault();
    state.focus = clamp(state.focus + e.deltaY * 0.0007, -1.2, 1.2);
    state.autoFocus = false;
    clampFocusToStage();
    benchDirty = true;
    specimenDirty = true;
    updateUI();
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.code === 'KeyP' && e.shiftKey) {
    e.preventDefault();
    togglePerf();
    return;
  }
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
  } else if (e.key === 'l' || e.key === 'L' || e.key === 'д' || e.key === 'Д') {
    setMeasureMode('ruler');
  } else if (e.key === 's' || e.key === 'S' || e.key === 'ы' || e.key === 'Ы') {
    setMeasureMode('speed');
  } else if (e.key === 't' || e.key === 'T' || e.key === 'е' || e.key === 'Е') {
    openAtlas('atlas');
  } else if (e.key === 'j' || e.key === 'J' || e.key === 'о' || e.key === 'О') {
    saveToJournal();
  } else if (e.key === ']' || e.key === 'ъ') {
    togglePerf();
  }
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bench.setSize(window.innerWidth, window.innerHeight);
  mapDirty = true;
  lastMap = 0;
  updateEyeScale();
  sizeMeasureCanvas();
});

function togglePerf() {
  const el = $('perf');
  el.hidden = !el.hidden;
  if (!el.hidden) toast('FPS, кадр, draw calls и число агентов включены.');
}

/* ------------------------------------------------------------------ */
/* loop                                                                 */
/* ------------------------------------------------------------------ */

let last = performance.now();
let simAccumulator = 0;
let perfClock = 0;
let saveClock = 0;
let taskClock = 0;
let fpsSmooth = 60;
let lastFrameMs = 16;
let qualityClock = 0;
let qualityStable = 0;

function setRenderScale(next) {
  const value = clamp(next, 0.65, MAX_SCALE);
  if (Math.abs(value - renderScale) < 0.01) return;
  renderScale = value;
  renderer.setPixelRatio(renderScale);
  composer.setPixelRatio(renderScale);
  renderDirty = true;
}

function updateQuality(dt) {
  qualityClock += dt;
  if (qualityClock < 1.5) return;
  qualityClock = 0;
  // Very slow machines get a smaller drawing buffer instead of a slideshow.
  // The eyepiece is an optical image, so soft pixels are cheaper to hide than
  // dropped frames are.
  if (fpsSmooth < 45) {
    qualityStable = 0;
    setRenderScale(renderScale - 0.2);
  } else if (fpsSmooth > 57) {
    qualityStable += 1;
    if (qualityStable > 2) {
      qualityStable = 0;
      setRenderScale(renderScale + 0.1);
    }
  } else {
    qualityStable = 0;
  }
}

function updatePerf(dt) {
  const el = $('perf');
  if (el.hidden) return;
  const info = renderer.info.render;
  el.textContent = `${fpsSmooth.toFixed(0)} FPS · ${(dt * 1000).toFixed(1)} ms · ${info.calls} draw · ${sim.items.length} агентов · ${objectiveById(state.objectiveId).label} · ${renderScale.toFixed(2)}×`;
}

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  lastFrameMs = dt * 1000;
  fpsSmooth = fpsSmooth * 0.92 + (1 / Math.max(dt, 1e-4)) * 0.08;

  if (!state.paused) {
    simAccumulator += dt;
    let steps = 0;
    while (simAccumulator >= FIXED_STEP && steps < 4) {
      sim.step(FIXED_STEP);
      simAccumulator -= FIXED_STEP;
      steps += 1;
    }
    if (steps === 4) simAccumulator = 0;
    specimenDirty = true;
    state.discoveryCooldown = Math.max(0, state.discoveryCooldown - dt);
    updateDiscovery(dt);
    updateSpeed();
  }

  if (state.autoFocus) {
    state.focus += (state.autoFocusTarget - state.focus) * Math.min(1, dt * 9);
    if (Math.abs(state.autoFocusTarget - state.focus) < 0.003) {
      state.focus = state.autoFocusTarget;
      state.autoFocus = false;
      toast('Резкость наведена');
    }
    benchDirty = true;
    specimenDirty = true;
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
    // A paused microscope is a still image: do not burn a full-resolution
    // WebGL pass 60 times a second when nothing can have changed.
    if (!state.paused || renderDirty) {
      optics.render(params);
      renderDirty = false;
    }
    if (mapDirty && now - lastMap > 380) {
      drawMinimap();
      mapDirty = false;
      lastMap = now;
    }
    if (measure.mode || measure.result || measure.speed) drawMeasureOverlay();
  } else {
    if (benchDirty) {
      bench.setParams(params);
      benchDirty = false;
    }
    bench.update(dt);
    composer.render();
  }

  perfClock += dt;
  if (perfClock > 0.5) {
    perfClock = 0;
    updatePerf(lastFrameMs / 1000);
  }
  if (!state.paused) updateQuality(dt);

  saveClock += dt;
  if (saveClock > 15) {
    saveClock = 0;
    saveDropState();
  }

  taskClock += dt;
  if (taskClock > 0.8) {
    taskClock = 0;
    evaluateTasks();
  }

  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ */
/* boot                                                                 */
/* ------------------------------------------------------------------ */

bench.setSize(window.innerWidth, window.innerHeight);
bench.setParams(buildParams());
benchDirty = false;
sizeMeasureCanvas();
updateUI();
setView('bench');
progress.recordSample(state.sample);
progress.recordObjective(state.objectiveId, state.immersion);
evaluateTasks();
if (awaySeconds > 20) {
  toast('Капля продолжала жить, пока вкладка была закрыта.');
}

window.addEventListener('pagehide', saveDropState);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveDropState();
  else last = performance.now();
});

requestAnimationFrame(frame);

window.__micro = {
  state,
  sim,
  bench,
  optics,
  renderer,
  composer,
  progress,
  setView,
  setObjective,
  setModality,
  setPaused: (value) => {
    state.paused = Boolean(value);
    updateUI();
  },
  setFocus: (v) => {
    state.focus = clamp(Number(v), -1.2, 1.2);
    state.autoFocus = false;
    clampFocusToStage();
    benchDirty = true;
    specimenDirty = true;
    updateUI();
  },
  setSample: (sample) => resetDrop(sample, (Math.random() * 1e6) | 0),
  setSeed: (seed, sample = state.sample) => resetDrop(sample, Number(seed) || 1),
  setMeasureMode,
  openAtlas,
  saveToJournal,
  markSpecimenDirty: () => {
    specimenDirty = true;
  },
  drawSpecimen,
  drawMinimap,
  renderNow: () => {
    const p = buildParams();
    if (state.view === 'eye') {
      drawSpecimen();
      optics.render(p);
      drawMinimap();
      drawMeasureOverlay();
    } else {
      bench.setParams(p);
      bench.update(0);
      composer.render();
    }
  },
  capturePhoto,
};
