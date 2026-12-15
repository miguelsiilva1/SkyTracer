# Product Backlog — SkyTracer

The project is managed with an agile, iterative process based on a prioritised backlog. Priorities follow the MoSCoW method (M = Must have, S = Should have, C = Could have). Story points (SP) use the Fibonacci scale as relative estimates of effort.

## 1. Epics

| ID | Epic |
|---|---|
| E1 | Data collection and enrichment (dump1090 and external sources) |
| E2 | Map and visualisation |
| E3 | Premium features |
| E4 | Coverage analysis and reporting |
| E5 | Cross-platform application |

## 2. User Stories

| ID | Epic | Priority | SP | User story |
|---|---|---|---|---|
| US01 | E1 | M | 3 | As the system, I want to read the dump1090 `aircraft.json` every few seconds so that aircraft positions are kept up to date. |
| US02 | E1 | M | 5 | As the system, I want to store every position in PostgreSQL so that a flight history is preserved. |
| US03 | E1 | M | 5 | As a user, I want to see the airline and route (origin → destination) of a flight. |
| US04 | E1 | S | 3 | As a user, I want to see the photo, registration and model of an aircraft. |
| US05 | E1 | S | 3 | As the system, I want to cache enrichment data so that external APIs are not overloaded. |
| US06 | E2 | M | 5 | As a user, I want to see aircraft on a real-time map, with icons oriented by track. |
| US07 | E2 | M | 3 | As a user, I want to select an aircraft and see a panel with its altitude, speed, squawk, route and photo. |
| US08 | E2 | M | 5 | As a user, I want to filter aircraft by origin/destination airport, altitude, airline and aircraft type. |
| US09 | E2 | S | 2 | As a user, I want to search by callsign, registration or ICAO address. |
| US10 | E2 | S | 3 | As a user, I want to see the track an aircraft has already flown. |
| US11 | E2 | C | 2 | As a user, I want to see concise weather information (METAR: wind, visibility) in the airport panel and as an indicator on the map. |
| US13 | E3 | S | 5 | As a user, I want to enable, disable and configure alerts (emergency squawks 7500/7600/7700, a specific aircraft or model, military aircraft). |
| US14 | E3 | C | 5 | As a user, I want to see arrivals and departures at Porto Airport (LPPR). |
| US15 | E3 | C | 3 | As a user, I want daily statistics (top airlines, highest and fastest aircraft, peak hours). |
| US16 | E3 | C | 8 | As a user, I want a 3D view of the flights. |
| US17 | E4 | M | 5 | As an evaluator, I want a receiver coverage map (range per bearing and RSSI) to identify obstacles that attenuate or block the signal. |
| US18 | E5 | M | 8 | As a user, I want to use the application on the web and on Android with the same features. |
| US19 | E5 | C | 2 | As a user, I want to save favourite flights or aircraft. |
| US21 | E5 | S | 2 | As a user, I want to use the application in English or Portuguese. |
| US22 | E2 | C | 8 | As a user, I want to see the full data of a flight and its aircraft (schedule and actual times, serial number, age, country of registration, FIR and all flight parameters). |
| US23 | E2 | S | 3 | As a user, I want to see aircraft beyond the receiver's reach from a free community network, clearly distinguished from those received in Porto. |
| US24 | E2 | C | 5 | As a user, I want to see the temperature, wind, rain and humidity over the area shown on the map, with the wind moving across it. |
| US20 | E5 | C | 8 | As a user, I want to create an account and sign in so that my favourites, alerts and preferences follow me across devices. *(future, after the course delivery)* |

## 3. Acceptance Criteria

Status: ✅ done · 🟡 partial (backend done, user interface pending)

This section lists the criteria of the data collection stories. The criteria of every story, with its scenarios, design rationale and diagrams, are kept in its own folder under [use cases](system-documentation/use-cases/README.md).

**US01** ✅
- Given that the course receiver's `aircraft.json` is available, the system reads it every 3 seconds.
- Fields from both dump1090-mutability (`altitude`, `speed`) and dump1090-fa (`alt_baro`, `gs`) are accepted.
- If a read fails, the error is logged and the read is retried on the next iteration without stopping the service.
- The position timestamp is derived from `seen_pos`; positions older than 60 s are not considered current.

**US02** ✅
- Every aircraft observed is stored in the `aircraft` table with `first_seen` and `last_seen`.
- Each aircraft's position is stored at most once every 15 seconds.
- Aircraft without a position do not produce rows in `position`.
- The same position is never stored twice.
- The current state of each aircraft is kept in memory and updated on every read.
- Retention: rows in `position` and `receiver_snapshot` are deleted after 7 days.

**US03** ✅
- The route (airline, origin → destination) of every callsign observed is fetched from adsbdb and stored in `flight_route`.
- `/aircraft/live`, `/aircraft/{hex}` and `/ws/live` return the route together with the position.

**US04** ✅
- Registration, model and operator are fetched from adsbdb; the photo is fetched from planespotters, together with the photographer's name and a link to the photo page.

**US05** ✅
- Each ICAO address and each callsign is queried once and cached (aircraft: 30 days; route: 7 days).
- "Not found" responses are also cached; errors are retried after 1 hour.
- At most one request per second is sent to each API, with exponential backoff retries (honouring `Retry-After`).

## 4. Changes to the Initial Plan

The stories were not delivered in the order first planned: features were built as the data sources, the infrastructure and the feedback from the course allowed. The main changes were:

- **Deployment.** The backend was planned on an Oracle Cloud Always Free virtual machine, whose capacity was unavailable. It was rewritten in TypeScript for Cloudflare Workers with a Durable Object, and later moved to a home server (Node.js in Docker, published over HTTPS by Tailscale Funnel), because the free ADS-B network APIs reject requests from Cloudflare's addresses.
- **Receiver outage.** On 1 December the course receiver became unreachable for some days. The backend kept serving the adsb.fi aircraft, and the application states when the receiver is unavailable (US23). No history or coverage data is stored while the receiver is down.
- **3D view and favourites.** The 3D view (US16) was added after the course lecture showed a similar feature in a commercial tracker, and favourites (US19) replaced the alert settings.
- **No user accounts.** User accounts (US20) were dropped from the course delivery: favourites and their alerts stay on the device (the browser's local storage on the web, a local database on Android), which needs no sign-in and keeps no personal data on the server.
- **No replay.** A replay of past moments (formerly US12) was built and later removed: the stored tracks (US10), the statistics (US15) and the coverage analysis (US17) already make use of the history, and the replay added complexity to the interface without a matching benefit for the users.
- **Web and Android only.** The application is delivered for the web and Android (US18). An iOS build would need a paid Apple developer membership or a reinstall every 7 days; on an iPhone the web version is used in the browser.
- **Airport and statistics.** Without a free schedule source, the airport board (US14) is derived from the live traffic: the routes of the enrichment cache and the landings and take-offs seen by the receiver.
- **Weather layer.** A weather layer over the whole map (US24) was added to complement the airport METARs (US11) with the conditions between airports.

## 5. Definition of Done

- Code is merged into `main` through a pull request with a passing CI pipeline.
- Data parsing and processing logic is covered by tests.
- The feature is available in the deployed environment, not only locally.
- Documentation and README files are updated where applicable.
