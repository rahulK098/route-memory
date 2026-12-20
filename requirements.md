# Route Memory
## Software Requirements Specification (SRS) & Product Requirements Document (PRD)

**Version:** 1.0  
**Date:** 16 December 2026  
**Product Type:** Browser-based GPS Route Recording Application  
**Initial Platform:** Web Browser (Desktop and Mobile)  
**Product Status:** MVP / Prototype

---

# 1. Product Overview

## 1.1 Product Vision

Route Memory is a personal GPS journey recording application that allows users to record, save, revisit, and visualize the exact paths they have travelled.

The application uses an existing map provider, such as Google Maps or OpenStreetMap, as its geographical background while maintaining its own independent GPS tracking and route storage system.

The primary purpose is to help users remember routes they have previously travelled, including shortcuts, local roads, village paths, walking trails, and roads that might not be available on conventional mapping platforms.

**The application does not intend to modify, correct, or contribute data to Google's map database.**

Instead, it maintains a separate collection of user-recorded geographical coordinates and displays them as custom overlays on top of an existing map.

## 1.2 Core Concept

The application consists of two independent layers:

1. **Base Map Layer:** Displays geographical information using an existing map provider.
2. **Personal Route Layer:** Displays the actual GPS path recorded by the user.

The personal route layer must work independently of the base map's road network.

For example, if a user travels through an unmapped village shortcut, the application must still record and display that journey using the user's GPS coordinates.

---

# 2. Product Objectives

The primary objectives are:

1. Allow users to start GPS recording whenever they begin a journey.
2. Capture the actual geographical coordinates followed during the journey.
3. Display the recorded path in real time on an interactive map.
4. Allow users to pause, resume, and stop recording.
5. Allow users to save completed journeys with meaningful names.
6. Store recorded journeys locally for future access.
7. Allow users to reopen and visualize previously recorded journeys.
8. Support routes that do not exist in the underlying map dataset.
9. Provide a simple interface for managing and searching saved journeys.
10. Maintain independence between the map provider and the application's route database.

---

# 3. Target Users

The application is intended for individuals who frequently travel and want to remember previously visited routes.

Potential use cases include:

- People who travel through unfamiliar areas.
- People who discover shortcuts while walking or driving.
- Users travelling through rural areas and villages.
- People who frequently visit different customer locations.
- Cyclists and walking enthusiasts.
- Users who want to maintain a personal collection of journeys.

---

# 4. Functional Requirements

## FR-01: GPS Recording

The application must allow users to initiate GPS tracking without requiring a predefined destination.

Requirements:

- Provide a Start Recording button.
- Request browser location permission when necessary.
- Capture the user's current latitude and longitude.
- Continuously collect location updates during an active journey.
- Capture a timestamp for each GPS coordinate.
- Capture GPS accuracy when available.
- Capture speed and heading when available.
- Display the user's current location on the map.
- Draw the travelled path progressively as new coordinates arrive.

**Expected behaviour:** Recording must begin from the user's current location and continue until the user pauses or stops the journey.

## FR-02: Pause and Resume Recording

The application must support temporarily pausing a journey.

Requirements:

- Provide a Pause button while recording.
- Stop collecting new route points while paused.
- Preserve all previously collected coordinates.
- Provide a Resume button.
- Continue collecting coordinates after resuming.
- Preserve the distinction between separate recording segments.

A paused period must not be represented as a continuous travelled path.

## FR-03: Stop and Save Journey

The application must allow users to finish and save a journey.

Requirements:

- Provide a Stop Recording button.
- Stop GPS tracking immediately after confirmation.
- Display journey information before saving.
- Allow the user to enter a route name.
- Save the route and its associated GPS coordinates.
- Save journey start and end timestamps.
- Calculate total journey duration.
- Calculate approximate travelled distance.
- Display a successful save confirmation.

The route name should be mandatory.

Example:

- Home to Office
- Railway Station Shortcut
- Village Market Route
- Morning Walking Route

