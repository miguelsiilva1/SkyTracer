/**
 * Enrichment of the aircraft in view: aircraft data and photo (adsbdb + planespotters), the route
 * of each callsign (adsbdb) and a representative photo of each aircraft type (Wikipedia).
 *
 * The photo of the aircraft itself is searched in this order: planespotters by hex, planespotters
 * by registration, the photo adsbdb links. Until one is found (or when none exists) the type photo
 * stands in; it is kept in memory per ICAO type and never stored as the aircraft's photo.
 *
 * Results are cached in the database (configurable TTL) and in memory. "Not found" is cached
 * too, so it is not requested again; errors are retried after one hour. At most one request
 * per API is made on each tick, which keeps well below one request per second per API.
 */
import { type Supabase, inList } from "../supabase";
import { type AircraftInfo, type RouteInfo, parseAircraft, parseAircraftPhoto, parseRoute } from "./adsbdb";
import type { ApiGate, Fetched } from "./http";
import { type Photo, parsePhoto } from "./planespotters";
import { ICAO_TYPE, parseSearch, parseSummary, type TypePhoto, typeRequest } from "./wikipedia";

export type EnrichStatus = "ok" | "not_found" | "error";

export interface AircraftEnrichment extends AircraftInfo, Omit<Photo, "photo_url"> {
	hex: string;
	photo_url: string | null;
	enrich_status: EnrichStatus | null; // null = not enriched yet
	enriched_at: string | null;
}

export interface RouteEnrichment extends RouteInfo {
	callsign: string;
	status: EnrichStatus;
	fetched_at: string;
}

export interface EnricherOptions {
	adsbdbUrl: string;
	planespottersUrl: string;
	wikipediaUrl: string;
	aircraftTtlMs: number;
	routeTtlMs: number;
}

/** What the enricher needs from an aircraft in view. */
export interface InView {
	hex: string;
	callsign: string | null;
	// identification already known from the adsb.fi network, used until adsbdb answers
	registration?: string | null;
	icao_type?: string | null;
	type_name?: string | null;
}

export interface Apis {
	adsbdb: ApiGate;
	planespotters: ApiGate;
	wikipedia: ApiGate;
}

const REGISTRATION = /^[A-Z0-9][A-Z0-9-]{1,9}$/;

const ERROR_RETRY_MS = 3_600_000;
/** Temporary failures (429, 5xx, network) tolerated per item before it is cached as an error. */
const MAX_RETRIES = 4;
/** Keys per lookup in the database (keeps the URL short). */
const LOOKUP_BATCH = 100;

const AIRCRAFT_COLUMNS =
	"hex,registration,icao_type,type_name,manufacturer,operator,country,photo_url,photo_credit,photo_link,enrich_status,enriched_at";

const EMPTY_INFO: AircraftInfo = {
	registration: null,
	icao_type: null,
	type_name: null,
	manufacturer: null,
	operator: null,
	country: null,
};

const EMPTY_ROUTE: RouteInfo = {
	airline_name: null,
	airline_icao: null,
	airline_iata: null,
	origin_icao: null,
	origin_iata: null,
	origin_name: null,
	origin_lat: null,
	origin_lon: null,
	dest_icao: null,
	dest_iata: null,
	dest_name: null,
	dest_lat: null,
	dest_lon: null,
};

const pending = (hex: string): AircraftEnrichment => ({
	hex,
	...EMPTY_INFO,
	photo_url: null,
	photo_credit: null,
	photo_link: null,
	enrich_status: null,
	enriched_at: null,
});

function isDue(status: EnrichStatus | null, at: string | null, ttlMs: number, now: number): boolean {
	if (status === null || at === null) return true;
	return Date.parse(at) < now - (status === "error" ? ERROR_RETRY_MS : ttlMs);
}

export class Enricher {
	readonly aircraft = new Map<string, AircraftEnrichment>();
	readonly routes = new Map<string, RouteEnrichment | null>(); // null = no row in the database yet
	private readonly retries = new Map<string, number>();
	private readonly persist = new Set<string>();
	private readonly hints = new Map<string, InView>();
	/** Hexes whose exact photo search is over (found or not): negative results are not asked again. */
	private readonly photoSearched = new Set<string>();
	/** adsbdb photos waiting for the planespotters lookup by registration, which comes first. */
	private readonly adsbdbPhotos = new Map<string, Photo>();
	/** Type photos per ICAO type; null = none found (not asked again). */
	private readonly typePhotos = new Map<string, TypePhoto | null>();

	constructor(
		private readonly db: Supabase,
		private readonly apis: Apis,
		private readonly opts: EnricherOptions,
	) {}

