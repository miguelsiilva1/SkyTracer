/**
 * Weather over the area shown on the map: temperature, relative humidity, precipitation and wind
 * at the points of a regular grid, from the Open-Meteo forecast API (public, no key; data under
 * CC BY 4.0). The grid spacing follows the size of the area, so a view never asks for more than
 * about MAX_STEPS × MAX_STEPS points.
 *
 * The grid is split into tiles of TILE × TILE points with fixed positions, so panning reuses the
 * tiles already read. Each tile is kept in memory for TILE_TTL_MS and shared by every client; the
 * missing tiles of a request are read together in one call. Open-Meteo counts each location as a
 * call, so at most HOURLY_BUDGET locations are read per hour: past that, only the tiles in memory
 * are answered.
 */

export const STEPS = [0.1, 0.25, 0.5, 1, 2, 4, 8];
export const MAX_STEPS = 8;
export const TILE = 4;
const TILE_TTL_MS = 30 * 60_000;
const RETRY_MS = 2 * 60_000; // after a failed read, the service is left alone for a while
const HOURLY_BUDGET = 3000;
const MAX_TILES_KEPT = 3000;
const MAX_LAT = 80;
const FETCH_TIMEOUT_MS = 10_000;
const VARIABLES = "temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m";

export type BBox = [number, number, number, number]; // west, south, east, north

/** Values at one grid point; null where the API gave none. */
export interface Point {
	temp_c: number | null;
	humidity_pct: number | null;
	precip_mmh: number | null;
	wind_kt: number | null;
	wind_dir_deg: number | null; // where the wind blows from
}

/** The answer of `GET /weather/grid`: values in rows from south to north, west to east in each row. */
export interface WeatherGridData {
	step: number;
	west: number;
	south: number;
	nx: number;
	ny: number;
	time: string | null; // ISO 8601, time of the model values (UTC)
	temp_c: (number | null)[];
	humidity_pct: (number | null)[];
	precip_mmh: (number | null)[];
	wind_kt: (number | null)[];
	wind_dir_deg: (number | null)[];
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** Grid spacing for an area: the smallest step that covers it with at most MAX_STEPS steps per side. */
export function stepFor([west, south, east, north]: BBox): number {
	const span = Math.max(east - west, north - south);
	return STEPS.find((s) => span / s <= MAX_STEPS) ?? STEPS[STEPS.length - 1]!;
}

/** Tile indices (x from west, y from south) that cover an area at a given step. */
export function tilesFor([west, south, east, north]: BBox, step: number) {
	const size = step * TILE;
	const s = Math.max(-MAX_LAT, south);
	const n = Math.min(MAX_LAT, north);
	return {
		x0: Math.floor(west / size),
		x1: Math.floor(east / size),
		y0: Math.floor(s / size),
		y1: Math.floor(n / size),
	};
}

/** Locations of the points of a tile, row by row from the south. */
export function tilePoints(step: number, tx: number, ty: number): { lat: number; lon: number }[] {
	const out: { lat: number; lon: number }[] = [];
	for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) out.push({ lat: round((ty * TILE + j) * step), lon: round((tx * TILE + i) * step) });
	return out;
}

export const openMeteoUrl = (points: { lat: number; lon: number }[]) =>
	"https://api.open-meteo.com/v1/forecast" +
	`?latitude=${points.map((p) => p.lat).join(",")}&longitude=${points.map((p) => p.lon).join(",")}` +
	`&current=${VARIABLES}&wind_speed_unit=kn&cell_selection=nearest`;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * The values of an Open-Meteo answer, in the order the locations were asked (a single location is
 * answered as an object, several as a list). Precipitation is converted from the amount of the last
 * interval to a rate in mm/h.
 */
export function parseOpenMeteo(payload: unknown, count: number): { points: (Point | null)[]; time: string | null } {
	const list = Array.isArray(payload) ? payload : [payload];
	let time: string | null = null;
	const points = Array.from({ length: count }, (_, i): Point | null => {
		const cur = (list[i] as { current?: Record<string, unknown> } | undefined)?.current;
		if (!cur || typeof cur !== "object") return null;
		if (!time && typeof cur.time === "string") time = `${cur.time}:00Z`;
		const precip = num(cur.precipitation);
		const interval = num(cur.interval) ?? 3600;
		return {
			temp_c: num(cur.temperature_2m),
			humidity_pct: num(cur.relative_humidity_2m),
			precip_mmh: precip === null ? null : Math.round(((precip * 3600) / interval) * 100) / 100,
			wind_kt: num(cur.wind_speed_10m),
			wind_dir_deg: num(cur.wind_direction_10m),
		};
	});
	return { points, time };
}

interface Tile {
	at: number;
	time: string | null;
	points: (Point | null)[];
}

export class WeatherGrid {
	private readonly tiles = new Map<string, Tile>();
	private readonly pending = new Map<string, Promise<void>>();
	private budget = { hour: 0, used: 0 };
	private nextRead = 0;

	constructor(private readonly userAgent: string) {}

	/** The grid over an area: the tiles in memory, after reading the missing ones. */
	async get(area: BBox, now: number): Promise<WeatherGridData> {
		const bbox = clampBBox(area);
		const step = stepFor(bbox);
		const { x0, x1, y0, y1 } = tilesFor(bbox, step);
		const keys: { key: string; tx: number; ty: number }[] = [];
		for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) keys.push({ key: `${step}:${tx}:${ty}`, tx, ty });

