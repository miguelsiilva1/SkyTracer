# US19 — Save favourites

**Epic:** E5 · **Priority:** C · **SP:** 2 · **Status:** ✅ delivered in Sprint 2 (brought forward from Sprint 4)

## User Story

> As a user, I want to save favourite flights or aircraft.

## Acceptance Criteria

- The star next to the callsign in the aircraft panel opens a short choice: save **this aircraft** (by ICAO address, shown with its registration and type, so the same airframe is followed on any flight) or **this flight** (by callsign, shown with its route, so the same flight is followed whichever aircraft operates it). Both can be saved; choosing a saved option again removes it.
- The star is filled while the aircraft or its flight is a favourite. The flight option is not offered when the aircraft transmits no callsign.
- The Favourites menu of the title block lists the favourites with their live status: in the air with the altitude, on the ground, or not seen now.
- Choosing a favourite that is received centres the map on it and opens its panel; the menu closes.
- Each favourite can be removed from the list and has a bell toggle that enables its alert (US13). The same menu holds the browser notifications switch.
- Favourite aircraft and flights are received from the whole adsb.fi network, not only from the visible map area.
- Up to 20 favourites can be saved. Favourites persist on the device. On narrow screens the Favourites section is part of the single menu.

## Preconditions

- The map is open and receiving the live state (US06).

## Postconditions

- The favourite is stored on the device and the system sends it from anywhere with every live update.

## Main Success Scenario

1. The user opens the panel of an aircraft and chooses the star.
2. The app shows the two options, aircraft and flight, each with what it follows.
3. The user chooses one; the app saves it on the device and fills the star.
4. The app sends the favourite identifiers to the system with the visible map area.
5. The user opens the Favourites menu; the app lists the favourites with their live status.
6. The user chooses a favourite that is received; the app centres the map on it and opens its panel.

## Alternative Flows / Exceptions

| Step | Condition | System response |
|---|---|---|
| 2 | The aircraft transmits no callsign | Only the aircraft option is shown |
| 3 | 20 favourites are already saved | The favourite is not added |
| 5 | A favourite is not received now | Shown as "not seen now"; it cannot be chosen |

## Design Rationale

- An aircraft and a flight are different things to follow: a spotter follows an airframe across its rotations, a passenger or a relative follows a scheduled flight whatever aircraft is assigned. Keeping both kinds, chosen explicitly, avoids guessing the user's intent.
- Favourites are stored on the device, like the other settings, so they need no account (US20).
- The identifiers are sent with the view of the map, reusing the watch list the server already supports, so favourites outside the visible area are still received and their status stays current. The limit of 20 matches what the server accepts.
- Alerts (US13) are an option of each favourite instead of a separate list, so the user configures what to follow in one place.

## Diagrams

- [SSD](puml/ssd_us19.puml) · ![SSD](svg/ssd_us19.svg)
