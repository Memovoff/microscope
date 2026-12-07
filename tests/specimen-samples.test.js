import { describe, expect, it } from 'vitest';
import { Specimen, DROP_RADIUS } from '../src/specimen.js';
import { DEPTH_MM } from '../src/physics.js';

describe('prepared samples', () => {
  it('spawns the community that belongs to the slide', () => {
    const moss = new Specimen(7, 'moss');
    expect(moss.count('tardigrade')).toBe(5);
    expect(moss.count('desmid')).toBe(34);
    expect(moss.count('stentor')).toBe(0);

    const pond = new Specimen(7, 'pond');
    expect(pond.count('stentor')).toBe(1);
    expect(pond.count('volvox')).toBe(2);
    expect(pond.count('vorticella')).toBe(3);
    expect(pond.count('tardigrade')).toBe(0);

    const marine = new Specimen(7, 'marine');
    expect(marine.count('diatom')).toBe(132);
    expect(marine.count('volvox')).toBe(3);
  });

  it('is deterministic per seed and sample', () => {
    const a = new Specimen(88, 'hay');
    const b = new Specimen(88, 'hay');
    const c = new Specimen(88, 'moss');
    const snap = (sim) => sim.items.map((it) => `${it.type}:${it.x.toFixed(5)}:${it.y.toFixed(5)}`);
    expect(snap(a)).toEqual(snap(b));
    expect(snap(a)).not.toEqual(snap(c));
  });

  it('can swap the community without losing the seed', () => {
    const sim = new Specimen(15, 'pond');
    sim.reset(15, 'marine');
    expect(sim.sample).toBe('marine');
    expect(sim.seed).toBe(15);
    expect(sim.count('diatom')).toBe(132);
    sim.reset();
    expect(sim.sample).toBe('marine');
  });
});

describe('depth inside the wet mount', () => {
  it('places every organism in a finite depth band', () => {
    for (const sample of ['pond', 'hay', 'moss', 'marine']) {
      const sim = new Specimen(31, sample);
      for (const it of sim.items) {
        expect(Number.isFinite(it.z)).toBe(true);
        expect(Math.abs(it.z)).toBeLessThanOrEqual(DEPTH_MM + 1e-9);
      }
    }
  });

  it('keeps the focal plane populated with organisms', () => {
    const sim = new Specimen(7, 'pond');
    const near = sim.items.filter((it) => Math.abs(it.z) < DEPTH_MM * 0.25);
    expect(near.length).toBeGreaterThan(100);
  });
});

describe('new organisms stay alive', () => {
  it('keeps stalked vorticella anchored', () => {
    const sim = new Specimen(7, 'pond');
    const before = sim.items
      .filter((it) => it.type === 'vorticella')
      .map((it) => [it.x, it.y]);
    expect(before.length).toBe(3);
    for (let i = 0; i < 120; i++) sim.step(1 / 60);
    const after = sim.items.filter((it) => it.type === 'vorticella').map((it) => [it.x, it.y]);
    expect(after).toEqual(before);
  });

  it('lets tardigrades crawl and rest without escaping the drop', () => {
    const sim = new Specimen(3, 'moss');
    const start = sim.items.filter((it) => it.type === 'tardigrade').map((it) => it.x + it.y);
    for (let i = 0; i < 600; i++) sim.step(1 / 60);
    const end = sim.items.filter((it) => it.type === 'tardigrade').map((it) => it.x + it.y);
    expect(end).not.toEqual(start);
    for (const it of sim.items) {
      if (it.type !== 'tardigrade') continue;
      expect(Math.hypot(it.x, it.y)).toBeLessThanOrEqual(DROP_RADIUS);
    }
  });

  it('keeps stentor and desmid inside the drop over time', () => {
    const sim = new Specimen(21, 'marine');
    for (let i = 0; i < 900; i++) sim.step(1 / 40);
    for (const it of sim.items) {
      if (it.type !== 'stentor' && it.type !== 'desmid' && it.type !== 'volvox') continue;
      expect(Math.hypot(it.x, it.y)).toBeLessThanOrEqual(DROP_RADIUS + 1e-6);
    }
  });
});

describe('catching up while the tab was closed', () => {
  it('advances in bounded coarse steps', () => {
    const sim = new Specimen(7, 'pond');
    expect(sim.fastForward(30)).toBeCloseTo(30, 6);
    expect(sim.time).toBeCloseTo(30, 6);
  });

  it('refuses to simulate days at full rate', () => {
    const sim = new Specimen(7, 'pond');
    expect(sim.fastForward(60 * 60 * 24)).toBeCloseTo(90, 6);
    expect(sim.fastForward(0)).toBeCloseTo(90, 6);
    expect(sim.fastForward(-10)).toBeCloseTo(90, 6);
  });
});
