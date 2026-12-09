import { useEffect, useState } from "react";
import { fetchWeather } from "./api";
import type { Metar } from "./types";

const REFRESH_MS = 10 * 60_000;
/** A METAR older than this is marked as outdated (airports issue one every 30 minutes). */
export const METAR_MAX_AGE_MS = 2 * 3_600_000;

/** Flight category colours as used on aviation weather charts. */
export const CATEGORY_COLORS: Record<string, string> = { VFR: "#3E9B5B", MVFR: "#3B7DD8", IFR: "#D2423F", LIFR: "#B0399A" };
export const NO_CATEGORY_COLOR = "#7A8691";

export const isOutdated = (m: Metar, now = Date.now()) => now - Date.parse(m.observed) > METAR_MAX_AGE_MS;

/** Wind as written in a METAR: "240° 12 kt", "VRB 3 kt", "Calm". */
export function windText(m: Metar, calm: string): string {
	if (m.wind_speed_kt === null) return "—";
	if (m.wind_speed_kt === 0) return calm;
	const dir = m.wind_dir_deg === null ? "VRB" : `${String(Math.round(m.wind_dir_deg)).padStart(3, "0")}°`;
	return `${dir} ${m.wind_speed_kt}${m.wind_gust_kt ? `G${m.wind_gust_kt}` : ""} kt`;
}

/** METARs of the airports of the region, refreshed every 10 minutes (US11). */
export function useWeather(): Metar[] {
	const [metars, setMetars] = useState<Metar[]>([]);
	useEffect(() => {
		const ctrl = new AbortController();
		const load = () => fetchWeather(ctrl.signal).then(setMetars).catch(() => {});
		load();
		const timer = setInterval(load, REFRESH_MS);
		return () => {
			ctrl.abort();
			clearInterval(timer);
		};
	}, []);
	return metars;
}

const ICAO = /^[A-Z]{4}$/;

/**
 * METARs of the origin and destination airports of the open aircraft (US11), fetched when the route
 * changes and refreshed every 10 minutes; the backend caches them per airport.
 */
export function useRouteWeather(origin: string | null, dest: string | null): { origin?: Metar; dest?: Metar } {
	const [metars, setMetars] = useState<Metar[]>([]);
	const ids = [origin, dest].filter((x): x is string => !!x && ICAO.test(x));
	const key = ids.join(",");
	useEffect(() => {
		setMetars([]);
		if (!key) return;
		const ctrl = new AbortController();
		const load = () => fetchWeather(ctrl.signal, key.split(",")).then(setMetars).catch(() => {});
		load();
		const timer = setInterval(load, REFRESH_MS);
		return () => {
			ctrl.abort();
			clearInterval(timer);
		};
	}, [key]);
	return { origin: metars.find((m) => m.station === origin), dest: metars.find((m) => m.station === dest) };
}
