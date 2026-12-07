// Measurement helpers. The eyepiece view maps a square field of view measured
// in millimetres onto a circle measured in CSS pixels, so every ruler and
// speed readout is a scale conversion, not a guess.

/** Millimetres per CSS pixel for the current objective. */
export function mmPerPixel(fovMm, fieldPx) {
  if (!Number.isFinite(fovMm) || fovMm <= 0 || !Number.isFinite(fieldPx) || fieldPx <= 0) {
    return 0;
  }
  return fovMm / fieldPx;
}

/** Distance between two pixel points, converted to micrometres. */
export function distanceUm(a, b, fovMm, fieldPx) {
  if (!a || !b) return 0;
  const px = Math.hypot(b.x - a.x, b.y - a.y);
  return px * mmPerPixel(fovMm, fieldPx) * 1000;
}

/** Speed from a displacement in millimetres over a time in seconds. */
export function speedUmPerSecond(dxMm, dyMm, dtSeconds) {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return 0;
  return (Math.hypot(dxMm, dyMm) / dtSeconds) * 1000;
}

/** Convert a pointer position in the eyepiece into specimen millimetres. */
export function pointerToMm(x, y, width, height, fovMm, fieldPx) {
  const k = mmPerPixel(fovMm, fieldPx);
  return {
    x: (x - width / 2) * k,
    y: (y - height / 2) * k,
  };
}

export function formatUm(um) {
  if (!Number.isFinite(um)) return '—';
  if (um < 0.95) return `${Math.round(um * 1000)} нм`;
  if (um < 10) return `${um.toFixed(1)} мкм`;
  if (um < 1000) return `${Math.round(um)} мкм`;
  return `${(um / 1000).toFixed(um % 1000 < 50 ? 1 : 2)} мм`;
}

export function formatSpeed(umPerSecond) {
  if (!Number.isFinite(umPerSecond) || umPerSecond <= 0) return '0 мкм/с';
  if (umPerSecond < 10) return `${umPerSecond.toFixed(1)} мкм/с`;
  if (umPerSecond < 1000) return `${Math.round(umPerSecond)} мкм/с`;
  return `${(umPerSecond / 1000).toFixed(2)} мм/с`;
}

/** Nearest agent to a point in specimen millimetres, within a radius. */
export function nearestItem(items, point, maxMm, accept = () => true) {
  let best = null;
  let bestD = Infinity;
  for (const item of items) {
    if (item.dead || !accept(item)) continue;
    const d = Math.hypot(item.x - point.x, item.y - point.y);
    // Large organisms are easier to hit: add their body radius to the target.
    const reach = maxMm + (item.size ?? 0) * 0.55;
    if (d <= reach && d < bestD) {
      best = item;
      bestD = d;
    }
  }
  return best;
}
