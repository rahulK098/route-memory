// Where GPS fixes come from. The Android app will supply its own class with the same
// start/stop methods, backed by a background location service.
export class BrowserLocationSource {
  #watch = null;

  start(onFix, onError) {
    this.stop();
    if (!('geolocation' in navigator)) {
      onError({ fatal: true, message: 'This browser does not provide location.' });
      return;
    }
    if (!window.isSecureContext) {
      onError({ fatal: true, message: 'Location only works over HTTPS or on localhost.' });
      return;
    }
    this.#watch = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => onFix({
        latitude: coords.latitude,
        longitude: coords.longitude,
        timestamp: Math.round(timestamp),
        accuracy: coords.accuracy ?? null,
        speed: coords.speed ?? null,
        heading: Number.isFinite(coords.heading) ? coords.heading : null,
        altitude: coords.altitude ?? null,
      }),
      (error) => onError(error.code === error.PERMISSION_DENIED
        ? { fatal: true, message: 'Location permission is blocked. Allow it in your browser settings, then try again.' }
        : { fatal: false, message: 'Waiting for a GPS signal. Points saved so far are safe.' }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  }

  stop() {
    if (this.#watch !== null) navigator.geolocation.clearWatch(this.#watch);
    this.#watch = null;
  }
}
