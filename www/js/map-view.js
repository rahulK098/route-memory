// Everything drawn on the map. The rest of the app never touches MapLibre directly,
// so the map provider can be replaced by rewriting this one file.
import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { offset } from './geo.js';
import { markerLabel } from './transfer.js';

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const OVERTURE = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com';
const EMPTY = { type: 'FeatureCollection', features: [] };
const COLORS = { live: '#d6246e', route: '#d6246e', overlay: '#6d3fc0', building: '#b4690e' };
export const BUILDING_ZOOM = 14;

const lngLat = (p) => [p.longitude, p.latitude];
const line = (points, kind) => ({
  type: 'Feature', properties: { kind }, geometry: { type: 'LineString', coordinates: points.map(lngLat) },
});

function trackFeatures(track) {
  return [
    ...track.parts.filter((p) => p.length > 1).map((p) => line(p, 'path')),
    ...track.gaps.map((g) => line([g.from, g.to], 'gap')),
  ];
}

// A 12 m square, turned to match the street. It marks "something is here", no more.
function buildingFeature(m) {
  const turn = m.heading ?? 0;
  const corners = [45, 135, 225, 315, 45].map((angle) => offset(m, turn + angle, 8.5));
  return { type: 'Feature', properties: { kind: 'building' }, geometry: { type: 'Polygon', coordinates: [corners.map(lngLat)] } };
}

const collection = (features) => ({ type: 'FeatureCollection', features });

export class MapView extends EventTarget {
  #map;
  #data = { overlays: EMPTY, route: EMPTY, live: EMPTY, accuracy: EMPTY };
  #pins = { route: { key: '', list: [] }, live: { key: '', list: [] } };
  #me = null;
  #buildings = { on: true, url: null };
  #padding = () => ({});
  #offline = false;
  following = true;

