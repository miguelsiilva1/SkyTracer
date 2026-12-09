import { describe, expect, it } from "vitest";
import type { AircraftState } from "../src/dump1090";
import { Trails } from "../src/trails";

const state = (hex: string, posTs: number, lat = 41): AircraftState => ({
	hex,
	ts: posTs,
	posTs,
	callsign: null,
	lat,
	lon: -8,
	altitudeFt: 30000,
	onGround: false,
	speedKt: 450,
	trackDeg: 90,
	vertRateFpm: 0,
	squawk: null,
	rssiDbfs: null,
	mlat: false,
	seenS: 0,
	seenPosS: 0,
	category: null,
	nucp: null,
});

describe("Trails", () => {
	it("keeps one point every 15 s at most, in the shape of stored positions", () => {
		const t = new Trails();
		for (let s = 0; s <= 30; s += 5) t.record(state("3c6589", s * 1000, 41 + s / 100), s * 1000);
		const points = t.get("3c6589", -1);
		expect(points.map((p) => p.lat)).toEqual([41, 41.15, 41.3]);
		expect(points[0]).toEqual({ ts: "1970-01-01T00:00:00.000Z", lat: 41, lon: -8, altitude_ft: 30000, speed_kt: 450, track_deg: 90, on_ground: false });
		expect(t.get("3c6589", 10_000)).toHaveLength(2); // only since the time asked
		expect(t.get("abcdef", 0)).toEqual([]);
	});

	it("keeps the last 30 minutes and drops aircraft not seen for 5 minutes", () => {
		const t = new Trails();
		const min = 60_000;
		for (let m = 0; m <= 40; m++) t.record(state("3c6589", m * min), m * min);
		const points = t.get("3c6589", -1);
		expect(points[0]!.ts).toBe(new Date(10 * min).toISOString());
		expect(points).toHaveLength(31);

		t.record(state("34510f", 40 * min), 40 * min);
		t.prune(44 * min);
		expect(t.get("3c6589", -1)).toHaveLength(31);
		t.record(state("34510f", 45 * min), 45 * min);
		t.prune(46 * min);
		expect(t.get("3c6589", -1)).toEqual([]); // last seen at minute 40
		expect(t.get("34510f", -1)).toHaveLength(2);
	});

	it("ignores states without a position", () => {
		const t = new Trails();
		t.record({ ...state("3c6589", 0), lat: null }, 0);
		expect(t.get("3c6589", -1)).toEqual([]);
	});
});
