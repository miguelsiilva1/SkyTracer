/**
 * Weather at the airports of the region (US11): the latest METAR of each one, from the aviationweather.gov
 * data API (public, no key). Airports issue a METAR every 30 minutes, so it is read every 10 minutes
 * and kept in memory; nothing is stored.
 */

/** Airports of the region, with the names shown (the data API spells some of them differently). */
export const METAR_STATIONS: Record<string, string> = {
	LPPR: "Porto",
	LPPT: "Lisboa",
	LPFR: "Faro",
	LEVX: "Vigo",
	LEST: "Santiago de Compostela",
};
export const METAR_URL = `https://aviationweather.gov/api/data/metar?ids=${Object.keys(METAR_STATIONS).join(",")}&format=json`;

const SM_TO_KM = 1.609344;

export interface Cloud {
	cover: string; // FEW, SCT, BKN, OVC, OVX
	base_ft: number | null;
}

export interface Metar {
	station: string;
	name: string | null;
	lat: number;
	lon: number;
	observed: string; // ISO 8601
	raw: string;
	wind_dir_deg: number | null; // null when variable or calm
	wind_variable: boolean;
	wind_speed_kt: number | null;
	wind_gust_kt: number | null;
	visibility_km: number | null;
	visibility_more: boolean; // at least visibility_km (reported as "10 km or more")
	cavok: boolean;
	clouds: Cloud[];
	temp_c: number | null;
	dewpoint_c: number | null;
	qnh_hpa: number | null;
	category: string | null; // VFR, MVFR, IFR, LIFR
}

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function parseOne(r: Raw): Metar | null {
	const station = str(r.icaoId);
	const lat = num(r.lat);
	const lon = num(r.lon);
	const obs = num(r.obsTime);
	const raw = str(r.rawOb);
	if (!station || !/^[A-Z]{4}$/.test(station) || lat === null || lon === null || obs === null || !raw) return null;

	// visibility in statute miles: a number, or "6+" for 10 km or more
	let visibilityKm: number | null = null;
	let more = false;
	const vis = r.visib;
	if (typeof vis === "number") visibilityKm = Math.round(vis * SM_TO_KM * 10) / 10;
	else if (typeof vis === "string" && /^\d+(\.\d+)?\+$/.test(vis)) {
		visibilityKm = 10;
		more = true;
	}

	const clouds = Array.isArray(r.clouds)
		? (r.clouds as Raw[])
				.map((c) => ({ cover: str(c?.cover) ?? "", base_ft: num(c?.base) }))
				.filter((c) => /^(FEW|SCT|BKN|OVC|OVX)$/.test(c.cover))
		: [];

	return {
		station,
		name: METAR_STATIONS[station] ?? str(r.name),
		lat,
		lon,
		observed: new Date(obs * 1000).toISOString(),
		raw,
		wind_dir_deg: num(r.wdir),
		wind_variable: r.wdir === "VRB",
		wind_speed_kt: num(r.wspd),
		wind_gust_kt: num(r.wgst),
		visibility_km: visibilityKm,
		visibility_more: more,
		cavok: str(r.cover) === "CAVOK" || /\bCAVOK\b/.test(raw),
		clouds,
		temp_c: num(r.temp),
		dewpoint_c: num(r.dewp),
		qnh_hpa: num(r.altim),
		category: str(r.fltCat),
	};
}

/** The METARs of a response of the data API; malformed entries are left out. */
export function parseMetars(payload: unknown): Metar[] {
	if (!Array.isArray(payload)) return [];
	return payload.flatMap((r) => {
		const m = r && typeof r === "object" ? parseOne(r as Raw) : null;
		return m ? [m] : [];
	});
}
