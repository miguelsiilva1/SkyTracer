# US10 — View aircraft track

**Epic:** E2 · **Priority:** S · **SP:** 3 · **Status:** ✅ backend in Sprint 1, app brought forward to the end of Sprint 1

## User Story

> As a user, I want to view the track that the aircraft has already flown.

## Acceptance Criteria

- `GET /aircraft/{hex}/track?minutes=N` returns stored positions for the last N minutes (1–1440, default 60), in chronological order.
- For an aircraft with no stored positions in the interval (seen only by adsb.fi), the same route returns its trail kept in memory, with the same point shape: at most one point every 15 s, covering the last 30 minutes.
- Each point has `ts`, `lat`, `lon`, `altitude_ft`, `speed_kt`, `track_deg`, `on_ground`.
- Upon selecting a receiver aircraft, the app draws its track of the last 60 minutes as a line, each segment coloured by altitude.
- The track ends at the current position from the WebSocket and is refreshed every 15 s while the aircraft stays selected.
- Aircraft seen only by adsb.fi also have a track, limited to the last 30 minutes in which the backend has seen them.

## Preconditions

- Stored positions exist for the aircraft (US02), or the aircraft is currently seen by the adsb.fi network.

## Postconditions

- The map displays the aircraft's path over the requested interval.

## Main Success Scenario

1. The user selects an aircraft.
2. The app requests the track from the system.
3. The system returns positions for the interval.
4. The app draws the line up to the current position and refreshes it every 15 s.

## Alternative Flows / Exceptions

| Step | Condition | System response |
|---|---|---|
| 2 | `minutes` outside 1–1440 or invalid hex | `422` |
| 3 | No stored positions in the interval | The in-memory trail of the network aircraft is returned |
| 3 | No positions and no trail | `200 []`; no track is drawn |

## Design Rationale

- The index `position (hex, ts)` makes the query proportional to the number of points for the aircraft, rather than table size.
- Track resolution is 1 point / 15 s (US02 threshold), sufficient for a smooth line.
- Network-only aircraft are never stored (adsb.fi terms and database size), so their trail lives in memory only: each aircraft is dropped 5 minutes after it was last seen and the number of aircraft kept is capped (the least recently seen first), which bounds memory use. The trail is lost on restart, which is acceptable for a live view.

## Diagrams

- [SSD](puml/ssd_us10.puml) · ![SSD](svg/ssd_us10.svg)
- [SD](puml/sd_us10.puml) · ![SD](svg/sd_us10.svg)
