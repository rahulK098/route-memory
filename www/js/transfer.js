// Export and import. A "journey" here is { route, points, markers }.
import { Track } from './track.js';
import { summary } from './recorder.js';

const BACKUP = 'route-memory-backup';
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const xml = (text) => String(text)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

export const markerLabel = (m) => m.text || (m.side ? `Building on the ${m.side}` : 'Building');

export function fileName(name, extension) {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return `${safe || 'route'}.${extension}`;
}

function bySegment(points) {
  const segments = new Map();
  for (const p of points) {
    if (!segments.has(p.segment)) segments.set(p.segment, []);
    segments.get(p.segment).push(p);
  }
  return [...segments.values()];
}

export function toGeoJSON({ route, points, markers }) {
  // GeoJSON lines need two or more points. The backup format keeps everything.
  const segments = bySegment(points).filter((s) => s.length > 1);
  const each = (read) => segments.map((s) => s.map(read));
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {
        kind: 'route', name: route.name,
        startTime: iso(route.startTime), endTime: iso(route.endTime),
        durationSeconds: route.durationSeconds, distanceMeters: route.distanceMeters,
        coordTimes: each((p) => iso(p.timestamp)),
        accuracies: each((p) => p.accuracy ?? null),
        speeds: each((p) => p.speed ?? null),
        headings: each((p) => p.heading ?? null),
      },
      geometry: {
        type: 'MultiLineString',
        coordinates: each((p) => [p.longitude, p.latitude, ...(p.altitude == null ? [] : [p.altitude])]),
      },
    }, ...markers.map((m) => ({
      type: 'Feature',
      properties: {
        kind: m.type, name: markerLabel(m), time: iso(m.timestamp),
        ...(m.type === 'building' && { side: m.side, source: m.source, confidence: m.confidence }),
      },
      geometry: { type: 'Point', coordinates: [m.longitude, m.latitude] },
    }))],
  };
}

export function toGPX({ route, points, markers }) {
  const optional = (tag, value) => (value == null ? '' : `<${tag}>${xml(value)}</${tag}>`);
  const waypoint = (m) => `  <wpt lat="${m.latitude}" lon="${m.longitude}">${optional('time', iso(m.timestamp))}<name>${xml(markerLabel(m))}</name><type>${xml(m.type)}</type></wpt>`;
  const trackPoint = (p) => {
    const extra = optional('rm:accuracy', p.accuracy) + optional('rm:speed', p.speed) + optional('rm:heading', p.heading);
    return `      <trkpt lat="${p.latitude}" lon="${p.longitude}">${optional('ele', p.altitude)}${optional('time', iso(p.timestamp))}${extra && `<extensions>${extra}</extensions>`}</trkpt>`;
  };
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Route Memory" xmlns="http://www.topografix.com/GPX/1/1" xmlns:rm="urn:route-memory:1">',
    `  <metadata><name>${xml(route.name)}</name>${optional('time', iso(route.startTime))}</metadata>`,
    ...markers.map(waypoint),
    `  <trk><name>${xml(route.name)}</name>`,
    ...bySegment(points).map((s) => `    <trkseg>\n${s.map(trackPoint).join('\n')}\n    </trkseg>`),
    '  </trk>',
    '</gpx>',
  ].join('\n');
}

export const toBackup = (journeys) => ({ format: BACKUP, version: 1, exportedAt: iso(Date.now()), journeys });

// Reads a backup, GPX or GeoJSON file and returns the journeys inside it.
export function parseFile(text, name) {
  const title = name.replace(/\.[^.]+$/, '');
  if (text.trimStart().startsWith('<')) return [fromGPX(text, title)];
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a GPX, GeoJSON or Route Memory backup file.');
  }
  if (data?.format === BACKUP) return fromBackup(data);
  return [fromGeoJSON(data, title)];
}

const number = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const time = (v) => (v ? number(Date.parse(v)) : null);

function checked(p) {
  const latitude = number(p.latitude);
  const longitude = number(p.longitude);
  if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new Error('This file contains a position that is not valid.');
  }
  return { ...p, latitude, longitude };
}

