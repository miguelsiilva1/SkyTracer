import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { loadConfig } from "../src/config";
import { handle, startServer } from "../src/server";
import { connect } from "node:net";
import { Tracker } from "../src/tracker";
import adsbdbAircraft from "./fixtures/adsbdb_aircraft.json";
import adsbdbCallsign from "./fixtures/adsbdb_callsign.json";
import planespottersPhotos from "./fixtures/planespotters_photos.json";
import { mockFetch } from "./helpers";

let rpcs: { fn: string; body: any }[];
let selects: URL[];
let positions: object[];
let t: Tracker;
let fetchedUrls: URL[];

const cfg = loadConfig({
	SUPABASE_URL: "https://supabase.test",
	SUPABASE_SECRET_KEY: "test-key",
	HTTP_USER_AGENT: "SkyTracer/test",
	// the adsb.fi network source is enabled by default
});

function receiver() {
	return {
		now: Date.now() / 1000,
		messages: 42,
		aircraft: [
			{ hex: "4d00f1", flight: "LGL32PR ", lat: 41.37, lon: -8.55, altitude: 13425, seen: 0, seen_pos: 0, category: "A3", mlat: [] },
			{ hex: "49004b", altitude: "ground", seen: 2 },
		],
	};
}

function network() {
	return {
		now: Date.now(),
		ac: [
			// also seen by the receiver: contributes only extra parameters
			{ hex: "4d00f1", flight: "LGL32PR ", lat: 41.4, lon: -8.6, alt_baro: 13400, alt_geom: 13850, tas: 410, ias: 300, mach: 0.65, wd: 250, ws: 30, oat: -12, seen: 0, seen_pos: 0 },
			// seen only by the network
			{ hex: "3c6589", flight: "DLH1170 ", r: "D-AIUA", t: "A320", desc: "AIRBUS A-320", lat: 43.1, lon: -5.2, alt_baro: 37000, gs: 450, track: 30, seen: 0, seen_pos: 1, dbFlags: 1 },
		],
	};
}

const METARS = [
	{ icaoId: "LPPR", obsTime: 1796806800, wdir: 240, wspd: 12, visib: "6+", rawOb: "METAR LPPR 090900Z 24012KT CAVOK 07/04 Q1031", lat: 41.235, lon: -8.684 },
	{ icaoId: "GCLP", name: "Gran Canaria Arpt, GC, ES", obsTime: 1796806800, wdir: 20, wspd: 15, visib: "6+", rawOb: "METAR GCLP 090900Z 02015KT CAVOK 21/15 Q1019", lat: 27.93, lon: -15.39 },
	{ icaoId: "ESSD", obsTime: 1796806800, wdir: 180, wspd: 5, visib: "6+", rawOb: "METAR ESSD 090900Z 18005KT 9999 OVC012 M02/M04 Q1002", lat: 60.42, lon: 15.52 },
];
let weatherDown: boolean;

