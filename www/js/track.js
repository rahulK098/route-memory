// Turns raw GPS points into a clean line and an honest distance.
// Raw points are never changed: this only decides what to draw and what to count.
import { distance } from './geo.js';

export const LIMITS = {
  maxAccuracy: 60, // ignore fixes less certain than this (metres)
  maxSpeed: 70, // ignore jumps faster than this (metres/second, about 250 km/h)
  minStep: 5, // movement smaller than this is treated as GPS jitter (metres)
  maxStep: 25, // upper bound on that jitter limit when accuracy is poor (metres)
  gapSeconds: 30, // no fix for this long, and...
  gapMetres: 50, // ...moved at least this far: the path in between is unknown
};

export class Track {
  parts = []; // each part is a list of points joined by a solid line
  gaps = []; // stretches where recording was on but GPS was silent
  distance = 0;
  ignored = 0;
  #segment = null;
  #anchor = null; // last point that counted as real movement
  #last = null; // last usable point
  #hasTail = false; // the part ends with a provisional "you are here" point

  static from(points) {
    const track = new Track();
    for (const point of points) track.add(point);
    return track;
  }

  // Returns false when the point was too unreliable to use.
  add(point) {
    if (point.accuracy != null && point.accuracy > LIMITS.maxAccuracy) {
      this.ignored++;
      return false;
    }
    if (point.segment !== this.#segment) {
      this.#segment = point.segment;
      this.#begin(point);
      return true;
    }
    const moved = distance(this.#last, point);
    const seconds = (point.timestamp - this.#last.timestamp) / 1000;
    // Imported files may have no times; the time-based checks are then skipped.
    if (Number.isFinite(seconds) && point.timestamp != null && this.#last.timestamp != null) {
      if (moved / Math.max(seconds, 1) > LIMITS.maxSpeed) {
        this.ignored++;
        return false;
      }
      if (seconds > LIMITS.gapSeconds && moved > LIMITS.gapMetres) {
        this.gaps.push({ from: this.#last, to: point, seconds });
        this.#begin(point);
        return true;
      }
    }
    const part = this.parts.at(-1);
    if (this.#hasTail) part.pop();
    const step = Math.min(LIMITS.maxStep, Math.max(LIMITS.minStep, point.accuracy ?? 0));
    const fromAnchor = distance(this.#anchor, point);
    this.#hasTail = fromAnchor < step;
    if (!this.#hasTail) {
      this.distance += fromAnchor;
      this.#anchor = point;
    }
    part.push(point);
    this.#last = point;
    return true;
  }

  #begin(point) {
    this.parts.push([point]);
    this.#anchor = this.#last = point;
    this.#hasTail = false;
  }

  get start() { return this.parts[0]?.[0] ?? null; }
  get end() { return this.#last; }

  // [west, south, east, north]
  get bounds() {
    if (!this.parts.length) return null;
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of this.parts.flat()) {
      b[0] = Math.min(b[0], p.longitude);
      b[1] = Math.min(b[1], p.latitude);
      b[2] = Math.max(b[2], p.longitude);
      b[3] = Math.max(b[3], p.latitude);
    }
    return b;
  }
}
