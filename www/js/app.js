import { Database } from './database.js';
import { BrowserLocationSource } from './location-source.js';
import { BUILDING_ZOOM, MapView } from './map-view.js';
import { Recorder } from './recorder.js';
import { Retracer } from './retrace.js';
import { Track } from './track.js';
import { compassWord } from './geo.js';
import { fileName, markerLabel, parseFile, toBackup, toGeoJSON, toGPX } from './transfer.js';

const $ = (id) => document.getElementById(id);

// --- Formatting ------------------------------------------------------------

const metres = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`);
function clock(seconds) {
  const s = Math.floor(seconds);
  const two = (n) => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
const date = (ms) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const gapText = (n) => (n ? `GPS was lost ${n === 1 ? 'once' : `${n} times`} while moving. Those stretches are dashed on the map and not counted in the distance.` : '');

function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

// --- Messages and questions ------------------------------------------------

let toastTimer;
function toast(message, seconds = 6) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, seconds * 1000);
}

// Runs a click handler; if it fails, the user is told why.
const on = (id, handler) => $(id).addEventListener('click', async () => {
  try {
    await handler();
  } catch (error) {
    console.error(error);
    toast(error.message);
  }
});

// Shows a dialog. Resolves to { choice, text }; pressing Esc gives choice "".
function ask({ title, body = '', input = null, buttons }) {
  const dialog = $('dialog');
  const form = dialog.firstElementChild;
  form.replaceChildren(make('h2', { textContent: title }));
  if (body) form.append(make('p', { textContent: body }));
  let field = null;
  if (input) {
    field = make('input', { type: 'text', value: input.value ?? '', required: true, maxLength: 120, autocomplete: 'off', placeholder: input.placeholder ?? '' });
    form.append(make('label', {}, input.label, field));
  }
  form.append(make('div', { className: 'actions' }, ...buttons.map((b) => make('button', {
    type: 'submit', value: b.value, textContent: b.label, className: b.className ?? '', formNoValidate: !b.needsInput,
  }))));
  // Enter should confirm the text, not press the first button in the row.
  field?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    form.requestSubmit(form.querySelector('button.primary'));
  });
  dialog.returnValue = '';
  dialog.showModal();
  field?.select();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve({ choice: dialog.returnValue, text: field?.value.trim() ?? '' }), { once: true });
  });
}
const CANCEL = { value: '', label: 'Cancel' };
const confirmed = async (title, body, label) => (await ask({
  title, body, buttons: [CANCEL, { value: 'yes', label, className: 'danger' }],
})).choice === 'yes';

function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  make('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// --- Keeping the screen on -------------------------------------------------

// Browsers stop GPS when the screen locks, so hold it on while GPS is in use.
let wakeLock = null;
async function updateWakeLock() {
  const needed = () => recorder.state === 'recording' || guide !== null;
  if (needed() && !wakeLock && document.visibilityState === 'visible' && 'wakeLock' in navigator) {
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (wakeLock || !needed()) { await lock.release(); return; }
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
      wakeLock = lock;
    } catch { /* refused, for example on low battery; the on-screen hint still applies */ }
  } else if (!needed() && wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    await lock.release();
  }
}

let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  updateWakeLock();
  const away = hiddenAt ? (Date.now() - hiddenAt) / 1000 : 0;
  if (recorder.state === 'recording' && away > 15) {
    toast(`The app was in the background for ${clock(away)}. Part of your path may be missing.`, 10);
  }
});

// --- Start-up --------------------------------------------------------------

const db = await Database.open().catch(() => null);
if (!db) {
  toast('This browser is blocking storage, so journeys cannot be saved. Private windows often do this.', 3600);
  throw new Error('IndexedDB is unavailable');
}
const recorder = new Recorder({ db, source: new BrowserLocationSource() });
const guideSource = new BrowserLocationSource();
let guide = null; // { tracer, reverse, lastFix } while retracing
let screen = 'record';
let routes = [];
let open = null; // the journey on the detail screen
const overlays = new Map(); // route id -> Track, for routes ticked in the list

function panelPadding() {
  const box = $('panel').getBoundingClientRect();
  return window.matchMedia('(min-width: 800px)').matches
    ? { left: box.right, right: 0, top: 0, bottom: 0 }
    : { left: 0, right: 0, top: 0, bottom: window.innerHeight - box.top };
}

const savedView = JSON.parse(localStorage.getItem('view') ?? 'null');
const map = await MapView.create('map', {
  view: savedView ?? { center: [82.8, 22.8], zoom: 3.8 },
  padding: panelPadding,
  buildings: localStorage.getItem('buildings') !== 'off',
});
map.addEventListener('view', () => {
  localStorage.setItem('view', JSON.stringify(map.view));
  $('locate').classList.toggle('active', map.following);
  renderHint();
});

// Two tabs must not record into the same journey.
const onlyTab = await new Promise((resolve) => {
  if (!navigator.locks) { resolve(true); return; }
  navigator.locks.request('route-memory-recorder', { signal: AbortSignal.timeout(1500) }, () => {
    resolve(true);
    return new Promise(() => {}); // held until this tab closes
  }).catch(() => resolve(false));
});

// --- Record screen ---------------------------------------------------------

function renderHint() {
  const { state } = recorder;
  let hint = '';
  if (!onlyTab) hint = 'Route Memory is open in another tab. Record from there, or close it and reload this page.';
  else if (state === 'recording' && recorder.weakSignal) hint = `GPS is only accurate to ${metres(recorder.lastFix.accuracy)}, so the line is waiting for a better signal.`;
  else if (state === 'recording' && !recorder.lastFix) hint = 'Waiting for a GPS signal. This is quicker outdoors.';
  else if (state === 'recording') hint = 'Keep this screen open. Browsers stop GPS when the phone locks or you switch apps.';
  else if (state === 'paused') hint = 'Everything so far is saved on this device.';
  else if (map.offline) hint = 'The map background is offline. You can still record.';
  else if (localStorage.getItem('buildings') !== 'off' && map.view.zoom < BUILDING_ZOOM) hint = 'Zoom in to see buildings.';
  $('hint').textContent = hint;
}

function renderRecorder() {
  const { state, track, lastFix } = recorder;
  const active = state !== 'idle';
  $('status-text').textContent = { idle: 'Ready to record', recording: 'Recording', paused: 'Paused' }[state];
  $('dot').className = state;
  $('start').hidden = active;
  $('start').disabled = !onlyTab;
  $('pause').hidden = state !== 'recording';
  $('resume').hidden = state !== 'paused';
  $('stop').hidden = !active;
  $('marks').hidden = !active;
  $('live-stats').hidden = !active;
  $('live-distance').textContent = metres(track.distance);
  $('live-accuracy').textContent = lastFix?.accuracy != null ? `±${metres(lastFix.accuracy)}` : '–';
  $('live-time').textContent = clock(recorder.elapsed);
  renderHint();
}

recorder.addEventListener('change', () => {
  renderRecorder();
  map.setLive(recorder.track, recorder.markers);
  if (!guide && recorder.state === 'recording' && recorder.lastFix) map.setPosition(recorder.lastFix);
  updateWakeLock();
});
recorder.addEventListener('problem', (e) => toast(e.message));
setInterval(() => {
  if (recorder.state === 'recording') $('live-time').textContent = clock(recorder.elapsed);
}, 1000);

on('start', async () => {
  // Ask the browser not to clear our data when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  map.follow(null);
  await recorder.start();
});
on('pause', () => recorder.pause());
on('resume', () => { map.follow(recorder.lastFix); return recorder.resume(); });
on('stop', async () => {
  await recorder.pause();
  const { track } = recorder;
  const discard = { value: 'discard', label: 'Discard', className: 'danger' };
  const keep = { value: '', label: 'Not yet' };
  let choice;
  let name;
  if (track.parts.length) {
    ({ choice, text: name } = await ask({
      title: 'Save this journey',
      body: [`${metres(track.distance)} in ${clock(recorder.elapsed)}.`, gapText(track.gaps.length)].join(' ').trim(),
      input: { label: 'Name', placeholder: 'Railway station shortcut' },
      buttons: [discard, keep, { value: 'save', label: 'Save', className: 'primary', needsInput: true }],
    }));
  } else {
    ({ choice } = await ask({ title: 'Nothing to save yet', body: 'No accurate GPS points have been recorded.', buttons: [discard, keep] }));
  }
  if (choice === 'save') {
    const route = await recorder.save(name);
    map.setPosition(null);
    await showDetail(route.id);
    toast(`Saved "${route.name}".`);
  } else if (choice === 'discard' && await confirmed('Discard this journey?', 'Its path and notes will be permanently deleted.', 'Discard')) {
    await recorder.discard();
    map.setPosition(null);
  }
});

on('note', async () => {
  const { choice, text } = await ask({
    title: 'Add a note here',
    input: { label: 'What will help you remember this spot?', placeholder: 'Turn left at the blue temple' },
    buttons: [CANCEL, { value: 'add', label: 'Add note', className: 'primary', needsInput: true }],
  });
  if (choice === 'add' && text) await recorder.addNote(text);
});
for (const side of ['left', 'right']) {
  on(side, async () => {
    await recorder.addBuilding(side);
    toast(`Marked a building on your ${side}. Its position is approximate.`);
  });
}

// --- Map buttons -----------------------------------------------------------

on('locate', () => {
  const live = guide ? guide.lastFix : recorder.state === 'recording' && recorder.lastFix;
  if (live) { map.follow(live); return; }
  const source = new BrowserLocationSource();
  toast('Finding your location.');
  source.start((fix) => {
    source.stop();
    $('toast').hidden = true;
    map.follow(null);
    map.setPosition(fix);
  }, (error) => { source.stop(); toast(error.fatal ? error.message : 'Could not find your location. Try again outdoors.'); });
});

function renderBuildings() {
  $('buildings').setAttribute('aria-pressed', String(localStorage.getItem('buildings') !== 'off'));
  renderHint();
}
on('buildings', () => {
  const visible = localStorage.getItem('buildings') === 'off';
  localStorage.setItem('buildings', visible ? 'on' : 'off');
  map.setBuildings(visible);
  renderBuildings();
  if (visible && map.view.zoom < BUILDING_ZOOM) toast('Zoom in to see buildings.');
});

// --- My routes -------------------------------------------------------------

async function loadRoutes() {
  routes = (await db.routes()).filter((r) => r.status === 'completed').sort((a, b) => b.startTime - a.startTime);
  renderRoutes();
}

function renderRoutes() {
  const query = $('search').value.trim().toLowerCase();
  const found = routes.filter((r) => r.name.toLowerCase().includes(query));
  $('route-list').replaceChildren(...found.map((r) => {
    const tick = make('input', { type: 'checkbox', checked: overlays.has(r.id) });
    tick.setAttribute('aria-label', `Show ${r.name} on the map`);
    tick.addEventListener('change', () => toggleOverlay(r, tick.checked).catch((e) => toast(e.message)));
    const button = make('button', { type: 'button', className: 'route' },
      make('strong', { textContent: r.name }),
      make('span', { textContent: `${date(r.startTime)} · ${metres(r.distanceMeters)} · ${clock(r.durationSeconds)}` }));
    button.addEventListener('click', () => showDetail(r.id).catch((e) => toast(e.message)));
    return make('li', {}, button, make('label', { className: 'tick', title: 'Show on map' }, tick));
  }));
  $('route-empty').textContent = found.length ? '' : routes.length ? 'No route has that name.' : 'Journeys you save will appear here. You can also import GPX or GeoJSON files.';
  $('search').hidden = routes.length === 0;
  $('backup').disabled = routes.length === 0;
}

async function toggleOverlay(route, visible) {
  if (visible) overlays.set(route.id, Track.from(await db.points(route.id)));
  else overlays.delete(route.id);
  drawOverlays();
  if (visible) map.fit(route.bounds);
}
function drawOverlays() {
  map.setOverlays([...overlays].filter(([id]) => id !== open?.route.id).map(([, track]) => track));
}

$('search').addEventListener('input', renderRoutes);

const journey = async (id) => ({ route: await db.route(id), points: await db.points(id), markers: await db.markers(id) });

on('backup', async () => {
  const journeys = [];
  for (const r of routes) journeys.push(await journey(r.id));
  const today = new Date().toISOString().slice(0, 10);
  download(JSON.stringify(toBackup(journeys)), `route-memory-backup-${today}.json`, 'application/json');
});
on('import', () => $('import-file').click());
$('import-file').addEventListener('change', async (event) => {
  const files = [...event.target.files];
  event.target.value = '';
  let added = 0;
  let existing = 0;
  const failed = [];
  for (const file of files) {
    try {
      for (const j of parseFile(await file.text(), file.name)) {
        if (await db.route(j.route.id)) { existing++; continue; } // never overwrite what is here
        await db.putJourney(j);
        added++;
      }
    } catch (error) {
      failed.push(`${file.name}: ${error.message}`);
    }
  }
  await loadRoutes();
  toast([`Imported ${added} ${added === 1 ? 'route' : 'routes'}.`, existing && `${existing} already here, left unchanged.`, ...failed].filter(Boolean).join(' '), 10);
});

// --- Route details ---------------------------------------------------------

async function showDetail(id) {
  const data = await journey(id);
  open = { ...data, track: Track.from(data.points) };
  const { route, track } = open;
  $('detail-name').textContent = route.name;
  $('detail-date').textContent = date(route.startTime);
  $('detail-distance').textContent = metres(route.distanceMeters);
  $('detail-time').textContent = clock(route.durationSeconds);
  $('detail-gaps').textContent = gapText(track.gaps.length);
  renderMarks();
  show('detail');
  drawOverlays();
  map.fit(track.bounds);
}

function renderMarks() {
  map.setRoute(open.track, open.markers);
  $('detail-marks').replaceChildren(...open.markers.map((m) => {
    const remove = make('button', { type: 'button', className: 'quiet', textContent: 'Remove' });
    remove.setAttribute('aria-label', `Remove ${markerLabel(m)}`);
    remove.addEventListener('click', async () => {
      try {
        await db.deleteMarker(m.id);
        open.markers = open.markers.filter((x) => x !== m);
        renderMarks();
      } catch (error) { toast(error.message); }
    });
    return make('li', {}, make('span', { textContent: markerLabel(m) }), remove);
  }));
}

function closeDetail() {
  stopRetracing();
  open = null;
  map.setRoute(null);
  drawOverlays();
}

on('back', () => show('routes'));
on('rename', async () => {
  const { choice, text } = await ask({
    title: 'Rename route',
    input: { label: 'Name', value: open.route.name },
    buttons: [CANCEL, { value: 'ok', label: 'Rename', className: 'primary', needsInput: true }],
  });
  if (choice !== 'ok' || !text) return;
  open.route = { ...open.route, name: text };
  await db.putRoute(open.route);
  $('detail-name').textContent = text;
});
on('delete', async () => {
  if (!await confirmed(`Delete "${open.route.name}"?`, 'Its path and notes will be permanently deleted from this device.', 'Delete')) return;
  await db.deleteJourney(open.route.id);
  overlays.delete(open.route.id);
  show('routes');
});
on('export-gpx', () => download(toGPX(open), fileName(open.route.name, 'gpx'), 'application/gpx+xml'));
on('export-geojson', () => download(JSON.stringify(toGeoJSON(open), null, 2), fileName(open.route.name, 'geojson'), 'application/geo+json'));

// --- Retracing -------------------------------------------------------------

function startRetracing(reverse) {
  guide = { tracer: new Retracer(open.track, open.markers, { reverse }), reverse, lastFix: guide?.lastFix ?? null };
  $('detail-view').hidden = true;
  $('retrace-view').hidden = false;
  $('guide').className = 'guide';
  $('guide').textContent = 'Finding your location';
  $('guide-more').textContent = '';
  map.follow(guide.lastFix);
  guideSource.start(onGuideFix, (error) => {
    toast(error.message);
    if (error.fatal) stopRetracing();
  });
  if (guide?.lastFix) onGuideFix(guide.lastFix);
  updateWakeLock();
}

function onGuideFix(fix) {
  if (!guide) return;
  guide.lastFix = fix;
  map.setPosition(fix);
  const s = guide.tracer.update(fix);
  $('guide').className = `guide ${s.onRoute ? 'good' : 'off'}`;
  $('guide').textContent = s.arrived ? 'You have arrived'
    : s.onRoute ? `On route, ${metres(s.remaining)} left`
      : `Off route. Head ${compassWord(s.rejoinBearing)} for ${metres(s.distanceFromRoute)}`;
  $('guide-more').textContent = s.onRoute && s.next ? `In ${metres(s.next.distance)}: ${markerLabel(s.next.marker)}` : '';
  if (s.justLeft) navigator.vibrate?.([200, 100, 200]);
}

function stopRetracing() {
  if (!guide) return;
  guideSource.stop();
  guide = null;
  $('detail-view').hidden = false;
  $('retrace-view').hidden = true;
  map.setPosition(recorder.state === 'recording' ? recorder.lastFix : null);
  updateWakeLock();
}

on('retrace', () => startRetracing(false));
on('reverse', () => startRetracing(!guide.reverse));
on('retrace-stop', () => { stopRetracing(); map.fit(open.track.bounds); });

// --- Navigation ------------------------------------------------------------

function show(next) {
  if (screen === 'detail' && next !== 'detail') closeDetail();
  screen = next;
  for (const name of ['record', 'routes', 'detail']) $(`screen-${name}`).hidden = name !== next;
  for (const tab of document.querySelectorAll('nav button')) {
    const current = tab.dataset.screen === (next === 'detail' ? 'routes' : next);
    if (current) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
  }
  $('panel').scrollTop = 0;
  if (next === 'routes') loadRoutes().catch((e) => toast(e.message));
}
for (const tab of document.querySelectorAll('nav button')) tab.addEventListener('click', () => show(tab.dataset.screen));

show('record');
renderBuildings();
renderRecorder();
if (onlyTab && await recorder.recover()) {
  map.setPosition(recorder.lastFix);
  toast('Recovered your unfinished journey. Resume it, or stop to save it.', 10);
}
document.documentElement.dataset.ready = 'true';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline support is off:', e.message));
