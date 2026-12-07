// Regenerate the README screenshots from the real app in headless Chromium.
// Run with the dev server available; Playwright starts one if needed.
//
//   npm run docs

import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../docs/', import.meta.url));
const BASE = process.env.DOCS_URL ?? 'http://127.0.0.1:5179/';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 });
await page.goto(BASE);
await page.waitForFunction(() => Boolean(window.__micro), null, { timeout: 20_000 });
await mkdir(OUT, { recursive: true });

const settle = async () => {
  await page.evaluate(() => {
    const toast = document.getElementById('toast');
    if (toast) {
      toast.classList.remove('is-visible');
      toast.style.visibility = 'hidden';
    }
  });
  await page.waitForTimeout(250);
};

const shot = async (name) => {
  await settle();
  await page.screenshot({ path: join(OUT, name) });
};

// A clean first visit: no discoveries, pond water, 10x objective.
await page.evaluate(() => {
  localStorage.clear();
});
await page.reload();
await page.waitForFunction(() => Boolean(window.__micro));
await page.evaluate(() => {
  window.__micro.setPaused(true);
  window.__micro.setSample('pond');
  window.__micro.setObjective('10');
  window.__micro.setView('bench');
  window.__micro.renderNow();
});
await shot('bench.png');

const eye = async (modality, objective = '10') => {
  await page.evaluate(
    ({ modality, objective }) => {
      window.__micro.setPaused(true);
      window.__micro.setObjective(objective);
      window.__micro.setModality(modality);
      window.__micro.setView('eye');
      window.__micro.setFocus(0);
      window.__micro.renderNow();
    },
    { modality, objective },
  );
  await shot(`eyepiece-${modality}.png`);
};

await eye('bf', '10');
await eye('df', '40');
await eye('ph', '40');
await eye('fl', '40');

// Measurement overlay at 40x.
await page.evaluate(() => {
  window.__micro.setPaused(true);
  window.__micro.setObjective('40');
  window.__micro.setModality('bf');
  window.__micro.setView('eye');
  window.__micro.setMeasureMode('ruler');
  const canvas = document.getElementById('scene');
  canvas.setPointerCapture = () => {};
  const fire = (type, x, y) =>
    canvas.dispatchEvent(
      new PointerEvent(type, {
        clientX: x,
        clientY: y,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        pointerId: 1,
        bubbles: true,
      }),
    );
  const cx = innerWidth / 2;
  const cy = innerHeight / 2;
  fire('pointerdown', cx - 55, cy + 18);
  fire('pointermove', cx + 58, cy - 12);
  fire('pointerup', cx + 58, cy - 12);
  document.getElementById('toast')?.classList.remove('is-visible');
  window.__micro.renderNow();
});
await shot('measure.png');

// Atlas, with a handful of cards open.
await page.evaluate(() => {
  for (const id of ['paramecium', 'euglena', 'diatom', 'rotifer', 'tardigrade', 'volvox']) {
    window.__micro.progress.discover(id);
  }
  window.__micro.setMeasureMode('ruler');
  window.__micro.openAtlas('atlas');
});
await page.waitForSelector('#atlas-modal:not([hidden])');
await shot('atlas.png');

await browser.close();
console.log('docs screenshots updated');