## FR-04: Live Map Visualization

The application must display an interactive map during recording.

Requirements:

- Display the user's current position.
- Display the recorded route as a polyline.
- Automatically update the route when new GPS points arrive.
- Automatically adjust the map viewport to keep the current location visible.
- Allow users to zoom and pan.
- Support standard map interactions.

The recorded path must be drawn using the actual GPS coordinates captured by the application.

The application must not require the travelled path to exist in the underlying map.

## FR-05: Saved Route Management

The application must provide a My Routes section.

Requirements:

- Display all saved journeys.
- Display route name.
- Display recording date.
- Display total distance.
- Display total duration.
- Allow users to open a saved journey.
- Allow users to rename a journey.
- Allow users to delete a journey after confirmation.

Routes should be ordered by recording date, with the newest routes displayed first.

## FR-06: View Previously Recorded Routes

Users must be able to reopen and visualize previously saved journeys.

Requirements:

- Display the selected route on the map.
- Reconstruct the route using stored GPS coordinates.
- Display the starting and ending locations.
- Display the route name.
- Display journey distance and duration.
- Automatically adjust the map viewport to show the entire journey.
- Allow users to return to the saved routes list.

The application must render the saved route independently of the current map road network.

## FR-07: GPS Coordinate Storage

The application must store the original GPS coordinates collected during recording.

Each coordinate record should contain:

- Latitude
- Longitude
- Timestamp
- GPS accuracy
- Speed (optional)
- Heading (optional)
- Altitude (optional)

The original GPS data must remain available even if the map visualization is improved later.

The application should not replace original GPS coordinates with coordinates returned by a road-matching service.

## FR-08: Route Export

The application should support exporting saved journeys.

Initial supported format:

- GeoJSON

The exported file should contain:

- Route name
- Route metadata
- GPS coordinate sequence
- Recording timestamps where available

This allows users to retain an independent copy of their route data.

---

# 5. Map Integration Requirements

## 5.1 Base Map Provider

The application should support an interchangeable map provider.

Initial implementation:

- Leaflet.js
- OpenStreetMap

Future implementation:

- Google Maps JavaScript API

The map provider should be isolated from the GPS recording and route storage logic.

Changing the map provider must not require changes to the core GPS recording engine or route database.

## 5.2 Personal Route Overlay

The application must render user-recorded paths as a separate map layer.

Requirements:

- Draw GPS coordinates as connected polylines.
- Use a visually distinguishable colour for recorded routes.
- Allow multiple saved routes to be displayed independently.
- Allow users to hide or show route overlays.
- Support routes that do not follow existing roads.
- Preserve the original recorded path without automatically snapping it to roads.

## 5.3 Google Maps Integration Restrictions

The application must:

- Use Google Maps only as a base geographical visualization layer.
- Maintain its own independent route database.
- Never attempt to modify Google's underlying road dataset.
- Never assume that Google Maps contains every recorded route.
- Keep original user-recorded coordinates separate from Google-derived geographical data.
- Follow the applicable Google Maps Platform licensing, attribution, and storage requirements.

Google Maps integration must be optional and must not be a dependency of the GPS recording engine.

---

# 6. Non-Functional Requirements

## NFR-01: Performance

- GPS updates should be reflected on the map without noticeable delay under normal conditions.
- The application should support journeys containing thousands of GPS coordinates.
- Route history should load without requiring all route coordinates to be loaded simultaneously.
- Map rendering should remain responsive during recording.

## NFR-02: Reliability

- The application should preserve recorded data during normal browser refreshes.
- GPS errors must not crash the application.
- Temporary GPS interruptions should not erase previously recorded coordinates.
- The application should clearly communicate GPS permission and availability issues.
- Incomplete recording sessions should be recoverable where possible.

## NFR-03: Privacy

