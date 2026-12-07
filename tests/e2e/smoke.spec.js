import { expect, test } from '@playwright/test';

async function pause(page) {
  await page.evaluate(() => window.__micro.setPaused(true));
}

async function boot(page) {
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__micro), null, { timeout: 20_000 });
  await expect(page.locator('#app')).toHaveAttribute('data-view', 'bench');
}

test('boots the bench without runtime errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await boot(page);
  const info = await page.evaluate(() => ({
    agents: window.__micro.sim.items.length,
    objectives: document.querySelectorAll('.obj-btn').length,
    modes: document.querySelectorAll('.mode-btn').length,
    sample: window.__micro.state.sample,
    webgl2: Boolean(document.createElement('canvas').getContext('webgl2')),
  }));
  expect(info.agents).toBeGreaterThan(900);
  expect(info.objectives).toBe(4);
  expect(info.modes).toBe(4);
  expect(info.sample).toBe('pond');
  expect(info.webgl2).toBe(true);
  expect(errors).toEqual([]);
});

test('switches to the eyepiece and changes objective, mode and focus', async ({ page }) => {
  await boot(page);
  await pause(page);
  await page.evaluate(() => {
    window.__micro.setView('eye');
    window.__micro.setObjective('40');
    window.__micro.setFocus(0.4);
    window.__micro.renderNow();
  });
  await expect(page.locator('#app')).toHaveAttribute('data-view', 'eye');
  await expect(page.locator('#eye-obj')).toHaveText('40×');
  await expect(page.locator('#r-na')).toHaveText('0.65');
  await expect(page.locator('#eye-focus')).toContainText('мкм');
  expect(await page.evaluate(() => window.__micro.state.focus)).toBeCloseTo(0.4, 5);

  await page.evaluate(() => window.__micro.setModality('df'));
  await expect(page.locator('#mode-badge')).toHaveText('DF');
  await expect(page.locator('#r-df')).not.toHaveText('');
  await page.evaluate(() => window.__micro.setModality('fl'));
  await expect(page.locator('#fl-block')).toBeVisible();
});

test('measures a drawn line on the eyepiece in micrometres', async ({ page }) => {
  await boot(page);
  await pause(page);
  const result = await page.evaluate(() => {
    window.__micro.setView('eye');
    window.__micro.setObjective('40');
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
    fire('pointerdown', cx - 40, cy);
    fire('pointermove', cx + 40, cy);
    fire('pointerup', cx + 40, cy);
    return {
      label: document.getElementById('measure-result').textContent,
      measurements: window.__micro.progress.stats.measurements,
    };
  });
  expect(result.label).toMatch(/^\d+(\.\d+)? мкм/);
  expect(result.measurements).toBe(1);
  await expect(page.locator('#measure-result')).toContainText('мкм');
});

test('opens the atlas, tasks and a discovery card', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    for (const id of ['paramecium', 'euglena', 'diatom', 'tardigrade']) {
      window.__micro.progress.discover(id);
    }
    window.__micro.openAtlas('atlas');
  });
  const modal = page.locator('#atlas-modal');
  await expect(modal).toBeVisible();
  await expect(page.locator('.atlas-card')).toHaveCount(11);
  await expect(page.locator('.atlas-card.is-found')).toHaveCount(4);
  await expect(page.locator('#atlas-progress')).toHaveText('4/11');

  await page.locator('#atlas-tabs [data-tab="tasks"]').click();
  await expect(page.locator('.task')).toHaveCount(10);
  await expect(page.locator('.task.is-done')).not.toHaveCount(0);

  await page.locator('#atlas-tabs [data-tab="atlas"]').click();
  await page.locator('.atlas-card.is-found').first().click();
  await expect(page.locator('.atlas-detail h3')).toHaveText('Парамеция');
  await expect(page.locator('.atlas-facts div')).toHaveCount(4);

  await page.locator('#atlas-close').click();
  await expect(modal).toBeHidden();
});

test('saves a journal thumbnail and deletes it', async ({ page }) => {
  await boot(page);
  await pause(page);
  await page.evaluate(() => {
    window.__micro.setView('eye');
    window.__micro.setObjective('40');
    window.__micro.saveToJournal();
  });
  await expect
    .poll(() => page.evaluate(() => window.__micro.progress.journal.length))
    .toBe(1);
  const entry = await page.evaluate(() => window.__micro.progress.journal[0]);
  expect(entry.dataUrl.startsWith('data:image/jpeg')).toBe(true);
  expect(entry.dataUrl.length).toBeGreaterThan(2000);

  await page.evaluate(() => window.__micro.openAtlas('journal'));
  await expect(page.locator('.journal-entry img')).toHaveCount(1);
  await page.locator('.journal-del').click();
  await expect(page.locator('.journal-entry')).toHaveCount(0);
  expect(await page.evaluate(() => window.__micro.progress.journal.length)).toBe(0);
});

test('applies samples, stains and the living drop between reloads', async ({ page }) => {
  await boot(page);
  await pause(page);
  await page.locator('#sample').selectOption('moss');
  await expect.poll(() => page.evaluate(() => window.__micro.state.sample)).toBe('moss');
  expect(await page.evaluate(() => window.__micro.sim.count('tardigrade'))).toBe(5);
  expect(await page.evaluate(() => window.__micro.sim.count('volvox'))).toBe(0);

  await page.locator('#stain').selectOption('iodine');
  expect(await page.evaluate(() => window.__micro.state.stain)).toBe('iodine');

  await page.evaluate(() => window.__micro.progress.discover('euglena'));
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__micro));
  expect(await page.evaluate(() => window.__micro.state.sample)).toBe('moss');
  expect(await page.evaluate(() => window.__micro.progress.discovered)).toContain('euglena');
  expect(await page.evaluate(() => window.__micro.progress.journal.length)).toBe(0);
});

test('enforces immersion and shows dark-field leakage at 100x', async ({ page }) => {
  await boot(page);
  await pause(page);
  await page.evaluate(() => {
    window.__micro.setView('eye');
    window.__micro.setObjective('100');
    window.__micro.setModality('df');
  });
  await expect(page.locator('#r-na')).toHaveText('0.95');
  await expect(page.locator('#r-df')).toContainText('утечка');

  await page.locator('#immersion').check();
  await page.locator('#condenser').evaluate((el) => {
    el.value = '1.4';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#r-cond')).toContainText('oil');
  await expect(page.locator('#r-df')).toHaveText('готов');
});

test('shows the performance HUD and code-splits the atlas', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await boot(page);
  await pause(page);
  expect(requests.some((url) => url.includes('atlas-ui'))).toBe(false);

  await page.keyboard.press('Shift+P');
  await expect(page.locator('#perf')).toBeVisible();
  await expect(page.locator('#perf')).toContainText('FPS');
  await expect(page.locator('#perf')).toContainText('агентов');

  await page.evaluate(() => window.__micro.openAtlas('atlas'));
  await expect(page.locator('#atlas-modal')).toBeVisible();
  expect(requests.some((url) => url.includes('atlas-ui'))).toBe(true);
});
