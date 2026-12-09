/**
 * Weather layer of the map: one quantity (temperature, wind, precipitation or humidity) drawn as a
 * colour field over the area shown, and on the web the wind as moving particles. Data from
 * `GET /weather/grid` (Open-Meteo), read again when the area changes and every 15 minutes.
 */
import { useEffect, useState } from "react";
import { fetchWeatherGrid } from "./api";
import type { WeatherGrid } from "./types";

export const WX_LAYERS = ["off", "temp", "wind", "rain", "humidity"] as const;
export type WxLayer = (typeof WX_LAYERS)[number];
export type WxQuantity = Exclude<WxLayer, "off">;

export interface WxSettings {
	layer: WxLayer;
	particles: boolean;
}

const REFRESH_MS = 15 * 60_000;

/** Grid values of each quantity. */
export const WX_FIELD: Record<WxQuantity, keyof Pick<WeatherGrid, "temp_c" | "wind_kt" | "precip_mmh" | "humidity_pct">> = {
	temp: "temp_c",
	wind: "wind_kt",
	rain: "precip_mmh",
	humidity: "humidity_pct",
};

export const WX_UNIT: Record<WxQuantity, string> = { temp: "°C", wind: "kt", rain: "mm/h", humidity: "%" };

/**
 * Colour scale of each quantity: [value, colour, opacity]. Precipitation fades out below 0.1 mm/h,
 * so a dry area shows the map below.
 */
export const WX_STOPS: Record<WxQuantity, readonly [number, string, number][]> = {
	temp: [
		[-10, "#5E4FA2", 1],
		[0, "#3288BD", 1],
		[8, "#66C2A5", 1],
		[14, "#ABDDA4", 1],
		[20, "#FEE08B", 1],
		[26, "#FDAE61", 1],
		[32, "#F46D43", 1],
		[40, "#9E0142", 1],
	],
	wind: [
		[0, "#3288BD", 1],
		[5, "#66C2A5", 1],
		[10, "#ABDDA4", 1],
		[15, "#FEE08B", 1],
		[25, "#FDAE61", 1],
		[35, "#F46D43", 1],
		[50, "#D53E4F", 1],
		[70, "#9E0142", 1],
	],
	rain: [
		[0, "#9CCBEA", 0],
		[0.1, "#9CCBEA", 1],
		[0.5, "#5AA9E6", 1],
		[1, "#2F6FD6", 1],
		[2.5, "#3F3FBF", 1],
		[5, "#8E3FBF", 1],
		[10, "#D1338F", 1],
		[20, "#E8402F", 1],
	],
	humidity: [
		[0, "#C98A3C", 1],
		[30, "#E6C57A", 1],
		[50, "#E9EDC9", 1],
		[70, "#7FC8C8", 1],
		[85, "#3F8FBF", 1],
		[100, "#25478F", 1],
	],
};

/** Opacity of the colour field, so the map below stays readable. */
export const FIELD_OPACITY = 0.55;

const hex = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

/** Colour of a value as [r, g, b, a] (0–255), interpolated between the stops of the scale. */
export function colourOf(q: WxQuantity, v: number): [number, number, number, number] {
	const stops = WX_STOPS[q];
	const first = stops[0]!;
	const last = stops[stops.length - 1]!;
	if (v <= first[0]) return [...hex(first[1]), first[2] * 255];
	if (v >= last[0]) return [...hex(last[1]), last[2] * 255];
	const i = stops.findIndex(([x]) => x > v);
	const [x0, c0, a0] = stops[i - 1]!;
	const [x1, c1, a1] = stops[i]!;
	const f = (v - x0) / (x1 - x0);
	const [r0, g0, b0] = hex(c0);
	const [r1, g1, b1] = hex(c1);
	return [r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f, (a0 + (a1 - a0) * f) * 255];
}

/** Wind as the components towards east and north (kt) at each grid point. */
export function windComponents(g: WeatherGrid): { u: (number | null)[]; v: (number | null)[] } {
	const u: (number | null)[] = [];
	const v: (number | null)[] = [];
	g.wind_kt.forEach((s, i) => {
		const d = g.wind_dir_deg[i];
		if (s === null || d === null || d === undefined) {
			u.push(null);
			v.push(null);
			return;
		}
		// the direction is where the wind comes from: it blows the other way
		const rad = (d * Math.PI) / 180;
		u.push(-s * Math.sin(rad));
		v.push(-s * Math.cos(rad));
	});
	return { u, v };
}

/** Value at a position, interpolated between the four grid points around it; null outside the grid or without data. */
export function sample(g: WeatherGrid, values: (number | null)[], lon: number, lat: number): number | null {
	const x = (lon - g.west) / g.step;
	const y = (lat - g.south) / g.step;
	if (x < 0 || y < 0 || x > g.nx - 1 || y > g.ny - 1) return null;
	const i = Math.min(Math.floor(x), g.nx - 2);
	const j = Math.min(Math.floor(y), g.ny - 2);
	const fx = x - i;
	const fy = y - j;
	const a = values[j * g.nx + i];
	const b = values[j * g.nx + i + 1];
	const c = values[(j + 1) * g.nx + i];
	const d = values[(j + 1) * g.nx + i + 1];
	if (a == null || b == null || c == null || d == null) return null;
	return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

/** The grid over the area shown, while a weather layer is on; the last one stays while a new area loads. */
export function useWeatherGrid(layer: WxLayer, bbox: [number, number, number, number] | null) {
	const [grid, setGrid] = useState<WeatherGrid | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState(false);
	const on = layer !== "off";
	const key = bbox?.join(",") ?? "";
	useEffect(() => {
		if (!on || !key) return;
		const area = key.split(",").map(Number) as [number, number, number, number];
		const ctrl = new AbortController();
		const load = () => {
			setLoading(true);
			fetchWeatherGrid(area, ctrl.signal)
				.then((g) => {
					setGrid(g);
					setError(false);
				})
				.catch(() => !ctrl.signal.aborted && setError(true))
				.finally(() => !ctrl.signal.aborted && setLoading(false));
		};
		load();
		const timer = setInterval(load, REFRESH_MS);
		return () => {
			ctrl.abort();
			clearInterval(timer);
		};
	}, [on, key]);
	return { grid: on ? grid : null, loading, error };
}
