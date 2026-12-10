/**
 * Arrivals and departures of Porto Airport (US14), derived from the live state: no schedule source
 * is free, so the board shows what the aircraft actually do.
 *
 * - Approaching: a live aircraft whose route ends at LPPR, with an arrival time estimated from its
 *   distance and ground speed.
 * - Landed: an aircraft lost close to the airport, low and descending. The course receiver runs
 *   dump1090-mutability, which never reports aircraft on the ground, and the signal is lost right
 *   after touchdown; an aircraft the adsb.fi network reports on the ground also counts.
 * - Departed: an aircraft first seen close to the airport, low and climbing, or one that leaves the
 *   ground there.
 * - Airborne: a live aircraft whose route starts at LPPR, without a take-off seen.
 *
 * Landings and take-offs are kept in memory for EVENT_TTL_MS, so the board starts empty of them
 * after the backend restarts.
 */
import { distanceBearing } from "./coverage";

export const AIRPORT = { icao: "LPPR", iata: "OPO", name: "Porto Francisco Sá Carneiro", lat: 41.2481, lon: -8.6814 };
/** Distance from the airport within which a landing or a take-off is recognised. */
export const NEAR_KM = 10;
/** Barometric altitudes below these, without the local pressure correction (LPPR lies at 228 ft). */
export const LANDING_MAX_FT = 1500;
export const TAKEOFF_MAX_FT = 3000;
/** Climb rate from which a low aircraft is taking off. */
const CLIMB_FPM = 300;
export const EVENT_TTL_MS = 3 * 3600_000;
/** A second landing or take-off of the same aircraft within this time is the same one (a gap in the signal). */
const REPEAT_MS = 20 * 60_000;
/** Below this ground speed no arrival time is estimated (the aircraft is slowing down on the ground). */
const MIN_ETA_SPEED_KT = 60;

/** The fields of a live aircraft (as the API presents it) that the board uses. */
export interface BoardAircraft {
	hex: string;
	callsign: string | null;
	lat: number | null;
	lon: number | null;
	altitude_ft: number | null;
	on_ground: boolean;
	speed_kt: number | null;
	vert_rate_fpm: number | null;
	pos_at: string | null;
	registration: string | null;
	icao_type: string | null;
	type_name: string | null;
	airline_name: string | null;
	airline_iata: string | null;
	airline_icao: string | null;
	origin_icao: string | null;
	origin_iata: string | null;
	origin_name: string | null;
	dest_icao: string | null;
	dest_iata: string | null;
	dest_name: string | null;
}

export type BoardStatus = "approaching" | "landed" | "departed" | "airborne";

export interface BoardRow {
	hex: string;
	callsign: string | null;
	registration: string | null;
	icao_type: string | null;
	type_name: string | null;
	airline_name: string | null;
	airline_iata: string | null;
	airline_icao: string | null;
	/** The other end of the route: the origin of an arrival, the destination of a departure. */
	airport_icao: string | null;
	airport_iata: string | null;
	airport_name: string | null;
	status: BoardStatus;
	/** Estimated arrival (approaching), landing or take-off; null when unknown. */
	time: string | null;
	distance_km: number | null;
	altitude_ft: number | null;
	lat: number | null;
	lon: number | null;
	/** Still received, so it can be shown on the map. */
	live: boolean;
}

export interface Board {
	airport: typeof AIRPORT;
	arrivals: BoardRow[];
	departures: BoardRow[];
}

interface Event {
	kind: "landed" | "departed";
	at: number;
	aircraft: BoardAircraft;
}

const distanceKm = (a: BoardAircraft) =>
	a.lat === null || a.lon === null ? null : distanceBearing(AIRPORT.lat, AIRPORT.lon, a.lat, a.lon).km;

const posTime = (a: BoardAircraft, now: number) => (a.pos_at ? Date.parse(a.pos_at) : now);

/** Close to the airport and low enough to be landing. */
function landing(a: BoardAircraft): boolean {
	const d = distanceKm(a);
	return d !== null && d <= NEAR_KM && a.altitude_ft !== null && a.altitude_ft <= LANDING_MAX_FT && (a.vert_rate_fpm ?? 0) <= 0;
}

/** Close to the airport, low and climbing. */
function takingOff(a: BoardAircraft): boolean {
	const d = distanceKm(a);
	return d !== null && d <= NEAR_KM && a.altitude_ft !== null && a.altitude_ft <= TAKEOFF_MAX_FT && (a.vert_rate_fpm ?? 0) >= CLIMB_FPM;
}

