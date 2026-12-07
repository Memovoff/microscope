import { describe, expect, it } from 'vitest';
import { Specimen, DROP_RADIUS, mulberry32 } from '../src/specimen.js';

const snapshot = (sim) =>
  sim.items.map((it) => [it.type, +it.x.toFixed(6), +it.y.toFixed(6), +it.a.toFixed(6)]);

describe('seeded randomness', () => {
  it('reproduces the same stream for the same seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const c = mulberry32(43);
    const seqA = Array.from({ length: 8 }, () => a());
    const seqB = Array.from({ length: 8 }, () => b());
    const seqC = Array.from({ length: 8 }, () => c());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('pond-water specimen', () => {
  it('spawns a deterministic community', () => {
    const a = new Specimen(1234);
    const b = new Specimen(1234);
    expect(a.items.length).toBeGreaterThan(900);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it('contains every advertised organism', () => {
    const sim = new Specimen(7);
    expect(sim.count('paramecium')).toBe(14);
    expect(sim.count('euglena')).toBe(72);
    expect(sim.count('rotifer')).toBe(12);
    expect(sim.count('diatom')).toBe(68);
    expect(sim.count('amoeba')).toBe(7);
    expect(sim.count('bacterium')).toBeGreaterThan(800);
    expect(sim.count('detritus')).toBe(64);
  });

  it('starts the field on a floc near the middle of the drop', () => {
    const sim = new Specimen(99);
    expect(sim.flocs.length).toBeGreaterThan(4);
    expect(Number.isFinite(sim.hotspot.x)).toBe(true);
    expect(Math.hypot(sim.hotspot.x, sim.hotspot.y)).toBeLessThan(DROP_RADIUS * 0.55);
  });

  it('keeps every organism inside the drop', () => {
    const sim = new Specimen(2024);
    for (let i = 0; i < 420; i++) sim.step(1 / 30);
    expect(sim.time).toBeCloseTo(14, 5);
    for (const it of sim.items) {
      const r = Math.hypot(it.x, it.y);
      expect(r).toBeLessThanOrEqual(DROP_RADIUS);
    }
  });

  it('lets paramecia feed and bacteria repopulate', () => {
    const sim = new Specimen(5);
    for (let i = 0; i < 600; i++) sim.step(1 / 30);
    const fed = sim.items.some((it) => it.type === 'paramecium' && it.food > 0);
    expect(fed).toBe(true);
    expect(sim.count('bacterium')).toBeGreaterThan(700);
  });

  it('resets to a brand-new drop', () => {
    const sim = new Specimen(11);
    for (let i = 0; i < 60; i++) sim.step(1 / 30);
    const before = sim.time;
    sim.reset(11);
    expect(before).toBeGreaterThan(0);
    expect(sim.time).toBe(0);
    expect(sim.count('paramecium')).toBe(14);
  });
});
