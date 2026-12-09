# US24 — Weather layer on the map

**Epic:** E2 · **Priority:** C · **SP:** 5 · **Status:** ✅ delivered in Sprint 2

## User Story

> As a user, I want to see the temperature, wind, rain and humidity over the area shown on the map, with the wind moving across it, so that I can relate the traffic to the weather around it.

## Acceptance Criteria

- The Weather menu offers the layers Off, Temperature, Wind, Rain and Humidity, and a switch for the wind flow; the layer is off by default. ✅
- With a layer on, the map is coloured with the current value of that quantity over the area shown: temperature at 2 m (°C), wind speed at 10 m (kt), precipitation rate (mm/h) and relative humidity (%). Values between grid points are interpolated, and the colour field is translucent and drawn under the aircraft, the airport stations and the tracks. ✅
- Precipitation below 0.1 mm/h is not coloured, so dry areas show the map below. ✅
- On the web, the wind is drawn as particles that move in the direction and at a speed proportional to the wind, leaving short fading trails; on Android and iOS it is drawn as arrows at the grid points, sized by the wind speed. ✅
- A colour scale with the unit of the quantity floats over the map while a layer is on; it is hidden during a replay, where the bar takes its place. ✅
- The menu states the time of the model values and credits Open-Meteo (CC BY 4.0). ✅
- The layer follows the area shown: after the map is moved or zoomed, the values of the new area are loaded, with a grid spacing that suits the zoom, and the previous field stays until they arrive. The values are refreshed every 15 minutes. ✅
- `GET /weather/grid?bbox=west,south,east,north` returns a regular grid (spacing, south-west corner, number of columns and rows, model time) with the temperature, relative humidity, precipitation rate, wind speed and wind direction at each point, `null` where there is no value. An invalid area returns `422`. ✅
- If the weather service fails, the values already in memory are returned; points never read are `null`, and the map simply shows no colour there. ✅

## Design Rationale

- **Source.** Open-Meteo is free, needs no key, combines the best weather models for each location (including the high-resolution European ones), and accepts many locations in a single request. Its "current" values are refreshed every 15 minutes.
- **Grid that follows the zoom.** The spacing is chosen from 0.1°, 0.25°, 0.5°, 1°, 2°, 4° and 8° so that the area shown has at most about eight steps per side. A view therefore costs about the same whatever the zoom, and a close view of Porto gets a fine grid while a view of the Peninsula gets a coarse one.
- **Shared tiles.** The grid is split into tiles of 4 × 4 points at fixed positions, kept in the backend's memory for 30 minutes and shared by every client. Panning only reads the new tiles, and all the missing tiles of a request are read in one call; two requests for the same tiles at the same time share that call.
- **Budget.** Open-Meteo counts each location as one call (10 000 a day on the free plan), so the backend reads at most 3 000 locations per hour. Past that, and for two minutes after the service is overloaded or unreachable, only the tiles in memory are answered. Points past the poles or the antimeridian are never requested.
- **Drawing on the web.** The colour field is painted into an image whose rows are spaced in Web Mercator, like the map, so it lines up at every latitude; MapLibre places it as an image source under the aircraft. The particles are drawn on a canvas source covering the area shown, so they also stay under the aircraft; they move at a speed on the screen proportional to the wind, whatever the zoom, are cleared while the map moves and start again when it stops.
- **Drawing on Android and iOS.** The native map cannot draw images computed on the device, so the field is drawn as small coloured cells (the grid refined three times) and the wind as arrows, from the same data and colour scales.
- **Units.** Wind is given in knots and temperature in degrees Celsius, as in the METAR (US11); the wind direction follows the meteorological convention (where the wind comes from) and the particles and arrows show where it goes to.
- **No storage.** The values are current only; nothing is written to the database.

## Diagrams

- [SSD](puml/ssd_us24.puml) · ![SSD](svg/ssd_us24.svg)
- [SD](puml/sd_us24.puml) · ![SD](svg/sd_us24.svg)