beforeEach(() => {
	weatherDown = false;
	rpcs = [];
	selects = [];
	positions = [];
	t = new Tracker(cfg);
	fetchedUrls = mockFetch(async (url, init) => {
		if (url.hostname === "ads-b.jcboliveira.xyz") return Response.json(receiver());
		if (url.hostname === "opendata.adsb.fi") return Response.json(network());
		if (url.hostname === "aviationweather.gov") {
			if (weatherDown) return new Response(null, { status: 503 });
			const ids = url.searchParams.get("ids")!.split(",");
			return Response.json(METARS.filter((m) => ids.includes(m.icaoId)));
		}
		if (url.hostname === "en.wikipedia.org")
			return Response.json({
				type: "standard",
				thumbnail: { source: "https://upload.wikimedia.test/a320.jpg" },
				content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Airbus_A320_family" } },
			});
		if (url.hostname === "supabase.test") {
			const name = url.pathname.replace("/rest/v1/", "");
			if (name.startsWith("rpc/")) {
				rpcs.push({ fn: name.slice(4), body: JSON.parse(String(init?.body)) });
				if (name === "rpc/daily_stats") return Response.json({ day: JSON.parse(String(init?.body)).p_day, aircraft: 50, top_airlines: [] });
				return new Response(null, { status: 204 });
			}
			selects.push(url);
			if (name === "position") return Response.json(positions);
			if (name === "coverage_cell")
				return Response.json([
					{ lat_idx: 826, lon_idx: -172, alt_band: 4, samples: 12, rssi_samples: 12, rssi_sum: -240, first_seen: "2026-11-20T00:00:00Z", last_seen: "2026-12-08T00:00:00Z" },
				]);
			if (name === "aircraft" && url.searchParams.get("hex") === "eq.4d00f1")
				return Response.json([{ hex: "4d00f1", registration: "LX-LBR", first_seen: "2026-11-24T10:00:00+00:00" }]);
			return Response.json([]);
		}
		if (url.pathname.endsWith("/aircraft/4d00f1")) return Response.json(adsbdbAircraft);
		if (url.pathname.endsWith("/callsign/LGL32PR")) return Response.json(adsbdbCallsign);
		if (url.pathname.endsWith("/hex/4d00f1")) return Response.json(planespottersPhotos);
		return Response.json({ response: "unknown" }, { status: 404 });
	});
});

afterEach(() => vi.restoreAllMocks());

const get = (path: string) => t.handle(new Request(`https://api${path}`));

async function tick(times = 1) {
	for (let i = 0; i < times; i++) await t.tick(Date.now() + i * 3000);
}

