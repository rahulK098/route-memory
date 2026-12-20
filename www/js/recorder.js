// Records one journey. Every fix is written to storage as it arrives, so a crash,
// refresh or flat battery loses at most the last moment.
//
// Events: "change" (state or track changed), "problem" ({ message }).
import { Track } from './track.js';
import { bearing, distance, offset } from './geo.js';

const problem = (message) => Object.assign(new Event('problem'), { message });

export function activeSeconds(route, now = Date.now()) {
  return route.segments.reduce((sum, s) => sum + Math.max(0, (s.end ?? now) - s.start), 0) / 1000;
}

export class Recorder extends EventTarget {
  state = 'idle'; // idle | recording | paused
  route = null;
  track = new Track();
  markers = [];
  lastFix = null;
  weakSignal = false;
  #db; #source; #now;
  #seq = 0;
  #unsaved = [];
  #writing = Promise.resolve();

  constructor({ db, source, now = () => Date.now() }) {
    super();
    this.#db = db;
    this.#source = source;
    this.#now = now;
  }

  get elapsed() { return this.route ? activeSeconds(this.route, this.#now()) : 0; }

  async start() {
    if (this.state !== 'idle') return;
    const now = this.#now();
    this.#reset();
    this.route = {
      id: crypto.randomUUID(), name: '', status: 'recording',
      startTime: now, endTime: null, createdAt: now,
      durationSeconds: 0, distanceMeters: 0, segments: [{ start: now, end: null }],
    };
    this.state = 'recording';
    try {
      await this.#db.putRoute(this.route);
    } catch (error) {
      this.#reset();
      this.#changed();
      throw error;
    }
    this.#listen();
    this.#changed();
  }

  async pause() {
    if (this.state !== 'recording') return;
    this.#source.stop();
    this.state = 'paused';
    this.route.segments.at(-1).end = this.#now();
    this.route.status = 'paused';
    this.#changed();
    await this.#flush();
    await this.#db.putRoute(this.route);
  }

  async resume() {
    if (this.state !== 'paused') return;
    this.state = 'recording';
    this.route.segments.push({ start: this.#now(), end: null });
    this.route.status = 'recording';
    this.#changed();
    await this.#db.putRoute(this.route);
    if (this.state === 'recording') this.#listen();
  }

  async save(name) {
    const clean = name.trim();
    if (!clean) throw new Error('Give this journey a name.');
    if (!this.track.parts.length) throw new Error('No usable GPS points were recorded.');
    await this.pause();
    await this.#flush();
    if (this.#unsaved.length) throw new Error('Some points could not be saved. Free up storage and try again.');
    const saved = { ...this.route, name: clean, status: 'completed', ...summary(this.route, this.track) };
    await this.#db.putRoute(saved);
    this.#reset();
    this.#changed();
    return saved;
  }

  async discard() {
    if (!this.route) return;
    this.#source.stop();
    this.state = 'paused';
    this.#unsaved = [];
    await this.#writing;
    await this.#db.deleteJourney(this.route.id);
    this.#reset();
    this.#changed();
  }

  // Picks up a journey that was interrupted. It comes back paused, because we do not
  // know what happened while the app was closed.
  async recover() {
    const open = (await this.#db.routes()).filter((r) => r.status !== 'completed')
      .sort((a, b) => b.startTime - a.startTime)[0];
    if (!open) return false;
    const points = await this.#db.points(open.id);
    this.#reset();
    this.route = open;
    this.track = Track.from(points);
    this.markers = await this.#db.markers(open.id);
    this.lastFix = points.at(-1) ?? null;
    this.#seq = (points.at(-1)?.seq ?? -1) + 1;
    const segment = open.segments.at(-1);
    if (segment.end === null) segment.end = Math.max(segment.start, points.at(-1)?.timestamp ?? segment.start);
    open.status = this.state = 'paused';
    await this.#db.putRoute(open);
    this.#changed();
    return true;
  }

  async addNote(text) {
    return this.#addMarker({ type: 'note', text, ...place(this.#position()) });
  }

  // The user says "there is a building on my left/right". Its position is a guess,
  // and is stored as one, with where they stood when they said it.
  async addBuilding(side) {
    const from = this.#position();
    const heading = this.heading;
    if (heading === null) throw new Error('Walk a few metres first, so the app knows which way you are facing.');
    const turn = side === 'left' ? -90 : 90;
    return this.#addMarker({
      type: 'building', text: '', side, heading,
      ...offset(from, heading + turn, 15),
      observer: place(from), source: 'manual', confidence: 'low',
    });
  }

  get heading() {
    if (this.lastFix?.heading != null && this.lastFix.speed > 0.7) return this.lastFix.heading;
    const part = this.track.parts.at(-1) ?? [];
    const end = part.at(-1);
    for (let i = part.length - 2; i >= 0; i--) {
      if (distance(part[i], end) >= 5) return bearing(part[i], end);
    }
    return null;
  }

  #position() {
    const position = this.track.end;
    if (!position) throw new Error('Waiting for a GPS position first.');
    return position;
  }

  async #addMarker(fields) {
    const marker = { id: crypto.randomUUID(), routeId: this.route.id, timestamp: this.#now(), ...fields };
    await this.#db.putMarker(marker);
    this.markers.push(marker);
    this.#changed();
    return marker;
  }

  #listen() {
    this.#source.start((fix) => this.#onFix(fix), (error) => this.#onError(error));
  }

  #onFix(fix) {
    if (this.state !== 'recording') return;
    const point = { routeId: this.route.id, seq: this.#seq++, segment: this.route.segments.length - 1, ...fix };
    this.lastFix = point;
    this.weakSignal = !this.track.add(point);
    this.#unsaved.push(point); // raw points are kept even when the line ignores them
    this.#flush();
    this.#changed();
  }

  #onError({ fatal, message }) {
    if (this.state !== 'recording') return;
    this.dispatchEvent(problem(message));
    if (fatal) this.pause().catch((error) => this.dispatchEvent(problem(error.message)));
  }

  // Points that fail to save stay queued and are retried with the next one.
  #flush() {
    this.#writing = this.#writing.then(async () => {
      const batch = this.#unsaved.slice();
      if (!batch.length) return;
      try {
        await this.#db.addPoints(batch);
        this.#unsaved.splice(0, batch.length);
      } catch {
        this.dispatchEvent(problem('Could not save the latest points. Is your device storage full?'));
      }
    });
    return this.#writing;
  }

  #reset() {
    this.state = 'idle';
    this.route = null;
    this.track = new Track();
    this.markers = [];
    this.lastFix = null;
    this.weakSignal = false;
    this.#seq = 0;
    this.#unsaved = [];
  }

  #changed() { this.dispatchEvent(new Event('change')); }
}

const place = ({ latitude, longitude }) => ({ latitude, longitude });

export function summary(route, track) {
  return {
    endTime: route.segments.at(-1).end,
    durationSeconds: Math.round(activeSeconds(route, route.segments.at(-1).end)),
    distanceMeters: Math.round(track.distance),
    gapCount: track.gaps.length,
    bounds: track.bounds,
  };
}
