# US15 — Daily statistics

**Epic:** E3 · **Priority:** C · **SP:** 3 · **Status:** ✅ Sprint 2 (brought forward from Sprint 3)

## User Story

> As a user, I want daily statistics (top airlines, highest/fastest aircraft, peak hours).

## Acceptance Criteria

- The Statistics tab of the Traffic menu shows today or one of the 6 previous days (the 7 days the positions are kept), in the Lisbon time zone. ✅
- It shows the number of aircraft and of flights received by the Porto receiver that day. ✅
- It shows the 10 airlines with most flights, a flight being an aircraft with a callsign. ✅
- It shows the highest and the fastest aircraft of the day, with their callsign or registration, type and time. ✅
- It shows the number of aircraft per hour, with the busiest hour highlighted. ✅
- Statistics use the stored data: the positions of the course receiver (`position`), with the cached routes (`flight_route`) and aircraft (`aircraft`). ✅
- Today's statistics are computed again at most every 5 minutes, those of past days at most every hour. ✅

## Design Rationale

- The statistics are computed by a database function (`daily_stats`, migration 003) so the backend receives a few hundred bytes instead of the day's positions (about 20,000 rows), and the aggregation runs where the indexes are.
- The airline of a flight is the one of its cached route; when the route is unknown, the ICAO prefix of the callsign (three letters followed by a digit), so registrations used as callsigns are not counted as airlines.
- Readings above 60,000 ft or 700 kt are left out of the records: they are decoding errors, beyond what the aircraft received can do.
- The day follows the Lisbon time zone, so the hours of the chart are those of the user in Porto; the function takes the time zone as a parameter.
- Only the backend can call the function: execution is revoked from the public roles of the Data API.

## Diagrams

- [SSD](puml/ssd_us15.puml) · ![SSD](svg/ssd_us15.svg)
- [SD](puml/sd_us15.puml) · ![SD](svg/sd_us15.svg)
