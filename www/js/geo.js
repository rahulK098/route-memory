// Geometry on latitude/longitude. Distances in metres, bearings in degrees.
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function distance(a, b) {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(a, b) {
  const dLon = rad(b.longitude - a.longitude);
  const la = rad(a.latitude);
  const lb = rad(b.latitude);
  const y = Math.sin(dLon) * Math.cos(lb);
  const x = Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dLon);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function offset(from, bearingDeg, metres) {
  const d = metres / R;
  const b = rad(bearingDeg);
  const la = rad(from.latitude);
  const lat = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lon = rad(from.longitude)
    + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat));
  return { latitude: deg(lat), longitude: deg(lon) };
}

// Closest place to p on the straight line a-b. `t` runs from 0 (at a) to 1 (at b).
export function closestOnLine(p, a, b) {
  const scale = Math.cos(rad(p.latitude));
  const bx = (b.longitude - a.longitude) * scale;
  const by = b.latitude - a.latitude;
  const px = (p.longitude - a.longitude) * scale;
  const py = p.latitude - a.latitude;
  const len = bx * bx + by * by;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len));
  const point = {
    latitude: a.latitude + (b.latitude - a.latitude) * t,
    longitude: a.longitude + (b.longitude - a.longitude) * t,
  };
  return { t, point, distance: distance(p, point) };
}

export function compassWord(bearingDeg) {
  const words = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return words[Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8];
}
