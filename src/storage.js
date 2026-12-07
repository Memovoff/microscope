// Small, defensive wrappers around Web Storage. The simulation has to keep
// working in private windows, file:// previews and unit tests where
// localStorage is missing or throws on write.

const memory = new Map();

function memoryStorage() {
  return {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  };
}

export function browserStorage() {
  try {
    if (typeof localStorage === 'undefined') return memoryStorage();
    const probe = '__micro_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return memoryStorage();
  }
}

export function readJson(storage, key, fallback = null) {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJson(storage, key, value) {
  try {
    storage?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Quota exceeded, most likely because of journal thumbnails.
    return false;
  }
}

export function removeKey(storage, key) {
  try {
    storage?.removeItem(key);
  } catch {
    // ignore
  }
}
