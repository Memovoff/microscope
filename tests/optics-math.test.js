import { describe, expect, it } from 'vitest';
import {
  OBJECTIVES,
  EYEPIECE_MAG,
  MODALITIES,
  FILTERS,
  objectiveById,
  resolutionUm,
  depthOfFieldUm,
  scaleBarMm,
  formatLength,
  clampPan,
  wavelengthToRgb,
} from '../src/optics-math.js';

describe('objectives', () => {
  it('exposes four ordered objectives', () => {
    expect(OBJECTIVES).toHaveLength(4);
    expect(OBJECTIVES.map((o) => o.id)).toEqual(['4', '10', '40', '100']);
    expect(new Set(OBJECTIVES.map((o) => o.id)).size).toBe(4);
  });

  it('gets brighter and shallower as magnification grows', () => {
    for (let i = 1; i < OBJECTIVES.length; i++) {
      expect(OBJECTIVES[i].na).toBeGreaterThan(OBJECTIVES[i - 1].na);
      expect(OBJECTIVES[i].fov).toBeLessThan(OBJECTIVES[i - 1].fov);
    }
  });

  it('falls back to the 10x objective for unknown ids', () => {
    expect(objectiveById('nope').id).toBe('10');
    expect(objectiveById(40).id).toBe('40');
  });

  it('keeps the eyepiece at 10x', () => {
    expect(EYEPIECE_MAG).toBe(10);
  });
});

describe('optical math', () => {
  it('computes the Abbe resolution limit', () => {
    expect(resolutionUm(0.25, 550)).toBeCloseTo(1.342, 3);
    expect(resolutionUm(1.25, 550)).toBeCloseTo(0.2684, 3);
    expect(resolutionUm(0.65, 450)).toBeCloseTo(0.4223, 3);
  });

  it('increases depth of field as NA falls', () => {
    const high = depthOfFieldUm(1.25, 550);
    const low = depthOfFieldUm(0.1, 550);
    expect(low).toBeGreaterThan(high);
    expect(high).toBeGreaterThan(0);
  });

  it('chooses a readable scale bar inside the field', () => {
    for (const { fov } of OBJECTIVES) {
      const bar = scaleBarMm(fov);
      expect(bar).toBeGreaterThan(0);
      expect(bar).toBeLessThanOrEqual(fov * 0.3);
      expect(Number.isFinite(bar)).toBe(true);
    }
    expect(scaleBarMm(3.0)).toBe(0.5);
    expect(scaleBarMm(0.3)).toBe(0.05);
    expect(scaleBarMm(0.12)).toBe(0.02);
  });

  it('formats lengths with sensible units', () => {
    expect(formatLength(1.5)).toBe('1.5 мм');
    expect(formatLength(1)).toBe('1 мм');
    expect(formatLength(0.3)).toBe('300 мкм');
    expect(formatLength(0.05)).toBe('50 мкм');
    expect(formatLength(0.005)).toBe('5.0 мкм');
    expect(formatLength(0.0005)).toBe('500 нм');
  });
});

describe('stage panning', () => {
  const fov = 0.3;
  const limit = 1.5 - fov / 2;

  it('leaves the field alone while it fits in the drop', () => {
    expect(clampPan({ x: 0.2, y: -0.4 }, fov)).toEqual({ x: 0.2, y: -0.4 });
    expect(clampPan({ x: 0, y: 0 }, fov)).toEqual({ x: 0, y: 0 });
  });

  it('pulls the field back to the drop rim', () => {
    const p = clampPan({ x: 10, y: 0 }, fov);
    expect(p.x).toBeCloseTo(limit, 6);
    expect(p.y).toBe(0);

    const diagonal = clampPan({ x: 4, y: 4 }, fov);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(limit, 6);
  });

  it('never lets a wide field leave the drop', () => {
    const wide = clampPan({ x: 2, y: 2 }, 3.0);
    expect(Math.hypot(wide.x, wide.y)).toBeCloseTo(0, 6);
  });
});

describe('wavelength colour', () => {
  const channel = (nm) => wavelengthToRgb(nm);

  it('maps the spectrum to plausible colours', () => {
    const [r450, g450, b450] = channel(450);
    expect(b450).toBeGreaterThan(r450 + 40);
    expect(b450).toBeGreaterThan(g450);

    const [r550, g550, b550] = channel(550);
    expect(g550).toBeGreaterThan(r550);
    expect(g550).toBeGreaterThan(b550);

    const [r650, g650, b650] = channel(650);
    expect(r650).toBeGreaterThan(g650 + 40);
    expect(r650).toBeGreaterThan(b650);
  });

  it('stays inside the byte range', () => {
    for (let nm = 400; nm <= 700; nm += 5) {
      for (const v of channel(nm)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(255);
        expect(Number.isInteger(v)).toBe(true);
      }
    }
  });
});

describe('modalities', () => {
  it('offers four imaging modes and four fluorescence cubes', () => {
    expect(Object.keys(MODALITIES)).toEqual(['bf', 'df', 'ph', 'fl']);
    expect(Object.keys(FILTERS)).toEqual(['all', 'dapi', 'gfp', 'tritc']);
    for (const f of Object.values(FILTERS)) {
      expect(f.weights).toHaveLength(3);
    }
  });
});
