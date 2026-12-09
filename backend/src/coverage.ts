/**
 * Receiver coverage (US17): range per bearing and signal strength, derived from the `coverage_cell`
 * grid (0.05° cells per altitude band, filled by a database trigger with the course receiver's positions).
 *
 * The receiver does not publish its location, so the centre is the estimate from the stored data.
 * Each cell is placed at its centre, which adds up to about 2.5 km of error to a distance.
 */

/** Row of `coverage_cell`, with the columns the analysis needs. */
export interface CoverageCell {
	lat_idx: number;
	lon_idx: number;
	alt_band: number;
	samples: number;
	rssi_samples: number;
	rssi_sum: number;
	first_seen: string;
	last_seen: string;
}

/** Estimated receiver location (north of Porto); the receiver itself does not publish it. */
export const RECEIVER_LOCATION = { lat: 41.2, lon: -8.67 };
export const CELL_DEG = 0.05;
export const SECTOR_DEG = 5;
/** Cells with fewer positions are ignored: a single decoding error can place an aircraft far away. */
export const MIN_SAMPLES = 3;
/** A sector whose range is below this fraction of the median range is reported as reduced. */
export const REDUCED_RATIO = 0.6;

const EARTH_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance (km) and initial bearing (degrees from north) from one point to another. */
export function distanceBearing(lat1: number, lon1: number, lat2: number, lon2: number): { km: number; bearing: number } {
	const φ1 = rad(lat1);
	const φ2 = rad(lat2);
	const dλ = rad(lon2 - lon1);
	const h = Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
	const km = 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
	const y = Math.sin(dλ) * Math.cos(φ2);
	const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
	return { km, bearing: (deg(Math.atan2(y, x)) + 360) % 360 };
}

export interface CoverageSector {
	from_deg: number; // the sector covers [from_deg, from_deg + sector_deg)
	range_km: number | null; // distance of the farthest cell; null without data
	samples: number;
	rssi_dbfs: number | null; // mean signal strength of the positions in the sector
	reduced: boolean;
}

export interface CoverageArea {
	lat: number; // south-west corner of the cell
	lon: number;
	samples: number;
	rssi_dbfs: number | null;
}

export interface Coverage {
	receiver: { lat: number; lon: number; estimated: true };
	band: number | null; // altitude band analysed; null for every band
	cell_deg: number;
	sector_deg: number;
	samples: number;
	since: string | null;
	until: string | null;
	max_range_km: number | null;
	median_range_km: number | null;
	sectors: CoverageSector[];
	cells: CoverageArea[];
}

const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

function median(values: number[]): number | null {
	if (!values.length) return null;
	const s = [...values].sort((a, b) => a - b);
	const mid = s.length >> 1;
	return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Range and mean RSSI per sector of SECTOR_DEG around the receiver, for one altitude band or all of
 * them. A sector is reduced when it has no data or its range is below REDUCED_RATIO of the median:
 * along that bearing something (terrain, buildings) attenuates or blocks the signal.
 */
export function analyseCoverage(rows: CoverageCell[], band: number | null, center = RECEIVER_LOCATION): Coverage {
	// the bands of one place are merged into one cell
	const merged = new Map<string, CoverageCell>();
	let since: string | null = null;
	let until: string | null = null;
	for (const r of rows) {
		if (band !== null && r.alt_band !== band) continue;
		const key = `${r.lat_idx},${r.lon_idx}`;
		const m = merged.get(key);
		if (m) {
			m.samples += r.samples;
			m.rssi_samples += r.rssi_samples;
			m.rssi_sum += r.rssi_sum;
		} else merged.set(key, { ...r });
		if (!since || r.first_seen < since) since = r.first_seen;
		if (!until || r.last_seen > until) until = r.last_seen;
	}

	const n = 360 / SECTOR_DEG;
	const sectors = Array.from({ length: n }, (_, i) => ({ from: i * SECTOR_DEG, range: 0, samples: 0, rssiN: 0, rssiSum: 0 }));
	const cells: CoverageArea[] = [];
	let samples = 0;
	for (const c of merged.values()) {
		samples += c.samples;
		if (c.samples < MIN_SAMPLES) continue;
		const lat = c.lat_idx * CELL_DEG;
		const lon = c.lon_idx * CELL_DEG;
		const { km, bearing } = distanceBearing(center.lat, center.lon, lat + CELL_DEG / 2, lon + CELL_DEG / 2);
		const s = sectors[Math.floor(bearing / SECTOR_DEG) % n]!;
		s.range = Math.max(s.range, km);
		s.samples += c.samples;
		s.rssiN += c.rssi_samples;
		s.rssiSum += c.rssi_sum;
		cells.push({ lat: round(lat, 2), lon: round(lon, 2), samples: c.samples, rssi_dbfs: c.rssi_samples ? round(c.rssi_sum / c.rssi_samples) : null });
	}

	const ranges = sectors.filter((s) => s.samples).map((s) => s.range);
	const med = median(ranges);
	return {
		receiver: { ...center, estimated: true },
		band,
		cell_deg: CELL_DEG,
		sector_deg: SECTOR_DEG,
		samples,
		since,
		until,
		max_range_km: ranges.length ? round(Math.max(...ranges)) : null,
		median_range_km: med === null ? null : round(med),
		sectors: sectors.map((s) => ({
			from_deg: s.from,
			range_km: s.samples ? round(s.range) : null,
			samples: s.samples,
			rssi_dbfs: s.rssiN ? round(s.rssiSum / s.rssiN) : null,
			reduced: med !== null && (!s.samples || s.range < REDUCED_RATIO * med),
		})),
		cells,
	};
}
