# app — Expo (React Native)

A single codebase for **web, Android and iOS**. It shows the aircraft received by the Porto receiver on a live map, using the SkyTracer API.

## Running

```bash
cd app
npm install          # also copies the MapLibre worker to public/
npm run web          # development server (web)
npm run typecheck
npm run build:web    # static export to app/dist/, served under /SkyTracer
```

Android and iOS builds run on EAS Build (no local Android SDK or Xcode needed), with the profiles in `eas.json`:

```bash
npx eas-cli build -p android --profile preview      # self-contained APK to install and share
npx eas-cli build -p android --profile development  # development client, loads the code from `npx expo start`
```

The app uses the production API by default; `EXPO_PUBLIC_API_URL` points it to another backend (for example a local backend). The API only accepts browser requests from the production site and from the Expo development server (`localhost:8081`).

## Structure

```
App.tsx                       layout: map, header and aircraft panel
src/
  useReplay.ts                airspace replay from the stored history, in 10-minute windows (US12)
  useLiveAircraft.ts          live state from WS /ws/live, with automatic reconnection (US06); reports the visible area
  api.ts                      REST calls (track, US10; stored aircraft, US09; weather, US11 and US24)
  weatherLayer.ts             weather layer settings, colour scales, interpolation and the grid of the area shown (US24)
  storage(.web).ts            settings kept on the device: localStorage (web), SQLite key-value store (native)
  fonts(.web).ts              B612 fonts: Google Fonts (web), expo-font (native)
  alerts.ts                   alert settings, matching and firing once per appearance (US13)
  filters.ts                  search keywords and quick filters over the live state (US08, US09)
  altitude.ts                 altitude colour scale shared by icons, track and legend
  theme.ts                    design tokens: day and night palettes, map styles, type scale, spacing
  ThemeContext.tsx            day / night theme, remembered on the device
  components/
    LiveMap.web.tsx           maplibre-gl map (browser)
    LiveMap.tsx               MapLibre Native map (Android and iOS, US18)
    mapData.ts                props, GeoJSON, layers and base map tint shared by both maps
    weatherCanvas.ts          weather layer on the web: colour field image and animated wind particles (US24)
    WeatherLayer.tsx          weather menu section and the colour scale over the map (US24)
    ReplayTimeField(.web).tsx replay date and time: browser field on the web, system pickers on Android
    AircraftPanel.tsx         aircraft details as a flight progress strip: route, live values, photo (US03, US04, US07)
    AircraftSheet.tsx         bottom sheet holding the aircraft panel on narrow screens: half or fully open, swipe down to close
    TopBar.tsx                application bar: status, search, and the filters, alerts and settings menus;
                              on narrow screens the search goes to a second row and the menus are grouped in one
    Legend.tsx                altitude scale and sources, over the map corner (in the menu on narrow screens)
    ReplayBar.tsx             replay controls: time, play and pause, speed, jumps, back to live (US12)
    Alerts.tsx                alert settings section and the alerts shown over the map (US13)
    SearchFilters.tsx         search field and results (US09), quick filters (US08)
assets/source/                SVG sources of the app icon, splash and favicon (PNGs rendered from them)
```

## Visual design

The interface borrows from aeronautical charts and ATC flight progress strips. Text uses B612, the typeface designed by Airbus for cockpit displays, and B612 Mono for codes (callsigns, squawks, ICAO and IATA codes). The day theme uses chart-paper tones with aeronautical blue and chart magenta; the night theme uses instrument-panel navy. Aircraft, tracks and the legend share one altitude colour scale.

Expo picks the `.web.tsx` / `.web.ts` files on the web and the others on Android and iOS. The native map uses `@maplibre/maplibre-react-native`, which relies on native code and therefore requires a *development build* (EAS Build) instead of Expo Go.

## Deployment

The web build is published to GitHub Pages by the `Web app (GitHub Pages)` workflow on every push to `main` that changes `app/`, at https://miguelsiilva1.github.io/SkyTracer/. The published site needs no local process: it connects directly to the production API. The Android APK (`preview` profile) is built on EAS and also connects directly to the production API.
