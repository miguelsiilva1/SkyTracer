/** Backend address; `EXPO_PUBLIC_API_URL` overrides it (for example a local backend). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "https://skytracer.tail46dc6e.ts.net").replace(/\/+$/, "");

export const WS_URL = API_URL.replace(/^http/, "ws") + "/ws/live";

/** Map start: centred on the receiver area (Porto). */
export const MAP_CENTER: [number, number] = [-8.6, 41.3];
export const MAP_ZOOM = 6.5;

/** Track window shown for the selected aircraft, and how often it is refreshed. */
export const TRACK_MINUTES = 60;
export const TRACK_REFRESH_MS = 15_000;

/** Cesium ion access token for the 3D view (US16); without it the 3D view is not offered. */
export const CESIUM_ION_TOKEN = (process.env.EXPO_PUBLIC_CESIUM_ION_TOKEN ?? "").trim(); // a pasted value may end with a line break

/** Public address of the web app; the mobile app opens its 3D view there. */
export const SITE_URL = "https://miguelsiilva1.github.io/SkyTracer/";
