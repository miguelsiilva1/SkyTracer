# Supplementary Specification (FURPS+)

This document gathers the requirements that are not captured by individual user stories, classified according to the FURPS+ model.

## Functionality

_Features that are not specific to a single use case._

- **Data sources:** the history (tracks, replay, statistics and coverage) comes exclusively from the dump1090 receiver provided by the course (`aircraft.json`, dump1090-mutability). The adsb.fi community network can complement the live map with aircraft beyond the receiver's reach and with parameters the receiver does not decode; this data is never stored, and every aircraft and data group is labelled with its source. This source is currently disabled in production, because the free ADS-B APIs reject requests from cloud servers.
- **Weather:** airport METARs come from aviationweather.gov (US11) and the weather layer over the map from Open-Meteo (US24), credited under its CC BY 4.0 licence; weather data is shown live and never stored.
- **Enrichment:** aircraft identification and routes are obtained from adsbdb; photos from planespotters.net, always credited to their photographer with a link to the original page.
- **History:** the positions received are stored (one every 15 seconds per aircraft), enabling track display (US10), replay (US12), statistics (US15) and coverage analysis (US17).
- **Real-time updates:** the current state of the airspace is pushed to clients through a WebSocket, without polling.
- **Security:** no user accounts are required. The API is read-only (`GET`) and served only over HTTPS/WSS, with CORS restricted to the application's origins; every query parameter is validated before use (`422` otherwise) and user input never reaches a database query unvalidated. The database is reachable only with the secret key held by the backend (row level security without policies blocks every other client); credentials live in an environment file on the server and are never version-controlled. The WebSocket server refuses malformed upgrade requests, serves at most 300 clients and drops clients that stop answering pings. Links taken from external data are opened only when they are web addresses (`http`/`https`), CesiumJS is loaded with subresource integrity hashes, and the CI workflows run with read-only permissions, only the Pages deployment being allowed to publish.

## Usability

- The application offers the same features on the web, Android and iOS (US18).
- Aircraft are shown on an interactive map with icons oriented by track; details are available with a single selection.
- Information is presented in aeronautical units (feet, knots, degrees), consistent with the source data.
- Photos display the photographer's name, as required by the photo provider's terms.

## Reliability

- Collection, enrichment and API run in a single backend process; each step of the loop handles its own errors, so a failure in one (receiver, external API or database) does not stop the others.
- The API serves the live state from memory and never calls external APIs, so the last known state and the history remain available even if the receiver or the external APIs are unreachable.
- History that cannot be written to the database is kept in memory and written with the next batch.
- Failed reads of the receiver are logged and retried on the next cycle without stopping the service.
- External API calls are retried with exponential backoff, honouring `Retry-After`; failures are cached and retried after one hour.
- The next iteration is always scheduled, even after a failure, and two iterations never overlap; Docker restarts the container automatically if the process stops.
- On shutdown, the history still buffered is written to the database.
- Malformed requests are rejected without affecting the service, and WebSocket clients that fall too far behind are disconnected.

## Performance

- The receiver is read every 3 seconds.
- Clients receive state updates approximately every 3 seconds.
- At most one position is stored per aircraft every 15 seconds, written to the database in batches every 15 seconds.
- Requests to each external API are limited to one per second.
- The weather layer costs about the same at every zoom (at most about eight grid steps per side of the area shown); its tiles are shared by every client for 30 minutes, and at most 3 000 locations per hour are read from Open-Meteo.

## Supportability

- **Testability:** parsing logic is implemented as pure functions, tested without network or database access; the tracker and the server are tested on Node.js with the receiver, the adsb.fi network, the database and the external APIs replaced by stubs.
- **Maintainability:** code is type-checked (TypeScript) and tested on every pull request through GitHub Actions.
- **Configurability:** intervals, TTLs, URLs and allowed origins are environment variables with sensible defaults.
- **Data retention:** historical data is kept for 7 days (daily `pg_cron` job); enrichment caches are refreshed according to their TTL (aircraft: 30 days; route: 7 days).
- **Database evolution:** schema changes are versioned SQL migrations in `supabase/migrations/`.

## +

### Design Constraints

- Scrum process with two-week sprints; every change reaches `main` through a pull request.
- Only free services and free-tier infrastructure may be used; the design must stay within the 500 MB database of the Supabase free plan and the memory available on the home server.

### Implementation Constraints

- Backend: TypeScript on Node.js 22, packaged as a Docker image.
- Database: PostgreSQL on Supabase, accessed through its REST interface (PostgREST).
- Client: Expo (React Native) with MapLibre, as a single codebase for all platforms.
- Diagrams: PlantUML.

### Interface Constraints

- Input: dump1090 `aircraft.json` and the adsb.fi open data API over HTTPS; adsb.fi rejects requests from datacenter addresses, so the backend must run on a residential connection.
- Weather APIs: aviationweather.gov (METAR) and Open-Meteo (forecast API), both public and keyless.
- External APIs: adsbdb and planespotters.net (REST/JSON), identified by a `User-Agent` that includes contact information.
- Output: REST and WebSocket API (JSON), documented in the repository README.

### Physical Constraints

- The backend runs in Docker on a home server (ZimaOS) and is published over HTTPS by Tailscale Funnel, without opening router ports; the database runs on Supabase (free plan).
- The web application is published as a static site on GitHub Pages; therefore the API must be served over HTTPS/WSS.
