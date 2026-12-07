import { describe, expect, it } from 'vitest';
import {
  distanceUm,
  formatSpeed,
  formatUm,
  mmPerPixel,
  nearestItem,
  pointerToMm,
  speedUmPerSecond,
} from '../src/measurement.js';

describe('scale conversions', () => {
  it('maps a field of view onto the eyepiece circle', () => {
    expect(mmPerPixel(1.2, 600)).toBeCloseTo(0.002, 6);
    expect(mmPerPixel(0, 600)).toBe(0);
    expect(mmPerPixel(1.2, 0)).toBe(0);
    expect(mmPerPixel(Number.NaN, 600)).toBe(0);
  });

  it('measures distances in micrometres', () => {
    // 100 px of a 0.3 mm field across 600 px is 50 µm.
    expect(distanceUm({ x: 0, y: 0 }, { x: 100, y: 0 }, 0.3, 600)).toBeCloseTo(50, 6);
    expect(distanceUm({ x: 0, y: 0 }, { x: 3, y: 4 }, 0.3, 300)).toBeCloseTo(5, 6);
    expect(distanceUm(null, { x: 0, y: 0 }, 0.3, 600)).toBe(0);
  });

  it('converts pointer pixels into specimen millimetres', () => {
    const point = pointerToMm(650, 500, 1000, 800, 0.3, 500);
    expect(point.x).toBeCloseTo(0.09, 6);
    expect(point.y).toBeCloseTo(0.06, 6);
  });

  it('turns displacement into a speed', () => {
    // 0.1 mm in 2 s = 50 µm/s.
    expect(speedUmPerSecond(0.1, 0, 2)).toBeCloseTo(50, 6);
    expect(speedUmPerSecond(3, 4, 0.5)).toBeCloseTo(10000, 6);
    expect(speedUmPerSecond(1, 1, 0)).toBe(0);
  });
});

describe('readable formatting', () => {
  it('picks sensible units for lengths', () => {
    expect(formatUm(0.42)).toBe('420 нм');
    expect(formatUm(4.26)).toBe('4.3 мкм');
    expect(formatUm(72.4)).toBe('72 мкм');
    expect(formatUm(1250)).toBe('1.25 мм');
    expect(formatUm(Number.NaN)).toBe('—');
  });

  it('picks sensible units for speeds', () => {
    expect(formatSpeed(0)).toBe('0 мкм/с');
    expect(formatSpeed(4.26)).toBe('4.3 мкм/с');
    expect(formatSpeed(72.4)).toBe('72 мкм/с');
    expect(formatSpeed(1500)).toBe('1.50 мм/с');
  });
});

describe('organism picking', () => {
  const items = [
    { type: 'paramecium', x: 0, y: 0, size: 0.2 },
    { type: 'euglena', x: 0.03, y: 0, size: 0.06 },
    { type: 'bacterium', x: 0.001, y: 0, size: 0.002, dead: true },
  ];

  it('returns the nearest live organism inside the reach', () => {
    const item = nearestItem(items, { x: 0.001, y: 0.001 }, 0.01);
    expect(item.type).toBe('paramecium');
  });

  it('uses body size to make large cells easier to hit', () => {
    const item = nearestItem(items, { x: 0.11, y: 0 }, 0.01);
    expect(item.type).toBe('paramecium');
  });

  it('respects filters and returns null when nothing is close', () => {
    const onlyEuglena = nearestItem(items, { x: 0, y: 0 }, 0.01, (it) => it.type === 'euglena');
    expect(onlyEuglena.type).toBe('euglena');
    expect(nearestItem(items, { x: 0.4, y: 0.4 }, 0.01)).toBe(null);
    expect(nearestItem(items, { x: 0, y: 0 }, 0.01, (it) => it.type === 'bacterium')).toBe(null);
  });
});