describe("Tracker", () => {
	it("collects, enriches and flushes the history to Supabase", async () => {
		await tick(2);

		const batch = rpcs.find((r) => r.fn === "record_batch")!.body;
		expect(batch.p_aircraft.map((a: any) => a.hex).sort()).toEqual(["49004b", "4d00f1"]);
		expect(batch.p_positions).toHaveLength(1);
		expect(batch.p_snapshots[0]).toMatchObject({ messages_total: 42, aircraft_total: 2, aircraft_with_pos: 1 });
		expect(rpcs.some((r) => r.fn === "save_aircraft_enrichment" && r.body.p.registration === "LX-LBR")).toBe(true);

		const live = (await (await get("/aircraft/live")).json()) as any[];
		const own = live.filter((a) => a.source === "receiver");
		expect(own.map((a) => a.hex)).toEqual(["4d00f1"]); // without position it is not on the map
		expect(own[0]).toMatchObject({ callsign: "LGL32PR", registration: "LX-LBR", operator: "Luxair", photo_credit: "Tomas Scheffer" });
	});

	it("reports the loop status on /health", async () => {
		await tick();
		const health = (await (await get("/health")).json()) as any;
		expect(health).toMatchObject({ status: "ok", aircraft_live: 2 });
		expect(health.last_read).not.toBeNull();
	});

	it("serves aircraft details and tracks from Supabase", async () => {
		await tick();
		const detail = (await (await get("/aircraft/4D00F1")).json()) as any;
		expect(detail.registration).toBe("LX-LBR");
		expect(detail.live.callsign).toBe("LGL32PR");
		expect((await get("/aircraft/abcdef")).status).toBe(404);
		expect((await get("/aircraft/xyz")).status).toBe(422);

		positions = [{ ts: "2026-11-24T10:00:00+00:00", lat: 41, lon: -8 }];
		const track = await get("/aircraft/4d00f1/track?minutes=30");
		expect(await track.json()).toEqual(positions);
		const q = selects.at(-1)!;
		expect(q.searchParams.get("hex")).toBe("eq.4d00f1");
		expect(q.searchParams.get("order")).toBe("ts");
		expect((await get("/aircraft/4d00f1/track?minutes=5000")).status).toBe(422);
	});

	it("serves the latest METAR of the airports, read every 10 minutes", async () => {
		expect(await (await get("/weather")).json()).toEqual([]);
		await tick(3);
		const body: any = await (await get("/weather")).json();
		expect(body).toEqual([expect.objectContaining({ station: "LPPR", wind_dir_deg: 240, wind_speed_kt: 12 })]);
		expect(fetchedUrls.filter((u) => u.hostname === "aviationweather.gov")).toHaveLength(1);
	});

	it("serves the coverage analysis, reading the grid once for a while", async () => {
		const resp = await get("/coverage");
		expect(resp.status).toBe(200);
		const body: any = await resp.json();
		expect(body.band).toBeNull();
		expect(body.cells).toEqual([{ lat: 41.3, lon: -8.6, samples: 12, rssi_dbfs: -20 }]);
		expect(body.max_range_km).toBeGreaterThan(5);
		expect((await get("/coverage?band=4")).status).toBe(200);
		expect(selects.filter((u) => u.pathname.endsWith("/coverage_cell"))).toHaveLength(1);
		expect((await get("/coverage?band=7")).status).toBe(422);
	});

	it("serves the statistics of one of the last 7 days, computed by the database and cached", async () => {
		const body: any = await (await get("/stats")).json();
		expect(body.days).toHaveLength(7);
		expect(body.day).toBe(body.days[0]);
		expect(body.aircraft).toBe(50);
		const past = body.days[6];
		expect((await (await get(`/stats?day=${past}`)).json() as any).day).toBe(past);
		await get(`/stats?day=${past}`);
		expect(rpcs.filter((r) => r.fn === "daily_stats")).toHaveLength(2);
		expect(rpcs.find((r) => r.fn === "daily_stats")!.body.p_tz).toBe("Europe/Lisbon");
		expect((await get("/stats?day=2020-01-01")).status).toBe(422);
		expect((await get("/stats?day=today")).status).toBe(422);
	});

	it("serves the airport board from the live state", async () => {
		await tick();
		const body: any = await (await get("/airport")).json();
		expect(body.airport.icao).toBe("LPPR");
		expect(Array.isArray(body.arrivals) && Array.isArray(body.departures)).toBe(true);
	});

	it("serves a replay window with identification and routes", async () => {
		positions = [
			{ hex: "4d00f1", ts: "2026-11-24T10:00:05+00:00", callsign: "LGL32PR", lat: 41.3, lon: -8.6 },
			{ hex: "4d00f1", ts: "2026-11-24T10:00:20+00:00", callsign: "LGL32PR", lat: 41.31, lon: -8.6 },
			{ hex: "4d00f1", ts: "2026-11-24T10:00:35+00:00", callsign: "X&limit=1", lat: 41.32, lon: -8.6 }, // malformed: not queried
		];
		const resp = await get("/replay?from=2026-11-24T10:00:00Z&minutes=10");
		const body = (await resp.json()) as any;
		expect(body.positions).toHaveLength(3);
		const q = selects.find((u) => u.pathname.endsWith("/position"))!;
		expect(q.searchParams.getAll("ts")).toEqual(["gte.2026-11-24T09:59:00.000Z", "lt.2026-11-24T10:10:00.000Z"]);
		expect(q.searchParams.get("limit")).toBe("1000");
		const ids = selects.find((u) => u.pathname.endsWith("/aircraft"))!;
		expect(ids.searchParams.get("hex")).toBe('in.("4d00f1")');
		const routes = selects.find((u) => u.pathname.endsWith("/flight_route"))!;
		expect(routes.searchParams.get("callsign")).toBe('in.("LGL32PR")');
		expect((await get("/replay?from=yesterday")).status).toBe(422);
		expect((await get("/replay?from=2026-11-24T10:00:00Z&minutes=60")).status).toBe(422);
	});

	it("keeps the batch when Supabase is down and retries on the next flush", async () => {
		vi.restoreAllMocks();
		let down = true;
		mockFetch(async (url, init) => {
			if (url.hostname === "ads-b.jcboliveira.xyz") return Response.json(receiver());
			if (url.pathname === "/rest/v1/rpc/record_batch") {
				if (down) return new Response("unavailable", { status: 503 });
				rpcs.push({ fn: "record_batch", body: JSON.parse(String(init?.body)) });
				return new Response(null, { status: 204 });
			}
			return Response.json([]);
		});
		await t.tick(Date.now());
		expect(rpcs).toHaveLength(0);
		down = false;
		await t.flush();
		expect(rpcs).toHaveLength(1);
		expect(rpcs[0]!.body.p_positions).toHaveLength(1);
	});

	it("streams the live state over WebSocket", async () => {
		await tick();
		const server = startServer(t, cfg, 0);
		await new Promise((resolve) => server.once("listening", resolve));
		const ws = new WebSocket(`ws://localhost:${(server.address() as AddressInfo).port}/ws/live`);
		const msg = await new Promise<any>((resolve) => ws.once("message", (data) => resolve(JSON.parse(String(data)))));
		// the course receiver comes first
		expect(msg.aircraft.map((a: any) => `${a.hex}:${a.source}`)).toEqual(["4d00f1:receiver", "3c6589:adsb.fi"]);
		ws.close();
		server.close();
	});

	it("sends each WebSocket client only the network aircraft in its view", async () => {
		await tick();
		const server = startServer(t, cfg, 0);
		await new Promise((resolve) => server.once("listening", resolve));
		const ws = new WebSocket(`ws://localhost:${(server.address() as AddressInfo).port}/ws/live`);
		const next = () => new Promise<any>((resolve) => ws.once("message", (data) => resolve(JSON.parse(String(data)))));
		const sources = (msg: any) => msg.aircraft.map((a: any) => a.hex).sort();

		expect(sources(await next())).toEqual(["3c6589", "4d00f1"]); // no view yet: everything
		ws.send(JSON.stringify({ bbox: [-9.5, 40.5, -7.5, 42] })); // around Porto
		expect(sources(await next())).toEqual(["4d00f1"]); // the network aircraft at 43.1, -5.2 is outside
		ws.send(JSON.stringify({ bbox: [-9.5, 40.5, -7.5, 42], keep: ["3c6589"] })); // but it is selected
		await new Promise((resolve) => setTimeout(resolve, 100));
		await tick(); // a second area within a second is applied on the next tick, not answered at once
		expect(sources(await next())).toEqual(["3c6589", "4d00f1"]);
		await new Promise((resolve) => setTimeout(resolve, 1100)); // immediate replies at most once per second
		ws.send(JSON.stringify({ bbox: [-9.5, 40.5, -7.5, 42], military: true })); // 3c6589 is military in the fixture
		expect(sources(await next())).toEqual(["3c6589", "4d00f1"]);
		await new Promise((resolve) => setTimeout(resolve, 1100));
		ws.send(JSON.stringify({ bbox: [-9.5, 40.5, -7.5, 42], watch: ["d-aiua"] })); // by registration
		expect(sources(await next())).toEqual(["3c6589", "4d00f1"]);
		ws.send("not json"); // ignored
		ws.close();
		server.close();
	});

	it("refuses an upgrade to a target the URL parser rejects, and keeps serving", async () => {
		const server = startServer(t, cfg, 0);
		await new Promise((resolve) => server.once("listening", resolve));
		const port = (server.address() as AddressInfo).port;
		const closed = await new Promise<boolean>((resolve) => {
			const sock = connect(port, "localhost", () =>
				sock.write("GET //:80/ HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"),
			);
			sock.on("close", () => resolve(true));
			sock.on("error", () => resolve(true));
		});
		expect(closed).toBe(true);
		expect(server.listening).toBe(true);
		server.close();
	});

	it("runs the loop until stopped", async () => {
		t.start();
		await vi.waitFor(async () => expect(((await (await get("/health")).json()) as any).last_read).not.toBeNull());
		await t.stop();
		expect(rpcs.some((r) => r.fn === "record_batch")).toBe(true);
	});
});

