# US17 — Receiver coverage map

**Epic:** E4 · **Priority:** M · **SP:** 5 · **Status:** ✅ data collection since Sprint 1; analysis and map in Sprint 2

## User Story

> As an evaluator, I want a receiver coverage map (range by bearing and RSSI) so that I can identify obstacles that attenuate or block the signal.

## Acceptance Criteria

- Every position received by the course receiver (never adsb.fi) is aggregated into `coverage_cell`, a geographic grid of 0.05° cells per altitude band (ground, below 10,000 ft, 10,000–20,000, 20,000–30,000, from 30,000 ft), with the number of positions (and how many by MLAT), the mean and maximum RSSI, the lowest altitude and the first and last time seen. ✅
- The grid is filled from the positions already stored when it is created, is updated by a database trigger on every insert, and is not purged by retention. ✅
- `GET /coverage` returns, for all altitude bands or for one (`band` from 0 to 4), the range and the mean RSSI of each 5° sector around the receiver, the maximum and median range, and the grid cells with their number of positions and mean RSSI. ✅
- Cells with fewer than 3 positions are ignored, so isolated decoding errors do not extend the range. ✅
- A sector is reported as reduced when it has no data or its range is below 60% of the median range: a potential obstacle along that bearing. ✅
- The Coverage menu shows the map on demand, by altitude band: the cells coloured by mean RSSI, the range outline, the reduced sectors shaded from their range out to the median range, and the receiver location. It also lists the maximum and median range, the reduced sectors as ranges of bearings, the RSSI scale and the period covered. ✅
- The grid is read from the database at most once every 10 minutes. ✅

## Design Rationale

- The grid is geographic rather than polar, so it does not depend on the receiver location, which is not published by the receiver: range and bearing are derived from it once the location is fixed, and can be recomputed if it changes.
- Aggregating in the database with a trigger needs no change to the backend, runs in the same transaction as the positions, and keeps the coverage history beyond the 7-day retention of the positions in a few thousand rows.
- Cells of 0.05° are small enough to locate obstacles near the receiver and large enough to accumulate samples quickly far from it.
- The receiver location is not published, so the analysis uses the location estimated from the stored data (41.20° N, 8.67° W): the strongest signals and the best fit of RSSI against distance. The app states that it is an estimate. Each cell is placed at its centre, which adds up to about 2.5 km to a distance.
- The analysis runs in the backend, not in the database or the app: it needs no new migration, it is covered by unit tests, and the app receives 72 sectors and one cell per place instead of the raw grid of every altitude band.
- A reduced sector is judged against the median range of all sectors rather than a fixed distance, so the criterion still holds when more data extends the range in every direction. Range also depends on altitude (the radio horizon), so the band selector separates a real obstacle from aircraft that simply fly too low to be heard.
- The coverage is drawn under the track and the aircraft, with the same layers on the web and on Android.

## Diagrams

- [SSD](puml/ssd_us17.puml) · ![SSD](svg/ssd_us17.svg)
- [SD](puml/sd_us17.puml) · ![SD](svg/sd_us17.svg)
