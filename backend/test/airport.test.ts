import { describe, expect, it } from "vitest";
import { AirportBoard, type BoardAircraft, EVENT_TTL_MS } from "../src/airport";

const T0 = Date.parse("2026-12-09T10:00:00Z");

function ac(over: Partial<BoardAircraft> & { hex: string }): BoardAircraft {
	return {
		callsign: null, lat: null, lon: null, altitude_ft: null, on_ground: false, speed_kt: null, vert_rate_fpm: null, pos_at: null,
		registration: null, icao_type: null, type_name: null, airline_name: null, airline_iata: null, airline_icao: null,
		origin_icao: null, origin_iata: null, origin_name: null, dest_icao: null, dest_iata: null, dest_name: null,
		...over,
	};
}

/** Positions of real flights stored on 9 Dec 2026 (receiver altitudes are not corrected for pressure). */
const TAP_LANDING = [
	[41.3125, -8.6789, 725, -960],
	[41.302, -8.679, 475, -704],
	[41.2921, -8.6795, 325, -576],
	[41.2814, -8.6799, 125, -576],
] as const;
const EJU_TAKEOFF = [
	[41.2428, -8.6809, -25, 2880],
	[41.2302, -8.6815, 850, 2368],
	[41.2165, -8.6826, 1350, 1536],
] as const;

const at = (s: number) => new Date(T0 + s * 1000).toISOString();

describe("AirportBoard", () => {
	it("lists an approaching arrival with an estimated time, then records its landing when the signal is lost", () => {
		const board = new AirportBoard();
		const tap = (i: number) => {
			const [lat, lon, alt, vr] = TAP_LANDING[i]!;
			return ac({ hex: "4952ca", callsign: "TAP22YE", lat, lon, altitude_ft: alt, vert_rate_fpm: vr, speed_kt: 130, pos_at: at(i * 15), origin_icao: "EDDF", dest_icao: "LPPR" });
		};
		board.observe([], T0 - 3000);
		for (let i = 0; i < TAP_LANDING.length; i++) board.observe([tap(i)], T0 + i * 15_000);
		const approaching = board.board([tap(3)], T0 + 45_000).arrivals;
		expect(approaching).toHaveLength(1);
		expect(approaching[0]).toMatchObject({ status: "approaching", airport_icao: "EDDF", live: true });
		expect(Date.parse(approaching[0]!.time!)).toBeGreaterThan(T0 + 45_000);

		board.observe([], T0 + 105_000); // lost after its last position
		const { arrivals } = board.board([], T0 + 105_000);
		expect(arrivals).toEqual([expect.objectContaining({ status: "landed", time: at(45), live: false, callsign: "TAP22YE" })]);
	});

	it("records a take-off of an aircraft first seen climbing out of the airport", () => {
		const board = new AirportBoard();
		board.observe([], T0 - 3000);
		const eju = (i: number) => {
			const [lat, lon, alt, vr] = EJU_TAKEOFF[i]!;
			return ac({ hex: "44083c", callsign: "EJU69AU", lat, lon, altitude_ft: alt, vert_rate_fpm: vr, pos_at: at(i * 18), origin_icao: "LPPR", dest_icao: "LFPG", dest_iata: "CDG" });
		};
		for (let i = 0; i < EJU_TAKEOFF.length; i++) board.observe([eju(i)], T0 + i * 18_000);
		const { departures } = board.board([eju(2)], T0 + 36_000);
		expect(departures).toEqual([expect.objectContaining({ status: "departed", time: at(0), airport_iata: "CDG", altitude_ft: 1350, live: true })]);
	});

	it("does not take the aircraft already in the air at start-up for take-offs", () => {
		const board = new AirportBoard();
		const [lat, lon, alt, vr] = EJU_TAKEOFF[1]!;
		const climbing = ac({ hex: "44083c", lat, lon, altitude_ft: alt, vert_rate_fpm: vr, origin_icao: "LPPR" });
		board.observe([climbing], T0);
		expect(board.board([climbing], T0).departures).toEqual([expect.objectContaining({ status: "airborne", time: null })]);
	});

	it("records landing and take-off when the network reports the aircraft on the ground", () => {
		const board = new AirportBoard();
		const base = { hex: "3c6589", lat: 41.25, lon: -8.68, altitude_ft: 200 };
		board.observe([ac({ ...base, vert_rate_fpm: -600 })], T0);
		board.observe([ac({ ...base, on_ground: true, altitude_ft: null })], T0 + 3000);
		board.observe([ac({ ...base, on_ground: true, altitude_ft: null })], T0 + 40 * 60_000);
		board.observe([ac({ ...base, vert_rate_fpm: 1500 })], T0 + 41 * 60_000);
		const b = board.board([], T0 + 41 * 60_000);
		expect(b.arrivals.map((r) => r.status)).toEqual(["landed"]);
		expect(b.departures.map((r) => r.status)).toEqual(["departed"]);
	});

	it("ignores a short gap in the signal on the approach and aircraft lost far from the airport", () => {
		const board = new AirportBoard();
		const [lat, lon, alt, vr] = TAP_LANDING[3]!;
		const low = ac({ hex: "4952ca", lat, lon, altitude_ft: alt, vert_rate_fpm: vr });
		const far = ac({ hex: "4ca741", lat: 41.6, lon: -8.2, altitude_ft: 900, vert_rate_fpm: -500 });
		board.observe([low, far], T0);
		board.observe([], T0 + 3000); // both lost
		board.observe([ac({ ...low, altitude_ft: 900, vert_rate_fpm: 1200 })], T0 + 30_000); // back, going around
		const b = board.board([], T0 + 30_000);
		expect(b.arrivals).toEqual([]);
		expect(b.departures).toEqual([]);
	});

	it("forgets landings and take-offs after three hours", () => {
		const board = new AirportBoard();
		const [lat, lon, alt, vr] = TAP_LANDING[3]!;
		board.observe([ac({ hex: "4952ca", lat, lon, altitude_ft: alt, vert_rate_fpm: vr, pos_at: new Date(T0).toISOString() })], T0);
		board.observe([], T0 + 3000);
		expect(board.board([], T0 + 3000).arrivals).toHaveLength(1);
		board.observe([], T0 + EVENT_TTL_MS + 10_000);
		expect(board.board([], T0 + EVENT_TTL_MS + 10_000).arrivals).toHaveLength(0);
	});
});
