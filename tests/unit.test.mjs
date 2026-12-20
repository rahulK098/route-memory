import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bearing, closestOnLine, compassWord, distance, offset } from '../www/js/geo.js';
import { Track } from '../www/js/track.js';
import { Database } from '../www/js/database.js';
import { Recorder } from '../www/js/recorder.js';
import { Retracer } from '../www/js/retrace.js';
import { fileName, parseFile, toBackup, toGeoJSON, toGPX } from '../www/js/transfer.js';

const HOME = { latitude: 28.6129, longitude: 77.2295 };
const T0 = Date.UTC(2026, 11, 16, 7, 30);
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
const at = (metresEast, seconds, extra = {}) => ({
  ...offset(HOME, 90, metresEast), timestamp: T0 + seconds * 1000, accuracy: 5, segment: 0, ...extra,
});

class FakeSource {
  active = false;
  start(onFix, onError) { this.active = true; this.fix = onFix; this.error = onError; }
  stop() { this.active = false; }
}
let databases = 0;
async function setup() {
  const db = await Database.open(`test-${databases++}`);
  const source = new FakeSource();
  const clock = { now: T0 };
  const make = (s = source) => new Recorder({ db, source: s, now: () => clock.now });
  const walk = (from, to, startSecond, extra) => {
    for (let m = from, s = startSecond; m <= to; m += 10, s += 5) {
      const { segment, ...fix } = at(m, s, extra);
      clock.now = fix.timestamp;
      source.fix(fix);
    }
  };
  return { db, source, clock, make, walk };
}

test('geometry', () => {
  near(distance(HOME, offset(HOME, 37, 1000)), 1000, 0.01);
  near(bearing(HOME, offset(HOME, 37, 1000)), 37, 0.01);
  near(closestOnLine(offset(at(50, 0), 0, 20), at(0, 0), at(100, 0)).distance, 20, 0.1);
  assert.equal(compassWord(44), 'north-east');
  assert.equal(compassWord(359), 'north');
});

test('standing still does not add distance', () => {
  const points = Array.from({ length: 600 }, (_, i) => ({
    ...offset(HOME, (i * 137) % 360, (i * 7) % 5), timestamp: T0 + i * 1000, accuracy: 10, segment: 0,
  }));
  assert.equal(Track.from(points).distance, 0);
});

test('a straight walk is measured closely', () => {
  near(Track.from(Array.from({ length: 101 }, (_, i) => at(i * 10, i * 7))).distance, 1000, 1);
});

test('bad fixes and impossible jumps are ignored', () => {
  const track = Track.from([at(0, 0), at(10, 5), at(5000, 10), at(400, 12, { accuracy: 900 }), at(20, 15)]);
  near(track.distance, 20, 0.1);
  assert.equal(track.ignored, 2);
});

test('silence while moving becomes a gap, silence while still does not', () => {
  const moved = Track.from([at(0, 0), at(10, 5), at(600, 125), at(610, 130)]);
  assert.equal(moved.gaps.length, 1);
  assert.equal(moved.parts.length, 2);
  near(moved.distance, 20, 0.1);
  assert.equal(Track.from([at(0, 0), at(10, 5), at(15, 600), at(25, 605)]).gaps.length, 0);
});

test('record, pause, resume and save', async () => {
  const { db, source, clock, make, walk } = await setup();
  const recorder = make();
  await recorder.start();
  walk(0, 100, 0);
  await recorder.pause();
  assert.equal(source.active, false);
  source.fix(at(300, 60)); // must be ignored while paused
  clock.now = T0 + 600_000;
  await recorder.resume();
  walk(500, 600, 600);
  await assert.rejects(recorder.save('   '), /name/);
  const saved = await recorder.save(' Market shortcut ');
  assert.equal(recorder.state, 'idle');
  const route = await db.route(saved.id);
  assert.equal(route.name, 'Market shortcut');
  assert.equal(route.status, 'completed');
  near(route.distanceMeters, 200, 1); // the 400 m travelled while paused is not counted
  assert.equal(route.durationSeconds, 100);
  const points = await db.points(saved.id);
  assert.equal(points.length, 22);
  assert.equal(Track.from(points).parts.length, 2);
});

test('an interrupted journey is recovered and can continue', async () => {
  const { db, clock, make, walk } = await setup();
  const first = make();
  await first.start();
  walk(0, 100, 0);
  await first.addNote('Blue temple');
  await new Promise((r) => setTimeout(r, 50)); // the app dies here without pausing
  clock.now = T0 + 3_600_000;

  const second = make();
  assert.equal(await second.recover(), true);
  assert.equal(second.state, 'paused');
  near(second.track.distance, 100, 1);
  assert.equal(second.elapsed, 50); // the hour while closed is not counted
  assert.equal(second.markers[0].text, 'Blue temple');
  await second.resume();
  walk(200, 250, 3600);
  const saved = await second.save('Recovered');
  const points = await db.points(saved.id);
  assert.equal(points.length, 17);
  assert.equal(new Set(points.map((p) => p.seq)).size, 17);
  assert.equal(await make().recover(), false);
});