- Location information must remain under the user's control.
- The initial MVP must store route data locally in the browser.
- No GPS coordinates should be transmitted to an external backend.
- Location permission must be explicitly requested.
- Users must be able to delete their saved journeys.
- The application must clearly indicate when recording is active.

## NFR-04: Browser Compatibility

The application should support:

- Google Chrome
- Microsoft Edge
- Firefox
- Safari

Mobile browser support should be prioritized for real-world GPS testing.

GPS functionality requires a secure context (HTTPS or localhost) and explicit location permission.

The initial browser version is not guaranteed to maintain uninterrupted GPS recording when the browser is suspended or the device is locked.

## NFR-05: Offline Capability

The application should support:

- GPS coordinate collection without an active internet connection, subject to device and browser location availability.
- Local route storage.
- Access to previously saved routes.
- Route visualization when the relevant map tiles are available locally or cached.

Offline map availability is dependent on the selected map provider and its tile usage policies.

---

# 7. Technical Architecture

## 7.1 Initial Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5 |
| Styling | CSS3 |
| Application Logic | Vanilla JavaScript |
| Map Rendering | Leaflet.js |
| Initial Map Provider | OpenStreetMap |
| GPS Tracking | Browser Geolocation API |
| Local Database | IndexedDB |
| Route Format | GeoJSON |
| Hosting | HTTPS static hosting |

No backend is required for the initial MVP.

## 7.2 Proposed Project Structure

```text
route-memory/
│
├── index.html
├── css/
│   └── style.css
│
├── js/
│   ├── app.js
│   ├── gps-tracker.js
│   ├── map-manager.js
│   ├── route-manager.js
│   └── database.js
│
├── assets/
│   └── icons/
│
└── README.md
```

## 7.3 Application Architecture

The application should separate its main responsibilities into independent modules:

**GPS Tracker**
- Starts and stops location tracking.
- Collects GPS coordinates.
- Handles pause and resume.
- Maintains recording state.

**Map Manager**
- Initializes the base map.
- Displays current user location.
- Draws route polylines.
- Manages map overlays.

**Route Manager**
- Creates new journeys.
- Calculates journey metadata.
- Saves and retrieves routes.
- Renames and deletes routes.

**Database Manager**
- Handles IndexedDB operations.
- Stores route metadata.
- Stores GPS coordinate sequences.
- Supports route retrieval and export.

**Application Controller**
- Connects the UI with the individual modules.
- Manages application state.
- Handles user interactions and errors.

---

# 8. Data Model

## 8.1 Route Entity

Each saved journey should have the following structure:

```json
{
  "id": "unique-route-id",
  "name": "Home to Railway Station",
  "startTime": "2026-12-16T07:30:00Z",
  "endTime": "2026-12-16T08:00:00Z",
  "durationSeconds": 1800,
  "distanceMeters": 5400,
  "status": "completed",
  "segments": [],
  "createdAt": "2026-12-16T08:00:00Z"
}
```

## 8.2 GPS Coordinate Entity

Each route segment should contain an ordered collection of coordinates.

```json
{
  "latitude": 28.6129,
  "longitude": 77.2295,
  "timestamp": "2026-12-16T07:30:05Z",
  "accuracy": 8.5,
  "speed": 4.2,
  "heading": 120
}
```

The coordinate structure should support multiple segments so that paused journeys do not create artificial connecting lines.

---

# 9. User Interface Requirements

The initial application should have three primary screens.

## Screen 1: Record Journey

Components:

- Interactive map.
- Current GPS location.
- Start Recording button.
- Pause Recording button.
- Resume Recording button.
- Stop Recording button.
- Live journey duration.
- Live journey distance.
- Recording status indicator.

## Screen 2: My Routes

Components:

- List of saved journeys.
- Route name.
- Date recorded.
- Journey distance.
- Journey duration.
- Search routes.
- Open route.
- Rename route.
- Delete route.

## Screen 3: Route Details

Components:

- Interactive map.
- Complete recorded route overlay.
- Starting point.
- Ending point.
- Route name.
- Recording date.
- Total distance.
- Total duration.
- Export route option.

---

# 10. User Journey

The expected user workflow:

1. User opens Route Memory.
2. User grants location permission.
3. User opens the Record Journey screen.
4. User clicks Start Recording.
5. Application starts collecting GPS coordinates.
6. Application displays the travelled path on the map.
7. User can pause and resume if required.
8. User reaches the destination.
9. User clicks Stop Recording.
10. Application asks for a route name.
11. User enters a name and saves the journey.
12. Application stores the route in IndexedDB.
13. User can access the journey from My Routes.
14. User selects the saved journey.
15. Application displays the complete previously travelled path on the map.

---

# 11. MVP Acceptance Criteria

The MVP will be considered functionally complete when the following criteria are satisfied.

| ID | Acceptance Criteria | Priority |
|---|---|---|
| AC-01 | User can start GPS recording | Must |
| AC-02 | GPS coordinates are captured continuously | Must |
| AC-03 | Live path is visible on the map | Must |
| AC-04 | User can pause and resume recording | Must |
| AC-05 | Paused periods do not create false route connections | Must |
| AC-06 | User can stop and name a journey | Must |
| AC-07 | Journey is saved locally | Must |
| AC-08 | Saved journey survives browser refresh | Must |
| AC-09 | User can reopen a previously saved journey | Must |
| AC-10 | Previously recorded path is displayed correctly | Must |
| AC-11 | Paths missing from the base map can still be recorded | Must |
| AC-12 | User can rename and delete journeys | Should |
| AC-13 | User can export a route as GeoJSON | Should |
| AC-14 | User can display multiple saved paths | Should |
| AC-15 | GPS recording can recover from temporary location interruptions | Should |

---

# 12. Out of Scope for Initial MVP

The following features should not be included in the first development phase:

- Turn-by-turn navigation.
- Automatic road discovery.
- Editing Google's map dataset.
- Automatic road correction.
- AI-based route recommendations.
- Social sharing of journeys.
- Public route publishing.
- Multi-user collaboration.
- Cloud synchronization.
- User registration and authentication.
- Automatic route matching against Google's road network.

These can be evaluated in future versions.

---

# 13. Future Roadmap

## Phase 1: Browser MVP

- GPS recording.
- Live route visualization.
- Pause and resume.
- Save named journeys.
- IndexedDB storage.
- Saved route history.
- Route visualization.
- GeoJSON export.

## Phase 2: Improved Route Experience

- Google Maps integration.
- Multiple route overlays.
- Route search and filtering.
- Better GPS accuracy handling.
- Route comparison.
- Improved offline handling.

## Phase 3: Route Navigation

- Display current position against a saved route.
- Detect when the user moves away from a saved route.
- Show distance from the saved route.
- Provide visual guidance to retrace the original path.

## Phase 4: Mobile Application

- Native Android GPS tracking.
- Background location tracking.
- Screen-lock recording support.
- Persistent notifications.
- Better battery optimization.
- Cloud backup and synchronization.

---

# 14. Product Success Metrics

The following metrics can be used to evaluate the product:

1. Successful journey recording rate.
2. Percentage of recorded journeys successfully saved.
3. Route retrieval success rate.
4. GPS coordinate continuity.
5. Route visualization accuracy against the recorded coordinates.
6. Application stability during long journeys.
7. Average time required to start and save a journey.

The most important success criterion is:

**A user must be able to record a journey today, close the application, reopen it later, and accurately visualize the exact path they previously travelled.**

---

# 15. Final Product Principle

Route Memory must remain a personal journey recording system, not a replacement for Google Maps.

Google Maps or another map provider supplies the geographical background.

Route Memory supplies the user's personal travel history.

The user's GPS coordinates are the source of truth for their recorded journeys.

The application must preserve the original route independently of the map provider so that the same recorded journey can be visualized on different map platforms in the future.