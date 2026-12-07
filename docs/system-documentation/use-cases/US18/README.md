# US18 — Cross-platform application

**Epic:** E5 · **Priority:** M · **SP:** 8 · **Status:** 🟡 web and Android done in Sprint 2 (brought forward); iOS pending

## User Story

> As a user, I want to use the application on the web, Android, and iOS with the same features.

## Acceptance Criteria

- The app is a single Expo (React Native) codebase that builds for the web, Android, and iOS. Only the map component, the settings storage, the fonts and the replay date field have a platform-specific file (`.web.tsx` / `.tsx`); everything else is shared.
- The map uses `maplibre-gl` on the web and `@maplibre/maplibre-react-native` (MapLibre Native) on Android and iOS, with the same base maps, theme tints, aircraft icons, selection ring and track. The GeoJSON and the layer definitions come from one shared module, so both maps draw the same layers.
- Live map, aircraft panel, track, search, filters, alerts, replay, the receiver notice and both languages (US06–US10, US12, US13, US21, US23) work on every platform. On narrow screens the aircraft panel is a bottom sheet.
- The theme, language and alert settings are kept on the device: `localStorage` on the web, a SQLite key-value store (`expo-sqlite/kv-store`) on Android and iOS.
- On Android the replay time is chosen with the system date and time pickers, in UTC.
- The web version is published to GitHub Pages by CI. The Android app is built by EAS Build as an installable APK that works on its own, against the production API.

## Main Success Scenario

1. The user installs the APK on Android, or opens the web address.
2. The app loads its fonts and the saved settings, and opens the map on the Porto area.
3. The app downloads the base map for the theme, tints it, and draws the aircraft received over `/ws/live`.
4. The user selects an aircraft, filters, sets alerts or starts a replay, exactly as on the web.

## Alternative Flows / Exceptions

| Step | Condition | System response |
|---|---|---|
| 2 | Fonts cannot be loaded | The app opens in the system font |
| 2 | No saved settings | The device theme and language are used |
| 3 | The base map cannot be downloaded | The map area shows the theme background; aircraft are drawn when it loads |

## Design Rationale

- MapLibre Native was chosen over `react-native-maps` (Apple Maps on iOS, Google Maps on Android): it renders the same vector base maps and style layers as the web, needs no API key or billing account, and keeps one visual design across platforms. Its cost is a native module, which requires a development build instead of Expo Go.
- The base map style is downloaded as JSON and tinted in JavaScript before it is given to the native map, which applies the same tint the web map sets through `setPaintProperty`.
- `expo-sqlite/kv-store` offers synchronous reads, so the first render already uses the saved theme and language, as `localStorage` does on the web.
- Android builds run on EAS Build (Expo's cloud service), so no Android SDK is needed locally. Two profiles exist: `development` (a development client that loads the code from the development server) and `preview` (a self-contained APK to share with testers).
- iOS uses the same code. Installing on an iPhone requires either a paid Apple Developer Program membership (TestFlight, no local Xcode needed) or Xcode with a free Apple ID (re-signed every 7 days); the choice is left for Sprint 3.

## Diagrams

- [SSD](puml/ssd_us18.puml) · ![SSD](svg/ssd_us18.svg)
- [SD](puml/sd_us18.puml) · ![SD](svg/sd_us18.svg)
