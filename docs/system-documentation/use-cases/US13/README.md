# US13 — Configure alerts

**Epic:** E3 · **Priority:** S · **SP:** 5 · **Status:** ✅ implemented in Sprint 1 (brought forward)

## User Story

> As a user, I want to enable/disable and configure alerts (emergency 7500/7600/7700, specific aircraft or model, military).

The scope was revised in Sprint 2: alerts are now configured on favourites (US19), while emergency and military aircraft are covered by the quick filters (US08) and by map highlighting.

## Acceptance Criteria

- Alerts are configured per favourite (US19): each favourite aircraft or flight has a bell toggle, off by default; when it is on, the user is alerted when that aircraft (ICAO address) or flight (callsign) appears.
- Emergency (squawk 7500, 7600, 7700) and military aircraft are not alerts. They are found with the "Emergencies" and "Military" quick filters (US08) and highlighted on the map.
- An alert fires once when the favourite appears and does not repeat while it remains received; it fires again if the aircraft disappears and comes back.
- Alerts cover the whole area of the adsb.fi network, not only the visible map: the server also sends the favourite aircraft and flights from anywhere.
- Each alert shows the callsign, the time and the favourite that matched; choosing it centres the map on the aircraft and opens its panel; it can be dismissed. At most four are shown.
- Optionally, alerts are also shown as browser notifications, after the browser grants permission; the switch is in the Favourites menu.
- The bell state and the notification setting persist on the device. Alerts follow the live airspace only, not the replay (US12).

## Preconditions

- The map is open and receiving the live state (US06).
- The user has saved at least one favourite (US19).

## Postconditions

- The user is told when a favourite with its bell on appears.

## Main Success Scenario

1. The user opens the Favourites menu and turns on the bell of a favourite.
2. The app saves the change on the device; the favourites are sent to the system with the visible map area.
3. The system sends, with every live update, the aircraft in the visible area plus the favourite aircraft and flights anywhere.
4. The favourite appears; the app shows an alert (and a browser notification, if enabled).
5. The user chooses the alert; the app centres the map on the aircraft and opens its panel.

## Alternative Flows / Exceptions

| Step | Condition | System response |
|---|---|---|
| 4 | The favourite was already alerted and is still received | No new alert |
| 4 | Browser notifications denied | Alerts are shown in the app only |

## Design Rationale

- Alerts were tied to favourites so that the user is only interrupted by aircraft and flights they chose. Emergency and military aircraft became quick filters and map highlights: in a busy airspace they appeared often enough to make constant alerts a distraction.
- Matching runs in the app, over the live state it already receives, so settings stay on the device and need no account (US20).
- Because the server only sends the adsb.fi aircraft in the visible area (US23), it also receives the favourite identifiers and sends the few aircraft they match anywhere; without this, an alert could fire for an aircraft that the next update no longer contains. Military aircraft from anywhere are requested only while the military filter is on.
- Military status comes from the adsb.fi database flag, the only free source available; other heuristics (callsign prefixes, address ranges) were not used because they produce false positives.

## Diagrams

- [SSD](puml/ssd_us13.puml) · ![SSD](svg/ssd_us13.svg)
- [SD](puml/sd_us13.puml) · ![SD](svg/sd_us13.svg)