describe("adsb.fi network", () => {
	it("adds network-only aircraft, labelled, without storing them", async () => {
		await tick();
		const live = (await (await get("/aircraft/live")).json()) as any[];
		const bySource = Object.fromEntries(live.map((a) => [a.hex, a.source]));
		expect(bySource).toEqual({ "4d00f1": "receiver", "3c6589": "adsb.fi" });

		const lh = live.find((a) => a.hex === "3c6589");
		expect(lh).toMatchObject({ registration: "D-AIUA", icao_type: "A320", rssi_dbfs: null, military: true });
		const own = live.find((a) => a.hex === "4d00f1");
		expect(own.extra).toMatchObject({ alt_geom_ft: 13850, tas_kt: 410, mach: 0.65, wind_dir_deg: 250, oat_c: -12 });
		expect(own.extra_source).toBe("adsb.fi");
		expect(own.military).toBe(false);
		expect(own.lat).toBe(41.37); // position always from the receiver when it has one

		const batch = rpcs.find((r) => r.fn === "record_batch")!.body;
		expect(batch.p_aircraft.map((a: any) => a.hex)).not.toContain("3c6589");
		expect(batch.p_positions.map((p: any) => p.hex)).not.toContain("3c6589");
		expect(rpcs.some((r) => r.fn === "save_aircraft_enrichment" && r.body.p.hex === "3c6589")).toBe(false);

		const detail = (await (await get("/aircraft/3c6589")).json()) as any;
		expect(detail).toMatchObject({ source: "adsb.fi", live: { registration: "D-AIUA" } });
	});
});