export class AirportBoard {
	/** Last state of every aircraft of the previous update. */
	private last = new Map<string, BoardAircraft>();
	private started = false;
	private readonly events = new Map<string, Event>(); // `${kind}:${hex}`

	/** Follows the live aircraft on every loop iteration and records landings and take-offs. */
	observe(live: BoardAircraft[], now: number): void {
		const current = new Map(live.map((a) => [a.hex, a]));
		for (const a of live) {
			const before = this.last.get(a.hex);
			const near = (distanceKm(a) ?? Infinity) <= NEAR_KM;
			const lost = this.events.get(`landed:${a.hex}`);
			if (!before && lost && now - lost.at < REPEAT_MS && !a.on_ground) {
				// back in the air soon after it was lost: a gap in the signal (or a go-around), not a landing
				this.events.delete(`landed:${a.hex}`);
			} else if (before && !before.on_ground && a.on_ground && near) this.record("landed", a, posTime(a, now));
			else if (before?.on_ground && !a.on_ground && near) this.record("departed", a, posTime(a, now));
			// first seen already in the air, climbing out of the airport (not at start-up: every aircraft is new then)
			else if (!before && this.started && takingOff(a)) this.record("departed", a, posTime(a, now));
		}
		for (const [hex, a] of this.last) {
			if (!current.has(hex) && !a.on_ground && landing(a)) this.record("landed", a, posTime(a, now));
		}
		this.last = current;
		this.started = true;
		for (const [key, e] of this.events) if (now - e.at > EVENT_TTL_MS) this.events.delete(key);
	}

	private record(kind: Event["kind"], aircraft: BoardAircraft, at: number): void {
		const key = `${kind}:${aircraft.hex}`;
		const previous = this.events.get(key);
		if (previous && Math.abs(at - previous.at) < REPEAT_MS) return;
		this.events.set(key, { kind, at, aircraft });
	}

	/** The board: arrivals (approaching by estimated time, then landed, latest first) and departures (latest first). */
	board(live: BoardAircraft[], now: number): Board {
		const liveHex = new Set(live.map((a) => a.hex));
		const recent = (kind: Event["kind"]) => [...this.events.values()].filter((e) => e.kind === kind).sort((x, y) => y.at - x.at);
		const landed = recent("landed");
		const departed = recent("departed");
		const justLanded = new Set(landed.filter((e) => now - e.at < REPEAT_MS).map((e) => e.aircraft.hex));
		const departedHex = new Set(departed.map((e) => e.aircraft.hex));

		const approaching = live
			.filter((a) => a.dest_icao === AIRPORT.icao && !a.on_ground && !justLanded.has(a.hex))
			.map((a) => {
				const d = distanceKm(a);
				const eta = d !== null && a.speed_kt !== null && a.speed_kt >= MIN_ETA_SPEED_KT ? posTime(a, now) + (d / (a.speed_kt * 1.852)) * 3600_000 : null;
				return { row: row(a, "arrival", "approaching", eta, true), eta };
			})
			.sort((x, y) => (x.eta ?? Infinity) - (y.eta ?? Infinity))
			.map((x) => x.row);

		const airborne = live
			.filter((a) => a.origin_icao === AIRPORT.icao && !a.on_ground && !departedHex.has(a.hex))
			.map((a) => row(a, "departure", "airborne", null, true));

		return {
			airport: AIRPORT,
			arrivals: [...approaching, ...landed.map((e) => row(e.aircraft, "arrival", "landed", e.at, liveHex.has(e.aircraft.hex)))],
			departures: [
				...departed.map((e) => row(live.find((a) => a.hex === e.aircraft.hex) ?? e.aircraft, "departure", "departed", e.at, liveHex.has(e.aircraft.hex))),
				...airborne,
			],
		};
	}
}

function row(a: BoardAircraft, side: "arrival" | "departure", status: BoardStatus, time: number | null, live: boolean): BoardRow {
	const d = distanceKm(a);
	const arrival = side === "arrival";
	return {
		hex: a.hex,
		callsign: a.callsign,
		registration: a.registration,
		icao_type: a.icao_type,
		type_name: a.type_name,
		airline_name: a.airline_name,
		airline_iata: a.airline_iata,
		airline_icao: a.airline_icao,
		airport_icao: arrival ? a.origin_icao : a.dest_icao,
		airport_iata: arrival ? a.origin_iata : a.dest_iata,
		airport_name: arrival ? a.origin_name : a.dest_name,
		status,
		time: time === null ? null : new Date(time).toISOString(),
		distance_km: d === null ? null : Math.round(d * 10) / 10,
		altitude_ft: a.altitude_ft,
		lat: a.lat,
		lon: a.lon,
		live,
	};
}
