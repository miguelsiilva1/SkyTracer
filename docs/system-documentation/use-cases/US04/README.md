# US04 — View photo, registration, and model of the aircraft

**Epic:** E1 · **Priority:** S · **SP:** 3 · **Status:** ✅ backend in Sprint 1, user interface brought forward to the end of Sprint 1

## User Story

> As a user, I want to view the photo, registration, and model of the aircraft.

## Acceptance Criteria

- Registration, model, manufacturer, operator, and country come from adsbdb.
- The photo comes from planespotters.net, with the photographer's name and link to the photo page (required by API terms).
- When planespotters has no photo for the hex, the photo of the aircraft is searched, once per aircraft, by registration on planespotters.net and then taken from the photo linked by adsbdb (credited to airport-data.com). A photo found this way is stored as the aircraft's photo.
- When no photo of the aircraft itself is known, the API returns a representative photo of its type in a separate field, `type_photo: { url, credit, link } | null`, taken from the Wikipedia article on the type (credited to Wikipedia, linking to the article). It is present in `GET /aircraft/live`, the WebSocket messages, `GET /aircraft/{hex}` (and its `live` object) and the aircraft of `GET /replay`, and is `null` whenever the aircraft has a photo of its own.
- Aircraft seen only by the adsb.fi network are enriched as well (kept in memory only), those inside the map area of a connected client first, so that practically every aircraft on screen shows a photo.
- `GET /aircraft/{hex}` returns these data and the live state (`live`, `null` if not currently seen); `404` if the hex is unknown.
- The panel displays the photo at the top, with the photographer's name linking to the photo page, and the registration, model and operator under the callsign.

## Preconditions

- The aircraft is currently seen by the receiver or by the adsb.fi network (it is in the live state).

## Postconditions

- The aircraft row in `aircraft` has `enrich_status` (`ok`, `not_found`, or `error`) and `enriched_at`.

## Main Success Scenario

1. On each loop iteration, the system identifies a visible aircraft to be enriched or with expired data (TTL 30 days; errors after 1 h), looking first in the memory cache and then in `aircraft`.
2. The system queries adsbdb (`/aircraft/{hex}`) and planespotters (`/hex/{hex}`).
3. The system saves the result in `aircraft` (`save_aircraft_enrichment`) without overwriting already known values, and in the memory cache.
4. If no photo was found, on a later iteration the system queries planespotters by registration (`/reg/{registration}`) and, failing that, uses the photo linked by adsbdb; a photo found is saved as in step 3.
5. In parallel, for the first aircraft in view without a photo whose ICAO type has no type photo yet, the system reads the Wikipedia article of that type and keeps its image in memory, per type.
6. The user requests details for an aircraft; the system returns identification, photograph (or type photo), and live state.

## Alternative Flows / Exceptions

| Step | Condition | System response |
|---|---|---|
| 2 | Neither API knows the aircraft | `enrich_status = not_found` |
| 2 | 429, 5xx or network error | Backs off and retries on a later iteration |
| 2 | Failure after 4 attempts or other 4xx | `enrich_status = error`; retries after 1 h |
| 4 | No valid registration, or no photo by registration nor from adsbdb | The aircraft is not searched again while the backend runs; the type photo stands in |
| 5 | Type without a known article, or no image found | Cached as "no type photo"; `type_photo` is `null` |
| 4 | `hex` with invalid format | `422` |
| 4 | Unknown `hex` | `404 "Unknown aircraft"` |

## Design Rationale

- `COALESCE(new, current)` in `save_aircraft_enrichment`: an incomplete response does not overwrite previously obtained data.
- It is sufficient for one of the sources to respond for the status to be `ok`.
- Aircraft are enriched before routes, so identification and photo appear first.
- Previously, a photo was searched only by hex, at most one aircraft per iteration, and only from planespotters. Many aircraft are indexed there by registration only, and with hundreds of aircraft in the adsb.fi area most were never reached. The fallbacks raise the share of exact photos, and the type photo covers the rest at once, since a few dozen types account for most of the traffic.
- Order of the sources: an exact photo of the aircraft is always preferred to a type photo; planespotters comes first because its terms guarantee attribution, then adsbdb's photo, which needs no extra request.
- The type photo is deliberately not stored in `aircraft`: it does not depict the aircraft, so it is kept apart in memory (per ICAO type) and in a separate response field, and the user interface can label it as a representative photo.
- The type article comes from a fixed table for the most common ICAO types; other types are searched by manufacturer and model, and a result is accepted only when its title names the manufacturer, so an unrelated article is never shown.
- Each external API has its own gate (one request per second; two seconds for Wikipedia, which throttles bursts), with backoff on 429/5xx and the configured User-Agent; at most one request per API is made per iteration. Registrations and type names are validated before they are placed in a URL, and only `https` image and page URLs are accepted. Negative results are cached so that they are not requested again.

## Diagrams

- [SSD](puml/ssd_us04.puml) · ![SSD](svg/ssd_us04.svg)
- [SD](puml/sd_us04.puml) · ![SD](svg/sd_us04.svg)