describe("adsb.fi areas", () => {
	it("reads one area per turn and merges them", async () => {
		vi.restoreAllMocks();
		const requested = mockFetch(async (url) => {
			if (url.hostname === "ads-b.jcboliveira.xyz") return Response.json(receiver());
			if (url.hostname === "opendata.adsb.fi") {
				const madrid = url.pathname.includes("/lat/40.42/");
				const hex = madrid ? "34510f" : "3c6589";
				return Response.json({ now: Date.now(), ac: [{ hex, lat: madrid ? 40.4 : 43.1, lon: madrid ? -3.7 : -5.2, alt_baro: 30000, seen: 0, seen_pos: 0 }] });
			}
			return Response.json([]);
		});
		const two = new Tracker({ ...cfg, networkUrls: cfg.networkUrls.slice(0, 2), networkIntervalMs: 6000 });
		const now = Date.now();
		await two.tick(now);
		await two.tick(now + 3000);
		await two.tick(now + 4000); // too soon for the next area
		const areas = requested.filter((u) => u.hostname === "opendata.adsb.fi").map((u) => u.pathname);
		expect(areas).toHaveLength(2);
		expect(new Set(areas).size).toBe(2);
		const live = (await (await two.handle(new Request("https://api/aircraft/live"))).json()) as any[];
		expect(live.filter((a) => a.source === "adsb.fi").map((a) => a.hex).sort()).toEqual(["34510f", "3c6589"]);
	});
});

describe("Server", () => {
	it("adds CORS headers only for allowed origins", async () => {
		const allowed = await handle(new Request("https://api/health", { headers: { Origin: "https://miguelsiilva1.github.io" } }), t, cfg);
		expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe("https://miguelsiilva1.github.io");
		const other = await handle(new Request("https://api/health", { headers: { Origin: "https://evil.example" } }), t, cfg);
		expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
		expect((await handle(new Request("https://api/health", { method: "POST" }), t, cfg)).status).toBe(405);
	});
});

describe("Photos", () => {
	it("gives aircraft without a photo of their own a photo of their type, apart from their own photo", async () => {
		await tick(2);
		const live = (await (await get("/aircraft/live")).json()) as any[];
		const lh = live.find((a) => a.hex === "3c6589"); // network only, no photo by hex or registration
		expect(lh).toMatchObject({ photo_url: null, type_photo: { url: "https://upload.wikimedia.test/a320.jpg", credit: "Wikipedia", link: "https://en.wikipedia.org/wiki/Airbus_A320_family" } });
		const own = live.find((a) => a.hex === "4d00f1");
		expect(own.photo_credit).toBe("Tomas Scheffer");
		expect(own.type_photo).toBeNull();
		expect(fetchedUrls.filter((u) => u.hostname === "en.wikipedia.org")).toHaveLength(1);
		for (const u of fetchedUrls.filter((u) => u.hostname === "en.wikipedia.org")) expect(u.pathname).toBe("/api/rest_v1/page/summary/Airbus_A320_family");
		const detail = (await (await get("/aircraft/3c6589")).json()) as any;
		expect(detail.live.type_photo.credit).toBe("Wikipedia");
		expect(rpcs.some((r) => r.fn === "save_aircraft_enrichment" && r.body.p.photo_url?.includes("wikimedia"))).toBe(false);
	});
});

