import { describe, expect, it } from 'vitest';
import { SAMPLES, SAMPLE_TYPES, STAINS, sampleById, sampleComposition, stainById } from '../src/samples.js';
import { ATLAS, ATLAS_BY_TYPE, TASKS, atlasEntry, discoveredEntries } from '../src/atlas.js';

describe('samples', () => {
  it('offers four distinct prepared slides', () => {
    expect(Object.keys(SAMPLES)).toEqual(['pond', 'hay', 'moss', 'marine']);
    for (const sample of Object.values(SAMPLES)) {
      expect(sample.label.length).toBeGreaterThan(0);
      expect(sample.hint.length).toBeGreaterThan(20);
      expect(sample.palette.water).toHaveLength(3);
      expect(sample.palette.mote).toHaveLength(3);
      expect(sample.palette.floc).toHaveLength(3);
    }
  });

  it('fills in a complete count table for every sample', () => {
    for (const sample of Object.values(SAMPLES)) {
      expect(Object.keys(sample.counts).sort()).toEqual([...SAMPLE_TYPES].sort());
      for (const value of Object.values(sample.counts)) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
      expect(sample.counts.bacterium).toBeGreaterThan(500);
    }
  });

  it('matches each slide with its community', () => {
    expect(sampleComposition('moss').tardigrade).toBeGreaterThan(0);
    expect(sampleComposition('moss').volvox).toBe(0);
    expect(sampleComposition('marine').diatom).toBeGreaterThan(100);
    expect(sampleComposition('pond').tardigrade).toBe(0);
    expect(sampleComposition('hay').paramecium).toBeGreaterThan(sampleComposition('pond').paramecium);
  });

  it('falls back to the pond and never mutates the preset', () => {
    expect(sampleById('nope').id).toBe('pond');
    const first = sampleComposition('pond');
    first.paramecium = 999;
    expect(sampleComposition('pond').paramecium).toBe(14);
    expect(sampleById(undefined).id).toBe('pond');
  });

  it('describes three stains with optional tints', () => {
    expect(Object.keys(STAINS)).toEqual(['none', 'methylene', 'iodine']);
    expect(STAINS.none.tint).toBe(null);
    for (const stain of Object.values(STAINS)) {
      expect(stain.label.length).toBeGreaterThan(0);
      expect(stain.hint.length).toBeGreaterThan(10);
      if (stain.tint) expect(stain.tint).toHaveLength(3);
    }
    expect(stainById('missing').id).toBe('none');
  });
});

describe('field atlas', () => {
  it('has a unique record with useful copy for every organism', () => {
    expect(ATLAS.length).toBeGreaterThanOrEqual(11);
    expect(new Set(ATLAS.map((entry) => entry.id)).size).toBe(ATLAS.length);
    for (const entry of ATLAS) {
      expect(entry.name.length).toBeGreaterThan(1);
      expect(entry.latin.length).toBeGreaterThan(2);
      expect(entry.fact.length).toBeGreaterThan(40);
      expect(entry.see.length).toBeGreaterThan(20);
      expect(entry.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect([4, 10, 40, 100]).toContain(entry.minMag);
      expect(['bf', 'df', 'ph', 'fl']).toContain(entry.mode);
    }
  });

  it('covers every discoverable type that can spawn', () => {
    for (const entry of ATLAS) {
      expect(SAMPLE_TYPES).toContain(entry.id);
    }
    for (const type of SAMPLE_TYPES) {
      if (type === 'fiber' || type === 'detritus' || type === 'bubble') continue;
      expect(ATLAS_BY_TYPE[type]).toBeTruthy();
    }
  });

  it('looks entries up safely', () => {
    expect(atlasEntry('paramecium').latin).toBe('Paramecium caudatum');
    expect(atlasEntry('nope')).toBe(null);
    expect(discoveredEntries(['paramecium', 'nope', 'euglena']).map((e) => e.id)).toEqual([
      'paramecium',
      'euglena',
    ]);
  });

  it('defines tasks whose checks are total functions', () => {
    expect(TASKS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(TASKS.map((task) => task.id)).size).toBe(TASKS.length);
    for (const task of TASKS) {
      expect(task.title.length).toBeGreaterThan(3);
      expect(task.hint.length).toBeGreaterThan(10);
      expect(typeof task.check).toBe('function');
      expect(() => task.check({})).not.toThrow();
      expect(task.check({})).toBe(false);
    }
  });
});
