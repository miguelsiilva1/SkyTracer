import { API_URL } from "./config";
import type { AirportBoard, Coverage, DailyStats, KnownAircraft, Metar, ReplayWindow, TrackPoint, WeatherGrid } from "./types";

export async function fetchTrack(hex: string, minutes: number, signal?: AbortSignal): Promise<TrackPoint[]> {
	const resp = await fetch(`${API_URL}/aircraft/${hex}/track?minutes=${minutes}`, { signal });
	if (!resp.ok) throw new Error(`track: HTTP ${resp.status}`);
	return resp.json();
}

/** Stored data of an aircraft the receiver has seen (US09); null when it is unknown. */
export async function fetchAircraft(hex: string, signal?: AbortSignal): Promise<KnownAircraft | null> {
	const resp = await fetch(`${API_URL}/aircraft/${hex}`, { signal });
	if (resp.status === 404) return null;
	if (!resp.ok) throw new Error(`aircraft: HTTP ${resp.status}`);
	return resp.json();
}

/** Stored positions from `from` − 60 s to `from` + `minutes`, for the replay (US12). */
export async function fetchReplay(from: Date, minutes: number, signal?: AbortSignal): Promise<ReplayWindow> {
	const resp = await fetch(`${API_URL}/replay?from=${from.toISOString()}&minutes=${minutes}`, { signal });
	if (!resp.ok) throw new Error(`replay: HTTP ${resp.status}`);
	return resp.json();
}

/** Last time the backend read the course receiver (`GET /health`); null if it never did. */
export async function fetchReceiverRead(signal?: AbortSignal): Promise<Date | null> {
	const resp = await fetch(`${API_URL}/health`, { signal });
	if (!resp.ok) throw new Error(`health: HTTP ${resp.status}`);
	const { last_read } = (await resp.json()) as { last_read: string | null };
	return last_read ? new Date(last_read) : null;
}

/** Receiver coverage for one altitude band, or all of them when `band` is null (US17). */
export async function fetchCoverage(band: number | null, signal?: AbortSignal): Promise<Coverage> {
	const resp = await fetch(`${API_URL}/coverage${band === null ? "" : `?band=${band}`}`, { signal });
	if (!resp.ok) throw new Error(`coverage: HTTP ${resp.status}`);
	return resp.json();
}

/** Latest METAR of the airports of the region (US11). */
/** METARs of the region, or of the given airports (ICAO codes, at most 4). */
export async function fetchWeather(signal?: AbortSignal, ids?: string[]): Promise<Metar[]> {
	const query = ids?.length ? `?ids=${ids.map(encodeURIComponent).join(",")}` : "";
	const resp = await fetch(`${API_URL}/weather${query}`, { signal });
	if (!resp.ok) throw new Error(`weather: HTTP ${resp.status}`);
	return resp.json();
}

/** Temperature, humidity, precipitation and wind over an area (west, south, east, north). */
export async function fetchWeatherGrid(bbox: [number, number, number, number], signal?: AbortSignal): Promise<WeatherGrid> {
	const resp = await fetch(`${API_URL}/weather/grid?bbox=${bbox.map((v) => v.toFixed(3)).join(",")}`, { signal });
	if (!resp.ok) throw new Error(`weather grid: HTTP ${resp.status}`);
	return resp.json();
}

/** Arrivals and departures of Porto Airport, from the live state (US14). */
export async function fetchAirport(signal?: AbortSignal): Promise<AirportBoard> {
	const resp = await fetch(`${API_URL}/airport`, { signal });
	if (!resp.ok) throw new Error(`airport: HTTP ${resp.status}`);
	return resp.json();
}

/** Statistics of one of the last days, or of today when `day` is null (US15). */
export async function fetchStats(day: string | null, signal?: AbortSignal): Promise<DailyStats> {
	const resp = await fetch(`${API_URL}/stats${day ? `?day=${day}` : ""}`, { signal });
	if (!resp.ok) throw new Error(`stats: HTTP ${resp.status}`);
	return resp.json();
}
