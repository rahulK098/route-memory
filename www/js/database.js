// IndexedDB storage. Route details and GPS points live in separate stores, so the
// route list loads without reading any coordinates, and each point is saved alone.
const request = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const finished = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Storage transaction failed'));
});
const pointsOf = (routeId) => IDBKeyRange.bound([routeId, 0], [routeId, Infinity]);

export class Database {
  #db;

  static async open(name = 'route-memory') {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('routes', { keyPath: 'id' });
      r.result.createObjectStore('points', { keyPath: ['routeId', 'seq'] });
      r.result.createObjectStore('markers', { keyPath: 'id' }).createIndex('routeId', 'routeId');
    };
    const database = new Database();
    database.#db = await request(r);
    // Let a newer version of the app in another tab upgrade the database.
    database.#db.onversionchange = () => database.#db.close();
    return database;
  }

  #store(name) { return this.#db.transaction(name).objectStore(name); }

  async #write(stores, work) {
    const tx = this.#db.transaction(stores, 'readwrite');
    const done = finished(tx);
    work(tx);
    await done;
  }

  routes() { return request(this.#store('routes').getAll()); }
  route(id) { return request(this.#store('routes').get(id)); }
  points(id) { return request(this.#store('points').getAll(pointsOf(id))); }
  markers(id) { return request(this.#store('markers').index('routeId').getAll(id)); }

  putRoute(route) { return this.#write(['routes'], (tx) => tx.objectStore('routes').put(route)); }
  putMarker(marker) { return this.#write(['markers'], (tx) => tx.objectStore('markers').put(marker)); }
  deleteMarker(id) { return this.#write(['markers'], (tx) => tx.objectStore('markers').delete(id)); }

  addPoints(points) {
    return this.#write(['points'], (tx) => {
      for (const p of points) tx.objectStore('points').put(p);
    });
  }

  // Saves a whole journey, or nothing at all.
  putJourney({ route, points, markers }) {
    return this.#write(['routes', 'points', 'markers'], (tx) => {
      tx.objectStore('routes').put(route);
      for (const p of points) tx.objectStore('points').put(p);
      for (const m of markers) tx.objectStore('markers').put(m);
    });
  }

  deleteJourney(id) {
    return this.#write(['routes', 'points', 'markers'], (tx) => {
      tx.objectStore('routes').delete(id);
      tx.objectStore('points').delete(pointsOf(id));
      const markers = tx.objectStore('markers');
      markers.index('routeId').getAllKeys(id).onsuccess = (e) => {
        for (const key of e.target.result) markers.delete(key);
      };
    });
  }
}