describe("Weather on demand", () => {
	it("serves the METAR of any airports, cached for 10 minutes per station", async () => {
		const resp = await get("/weather?ids=GCLP,essd,LPPR");
		const body = (await resp.json()) as any[];
		expect(body.map((m) => m.station)).toEqual(["GCLP", "ESSD", "LPPR"]);
		expect(body[0].name).toBe("Gran Canaria Arpt, GC, ES"); // stations outside the region keep the provider's name
		expect(body[2].name).toBe("Porto");
		const reads = () => fetchedUrls.filter((u) => u.hostname === "aviationweather.gov");
		expect(reads().map((u) => u.searchParams.get("ids"))).toEqual(["GCLP,ESSD,LPPR"]);

		await get("/weather?ids=ESSD,GCLP");
		expect(reads()).toHaveLength(1); // from the cache
		expect(await (await get("/weather?ids=LEMD")).json()).toEqual([]); // no METAR: also cached
		await get("/weather?ids=LEMD,GCLP");
		expect(reads().map((u) => u.searchParams.get("ids"))).toEqual(["GCLP,ESSD,LPPR", "LEMD"]);
	});

	it("validates the airport codes", async () => {
		for (const q of ["", "GCL", "GCLP,ESSD,LPPR,LPPT,LPFR", "GC1P", "GCLP;DROP", "GCLP,"]) expect((await get(`/weather?ids=${q}`)).status).toBe(422);
		expect(fetchedUrls.filter((u) => u.hostname === "aviationweather.gov")).toHaveLength(0);
	});

	it("answers the last known METARs when the data API fails, and 502 when there are none", async () => {
		await get("/weather?ids=GCLP");
		weatherDown = true;
		vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60_000); // the cached one is outdated
		expect(((await (await get("/weather?ids=GCLP")).json()) as any[]).map((m) => m.station)).toEqual(["GCLP"]);
		expect((await get("/weather?ids=ESSD")).status).toBe(502);
	});
});

describe("Network tracks", () => {
	it("serves the in-memory trail of network-only aircraft when nothing is stored", async () => {
		vi.restoreAllMocks();
		let clock = Date.now() - 60_000;
		mockFetch(async (url) => {
			if (url.hostname === "opendata.adsb.fi")
				return Response.json({ now: clock, ac: [{ hex: "3c6589", lat: 43 + (clock % 1e6) / 1e8, lon: -5.2, alt_baro: 37000, gs: 450, track: 30, seen: 0, seen_pos: 0 }] });
			if (url.hostname === "supabase.test") return Response.json([]);
			return new Response(null, { status: 404 });
		});
		const one = new Tracker({ ...cfg, networkUrls: cfg.networkUrls.slice(0, 1) });
		for (let i = 0; i < 4; i++, clock += 16_000) await one.tick(clock);
		const track = (await (await one.handle(new Request("https://api/aircraft/3c6589/track?minutes=30"))).json()) as any[];
		expect(track).toHaveLength(4);
		expect(Object.keys(track[0]).sort()).toEqual(["altitude_ft", "lat", "lon", "on_ground", "speed_kt", "track_deg", "ts"]);
		expect(track[0]).toMatchObject({ altitude_ft: 37000, speed_kt: 450, track_deg: 30, on_ground: false });
		expect(Date.parse(track[3].ts)).toBeGreaterThan(Date.parse(track[0].ts));
		expect(await (await one.handle(new Request("https://api/aircraft/abcdef/track"))).json()).toEqual([]);
	});
});
