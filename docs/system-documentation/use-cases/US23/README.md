# US23 — Aircraft from the adsb.fi network

**Epic:** E2 · **Priority:** S · **SP:** 3 · **Status:** ✅ implemented in Sprint 1 (brought forward)

## User Story

> As a user, I want to see aircraft beyond the receiver's reach from a free community network, clearly distinguished from those received in Porto.

## Acceptance Criteria

- The system reads the adsb.fi open data API over four 250 NM areas covering the Iberian Peninsula (Porto, Madrid, Seville, Barcelona), one area per loop iteration, so each area is refreshed about every 12 s and adsb.fi receives at most one request every 3 s (the limit is one per second). Areas overlap; an aircraft seen in several keeps its most recent state.
- Each WebSocket client reports the map area it shows (with a margin) and the selected aircraft; it receives every receiver aircraft but only the network aircraft in that area, so the message size follows what is on screen rather than the whole peninsula. The aircraft needed by the client's alerts (US13) are also sent wherever they are.
- Aircraft with a position from the course receiver keep that position; adsb.fi only adds those the receiver does not position.
- If the course receiver cannot be read, the map keeps showing the adsb.fi aircraft, and a line under the application bar states "Porto receiver unavailable. Showing the adsb.fi network only" in the warning colour. The app checks `GET /health` every 30 s and shows the notice when the last receiver read is older than 90 s. The receiver regains priority as soon as it answers again, with no action from the user.
- Each live aircraft has a `source` (`receiver` or `adsb.fi`). On the map, receiver aircraft are filled icons and adsb.fi aircraft outlined icons, explained in the legend; the user can show all sources or only the receiver.
- The aircraft panel states the source of the position, and parameters the receiver does not decode (GPS altitude, true and indicated airspeed, Mach, wind, temperature) appear in a separate block labelled with adsb.fi.
- adsb.fi data is never stored: history, replay, statistics and coverage use only the course receiver, and the enrichment cache in the database only covers aircraft the receiver has seen.
- adsb.fi is credited with a link on the map and in the panel, as required by its terms.

## Design Rationale

- adsb.fi was chosen among the free, legal sources (no scraping) for its explicit terms: personal, non-commercial use, one request per second, attribution. OpenSky (account and OAuth, about one request every 22 s) and airplanes.live (unconfirmed daily quota) were the alternatives.
- adsb.fi accepts at most a 250 NM radius per request, so a wider coverage needs several areas. Sending every network aircraft to every client would multiply the message size (measured: 366 aircraft, 308 KB every 3 s, against 20 aircraft and 18 KB for the area around Porto), which is heavy on mobile data; filtering by the visible area keeps it proportional to the screen.
- Keeping the network live-only preserves the coverage analysis (US17), which must reflect the course receiver alone, and keeps the database within the free plan.
- The network read happens inside the existing collection loop and writes nothing to the database.
- Receiver and network reads are independent: a failed receiver read is logged and retried on the next iteration, so the network acts as a fallback without any switching logic. The notice uses the existing `/health` route rather than a new field in the WebSocket messages, since the receiver state changes rarely and a check every 30 s is enough.

## Production Status

The source is enabled in production. While the backend ran on Cloudflare, every free ADS-B API rejected its requests: adsb.fi (HTTP 403), OpenSky (HTTP 522), adsb.lol (HTTP 429, shared egress addresses) and airplanes.live (HTTP 403); none allows direct browser requests from another site (CORS), and paid sources were rejected. These APIs block datacenter addresses, not residential ones: from a home connection adsb.fi answers HTTP 200. The backend was therefore moved to a home server, published over HTTPS by Tailscale Funnel. The application hides the source legend, filter and attribution whenever no network aircraft are present.

On 1 December 2026 the course receiver became unreachable (HTTP 530 from its tunnel). The backend kept serving the adsb.fi aircraft (about 450 over the peninsula); no new history was stored during the outage, as designed.

## Diagrams

- [SSD](puml/ssd_us23.puml) · ![SSD](svg/ssd_us23.svg)
- [SD](puml/sd_us23.puml) · ![SD](svg/sd_us23.svg)
