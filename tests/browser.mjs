// Drives the real app in Chrome with a simulated GPS walk near India Gate, New Delhi.
// Needs Google Chrome and an internet connection. Screenshots go to tests/output.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serve } from '../scripts/serve.mjs';

const out = fileURLToPath(new URL('./output/', import.meta.url));
mkdirSync(out, { recursive: true });
const server = await serve(0);
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  permissions: ['geolocation'],
  geolocation: { latitude: 28.6129, longitude: 77.2295, accuracy: 5 },
  acceptDownloads: true,
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// Known cosmetic flaws in the OpenFreeMap style itself, not in our layers.
const styleNoise = /^layers\[(highway-shield|road_shield)[^\]]*\]\.filter|^Image "[^"]+" could not be loaded/;
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()) && !styleNoise.test(m.text())) errors.push(m.text());
});

const ready = (p = page) => p.waitForSelector('html[data-ready]', { timeout: 30000 });
const shot = (name) => page.screenshot({ path: `${out}${name}.png` });
const text = (id) => page.locator(`#${id}`).textContent();
const step = (message) => console.log(`✔ ${message}`);
const position = (east, north = 0) => context.setGeolocation({
  latitude: 28.6129 + north * 0.00009, longitude: 77.2295 + east * 0.00008, accuracy: 5,
});
// Moves east in 8 m steps, like a phone reporting a steady journey.
async function walk(from, to) {
  for (let i = from; i <= to; i++) {
    await position(i);
    await page.waitForTimeout(260);
  }
}
async function save(id) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(`#${id}`)]);
  const path = `${out}${file.suggestedFilename()}`;
  await file.saveAs(path);
  return { path, body: readFileSync(path, 'utf8') };
}

try {
  await page.goto(url);
  await ready();
  await page.waitForTimeout(2000);
  await shot('1-ready');

  await page.click('#start');
  await walk(0, 12);
  assert.equal(await text('status-text'), 'Recording');
  assert.match(await text('live-distance'), /^[1-9]\d* m$/);
  step(`records and measures a live path (${await text('live-distance')})`);

  await page.click('#left');
  await page.click('#note');
  await page.fill('#dialog input', 'Blue temple');
  await page.press('#dialog input', 'Enter');
  await page.waitForTimeout(6000);
  await shot('2-recording');
  assert.equal(await page.locator('.pin.note').count(), 1);
  assert.match(await page.locator('.maplibregl-ctrl-attrib-inner').textContent(), /Overture/);
  step('marks a building and a note, and credits the building data');

  await page.click('#pause');
  const before = await text('live-distance');
  await walk(13, 18);
  assert.equal(await text('live-distance'), before);
  step('ignores movement while paused');

  await page.click('#resume');
  await walk(19, 24);
  await page.reload(); // interrupted without saving
  await ready();
  assert.equal(await text('status-text'), 'Paused');
  assert.match(await text('live-distance'), /^[1-9]\d* m$/);
  step('recovers an unsaved journey after a reload');

  const second = await context.newPage();
  await second.goto(url);
  await ready(second);
  assert.equal(await second.locator('#start').isDisabled(), true);
  await second.close();
  step('blocks recording from a second tab');

  await page.click('#stop');
  await page.click('#dialog button[value=save]');
  assert.equal(await page.locator('#dialog').evaluate((d) => d.open), true); // a name is required
  await page.fill('#dialog input', 'Station shortcut');
  await shot('3-save');
  await page.click('#dialog button[value=save]');
  await page.waitForSelector('#screen-detail:not([hidden])');
  assert.equal(await text('detail-name'), 'Station shortcut');
  await page.waitForTimeout(7000);
  await shot('4-detail');
  step('requires a name, then saves and shows the route');

  const gpx = await save('export-gpx');
  assert.match(gpx.body, /<name>Station shortcut<\/name>/);
  assert.match((await save('export-geojson')).body, /MultiLineString/);

  await position(4);
  await page.click('#retrace');
  await page.waitForFunction(() => document.querySelector('#guide').textContent.startsWith('On route'));
  assert.match(await text('guide-more'), /^In \d+ m: /);
  await page.waitForTimeout(2500);
  await shot('5-retrace');
  await position(4, 10);
  await page.waitForFunction(() => document.querySelector('#guide').textContent.startsWith('Off route. Head south'));
  await page.click('#retrace-stop');
  step('guides along the route and warns when leaving it');

  await page.click('#back');
  const backup = await save('backup');
  await page.setInputFiles('#import-file', [gpx.path, backup.path]);
  await page.waitForFunction(() => document.querySelectorAll('#route-list li').length === 2);
  assert.match(await text('toast'), /Imported 1 route\. 1 already here/);
  await page.locator('.tick input').first().check();
  await page.waitForTimeout(2000);
  await shot('6-routes');
  step('exports, backs up, imports and overlays routes');

  await page.locator('.route').first().click();
  await page.click('#delete');
  await page.click('#dialog button[value=yes]');
  await page.waitForFunction(() => document.querySelectorAll('#route-list li').length === 1);
  step('deletes a route after confirmation');

  assert.deepEqual(errors, []);
  step('no browser errors or warnings');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.route').first().click();
  await page.waitForTimeout(5000);
  await shot('7-desktop');

  await context.setOffline(true);
  await page.reload();
  await ready();
  await page.click('nav [data-screen=routes]');
  await page.locator('.route').first().click();
  await page.waitForSelector('#screen-detail:not([hidden])');
  assert.equal(await text('detail-name'), 'Station shortcut');
  await page.waitForTimeout(2000);
  await shot('8-offline');
  step('opens saved routes with no internet');
} catch (error) {
  await shot('failure').catch(() => {});
  console.error('Browser messages:', errors);
  throw error;
} finally {
  await browser.close();
  server.close();
}
