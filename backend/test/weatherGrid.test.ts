import { afterEach, describe, expect, it, vi } from "vitest";
import { clampBBox, parseBBox, parseOpenMeteo, stepFor, TILE, tilePoints, tilesFor, WeatherGrid } from "../src/weatherGrid";
import { mockFetch } from "./helpers";

afterEach(() => vi.restoreAllMocks());

/** An Open-Meteo answer for the locations of a request: temperature = latitude, wind from the west. */
function answer(url: URL) {
	const lats = url.searchParams.get("latitude")!.split(",").map(Number);
	return lats.map((lat) => ({
		current: { time: "2026-12-09T15:15", interval: 900, temperature_2m: lat, relative_humidity_2m: 60, precipitation: 0.5, wind_speed_10m: 10, wind_direction_10m: 270 },
	}));
}

describe("grid geometry", () => {
	it("chooses the smallest step that covers the area with at most 8 steps", () => {
		expect(stepFor([-8.9, 41, -8.3, 41.4])).toBe(0.1);
		expect(stepFor([-10, 40, -7, 43])).toBe(0.5);
		expect(stepFor([-12, 36, 4, 44])).toBe(2);
		expect(stepFor([-180, -80, 180, 80])).toBe(8);
	});

	it("covers the area with fixed tiles, so panning reuses them", () => {
		expect(tilesFor([-10, 40, -7, 43], 0.5)).toEqual({ x0: -5, x1: -4, y0: 20, y1: 21 });
		const pts = tilePoints(0.5, -5, 20);
		expect(pts).toHaveLength(TILE * TILE);
		expect(pts[0]).toEqual({ lat: 40, lon: -10 });
		expect(pts[TILE * TILE - 1]).toEqual({ lat: 41.5, lon: -8.5 });
	});

	it("reduces an area larger than the coarsest grid", () => {
		expect(clampBBox([-180, -80, 180, 80])).toEqual([-32, -32, 32, 32]);
		expect(clampBBox([-10, 40, -7, 43])).toEqual([-10, 40, -7, 43]);
	});

	it("parses the area and limits the longitudes", () => {
		expect(parseBBox("-10,40,-7,43")).toEqual([-10, 40, -7, 43]);
		expect(parseBBox("-200,40,-7,43")).toEqual([-180, 40, -7, 43]);
		expect(parseBBox("-7,40,-10,43")).toBeNull();
		expect(parseBBox("a,b,c,d")).toBeNull();
		expect(parseBBox(null)).toBeNull();
	});
});

describe("parseOpenMeteo", () => {
	it("reads the values in order and converts precipitation to mm/h", () => {
		const { points, time } = parseOpenMeteo(
			[{ current: { time: "2026-12-09T15:15", interval: 900, temperature_2m: 14.3, relative_humidity_2m: 57, precipitation: 0.4, wind_speed_10m: 3.3, wind_direction_10m: 324 } }, {}],
			2,
		);
		expect(time).toBe("2026-12-09T15:15:00Z");
		expect(points[0]).toEqual({ temp_c: 14.3, humidity_pct: 57, precip_mmh: 1.6, wind_kt: 3.3, wind_dir_deg: 324 });
		expect(points[1]).toBeNull();
	});

	it("accepts the object answered for a single location", () => {
		expect(parseOpenMeteo({ current: { temperature_2m: 5 } }, 1).points[0]?.temp_c).toBe(5);
	});
});

describe("WeatherGrid", () => {
	const now = Date.parse("2026-12-09T15:20:00Z");

	it("reads the missing tiles in one call and assembles the grid from the south-west", async () => {
		const seen = mockFetch((url) => Response.json(answer(url)));
		const grid = await new WeatherGrid("test").get([-10, 40, -7, 43], now);
		expect(seen).toHaveLength(1);
		expect(seen[0]!.searchParams.get("latitude")!.split(",")).toHaveLength(4 * TILE * TILE);
		expect(grid).toMatchObject({ step: 0.5, west: -10, south: 40, nx: 8, ny: 8, time: "2026-12-09T15:15:00Z" });
		// temperature = latitude of the point: row j is at 40 + 0.5 j
		expect(grid.temp_c[0]).toBe(40);
		expect(grid.temp_c[7 * 8 + 7]).toBe(43.5);
		expect(grid.precip_mmh[0]).toBe(2);
	});

	it("keeps the tiles for a while and only reads the new ones when panning", async () => {
		const seen = mockFetch((url) => Response.json(answer(url)));
		const g = new WeatherGrid("test");
		await g.get([-10, 40, -7, 43], now);
		await g.get([-10, 40, -7, 43], now + 60_000);
		expect(seen).toHaveLength(1);
		await g.get([-8, 40, -5, 43], now + 60_000);
		expect(seen).toHaveLength(2);
		expect(seen[1]!.searchParams.get("latitude")!.split(",")).toHaveLength(2 * TILE * TILE);
		await g.get([-10, 40, -7, 43], now + 31 * 60_000);
		expect(seen).toHaveLength(3);
	});

	it("shares one read between requests made at the same time", async () => {
		const seen = mockFetch((url) => Response.json(answer(url)));
		const g = new WeatherGrid("test");
		await Promise.all([g.get([-10, 40, -7, 43], now), g.get([-10, 40, -7, 43], now)]);
		expect(seen).toHaveLength(1);
	});

	it("answers empty points when the service fails, and the old tiles after", async () => {
		let down = true;
		mockFetch((url) => (down ? new Response(null, { status: 503 }) : Response.json(answer(url))));
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const g = new WeatherGrid("test");
		expect((await g.get([-10, 40, -7, 43], now)).temp_c.every((v) => v === null)).toBe(true);
		down = false;
		expect((await g.get([-10, 40, -7, 43], now + 60_000)).temp_c[0]).toBeNull(); // waits before trying again
		await g.get([-10, 40, -7, 43], now + 3 * 60_000);
		down = true;
		expect((await g.get([-10, 40, -7, 43], now + 40 * 60_000)).temp_c[0]).toBe(40);
	});

	it("never asks for points past the antimeridian, and a rejected request does not pause the reads", async () => {
		const seen = mockFetch((url) => {
			const lons = url.searchParams.get("longitude")!.split(",").map(Number);
			if (lons.some((l) => Math.abs(l) > 180)) return new Response(null, { status: 400 });
			return Response.json(answer(url));
		});
		const g = new WeatherGrid("test");
		const grid = await g.get([150, 40, 180, 60], now);
		expect(grid.temp_c.some((v) => v !== null)).toBe(true);
		expect(seen.every((u) => u.searchParams.get("longitude")!.split(",").every((l) => Math.abs(Number(l)) <= 180))).toBe(true);
	});
});
