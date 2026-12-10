# US14 — LPPR arrivals and departures

**Epic:** E3 · **Priority:** C · **SP:** 5 · **Status:** ✅ Sprint 2 (brought forward from Sprint 3)

## User Story

> As a user, I want to view arrivals and departures for Porto airport (LPPR).

## Acceptance Criteria

- The Traffic menu has an Arrivals and a Departures tab for Porto Airport (OPO / LPPR), refreshed every 15 seconds while it is open. ✅
- Arrivals list the live aircraft whose route ends at LPPR, ordered by an arrival time estimated from their distance to the airport and their ground speed, followed by the landings seen in the last 3 hours, latest first. ✅
- Departures list the take-offs seen in the last 3 hours, latest first, followed by the live aircraft whose route starts at LPPR without a take-off seen. ✅
- Each row shows the time (UTC), the callsign, the other airport of the route, the airline, the status (approaching, landed, departed, in flight) and, while the aircraft is received, its distance to the airport. ✅
- Selecting a row of an aircraft still received opens its panel (US07) and centres the map on it, even when it lies outside the area shown. ✅

## Scenarios

- **Landing:** an aircraft is lost within 10 km of the airport, at or below 1,500 ft and not climbing; the landing time is that of its last position. An aircraft the adsb.fi network reports on the ground there also counts.
- **Take-off:** an aircraft is first seen within 10 km of the airport, at or below 3,000 ft and climbing at 300 ft/min or more, or leaves the ground there; the take-off time is that of its first position.
- **Gap in the signal:** an aircraft lost on the approach that is received again, in the air, within 20 minutes was not landing (a gap or a go-around): its landing is removed.
- **Restart:** landings and take-offs are kept in memory, so the board lists none from before the backend started; aircraft already in the air at start-up are not taken for take-offs.

## Design Rationale

- No free source publishes the schedule of the airport, so the board is derived from what the aircraft actually do. The route comes from the enrichment cache (US03); the landing and take-off from the live positions.
- The course receiver runs dump1090-mutability, which never reports aircraft on the ground, and its barometric altitudes are not corrected for the local pressure (values below zero near the runway are normal). The airport lies about 5 km from the estimated antenna location, so the signal is lost only at touchdown: the loss of a low, descending aircraft close to the airport marks the landing, as the stored positions of 9 December 2026 show (for example TAP22YE and BAW9260 lost at about −50 ft, 2.7 km from the runway).
- Detection runs in the backend on every loop iteration (3 s) over all the live aircraft, receiver and adsb.fi, so it does not depend on the area a client shows; the app only reads `GET /airport`.
- The events are kept in memory for 3 hours instead of being stored: the board is a view of the current traffic, and the positions already in the database keep the history.

## Diagrams

- [SSD](puml/ssd_us14.puml) · ![SSD](svg/ssd_us14.svg)
- [SD](puml/sd_us14.puml) · ![SD](svg/sd_us14.svg)
