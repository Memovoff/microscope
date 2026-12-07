// Pure optical math — shared by the eyepiece shader, HUD and tests.

export const OBJECTIVES = [
  { id: '4', mag: 4, na: 0.1, fov: 3.0, label: '4×', ring: '#ff5f5f', ringName: 'красное' },
  { id: '10', mag: 10, na: 0.25, fov: 1.2, label: '10×', ring: '#ffd166', ringName: 'жёлтое' },
  { id: '40', mag: 40, na: 0.65, fov: 0.3, label: '40×', ring: '#6fc9ff', ringName: 'голубое' },
  { id: '100', mag: 100, na: 1.25, fov: 0.12, label: '100×', ring: '#f4f7ff', ringName: 'белое' },
];

export const EYEPIECE_MAG = 10;
export const DROP_RADIUS_MM = 1.5;

export const MODALITIES = {
  bf: { id: 'bf', label: 'СВЕТЛОЕ ПОЛЕ', short: 'BF', hint: 'проходящий свет' },
  df: { id: 'df', label: 'ТЁМНОЕ ПОЛЕ', short: 'DF', hint: 'только рассеяние' },
  ph: { id: 'ph', label: 'ФАЗОВЫЙ КОНТРАСТ', short: 'PH', hint: 'сдвиг фаз' },
  fl: { id: 'fl', label: 'ФЛУОРЕСЦЕНЦИЯ', short: 'FL', hint: 'эмиссия флуорофоров' },
};

export const FILTERS = {
  all: { id: 'all', label: 'ВСЕ', weights: [1, 1, 1], color: '#d8e9ff' },
  dapi: { id: 'dapi', label: 'DAPI', weights: [0, 0, 1], color: '#5f8dff' },
  gfp: { id: 'gfp', label: 'GFP', weights: [0, 1, 0], color: '#5dff9f' },
  tritc: { id: 'tritc', label: 'TRITC', weights: [1, 0, 0], color: '#ff6d5a' },
};

export function objectiveById(id) {
  return OBJECTIVES.find((o) => o.id === String(id)) ?? OBJECTIVES[1];
}

export function resolutionUm(na, lambdaNm) {
  return (0.61 * lambdaNm) / na / 1000;
}

export function depthOfFieldUm(na, lambdaNm, refractiveIndex = 1.0) {
  const lambda = lambdaNm / 1000;
  return (lambda * refractiveIndex) / (na * na) + 0.16 / na;
}

export function scaleBarMm(fovMm) {
  const target = fovMm * 0.18;
  const pow = Math.pow(10, Math.floor(Math.log10(target)));
  const norm = target / pow;
  const step = norm < 1.5 ? 1 : norm < 3.5 ? 2 : 5;
  return step * pow;
}

export function formatLength(mm) {
  const um = mm * 1000;
  if (um >= 1000) return `${(um / 1000).toFixed(um % 1000 === 0 ? 0 : 1)} мм`;
  if (um >= 10) return `${Math.round(um)} мкм`;
  if (um >= 1) return `${um.toFixed(1)} мкм`;
  return `${Math.round(um * 1000)} нм`;
}

export function clampPan(pan, fovMm, radiusMm = DROP_RADIUS_MM) {
  const limit = Math.max(0, radiusMm - fovMm * 0.5);
  const r = Math.hypot(pan.x, pan.y);
  if (r <= limit || r === 0) return { x: pan.x, y: pan.y };
  const k = limit / r;
  return { x: pan.x * k, y: pan.y * k };
}

// Approximate visible-spectrum colour for the ray tracing and HUD.
export function wavelengthToRgb(nm) {
  const t = Math.min(700, Math.max(400, nm));
  let r = 0;
  let g = 0;
  let b = 0;
  if (t < 440) {
    r = -(t - 440) / 60;
    b = 1;
  } else if (t < 490) {
    g = (t - 440) / 50;
    b = 1;
  } else if (t < 510) {
    g = 1;
    b = -(t - 510) / 20;
  } else if (t < 580) {
    r = (t - 510) / 70;
    g = 1;
  } else if (t < 645) {
    r = 1;
    g = -(t - 645) / 65;
  } else {
    r = 1;
  }
  const edge = t < 420 ? (t - 400) / 20 : t > 680 ? 1 - (t - 680) / 20 : 1;
  const scale = 0.28 + 0.72 * Math.min(1, Math.max(0, edge));
  return [
    Math.round(255 * Math.pow(r * scale, 0.8)),
    Math.round(255 * Math.pow(g * scale, 0.8)),
    Math.round(255 * Math.pow(b * scale, 0.8)),
  ];
}

export function rgbToCss(rgb) {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}