	/**
	 * One pass: loads unknown keys from the database and makes at most one lookup per API.
	 * Aircraft seen by the receiver come first; `others` (seen only by the adsb.fi network) are
	 * enriched afterwards and their aircraft data is kept in memory only, so the database holds
	 * nothing about aircraft the receiver never saw. The exact photo and the type photo searches
	 * run alongside, each through its own API, in the same order.
	 */
	async step(receiver: Iterable<InView>, now: number, others: Iterable<InView> = []): Promise<void> {
		const hexes: string[] = [];
		const callsigns = new Set<string>();
		this.persist.clear();
		this.hints.clear();
		for (const a of receiver) {
			hexes.push(a.hex);
			this.persist.add(a.hex);
			this.hints.set(a.hex, a);
			if (a.callsign) callsigns.add(a.callsign);
		}
		for (const a of others) {
			if (this.persist.has(a.hex)) continue;
			hexes.push(a.hex);
			this.hints.set(a.hex, a);
			if (a.callsign) callsigns.add(a.callsign);
		}
		await this.loadCached(hexes, callsigns);
		// planespotters serves both the first lookup and the one by registration: one after the other
		await Promise.all([this.identify(hexes, callsigns, now).then(() => this.findExactPhoto(hexes, now)), this.findTypePhoto(hexes, now)]);
	}

	/** Representative photo of an ICAO type, when one is known. */
	typePhoto(icaoType: string | null | undefined): TypePhoto | null {
		return (icaoType && this.typePhotos.get(icaoType)) || null;
	}

	private async identify(hexes: string[], callsigns: Set<string>, now: number): Promise<void> {
		const { adsbdb, planespotters } = this.apis;
		const hex = hexes.find((h) => {
			const a = this.aircraft.get(h);
			return a && isDue(a.enrich_status, a.enriched_at, this.opts.aircraftTtlMs, now);
		});
		if (hex) {
			if (adsbdb.ready(now) && planespotters.ready(now)) await this.enrichAircraft(hex, now);
			return;
		}
		const callsign = [...callsigns].find((c) => {
			const r = this.routes.get(c);
			return r === null || (r !== undefined && isDue(r.status, r.fetched_at, this.opts.routeTtlMs, now));
		});
		if (callsign && adsbdb.ready(now)) await this.enrichRoute(callsign, now);
	}

	/**
	 * Next fallback for the first identified aircraft still without a photo: planespotters by
	 * registration, then the photo adsbdb links. Each aircraft goes through this once.
	 */
	private async findExactPhoto(hexes: string[], now: number): Promise<void> {
		for (const hex of hexes) {
			const a = this.aircraft.get(hex);
			if (!a || a.enrich_status === null || a.photo_url || this.photoSearched.has(hex)) continue;
			const reg = (a.registration ?? this.hints.get(hex)?.registration ?? "").trim().toUpperCase();
			if (REGISTRATION.test(reg)) {
				const { planespotters } = this.apis;
				if (!planespotters.ready(now)) return;
				const result = await planespotters.getJson(`${this.opts.planespottersUrl}/reg/${encodeURIComponent(reg)}`, now);
				if (this.settle(`p:${hex}`, [result]) === null) return;
				const photo = result.kind === "ok" ? parsePhoto(result.data) : null;
				return this.foundPhoto(hex, photo ?? this.adsbdbPhotos.get(hex) ?? null);
			}
			// no registration to search: the next aircraft may still use this tick's request
			const linked = this.adsbdbPhotos.get(hex);
			if (linked) return this.foundPhoto(hex, linked);
			this.photoSearched.add(hex);
		}
	}

	/** Ends the exact photo search of an aircraft, keeping (and storing) the photo when there is one. */
	private async foundPhoto(hex: string, photo: Photo | null): Promise<void> {
		this.photoSearched.add(hex);
		this.adsbdbPhotos.delete(hex);
		const a = this.aircraft.get(hex);
		if (!a || !photo) return;
		const row = { ...a, ...photo, enrich_status: a.enrich_status === "not_found" ? "ok" : a.enrich_status };
		this.aircraft.set(hex, row);
		if (this.persist.has(hex)) await this.save("save_aircraft_enrichment", row);
	}

	/** Looks up the photo of the first type in view without one (Wikipedia, cached per ICAO type). */
	private async findTypePhoto(hexes: string[], now: number): Promise<void> {
		for (const h of hexes) {
			const a = this.aircraft.get(h);
			const hint = this.hints.get(h);
			if (a?.photo_url) continue;
			const type = (a?.icao_type ?? hint?.icao_type ?? "").trim().toUpperCase();
			if (!ICAO_TYPE.test(type) || this.typePhotos.has(type)) continue;
			const name = a?.type_name ? [a.manufacturer, a.type_name].filter(Boolean).join(" ") : (hint?.type_name ?? null);
			const request = typeRequest(this.opts.wikipediaUrl, type, name);
			if (!request) {
				this.typePhotos.set(type, null); // nothing to search with
				continue;
			}
			const { wikipedia } = this.apis;
			if (!wikipedia.ready(now)) return;
			const result = await wikipedia.getJson(request.url, now);
			if (this.settle(`w:${type}`, [result]) === null) return;
			const data = result.kind === "ok" ? result.data : null;
			this.typePhotos.set(type, data === null ? null : request.search ? parseSearch(data, name) : parseSummary(data));
			return;
		}
	}

