# US18 — Web and Android application

**Epic:** E5 · **Priority:** M · **SP:** 8 · **Status:** ✅ web and Android

## User Story

> As a user, I want to use the application on the web and on Android with the same features.

## Acceptance Criteria

- The app is a single Expo (React Native) codebase that builds for the web and Android. Only the map component, the settings storage and the fonts have a platform-specific file (`.web.tsx` / `.tsx`); everything else is shared.
- The map uses `maplibre-gl` on the web and `@maplibre/maplibre-react-native` (MapLibre Native) on Android, with the same base maps, theme tints, aircraft icons, selection ring and track. The GeoJSON and the layer definitions come from one shared module, so both maps draw the same layers.
- Live map, aircraft panel, track, search, filters, favourites and alerts, the airport board and statistics, coverage, weather, the receiver notice and both languages work on both platforms; the 3D view (US16) opens in the browser. On narrow screens the aircraft panel is a bottom sheet.
- The theme, language and alert settings are kept on the device: `localStorage` on the web, a SQLite key-value store (`expo-sqlite/kv-store`) on Android.
- The web version is published to GitHub Pages by CI. The Android app is built by EAS Build as an installable APK that works on its own, against the production API.

## Main Success Scenario

1. The user installs the APK on Android, or opens the web address.
2. The app loads its fonts and the saved settings, and opens the map on the Porto area.
3. The app downloads the base map for the theme, tints it, and draws the aircraft received over `/ws/live`.
4. The user selects an aircraft, filters, or sets alerts, exactly as on the web.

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
- No iOS build is delivered. Expo could build the same code for iOS, but installing it on an iPhone requires a paid Apple Developer Program membership or Xcode with a free Apple ID (the app must be reinstalled every 7 days). For a course project this cost is not justified: on an iPhone the web version is used in the browser, with the same features.

## Diagrams

- [SSD](puml/ssd_us18.puml) · ![SSD](svg/ssd_us18.svg)
- [SD](puml/sd_us18.puml) · ![SD](svg/sd_us18.svg)
