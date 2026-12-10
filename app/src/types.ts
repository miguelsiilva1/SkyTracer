/** Shapes returned by the SkyTracer API (see the repository README, section 4.1). */

/** "receiver": the course receiver in Porto; "adsb.fi": seen only by the adsb.fi network (live only). */
export type Source = "receiver" | "adsb.fi";

/** Flight parameters the course receiver does not decode, from the adsb.fi network. */
export interface ExtraParameters {
	alt_geom_ft: number | null;
	tas_kt: number | null;
	ias_kt: number | null;
	mach: number | null;
	wind_dir_deg: number | null;
	wind_speed_kt: number | null;
	oat_c: number | null;
}

export interface LiveAircraft {
	hex: string;
	source: Source;
	callsign: string | null;
	lat: number;
	lon: number;
	altitude_ft: number | null;
	on_ground: boolean;
	speed_kt: number | null;
	track_deg: number | null;
	vert_rate_fpm: number | null;
	squawk: string | null;
	category: string | null;
	rssi_dbfs: number | null;
	mlat: boolean;
	seen_at: string;
	pos_at: string | null;
	registration: string | null;
	icao_type: string | null;
	type_name: string | null;
	manufacturer: string | null;
	operator: string | null;
	country: string | null;
	photo_url: string | null;
	photo_credit: string | null;
	photo_link: string | null;
	/** Representative photo of the aircraft type (Wikipedia), only when the aircraft has none of its own. */
	type_photo?: { url: string; credit: string; link: string } | null;
	airline_name: string | null;
	airline_icao: string | null;
	airline_iata: string | null;
	origin_icao: string | null;
	origin_iata: string | null;
	origin_name: string | null;
	origin_lat?: number | null;
	origin_lon?: number | null;
	dest_icao: string | null;
	dest_iata: string | null;
	dest_name: string | null;
	dest_lat?: number | null;
	dest_lon?: number | null;
	/** Military aircraft, from the adsb.fi database (absent in older API versions). */
	military?: boolean;
	extra: ExtraParameters | null;
	extra_source: "adsb.fi" | null;
}

export interface LiveMessage {
	ts: string;
	aircraft: LiveAircraft[];
}

export interface TrackPoint {
	ts: string;
	lat: number;
	lon: number;
	altitude_ft: number | null;
	speed_kt: number | null;
	track_deg: number | null;
	on_ground: boolean;
}

export type ConnectionStatus = "connecting" | "live" | "reconnecting";

/** GET /aircraft/{hex}: stored data, and the live state when it is being received now. */
export interface KnownAircraft {
	hex: string;
	registration: string | null;
	icao_type: string | null;
	type_name: string | null;
	operator: string | null;
	last_seen: string | null;
	live: LiveAircraft | null;
}

/** GET /replay: stored positions of a time window, with identification and routes (US12). */
export interface ReplayPosition {
	hex: string;
	ts: string;
	callsign: string | null;
	lat: number;
	lon: number;
	altitude_ft: number | null;
	on_ground: boolean;
	speed_kt: number | null;
	track_deg: number | null;
	vert_rate_fpm: number | null;
	squawk: string | null;
	mlat: boolean;
}

export type ReplayIdentity = Pick<
	LiveAircraft,
	"hex" | "registration" | "icao_type" | "type_name" | "manufacturer" | "operator" | "country" | "photo_url" | "photo_credit" | "photo_link"
>;

export type ReplayRoute = { callsign: string } & Pick<
	LiveAircraft,
	| "airline_name" | "airline_icao" | "airline_iata" | "origin_icao" | "origin_iata" | "origin_name"
	| "dest_icao" | "dest_iata" | "dest_name"
>;

export interface ReplayWindow {
	from: string;
	until: string;
	positions: ReplayPosition[];
	aircraft: ReplayIdentity[];
	routes: ReplayRoute[];
}

/** Range and mean signal strength of one sector around the receiver (US17). */
export interface CoverageSector {
	from_deg: number;
	range_km: number | null;
	samples: number;
	rssi_dbfs: number | null;
	reduced: boolean;
}

/** Receiver coverage (`GET /coverage`): sectors around the receiver and the grid cells it heard. */
export interface Coverage {
	receiver: { lat: number; lon: number; estimated: boolean };
	band: number | null;
	cell_deg: number;
	sector_deg: number;
	samples: number;
	since: string | null;
	until: string | null;
	max_range_km: number | null;
	median_range_km: number | null;
	sectors: CoverageSector[];
	cells: { lat: number; lon: number; samples: number; rssi_dbfs: number | null }[];
}

/** Latest METAR of an airport of the region (`GET /weather`, US11). */
export interface Metar {
	station: string;
	name: string | null;
	lat: number;
	lon: number;
	observed: string;
	raw: string;
	wind_dir_deg: number | null;
	wind_variable: boolean;
	wind_speed_kt: number | null;
	wind_gust_kt: number | null;
	visibility_km: number | null;
	visibility_more: boolean;
	cavok: boolean;
	clouds: { cover: string; base_ft: number | null }[];
	temp_c: number | null;
	dewpoint_c: number | null;
	qnh_hpa: number | null;
	category: string | null;
}

/**
 * Weather over the area shown (`GET /weather/grid`): a regular grid with `step` degrees between points,
 * values in rows from south to north (index = row × nx + column); null where there is no value.
 */
export interface WeatherGrid {
	step: number;
	west: number;
	south: number;
	nx: number;
	ny: number;
	time: string | null;
	temp_c: (number | null)[];
	humidity_pct: (number | null)[];
	precip_mmh: (number | null)[];
	wind_kt: (number | null)[];
	wind_dir_deg: (number | null)[]; // where the wind blows from
}

/** One row of the Porto Airport board (US14). */
export interface BoardRow {
	hex: string;
	callsign: string | null;
	registration: string | null;
	icao_type: string | null;
	type_name: string | null;
	airline_name: string | null;
	airline_iata: string | null;
	airline_icao: string | null;
	airport_icao: string | null; // origin of an arrival, destination of a departure
	airport_iata: string | null;
	airport_name: string | null;
	status: "approaching" | "landed" | "departed" | "airborne";
	time: string | null; // estimated arrival, landing or take-off
	distance_km: number | null;
	altitude_ft: number | null;
	lat: number | null;
	lon: number | null;
	live: boolean;
}

export interface AirportBoard {
	airport: { icao: string; iata: string; name: string; lat: number; lon: number };
	arrivals: BoardRow[];
	departures: BoardRow[];
}

/** Statistics of one day (US15), from the stored positions of the Porto receiver. */
export interface DayRecord {
	hex: string;
	callsign: string | null;
	ts: string;
	value: number;
	registration: string | null;
	icao_type: string | null;
	type_name: string | null;
	airline_name: string | null;
}

export interface DailyStats {
	day: string;
	days: string[]; // days with statistics, today first
	time_zone: string;
	positions: number;
	aircraft: number;
	flights: number;
	top_airlines: { icao: string; iata: string | null; name: string | null; flights: number }[];
	records: { highest?: DayRecord; fastest?: DayRecord };
	hourly: { hour: number; aircraft: number }[];
}