test('a failed write is kept and retried', async () => {
  const { db, make, walk } = await setup();
  const recorder = make();
  const problems = [];
  recorder.addEventListener('problem', (e) => problems.push(e.message));
  await recorder.start();
  const real = db.addPoints;
  db.addPoints = () => Promise.reject(new Error('full'));
  walk(0, 30, 0);
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(problems.length);
  await assert.rejects(recorder.save('Nope'), /could not be saved/);
  db.addPoints = real;
  const saved = await recorder.save('Saved');
  assert.equal((await db.points(saved.id)).length, 4);
});

test('blocked permission pauses; weak signal does not', async () => {
  const { source, make } = await setup();
  const recorder = make();
  await recorder.start();
  source.error({ fatal: false, message: 'weak' });
  assert.equal(recorder.state, 'recording');
  source.error({ fatal: true, message: 'blocked' });
  assert.equal(recorder.state, 'paused');
});

test('discard removes everything', async () => {
  const { db, make, walk } = await setup();
  const recorder = make();
  await recorder.start();
  const { id } = recorder.route;
  walk(0, 50, 0);
  await recorder.addNote('x');
  await recorder.discard();
  assert.deepEqual([await db.route(id), await db.points(id), await db.markers(id)], [undefined, [], []]);
});

test('a building is placed on the correct side', async () => {
  const { make, walk } = await setup();
  const recorder = make();
  await recorder.start();
  await assert.rejects(recorder.addBuilding('left'), /GPS/);
  walk(0, 50, 0); // heading east, so left is north
  const left = await recorder.addBuilding('left');
  near(bearing(recorder.track.end, left), 0, 1);
  near(distance(recorder.track.end, left), 15, 0.1);
  assert.equal(left.confidence, 'low');
});

test('retrace: progress, leaving, rejoining, arriving', () => {
  const track = Track.from(Array.from({ length: 51 }, (_, i) => at(i * 10, i * 5)));
  const notes = [{ type: 'note', text: 'Temple', ...offset(HOME, 90, 300), timestamp: T0 + 150_000 }];
  const guide = new Retracer(track, notes);
  let s = guide.update(at(100, 0));
  near(s.remaining, 400, 1);
  near(s.next.distance, 200, 1);
  s = guide.update({ ...offset(at(150, 0), 0, 60), accuracy: 5 });
  assert.equal(s.justLeft, true);
  near(s.distanceFromRoute, 60, 0.5);
  assert.equal(compassWord(s.rejoinBearing), 'south');
  s = guide.update({ ...offset(at(150, 0), 0, 25), accuracy: 5 });
  assert.equal(s.onRoute, false); // close, but not yet close enough to rejoin
  assert.equal(guide.update(at(160, 0)).onRoute, true);
  assert.equal(guide.update(at(495, 0)).onRoute, true);
  assert.equal(new Retracer(track).update(at(490, 0)).arrived, true);
});

test('retrace: out-and-back keeps its place; reverse flips sides', () => {
  const out = Array.from({ length: 51 }, (_, i) => at(i * 10, i * 5));
  const back = Array.from({ length: 50 }, (_, i) => at(490 - i * 10, 255 + i * 5));
  const guide = new Retracer(Track.from([...out, ...back]));
  near(guide.update(at(10, 0)).remaining, 990, 1);
  near(guide.update(at(200, 0)).remaining, 800, 1);

  const reversed = new Retracer(Track.from(out), [{ type: 'building', side: 'left', ...at(200, 100) }], { reverse: true });
  const s = reversed.update(at(500, 0));
  near(s.remaining, 500, 1);
  near(s.next.distance, 300, 1);
  assert.equal(s.next.marker.side, 'right');
});

test('GeoJSON and backup survive a round trip', async () => {
  const { db, make, walk } = await setup();
  const recorder = make();
  await recorder.start();
  walk(0, 100, 0, { altitude: 53 });
  await recorder.addNote('Tea <stall> & "shop"');
  const route = await recorder.save('Home to Station');
  const journey = { route, points: await db.points(route.id), markers: await db.markers(route.id) };

  const geojson = toGeoJSON(journey);
  near(geojson.features[0].geometry.coordinates[0][0][0], HOME.longitude, 1e-9); // longitude first
  const [again] = parseFile(JSON.stringify(geojson), 'x.geojson');
  assert.notEqual(again.route.id, route.id);
  assert.equal(again.route.name, 'Home to Station');
  assert.equal(again.route.distanceMeters, route.distanceMeters);
  assert.equal(again.points[3].timestamp, journey.points[3].timestamp);
  assert.equal(again.points[3].altitude, 53);

  const [restored] = parseFile(JSON.stringify(toBackup([journey])), 'b.json');
  assert.deepEqual(restored, JSON.parse(JSON.stringify(journey)));
  assert.match(toGPX(journey), /Tea &lt;stall&gt; &amp; &quot;shop&quot;/);
});

test('bad files are refused with a clear message', () => {
  assert.throws(() => parseFile('hello', 'x.txt'), /not a GPX/);
  assert.throws(() => parseFile('{"type":"FeatureCollection","features":[]}', 'x'), /No route/);
  assert.throws(() => parseFile('{"type":"LineString","coordinates":[[500,1],[2,2]]}', 'x'), /not valid/);
  assert.throws(() => parseFile('{"format":"route-memory-backup","version":1,"journeys":[{}]}', 'x'), /damaged/);
  assert.equal(fileName('a/b: c?', 'gpx'), 'a b c.gpx');
});
