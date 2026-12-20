# Route Memory

Record the path you actually travelled, save it, and follow it again later, even where the map shows no road.

Routes stay on your device. There is no account and no server.

## Run it

Needs Node.js.

```
npm install
npm start
```

Open http://localhost:8080.

### On a phone

Phones only share location with HTTPS pages. Choose one:

- **Same Wi-Fi:** run `npm run https` and open the `https://` address it prints. The phone warns about the certificate once; accept it. This needs OpenSSL, which comes with Git for Windows.
- **Port forwarding:** forward `localhost:8080` with a tool that gives you an HTTPS address.
- **Hosting:** upload the `www` folder to any HTTPS static host.

**Keep the screen on while recording.** Browsers stop GPS when the phone locks or you switch apps. The app holds the screen awake and marks any stretch it missed as a gap, but only a native app can record from your pocket.

## What it does

- Records with pause and resume. Each GPS point is saved as it arrives, so a crash or refresh does not lose the journey.
- Shows building outlines from [Overture Maps](https://overturemaps.org), which includes many buildings missing from OpenStreetMap in India.
- Lets you add notes ("turn left at the blue temple") and mark a building on your left or right.
- Retraces a saved route in either direction, and warns you when you leave it.
- Exports GPX and GeoJSON, imports both, and backs up everything to one file.
- Opens without internet. Map areas you have already viewed usually still show; building outlines need a connection.

## Good to know

- **Back up regularly.** Routes live in browser storage, which is erased if you clear site data.
- **The line is as accurate as your GPS**, often 5 to 10 m. All raw points are kept. Fixes worse than 60 m and impossible jumps are left out of the drawn line and the distance.
- **Buildings use data**: roughly 0.6 MB for each 2 km square of dense city. The building button turns them off.
- **Buildings you mark are estimates**, placed 15 m to your side and drawn with a dashed edge.
- **Privacy:** the map and building hosts can see which area you are viewing, as with any online map. They never receive your recorded routes.

## Code

| File in `www/js` | Job |
|---|---|
| `app.js` | Screens and buttons |
| `recorder.js` | Recording, pausing, saving and crash recovery |
| `location-source.js` | Where GPS fixes come from; the Android app will replace this |
| `track.js` | Filters GPS noise, finds gaps and measures distance |
| `retrace.js` | Following a saved route |
| `map-view.js` | All map drawing; the only file that knows about MapLibre |
| `database.js` | IndexedDB storage |
| `transfer.js` | Import, export and backup |

```
npm test               # logic tests
npm run test:browser   # full run in Chrome with a simulated GPS walk
```

## Differences from requirements.md

- MapLibre replaces Leaflet, because it can draw the building data directly.
- OpenFreeMap replaces OpenStreetMap's own tile server, which forbids offline use.
- Retracing moved forward from Phase 3.
- Added GPX, import, backup, notes and buildings.

## Next

1. Test on a real journey, screen on and then locked.
2. Wrap as an Android app with background GPS (needs a JDK and the Android SDK).
3. Try camera-based building detection for places the data misses.
