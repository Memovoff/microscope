import { describe, expect, it } from 'vitest';
import {
  JOURNAL_LIMIT,
  PROGRESS_KEY,
  Progress,
  clearDrop,
  loadDrop,
  saveDrop,
} from '../src/progress.js';
import { TASKS } from '../src/atlas.js';

function fakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(String(key)) : null),
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: (key) => map.delete(String(key)),
  };
}

const thumb = (id) => ({ dataUrl: `data:image/jpeg;base64,${id}`, label: id });

describe('discoveries', () => {
  it('starts empty and records each organism once', () => {
    const progress = new Progress(fakeStorage());
    expect(progress.discoveredCount).toBe(0);
    expect(progress.discover('paramecium').isNew).toBe(true);
    expect(progress.discover('paramecium').isNew).toBe(false);
    expect(progress.discover('not-a-thing').entry).toBe(null);
    expect(progress.discovered).toEqual(['paramecium']);
    expect(progress.discoveredCount).toBe(1);
  });

  it('persists discoveries between instances', () => {
    const storage = fakeStorage();
    const first = new Progress(storage);
    first.discover('euglena');
    first.discover('diatom');
    expect(storage.map.has(PROGRESS_KEY)).toBe(true);
    const second = new Progress(storage);
    expect(second.discovered.sort()).toEqual(['diatom', 'euglena']);
  });

  it('drops unknown ids from corrupted saved data', () => {
    const storage = fakeStorage();
    storage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ discovered: ['euglena', 'bogus', 42], tasks: null, journal: [], stats: null }),
    );
    const progress = new Progress(storage);
    expect(progress.discovered).toEqual(['euglena']);
    expect(progress.stats.modesSeen).toEqual([]);
  });

  it('survives unreadable or throwing storage', () => {
    const broken = {
      getItem: () => '{not json',
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {},
    };
    const progress = new Progress(broken);
    expect(progress.discoveredCount).toBe(0);
    expect(() => progress.discover('paramecium')).not.toThrow();
    expect(progress.discoveredCount).toBe(1);
  });
});

describe('stats and tasks', () => {
  it('records modes, samples, photos, measurements and objectives', () => {
    const progress = new Progress(fakeStorage());
    expect(progress.recordMode('bf')).toBe(true);
    expect(progress.recordMode('bf')).toBe(false);
    progress.recordSample('moss');
    progress.recordSample('moss');
    progress.recordPhoto('ph');
    progress.recordPhoto('ph');
    progress.recordMeasurement('length');
    progress.recordMeasurement('speed');
    progress.recordObjective('100', true);
    expect(progress.stats.modesSeen).toEqual(['bf']);
    expect(progress.stats.samplesSeen).toEqual(['moss']);
    expect(progress.stats.photosByMode).toEqual({ ph: 2 });
    expect(progress.stats.measurements).toBe(1);
    expect(progress.stats.speedMeasurements).toBe(1);
    expect(progress.stats.oilSeen).toBe(true);
    expect(progress.stats.maxObjective).toBe(100);
  });

  it('completes each task exactly once', () => {
    const progress = new Progress(fakeStorage());
    progress.discover('paramecium');
    const ctx = {
      view: 'eye',
      installed: 5,
      objectiveId: '100',
      modality: 'df',
      immersion: true,
      darkfieldOk: true,
      kohler: 0.95,
      modesSeen: ['bf', 'df', 'ph', 'fl'],
    };
    const first = progress.evaluate(ctx);
    const ids = first.map((task) => task.id);
    expect(ids).toContain('assemble');
    expect(ids).toContain('first-light');
    expect(ids).toContain('darkfield-truth');
    expect(ids).toContain('immersion');
    expect(ids).toContain('kohler');
    expect(progress.completedCount).toBe(first.length);
    expect(progress.evaluate(ctx)).toEqual([]);
    expect(progress.completedCount).toBeLessThanOrEqual(TASKS.length);
  });

  it('does not complete tasks on irrelevant state', () => {
    const progress = new Progress(fakeStorage());
    expect(progress.evaluate({ view: 'bench', installed: 2 })).toEqual([]);
    expect(progress.completedCount).toBe(0);
  });
});

describe('journal', () => {
  it('keeps the newest thumbnails and trims to the limit', () => {
    const progress = new Progress(fakeStorage());
    for (let i = 0; i < JOURNAL_LIMIT + 3; i++) progress.addJournal(thumb(`img-${i}`));
    expect(progress.journal).toHaveLength(JOURNAL_LIMIT);
    expect(progress.journal[0].label).toBe(`img-${JOURNAL_LIMIT + 2}`);
    const removed = progress.journal[1].id;
    progress.removeJournal(removed);
    expect(progress.journal).toHaveLength(JOURNAL_LIMIT - 1);
    expect(progress.journal.every((entry) => entry.id)).toBe(true);
  });

  it('discards journal entries without an image on load', () => {
    const storage = fakeStorage();
    storage.setItem(
      PROGRESS_KEY,
      JSON.stringify({
        discovered: [],
        journal: [thumb('ok'), { label: 'no image' }, null],
      }),
    );
    const progress = new Progress(storage);
    expect(progress.journal).toHaveLength(1);
    expect(progress.journal[0].label).toBe('ok');
  });
});

describe('living drop persistence', () => {
  it('round-trips a drop and defaults missing fields', () => {
    const storage = fakeStorage();
    saveDrop(storage, {
      seed: 123456,
      sample: 'moss',
      stain: 'iodine',
      objectiveId: '40',
      modality: 'ph',
      time: 120,
      pan: { x: 0.1, y: -0.2 },
    });
    const drop = loadDrop(storage);
    expect(drop.seed).toBe(123456);
    expect(drop.sample).toBe('moss');
    expect(drop.stain).toBe('iodine');
    expect(drop.objectiveId).toBe('40');
    expect(drop.modality).toBe('ph');
    expect(drop.time).toBe(120);
    expect(drop.pan).toEqual({ x: 0.1, y: -0.2 });
    expect(Number.isFinite(drop.savedAt)).toBe(true);
  });

  it('rejects unusable drop records', () => {
    const storage = fakeStorage();
    expect(loadDrop(storage)).toBe(null);
    storage.setItem('micro.drop.v1', '{bad json');
    expect(loadDrop(storage)).toBe(null);
    storage.setItem('micro.drop.v1', JSON.stringify({ seed: 'abc' }));
    expect(loadDrop(storage)).toBe(null);
    storage.setItem('micro.drop.v1', JSON.stringify({ seed: 9, pan: { x: 'a' } }));
    expect(loadDrop(storage).pan).toBe(null);
  });

  it('clears the saved drop', () => {
    const storage = fakeStorage();
    saveDrop(storage, { seed: 1 });
    expect(loadDrop(storage)).not.toBe(null);
    clearDrop(storage);
    expect(loadDrop(storage)).toBe(null);
  });
});