function fromBackup(data) {
  if (data.version !== 1) throw new Error('This backup was made by a newer version of Route Memory.');
  if (!Array.isArray(data.journeys)) throw new Error('This backup file is damaged.');
  return data.journeys.map(({ route, points, markers }) => {
    if (typeof route?.id !== 'string' || typeof route.name !== 'string' || !Array.isArray(route.segments)
      || !Array.isArray(points) || !Array.isArray(markers)) throw new Error('This backup file is damaged.');
    return {
      route: { ...route, status: 'completed' },
      points: points.map((p, seq) => ({ ...checked(p), routeId: route.id, seq })),
      markers: markers.map((m) => ({ ...checked(m), id: String(m.id), routeId: route.id })),
    };
  });
}

function fromGPX(text, title) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This GPX file is damaged.');
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const value = (node, tag) => all(node, tag)[0]?.textContent.trim() ?? null;
  const position = (node) => ({ latitude: node.getAttribute('lat'), longitude: node.getAttribute('lon') });

  const lines = [...all(doc, 'trkseg').map((s) => all(s, 'trkpt')), ...all(doc, 'rte').map((r) => all(r, 'rtept'))];
  const points = lines.flatMap((line, segment) => line.map((node) => ({
    ...position(node), segment, timestamp: time(value(node, 'time')), altitude: number(value(node, 'ele')),
    accuracy: number(value(node, 'accuracy')), speed: number(value(node, 'speed')), heading: number(value(node, 'heading')),
  })));
  const markers = all(doc, 'wpt').map((node) => ({
    ...position(node), timestamp: time(value(node, 'time')), text: value(node, 'name') || 'Waypoint',
    type: value(node, 'type') === 'building' ? 'building' : 'note',
  }));
  const named = all(doc, 'trk')[0] ?? all(doc, 'rte')[0];
  return build((named && value(named, 'name')) || title, points, markers);
}

function fromGeoJSON(data, title) {
  const features = data?.type === 'FeatureCollection' ? data.features ?? [] : [data];
  const points = [];
  const markers = [];
  let name = null;
  let segment = 0;
  for (const feature of features) {
    const g = feature?.type === 'Feature' ? feature.geometry : feature;
    const props = feature?.properties ?? {};
    if (g?.type === 'Point') {
      markers.push({
        longitude: g.coordinates[0], latitude: g.coordinates[1], timestamp: time(props.time),
        text: String(props.name ?? 'Place'), type: props.kind === 'building' ? 'building' : 'note',
      });
      continue;
    }
    if (g?.type !== 'LineString' && g?.type !== 'MultiLineString') continue;
    name ??= props.name;
    const multi = g.type === 'MultiLineString';
    const lines = multi ? g.coordinates : [g.coordinates];
    const extra = (key, line, i) => (multi ? props[key]?.[line]?.[i] : props[key]?.[i]);
    lines.forEach((line, l) => {
      line.forEach(([longitude, latitude, altitude], i) => points.push({
        longitude, latitude, altitude: number(altitude), segment, timestamp: time(extra('coordTimes', l, i)),
        accuracy: number(extra('accuracies', l, i)), speed: number(extra('speeds', l, i)), heading: number(extra('headings', l, i)),
      }));
      segment++;
    });
  }
  return build(name ? String(name) : title, points, markers);
}

function build(name, rawPoints, rawMarkers) {
  if (!rawPoints.length) throw new Error('No route was found in this file.');
  const id = crypto.randomUUID();
  const points = rawPoints.map((p, seq) => ({ ...checked(p), routeId: id, seq }));
  const track = Track.from(points);
  if (!track.parts.length) throw new Error('No usable route was found in this file.');
  const times = points.map((p) => p.timestamp).filter((t) => t !== null);
  const segments = bySegment(points).map((s) => {
    const t = s.map((p) => p.timestamp).filter((x) => x !== null);
    return { start: t[0] ?? 0, end: t.at(-1) ?? 0 };
  });
  const route = {
    id, name, status: 'completed', imported: true,
    startTime: times[0] ?? Date.now(), createdAt: Date.now(), segments,
  };
  const totals = summary(route, track);
  return {
    route: { ...route, ...totals, endTime: times.at(-1) ?? null },
    points,
    markers: rawMarkers.map((m) => ({ ...checked(m), id: crypto.randomUUID(), routeId: id })),
  };
}