	/**
	 * Loads the cached rows of keys not yet in memory. If the database is unreachable the keys are
	 * treated as not cached, so photos and routes still come from the external APIs.
	 */
	private async loadCached(hexes: string[], callsigns: Set<string>): Promise<void> {
		const newHexes = hexes.filter((h) => !this.aircraft.has(h)).slice(0, LOOKUP_BATCH);
		if (newHexes.length) {
			const rows = await this.cached<AircraftEnrichment>("aircraft", `select=${AIRCRAFT_COLUMNS}&hex=in.${inList(newHexes)}`);
			for (const h of newHexes) this.aircraft.set(h, pending(h));
			for (const r of rows) this.aircraft.set(r.hex.trim(), { ...r, hex: r.hex.trim() });
		}
		const newCallsigns = [...callsigns].filter((c) => !this.routes.has(c)).slice(0, LOOKUP_BATCH);
		if (newCallsigns.length) {
			const rows = await this.cached<RouteEnrichment>("flight_route", `select=*&callsign=in.${inList(newCallsigns)}`);
			for (const c of newCallsigns) this.routes.set(c, null);
			for (const r of rows) this.routes.set(r.callsign, r);
		}
	}

	private async cached<T>(table: string, query: string): Promise<T[]> {
		try {
			return await this.db.select<T>(table, query);
		} catch (err) {
			console.warn(`enrichment cache unavailable (${table}): ${err}`);
			return [];
		}
	}

	/** Saves a result; a database failure only loses the persistent copy, not the memory one. */
	private async save(fn: string, row: object): Promise<void> {
		try {
			await this.db.rpc(fn, { p: row });
		} catch (err) {
			console.warn(`could not save enrichment (${fn}): ${err}`);
		}
	}

	/** Returns the final status, or null when the lookup will be retried on a later tick. */
	private settle(key: string, results: Fetched[]): EnrichStatus | null {
		if (results.some((r) => r.kind === "error")) return "error";
		if (results.some((r) => r.kind === "retry")) {
			const n = (this.retries.get(key) ?? 0) + 1;
			if (n < MAX_RETRIES) {
				this.retries.set(key, n);
				return null;
			}
			this.retries.delete(key);
			return "error";
		}
		this.retries.delete(key);
		return "ok";
	}

	private async enrichAircraft(hex: string, now: number): Promise<void> {
		const info = await this.apis.adsbdb.getJson(`${this.opts.adsbdbUrl}/aircraft/${hex}`, now);
		const photo = await this.apis.planespotters.getJson(`${this.opts.planespottersUrl}/hex/${hex}`, now);
		let status = this.settle(`a:${hex}`, [info, photo]);
		if (status === null) return;

		const row = pending(hex);
		if (status === "ok") {
			const parsedInfo = info.kind === "ok" ? parseAircraft(info.data) : null;
			const parsedPhoto = photo.kind === "ok" ? parsePhoto(photo.data) : null;
			Object.assign(row, parsedInfo ?? {}, parsedPhoto ?? {});
			const linked = !parsedPhoto && info.kind === "ok" ? parseAircraftPhoto(info.data) : null;
			if (linked) this.adsbdbPhotos.set(hex, linked);
			if (!parsedInfo && !parsedPhoto) status = "not_found";
		}
		row.enrich_status = status;
		row.enriched_at = new Date(now).toISOString();
		if (this.persist.has(hex)) await this.save("save_aircraft_enrichment", row);
		// keep values already known when this lookup brought nothing new (same as the database)
		const prev = this.aircraft.get(hex);
		const merged = { ...row };
		for (const k of Object.keys(row) as (keyof AircraftEnrichment)[]) {
			if (merged[k] === null && prev?.[k] != null) (merged as any)[k] = prev[k];
		}
		this.aircraft.set(hex, merged);
	}

	private async enrichRoute(callsign: string, now: number): Promise<void> {
		const result = await this.apis.adsbdb.getJson(`${this.opts.adsbdbUrl}/callsign/${callsign}`, now);
		let status = this.settle(`r:${callsign}`, [result]);
		if (status === null) return;
		const route = status === "ok" && result.kind === "ok" ? parseRoute(result.data) : null;
		if (status === "ok" && !route) status = "not_found";
		const row: RouteEnrichment = { callsign, ...EMPTY_ROUTE, ...route, status, fetched_at: new Date(now).toISOString() };
		await this.save("save_route", row);
		this.routes.set(callsign, row);
	}
}
