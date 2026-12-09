# US11 — View meteorological information (METAR)

**Epic:** E2 · **Priority:** C · **SP:** 2 · **Status:** ✅ delivered in Sprint 2

## User Story

> As a user, I want to see concise weather information (METAR: wind, visibility) in the airport panel and as an indicator on the map.

## Acceptance Criteria

- The latest METAR of Porto (LPPR), Lisbon (LPPT), Faro (LPFR), Vigo (LEVX) and Santiago de Compostela (LEST) is read from the aviationweather.gov data API every 10 minutes (2 minutes after a failure) and kept in memory; the last list is kept when a read fails. ✅
- `GET /weather` returns, for each airport, the wind (direction, or variable, speed and gusts), visibility in kilometres (CAVOK or "10 km or more" when reported so), cloud layers, temperature and dew point, QNH, flight category, observation time and raw report. Malformed entries are left out. ✅
- The map shows each airport as a dot in the colour of its flight category (VFR, MVFR, IFR, LIFR), an arrow pointing where the wind blows to, and a label with the station and the wind. ✅
- Selecting an airport opens its weather card with the decoded values and the raw METAR, crediting the source; a METAR older than 2 hours is marked as outdated. ✅

## Design Rationale

- The backend reads the METAR once for every client, inside the collection loop, so the external API receives one request every 10 minutes whatever the number of users; airports issue a METAR every 30 minutes, so the data is never more than 10 minutes behind.
- Nothing is stored: weather is shown live only, and the data API keeps its own history.
- The flight category colours follow the convention of aviation weather charts, so a pilot or controller reads them at a glance; the wind arrow follows the direction the air moves, which matches the drift of the aircraft on the map.
- The weather card opens in the same place as the aircraft card (floating card on wide screens, bottom sheet on phones), and selecting one closes the other.

## Diagrams

- [SSD](puml/ssd_us11.puml) · ![SSD](svg/ssd_us11.svg)
- [SD](puml/sd_us11.puml) · ![SD](svg/sd_us11.svg)
