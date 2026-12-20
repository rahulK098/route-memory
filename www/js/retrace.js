// Follows a saved route: how far along you are, how far off it, and what comes next.
import { bearing, closestOnLine, distance } from './geo.js';

export class Retracer {
  #line; // points in travel order
  #along = [0]; // metres from the start at each point
  #markers;
  #progress = null;
  #onRoute = true;

  constructor(track, markers = [], { reverse = false } = {}) {
    this.#line = track.parts.flat();
    if (reverse) this.#line.reverse();
    for (let i = 1; i < this.#line.length; i++) {
      this.#along.push(this.#along[i - 1] + distance(this.#line[i - 1], this.#line[i]));
    }
    this.#markers = markers.map((m) => ({
      ...m,
      // Walking the other way, a building on the left is now on the right.
      side: reverse && m.side ? { left: 'right', right: 'left' }[m.side] : m.side,
      along: this.#markerPosition(m),
    })).sort((a, b) => a.along - b.along);
  }

  get length() { return this.#along.at(-1); }

  update(fix) {
    // Look near the last position first. Otherwise, where a route crosses itself or
    // returns along the same road, progress would jump between the two passes.
    const limit = Math.max(30, (fix.accuracy ?? 0) * 1.5);
    let hit = this.#progress === null ? null : this.#closest(fix, this.#progress - 60, this.#progress + 250);
    if (!hit || hit.distance > limit) hit = this.#closest(fix);

    // Different limits for leaving and rejoining stop the message flickering.
    const wasOnRoute = this.#onRoute;
    this.#onRoute = hit.distance <= (wasOnRoute ? limit : limit * 0.7);
    if (this.#onRoute) this.#progress = hit.along;

    const remaining = this.length - hit.along;
    const next = this.#markers.find((m) => m.along > hit.along + 5);
    return {
      onRoute: this.#onRoute,
      justLeft: wasOnRoute && !this.#onRoute,
      distanceFromRoute: hit.distance,
      rejoinBearing: bearing(fix, hit.point),
      remaining,
      arrived: this.#onRoute && remaining < 25,
      next: next ? { marker: next, distance: next.along - hit.along } : null,
    };
  }

  #closest(p, from = -Infinity, to = Infinity) {
    if (this.#line.length === 1) {
      return { distance: distance(p, this.#line[0]), point: this.#line[0], along: 0 };
    }
    let best = null;
    for (let i = 1; i < this.#line.length; i++) {
      if (this.#along[i] < from || this.#along[i - 1] > to) continue;
      const hit = closestOnLine(p, this.#line[i - 1], this.#line[i]);
      if (!best || hit.distance < best.distance) {
        best = { ...hit, along: this.#along[i - 1] + hit.t * (this.#along[i] - this.#along[i - 1]) };
      }
    }
    return best;
  }

  // Time places a marker correctly even if the route passes the same spot twice.
  #markerPosition(marker) {
    const timed = this.#line.every((p) => p.timestamp != null) && marker.timestamp != null;
    if (!timed) return this.#closest(marker.observer ?? marker).along;
    let best = 0;
    for (let i = 1; i < this.#line.length; i++) {
      const gap = (j) => Math.abs(this.#line[j].timestamp - marker.timestamp);
      if (gap(i) < gap(best)) best = i;
    }
    return this.#along[best];
  }
}