  static async create(container, { view, padding, buildings }) {
    const self = new MapView();
    self.#padding = padding;
    self.#buildings.on = buildings;
    const base = await self.#loadBase();
    const protocol = new window.pmtiles.Protocol({ metadata: true }); // metadata carries the required credits;
    maplibregl.addProtocol('pmtiles', protocol.tile);
    self.#map = new maplibregl.Map({
      container, style: self.#compose(base), center: view.center, zoom: view.zoom,
      attributionControl: false, maxPitch: 0, dragRotate: false, pitchWithRotate: false,
    });
    const map = self.#map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 90 }), 'top-left');
    map.on('style.load', () => {
      for (const id of Object.keys(self.#data)) map.getSource(`rm-${id}`)?.setData(self.#data[id]);
      self.#drawBuildings();
    });
    map.on('dragstart', () => self.#setFollowing(false));
    map.on('moveend', () => self.dispatchEvent(new Event('view')));
    map.on('error', (e) => console.warn('Map:', e.error?.message ?? e));
    self.#findBuildings();
    window.addEventListener('online', () => self.#reconnect());
    return self;
  }

  get view() { return { center: this.#map.getCenter().toArray(), zoom: this.#map.getZoom() }; }
  get offline() { return this.#offline; }

  async #loadBase() {
    try {
      const response = await fetch(STYLE, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.#offline = false;
      return await response.json();
    } catch (error) {
      console.warn('Base map unavailable:', error.message);
      this.#offline = true; // routes still draw, on a plain background
      return { version: 8, sources: {}, layers: [{ id: 'plain', type: 'background', paint: { 'background-color': '#eceae4' } }] };
    }
  }

  async #reconnect() {
    if (this.#offline) {
      const base = await this.#loadBase();
      if (!this.#offline) this.#map.setStyle(this.#compose(base), { diff: false });
      this.dispatchEvent(new Event('view'));
    }
    if (!this.#buildings.url) this.#findBuildings();
  }

  // Our layers go on top of whatever the base map provides.
  #compose(base) {
    const sources = { ...base.sources };
    for (const id of Object.keys(this.#data)) sources[`rm-${id}`] = { type: 'geojson', data: this.#data[id] };
    const round = { 'line-cap': 'round', 'line-join': 'round' };
    const path = ['==', ['get', 'kind'], 'path'];
    const gap = ['==', ['get', 'kind'], 'gap'];
    const lines = (id, width) => [
      { id: `rm-${id}-casing`, type: 'line', source: `rm-${id}`, filter: path, layout: round, paint: { 'line-color': '#fff', 'line-width': width + 4, 'line-opacity': 0.9 } },
      { id: `rm-${id}-line`, type: 'line', source: `rm-${id}`, filter: path, layout: round, paint: { 'line-color': COLORS[id === 'overlays' ? 'overlay' : id], 'line-width': width } },
      { id: `rm-${id}-gap`, type: 'line', source: `rm-${id}`, filter: gap, paint: { 'line-color': COLORS[id === 'overlays' ? 'overlay' : id], 'line-width': 2, 'line-dasharray': [2, 2], 'line-opacity': 0.8 } },
    ];
    const guesses = (id) => [
      { id: `rm-${id}-guess`, type: 'fill', source: `rm-${id}`, filter: ['==', ['get', 'kind'], 'building'], paint: { 'fill-color': COLORS.building, 'fill-opacity': 0.3 } },
      { id: `rm-${id}-guess-edge`, type: 'line', source: `rm-${id}`, filter: ['==', ['get', 'kind'], 'building'], paint: { 'line-color': COLORS.building, 'line-width': 1.5, 'line-dasharray': [2, 1.5] } },
    ];
    return {
      ...base, sources,
      layers: [...base.layers, ...lines('overlays', 3.5), ...guesses('route'), ...lines('route', 5), ...guesses('live'), ...lines('live', 5),
        { id: 'rm-accuracy', type: 'fill', source: 'rm-accuracy', paint: { 'fill-color': '#1769e0', 'fill-opacity': 0.13 } }],
    };
  }

  #set(id, features) {
    this.#data[id] = collection(features);
    this.#map.getSource(`rm-${id}`)?.setData(this.#data[id]);
  }

  // --- Buildings -----------------------------------------------------------

  // Overture publishes monthly and removes old releases, so ask which is newest.
  async #findBuildings() {
    const remembered = localStorage.getItem('buildings-release');
    let release = remembered;
    try {
      const response = await fetch(`${OVERTURE}/?list-type=2&prefix=tiles/&delimiter=/`, { signal: AbortSignal.timeout(8000) });
      const names = [...(await response.text()).matchAll(/<Prefix>tiles\/(\d{4}-\d{2}-\d{2}\.\d+)\/<\/Prefix>/g)].map((m) => m[1]);
      release = names.sort().at(-1) ?? remembered;
      if (release) localStorage.setItem('buildings-release', release);
    } catch (error) {
      console.warn('Could not look up building data:', error.message);
    }
    if (!release) return;
    this.#buildings.url = `pmtiles://${OVERTURE}/tiles/${release}/buildings.pmtiles`;
    this.#drawBuildings();
  }

  setBuildings(on) {
    this.#buildings.on = on;
    this.#drawBuildings();
  }

  #drawBuildings() {
    const map = this.#map;
    const { on, url } = this.#buildings;
    if (!map?.getLayer('rm-accuracy')) return; // the style is still loading
    if (on && url && !map.getSource('overture')) {
      const before = map.getStyle().layers.find((l) => l.type === 'symbol' || l.id.startsWith('rm-')).id;
      map.addSource('overture', { type: 'vector', url });
      map.addLayer({
        id: 'overture-buildings', type: 'fill', source: 'overture', 'source-layer': 'building', minzoom: BUILDING_ZOOM,
        paint: { 'fill-color': '#cdbfa9', 'fill-outline-color': '#93816a', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 16, 0.9] },
      }, before);
    }
    const ours = Boolean(map.getLayer('overture-buildings'));
    if (ours) map.setLayoutProperty('overture-buildings', 'visibility', on ? 'visible' : 'none');
    // Hide the base map's own buildings while ours are shown, or both would be drawn.
    for (const layer of map.getStyle().layers) {
      if (layer['source-layer'] === 'building' && layer.source !== 'overture') {
        map.setLayoutProperty(layer.id, 'visibility', on && ours ? 'none' : 'visible');
      }
    }
  }

  // --- Routes --------------------------------------------------------------

  #pin(className, position, label) {
    const el = document.createElement('div');
    el.className = `pin ${className}`;
    if (label) {
      const text = document.createElement('span');
      text.textContent = label;
      el.append(text);
    }
    return new maplibregl.Marker({ element: el }).setLngLat(position).addTo(this.#map);
  }

  #draw(id, track, markers, { ends }) {
    this.#set(id, [...(track ? trackFeatures(track) : []), ...markers.filter((m) => m.type === 'building').map(buildingFeature)]);
    const wanted = markers.filter((m) => m.type !== 'building').map((m) => ['note', lngLat(m), markerLabel(m)]);
    if (track?.start) wanted.push(['start', lngLat(track.start), 'Start']);
    if (ends && track?.end) wanted.push(['end', lngLat(track.end), 'End']);
    // This runs on every GPS fix, but pins rarely change, so leave them alone if not.
    const key = JSON.stringify(wanted);
    if (key === this.#pins[id].key) return;
    this.#pins[id].list.forEach((p) => p.remove());
    this.#pins[id] = { key, list: wanted.map((w) => this.#pin(...w)) };
  }

  setLive(track, markers = []) { this.#draw('live', track, markers, { ends: false }); }
  setRoute(track, markers = []) { this.#draw('route', track, markers, { ends: true }); }
  setOverlays(tracks) { this.#set('overlays', tracks.flatMap(trackFeatures)); }

  setPosition(fix) {
    if (!fix) {
      this.#me?.remove();
      this.#me = null;
      this.#set('accuracy', []);
      return;
    }
    if (!this.#me) this.#me = this.#pin('me', lngLat(fix));
    this.#me.setLngLat(lngLat(fix));
    const ring = Array.from({ length: 49 }, (_, i) => lngLat(offset(fix, i * 7.5, fix.accuracy ?? 0)));
    this.#set('accuracy', [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }]);
    if (this.following) this.#center(fix);
  }

  #center(fix) {
    this.#map.easeTo({ center: lngLat(fix), zoom: Math.max(this.#map.getZoom(), 16), padding: this.#padding(), duration: 500 });
  }

  follow(fix) {
    this.#setFollowing(true);
    if (fix) this.#center(fix);
  }

  #setFollowing(on) {
    this.following = on;
    this.dispatchEvent(new Event('view'));
  }

  fit([west, south, east, north]) {
    this.#setFollowing(false);
    const p = this.#padding();
    const padding = { top: (p.top ?? 0) + 50, bottom: (p.bottom ?? 0) + 40, left: (p.left ?? 0) + 40, right: (p.right ?? 0) + 60 };
    // Padding set by easeTo stays on the map and would be added to this one.
    this.#map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    this.#map.fitBounds([[west, south], [east, north]], { padding, maxZoom: 17, duration: 600 });
  }
}