		const missing = keys.filter(({ key }) => !this.pending.has(key) && !(now - (this.tiles.get(key)?.at ?? -Infinity) < TILE_TTL_MS));
		if (missing.length && now >= this.nextRead && this.spend(missing.length * TILE * TILE, now)) {
			const read = this.read(step, missing, now);
			for (const { key } of missing) this.pending.set(key, read);
			read.finally(() => missing.forEach(({ key }) => this.pending.get(key) === read && this.pending.delete(key))).catch(() => {});
		}
		await Promise.allSettled(keys.map(({ key }) => this.pending.get(key)));

		const nx = (x1 - x0 + 1) * TILE;
		const ny = (y1 - y0 + 1) * TILE;
		const grid: WeatherGridData = {
			step,
			west: round(x0 * TILE * step),
			south: round(y0 * TILE * step),
			nx,
			ny,
			time: null,
			temp_c: new Array(nx * ny).fill(null),
			humidity_pct: new Array(nx * ny).fill(null),
			precip_mmh: new Array(nx * ny).fill(null),
			wind_kt: new Array(nx * ny).fill(null),
			wind_dir_deg: new Array(nx * ny).fill(null),
		};
		for (const { key, tx, ty } of keys) {
			const tile = this.tiles.get(key);
			if (!tile) continue;
			if (tile.time && (!grid.time || tile.time > grid.time)) grid.time = tile.time;
			tile.points.forEach((p, k) => {
				if (!p) return;
				const idx = ((ty - y0) * TILE + Math.floor(k / TILE)) * nx + (tx - x0) * TILE + (k % TILE);
				grid.temp_c[idx] = p.temp_c;
				grid.humidity_pct[idx] = p.humidity_pct;
				grid.precip_mmh[idx] = p.precip_mmh;
				grid.wind_kt[idx] = p.wind_kt;
				grid.wind_dir_deg[idx] = p.wind_dir_deg;
			});
		}
		return grid;
	}

	/** Takes `n` locations from this hour's budget; false when they do not fit. */
	private spend(n: number, now: number): boolean {
		const hour = Math.floor(now / 3_600_000);
		if (hour !== this.budget.hour) this.budget = { hour, used: 0 };
		if (this.budget.used + n > HOURLY_BUDGET) return false;
		this.budget.used += n;
		return true;
	}

	private async read(step: number, tiles: { key: string; tx: number; ty: number }[], now: number): Promise<void> {
		const points = tiles.flatMap(({ tx, ty }) => tilePoints(step, tx, ty));
		// points past the poles or the antimeridian are not asked for: they stay without values
		const valid = points.flatMap((p, i) => (Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? [i] : []));
		try {
			if (!valid.length) return;
			const resp = await fetch(openMeteoUrl(valid.map((i) => points[i]!)), {
				headers: { "User-Agent": this.userAgent },
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			});
			if (!resp.ok) {
				// only an overloaded or failing service is left alone for a while
				if (resp.status === 429 || resp.status >= 500) this.nextRead = now + RETRY_MS;
				throw new Error(`HTTP ${resp.status}`);
			}
			const parsed = parseOpenMeteo(await resp.json(), valid.length);
			const time = parsed.time;
			const values: (Point | null)[] = new Array(points.length).fill(null);
			valid.forEach((i, k) => (values[i] = parsed.points[k]!));
			tiles.forEach(({ key }, i) => {
				this.tiles.delete(key);
				this.tiles.set(key, { at: now, time, points: values.slice(i * TILE * TILE, (i + 1) * TILE * TILE) });
			});
			for (const key of this.tiles.keys()) {
				if (this.tiles.size <= MAX_TILES_KEPT) break;
				this.tiles.delete(key);
			}
		} catch (err) {
			// the tiles in memory, even if old, are still answered; a network error also pauses the reads
			if (!(err instanceof Error && err.message.startsWith("HTTP "))) this.nextRead = now + RETRY_MS;
			console.warn(`weather grid: ${err}`);
		}
	}
}

/** An area larger than the coarsest grid covers is reduced to its middle part. */
export function clampBBox([west, south, east, north]: BBox): BBox {
	const max = MAX_STEPS * STEPS[STEPS.length - 1]!;
	const shrink = (a: number, b: number): [number, number] => (b - a <= max ? [a, b] : [(a + b) / 2 - max / 2, (a + b) / 2 + max / 2]);
	const [w, e] = shrink(west, east);
	const [s, n] = shrink(south, north);
	return [w, s, e, n];
}

/** Parses `west,south,east,north` (longitudes are limited to ±180); null when it is not a valid area. */
export function parseBBox(raw: string | null): BBox | null {
	const parts = raw?.split(",").map(Number);
	if (!parts || parts.length !== 4 || !parts.every(Number.isFinite)) return null;
	const w = Math.max(-180, parts[0]!);
	const e = Math.min(180, parts[2]!);
	const [, s, , n] = parts as BBox;
	if (s < -90 || n > 90 || w >= e || s >= n) return null;
	return [w, s, e, n];
}
