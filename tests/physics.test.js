import { describe, expect, it } from 'vitest';
import {
  AIR_NA_LIMIT,
  DEPTH_MM,
  NOMINAL_COVERSLIP_MM,
  OIL_NA_LIMIT,
  autofocusPlane,
  condenserLimit,
  coverslipAberration,
  darkfieldQuality,
  effectiveNa,
  needsImmersion,
  noiseLevel,
  objectiveNa,
  psfRadiusPx,
  stageClearance,
  workingDistanceMm,
} from '../src/physics.js';

describe('aperture limits', () => {
  it('knows which objectives need oil', () => {
    expect(needsImmersion(0.1)).toBe(false);
    expect(needsImmersion(0.95)).toBe(false);
    expect(needsImmersion(1.25)).toBe(true);
    expect(condenserLimit(false)).toBe(AIR_NA_LIMIT);
    expect(condenserLimit(true)).toBe(OIL_NA_LIMIT);
  });

  it('caps a dry 100x objective at the air limit', () => {
    expect(objectiveNa(1.25, false)).toBe(AIR_NA_LIMIT);
    expect(objectiveNa(1.25, true)).toBe(1.25);
    expect(objectiveNa(0.65, false)).toBe(0.65);
  });

  it('limits transmitted modes by the condenser', () => {
    expect(effectiveNa(0.65, 0.9)).toBeCloseTo(0.65);
    expect(effectiveNa(0.65, 0.4)).toBeCloseTo(0.4);
    expect(effectiveNa(0.65, 0.4, { modality: 'df' })).toBeCloseTo(0.65);
    expect(effectiveNa(0.65, 0.4, { modality: 'fl' })).toBeCloseTo(0.65);
  });

  it('is pessimistic about dry dark field at high NA', () => {
    const good = darkfieldQuality(0.25, 0.9);
    expect(good.ok).toBe(true);
    expect(good.leak).toBe(0);

    const bad = darkfieldQuality(0.65, 0.4);
    expect(bad.ok).toBe(false);
    expect(bad.leak).toBeGreaterThan(0);
    expect(bad.leak).toBeLessThanOrEqual(0.65);
  });
});

describe('stage geometry', () => {
  it('shortens working distance for thick coverslips', () => {
    expect(workingDistanceMm('10')).toBeGreaterThan(workingDistanceMm('40'));
    expect(workingDistanceMm('100')).toBeLessThan(1);
    expect(workingDistanceMm('40', 0.21)).toBeLessThan(workingDistanceMm('40', 0.17));
    expect(workingDistanceMm('4', 0.21)).toBeGreaterThan(14);
  });

  it('flags a stage collision before the lens touches glass', () => {
    const near = stageClearance('40', workingDistanceMm('40') * 0.9);
    expect(near.near).toBe(true);
    expect(near.collision).toBe(false);

    const hit = stageClearance('40', 2);
    expect(hit.collision).toBe(true);
    expect(hit.distance).toBeGreaterThan(hit.limit);
  });

  it('treats the nominal coverslip as aberration-free', () => {
    expect(coverslipAberration(NOMINAL_COVERSLIP_MM)).toBe(0);
    expect(coverslipAberration(0.13)).toBeGreaterThan(0.4);
    expect(coverslipAberration(0.21)).toBeCloseTo(0.5, 2);
    expect(coverslipAberration(0.13)).toBeLessThanOrEqual(1);
  });

  it('moves the focal plane across the wet mount', () => {
    expect(DEPTH_MM).toBeGreaterThan(0.05);
    const items = [
      { x: 0, y: 0, z: 0.01, size: 0.1 },
      { x: 0.02, y: 0, z: 0.02, size: 0.2 },
    ];
    const plane = autofocusPlane(items, { x: 0, y: 0 }, 0.3);
    expect(plane).toBeGreaterThan(0);
    expect(plane).toBeLessThanOrEqual(1);
    expect(autofocusPlane([], { x: 0, y: 0 }, 0.3)).toBe(0);
  });
});

describe('image formation', () => {
  it('grows the point spread function with defocus', () => {
    const sharp = psfRadiusPx(0.65, 550, 0, 40);
    const soft = psfRadiusPx(0.65, 550, 0.8, 40);
    expect(sharp).toBeGreaterThan(0);
    expect(soft).toBeGreaterThan(sharp);
    expect(psfRadiusPx(0.25, 550, 0, 10)).toBeLessThanOrEqual(psfRadiusPx(1.25, 550, 0, 100));
  });

  it('raises sensor noise with gain and short exposures', () => {
    expect(noiseLevel(0, 1)).toBeCloseTo(0.004, 3);
    expect(noiseLevel(1, 1)).toBeGreaterThan(noiseLevel(0.25, 1));
    expect(noiseLevel(0.5, 0.4)).toBeGreaterThan(noiseLevel(0.5, 1.6));
    expect(noiseLevel(0, 1)).toBeLessThan(noiseLevel(1, 0.2));
  });
});
