// Optical constraints that a microscope operator actually has to respect:
// condenser NA, immersion oil, working distance and coverslip thickness.
// All functions are pure so the HUD and the tests agree with the shader.

import { OBJECTIVES } from './optics-math.js';

export const AIR_NA_LIMIT = 0.95;
export const OIL_NA_LIMIT = 1.4;
/** Focal plane travel around the middle of the wet mount, in millimetres. */
export const DEPTH_MM = 0.12;
export const NOMINAL_COVERSLIP_MM = 0.17;

export const WORKING_DISTANCE_MM = {
  '4': 15,
  '10': 4,
  '40': 0.65,
  '100': 0.13,
};

export function needsImmersion(objectiveNa) {
  return objectiveNa > AIR_NA_LIMIT + 1e-9;
}

export function condenserLimit(immersion) {
  return immersion ? OIL_NA_LIMIT : AIR_NA_LIMIT;
}

export function objectiveNa(objectiveNaValue, immersion) {
  if (needsImmersion(objectiveNaValue) && !immersion) return AIR_NA_LIMIT;
  return objectiveNaValue;
}

/**
 * NA that actually forms the image. Bright field and phase contrast are
 * limited by both the objective and the condenser. Dark field only collects
 * scattered light with the objective, and fluorescence is epi-illuminated
 * through the objective itself.
 */
export function effectiveNa(na, condenserNa, { modality = 'bf', immersion = false } = {}) {
  const capped = objectiveNa(na, immersion);
  if (modality === 'fl' || modality === 'df') return capped;
  return Math.min(capped, condenserNa);
}

export function darkfieldQuality(na, condenserNa, immersion = false) {
  const capped = objectiveNa(na, immersion);
  const margin = condenserNa - capped;
  return {
    ok: margin > 0.02,
    margin,
    effectiveNa: capped,
    // A dry objective with a wide open condenser leaks direct light into the
    // field; turn that into a visible grey haze instead of a fake failure.
    leak: margin > 0 ? 0 : Math.min(0.65, (-margin / Math.max(0.2, capped)) * 0.9),
  };
}

/** Base working distance minus any extra glass above the nominal coverslip. */
export function workingDistanceMm(objectiveId, coverslipMm = NOMINAL_COVERSLIP_MM) {
  const base = WORKING_DISTANCE_MM[String(objectiveId)] ?? 4;
  const extraGlass = Math.max(0, coverslipMm - NOMINAL_COVERSLIP_MM);
  return Math.max(0.02, base - extraGlass);
}

export function stageClearance(objectiveId, planeMm, coverslipMm = NOMINAL_COVERSLIP_MM) {
  const limit = workingDistanceMm(objectiveId, coverslipMm);
  const distance = Math.abs(planeMm);
  return {
    limit,
    distance,
    collision: distance > limit,
    near: distance > limit * 0.82,
  };
}

/** Spherical aberration from a coverslip that is too thin or too thick. */
export function coverslipAberration(coverslipMm) {
  return Math.min(1, Math.abs(coverslipMm - NOMINAL_COVERSLIP_MM) / 0.08);
}

/** 0…1 quality of the illumination alignment. */
export function kohlerScore(centerX, centerY, fieldDia) {
  const alignment = Math.max(0, 1 - Math.hypot(centerX, centerY) * 2.2);
  const opening = Math.min(1, Math.max(0.2, fieldDia));
  return Math.max(0.05, alignment * (0.55 + 0.45 * opening));
}

/**
 * Approximate radius of the point-spread function in framebuffer pixels.
 * Diffraction sets the floor, defocus and magnification grow it.
 */
export function psfRadiusPx(na, wavelengthNm, defocus, magnification) {
  const diffraction = (1.22 * (wavelengthNm / 1e6)) / Math.max(0.08, 2 * na);
  return Math.min(9, Math.max(0.45, diffraction * magnification * 16 + defocus * 3.2));
}

/** Sensor noise amplitude used by the shader and shown in the HUD. */
export function noiseLevel(gain, exposure) {
  return 0.004 + (0.055 * Math.max(0, gain)) / Math.sqrt(Math.max(0.2, exposure));
}

/** A sensible "interesting" focus plane for autofocus. */
export function autofocusPlane(items, pan, fov) {
  let weight = 0;
  let sum = 0;
  const half = fov * 0.5;
  for (const item of items) {
    if (item.dead) continue;
    if (Math.abs(item.x - pan.x) > half || Math.abs(item.y - pan.y) > half) continue;
    const w = Math.max(0.2, item.size ?? 0.02) * (item.type === 'bacterium' ? 0.15 : 1);
    weight += w;
    sum += (item.z ?? 0) * w;
  }
  if (weight === 0) return 0;
  return Math.max(-1, Math.min(1, sum / weight / DEPTH_MM));
}

export function objectiveById(id) {
  return OBJECTIVES.find((o) => o.id === String(id)) ?? OBJECTIVES[1];
}
