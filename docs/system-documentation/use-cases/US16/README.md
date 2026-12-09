# US16 — 3D view

**Epic:** E3 · **Priority:** C · **SP:** 8 · **Status:** ✅ delivered in Sprint 2 (web; the mobile application opens the web view)

## User Story

> As a user, I want a 3D view of flights.

## Acceptance Criteria

- The aircraft card offers a "3D view" button for live aircraft; it is not offered during a replay or when the 3D view is not set up.
- The 3D view shows the selected aircraft as a 3D model over photorealistic 3D terrain, buildings and imagery (Google Photorealistic 3D Tiles), at its position, altitude, heading and climb or descent angle.
- The aircraft moves in real time and smoothly: every received position is added to its path, and the scene runs a few seconds behind the clock so the model moves between positions instead of jumping. The camera finds the aircraft as soon as its first position arrives.
- The camera follows the aircraft from behind; the user can orbit and zoom with the mouse or a finger, and "Follow" brings the camera back behind it.
- Up to 40 other aircraft within 100 km are shown as models in their altitude colour; each has a label with its callsign, flight level, type and distance from the selected aircraft, readable from far away and never hidden behind terrain or buildings. The flown track of the selected aircraft is drawn in the air.
- On a phone, the card offers a "Gyroscope" switch: while it is on, the camera turns around the aircraft as the phone is turned (pointing the phone north looks north) and looks up or down as it is tilted (the phone upright looks level). It is offered only on touch devices, never on a computer; where the browser asks for access to the motion sensors (iOS), the switch asks, and a refusal is shown on the card. "Follow" turns it off and returns the camera behind the aircraft.
- The card over the view shows the callsign, altitude and ground speed, the route and the place below, or that the aircraft is not received at the moment; "Close 3D" returns to the map with the aircraft still selected. On phones the card spans the width, with its buttons under the text.
- The aircraft details do not cover the scene when it opens. A tap on an aircraft in the scene, the followed one or any of the nearby traffic, opens its details over it (a bottom sheet on phones, a side card on wide screens); a tap near an aircraft also counts, as the models are small for a finger, and a tap on the empty scene closes them. From the details of another aircraft, "3D view" moves the view to it.
- A web link with `?view3d=<ICAO address>` opens the 3D view of that aircraft directly; on Android and iOS the button opens that link in the browser.
- The source credits (Cesium, Google) stay visible, as their terms require.
- If the 3D view cannot be loaded, a message says so and the map stays available.

## Design Rationale

- CesiumJS is the reference open-source engine for 3D globes and streams Google Photorealistic 3D Tiles through Cesium ion, which offers a free plan for education; it gives a far more realistic scene than tilting the 2D map, with buildings and airports in place.
- CesiumJS is loaded from its official release site only when the 3D view is first opened, so the application bundle and the start of the map are unchanged. The script and its style sheet are loaded with subresource integrity hashes of the pinned release, so the browser refuses them if the files served differ.
- Until the clock of the scene, which runs behind real time, reaches the first position of an aircraft, the aircraft is held at that position; otherwise it has no position for a few seconds and the camera shows the whole globe.
- A tap picks the aircraft under it, or else the nearest one on the screen within 32 pixels, because a model of minimum size is hard to hit with a finger.
- The view reuses the live data the map already receives over the WebSocket: no new backend route is needed, and the 3D view is as current as the map. While it is open, the application reports to the server the area around the aircraft shown (about 130 km on each side, its centre rounded to 0.25° so it does not change with every update) instead of the hidden map's area, so the nearby traffic is received wherever the aircraft is.
- The gyroscope uses the browser's device orientation event (the absolute one where available, the compass heading on iOS), corrected for the screen rotation; each reading moves the camera a fifth of the way to the new orientation, which steadies the sensor noise. The camera stays at most 15° below the aircraft, so it does not go underground for low aircraft. Whether the device is a phone is decided by a coarse pointer (touch screen), because desktop browsers also expose the orientation event without a sensor.
- Heights must match the 3D tiles, which use heights above the WGS84 ellipsoid: the geometric altitude from adsb.fi is used when present; otherwise the barometric altitude is raised by the geoid height around Porto (about 55 m). Aircraft on the ground are clamped to the tiles.
- The aircraft model is generated by a script in the repository at real scale (about 38 m long, 35 m span), so its licence is clear: a smooth fuselage with a rounded nose and an upswept tail, wings, stabilisers and fin with airfoil sections (NACA four-digit thickness), winglets, engines on pylons with dark fans and exhausts, the cockpit windscreen and the line of cabin windows. It has about 2,600 triangles and weighs about 75 KB; a minimum on-screen size keeps it visible from far away.
- A position older than the scene's clock (an aircraft heard only now and then) is placed at the clock time, so the aircraft is shown at once at its last known place instead of being left beyond the time its path can be extrapolated.
- CesiumJS needs a browser, so the mobile application opens the web 3D view instead of embedding a second 3D engine.
- The Cesium ion access token is public by nature (it is sent by the browser), so it is restricted to the application's addresses and to reading assets.

## Diagrams

- [SSD](puml/ssd_us16.puml) · ![SSD](svg/ssd_us16.svg)
- [SD](puml/sd_us16.puml) · ![SD](svg/sd_us16.svg)
