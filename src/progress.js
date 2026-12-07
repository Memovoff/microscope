// Persistent field notebook: discovered organisms, completed tasks, saved
// observations and the state of the living drop between visits.

import { atlasEntry, TASKS } from './atlas.js';
import { browserStorage, readJson, removeKey, writeJson } from './storage.js';

export const PROGRESS_KEY = 'micro.progress.v1';
export const DROP_KEY = 'micro.drop.v1';
export const JOURNAL_LIMIT = 10;

function emptyData() {
  return {
    version: 1,
    discovered: [],
    tasks: {},
    journal: [],
    stats: {
      modesSeen: [],
      photosByMode: {},
      measurements: 0,
      speedMeasurements: 0,
      samplesSeen: [],
      oilSeen: false,
      maxObjective: 0,
    },
  };
}

function sanitize(raw) {
  const base = emptyData();
  if (!raw || typeof raw !== 'object') return base;
  const data = {
    ...base,
    ...raw,
    discovered: Array.isArray(raw.discovered) ? raw.discovered.filter((id) => atlasEntry(id)) : [],
    tasks: raw.tasks && typeof raw.tasks === 'object' ? { ...base.tasks, ...raw.tasks } : {},
    journal: Array.isArray(raw.journal) ? raw.journal.filter((entry) => entry && entry.dataUrl).slice(0, JOURNAL_LIMIT) : [],
    stats: {
      ...base.stats,
      ...(raw.stats && typeof raw.stats === 'object' ? raw.stats : {}),
    },
  };
  data.stats.photosByMode = { ...(data.stats.photosByMode ?? {}) };
  data.stats.modesSeen = Array.isArray(data.stats.modesSeen) ? data.stats.modesSeen : [];
  data.stats.samplesSeen = Array.isArray(data.stats.samplesSeen) ? data.stats.samplesSeen : [];
  data.discovered = [...new Set(data.discovered)];
  return data;
}

export class Progress {
  constructor(storage = browserStorage()) {
    this.storage = storage;
    this.data = sanitize(readJson(storage, PROGRESS_KEY, null));
  }

  save() {
    return writeJson(this.storage, PROGRESS_KEY, this.data);
  }

  get discovered() {
    return this.data.discovered;
  }

  get discoveredCount() {
    return this.data.discovered.length;
  }

  get journal() {
    return this.data.journal;
  }

  get stats() {
    return this.data.stats;
  }

  get tasks() {
    return this.data.tasks;
  }

  get completedCount() {
    return Object.keys(this.data.tasks).length;
  }

  discover(type) {
    const entry = atlasEntry(type);
    if (!entry) return { entry: null, isNew: false };
    if (this.data.discovered.includes(type)) return { entry, isNew: false };
    this.data.discovered.push(type);
    this.save();
    return { entry, isNew: true };
  }

  recordMode(mode) {
    if (!mode) return false;
    if (this.data.stats.modesSeen.includes(mode)) return false;
    this.data.stats.modesSeen.push(mode);
    this.save();
    return true;
  }

  recordSample(id) {
    if (!id || this.data.stats.samplesSeen.includes(id)) return false;
    this.data.stats.samplesSeen.push(id);
    this.save();
    return true;
  }

  recordPhoto(mode) {
    if (!mode) return;
    const key = String(mode);
    this.data.stats.photosByMode[key] = (this.data.stats.photosByMode[key] ?? 0) + 1;
    this.save();
  }

  recordMeasurement(kind = 'length') {
    if (kind === 'speed') this.data.stats.speedMeasurements += 1;
    else this.data.stats.measurements += 1;
    this.save();
  }

  recordObjective(objectiveId, immersion) {
    const mag = Number(objectiveId) || 0;
    if (mag > this.data.stats.maxObjective) {
      this.data.stats.maxObjective = mag;
      this.save();
    }
    if (immersion && objectiveId === '100' && !this.data.stats.oilSeen) {
      this.data.stats.oilSeen = true;
      this.save();
    }
  }

  addJournal(entry) {
    const item = {
      id: `obs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now(),
      ...entry,
    };
    this.data.journal.unshift(item);
    if (this.data.journal.length > JOURNAL_LIMIT) {
      this.data.journal.length = JOURNAL_LIMIT;
    }
    // Thumbnails are the only thing in here that can realistically hit the
    // storage quota. Shed the oldest observations until the newest one fits.
    while (!this.save() && this.data.journal.length > 1) {
      this.data.journal.pop();
    }
    return item;
  }

  removeJournal(id) {
    const before = this.data.journal.length;
    this.data.journal = this.data.journal.filter((entry) => entry.id !== id);
    if (this.data.journal.length !== before) this.save();
  }

  /**
   * Check every unfinished task against the live microscope state. Returns the
   * tasks that were just completed, so the caller can queue a toast for each.
   */
  evaluate(ctx = {}) {
    const full = {
      ...ctx,
      discoveredCount: this.data.discovered.length,
      measurements: this.data.stats.measurements,
      speedMeasurements: this.data.stats.speedMeasurements,
      photosByMode: this.data.stats.photosByMode,
      modesSeen: this.data.stats.modesSeen,
    };
    const completed = [];
    for (const task of TASKS) {
      if (this.data.tasks[task.id]) continue;
      let done = false;
      try {
        done = Boolean(task.check(full));
      } catch {
        done = false;
      }
      if (done) {
        this.data.tasks[task.id] = Date.now();
        completed.push(task);
      }
    }
    if (completed.length) this.save();
    return completed;
  }
}

export function loadDrop(storage = browserStorage()) {
  const raw = readJson(storage, DROP_KEY, null);
  if (!raw || typeof raw !== 'object') return null;
  const seed = Number(raw.seed);
  if (!Number.isFinite(seed)) return null;
  return {
    seed: seed >>> 0,
    sample: typeof raw.sample === 'string' ? raw.sample : 'pond',
    stain: typeof raw.stain === 'string' ? raw.stain : 'none',
    objectiveId: typeof raw.objectiveId === 'string' ? raw.objectiveId : '10',
    modality: typeof raw.modality === 'string' ? raw.modality : 'bf',
    time: Math.max(0, Number(raw.time) || 0),
    savedAt: Number(raw.savedAt) || Date.now(),
    pan: raw.pan && Number.isFinite(raw.pan.x) && Number.isFinite(raw.pan.y) ? { x: raw.pan.x, y: raw.pan.y } : null,
  };
}

export function saveDrop(storage, drop) {
  if (!drop) return false;
  return writeJson(storage, DROP_KEY, { ...drop, savedAt: Date.now() });
}

export function clearDrop(storage = browserStorage()) {
  removeKey(storage, DROP_KEY);
}
