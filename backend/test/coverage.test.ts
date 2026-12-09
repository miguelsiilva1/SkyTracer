import { describe, expect, it } from "vitest";
import { analyseCoverage, type CoverageCell, distanceBearing, RECEIVER_LOCATION, SECTOR_DEG } from "../src/coverage";

/** A cell whose centre is `km` from the receiver along `bearing` (approximately). */
function cell(bearing: number, km: number, extra: Partial<CoverageCell> = {}): CoverageCell {
	const lat = RECEIVER_LOCATION.lat + (km * Math.cos((bearing * Math.PI) / 180)) / 111.2;
	const lon = RECEIVER_LOCATION.lon + (km * Math.sin((bearing * Math.PI) / 180)) / (111.2 * Math.cos((RECEIVER_LOCATION.lat * Math.PI) / 180));
	return {
		lat_idx: Math.floor(lat / 0.05),
		lon_idx: Math.floor(lon / 0.05),
		alt_band: 4,
		samples: 10,
		rssi_samples: 10,
		rssi_sum: -200,
		first_seen: "2026-11-20T00:00:00Z",
		last_seen: "2026-12-08T00:00:00Z",
		...extra,
	};
}

describe("distanceBearing", () => {
	it("measures distance and bearing on the sphere", () => {
		// Porto to Lisbon: about 274 km to the south
		const { km, bearing } = distanceBearing(41.2, -8.67, 38.77, -9.13);
		expect(km).toBeGreaterThan(265);
		expect(km).toBeLessThan(285);
		expect(bearing).toBeGreaterThan(180);
		expect(bearing).toBeLessThan(195);
	});
});

describe("analyseCoverage", () => {
	it("returns the farthest cell and the mean RSSI of each sector", () => {
		const cov = analyseCoverage([cell(92, 100), cell(92, 300, { rssi_sum: -300 })], null);
		const east = cov.sectors.find((s) => s.from_deg === 90)!;
		expect(east.range_km).toBeGreaterThan(290);
		expect(east.range_km).toBeLessThan(310);
		expect(east.samples).toBe(20);
		expect(east.rssi_dbfs).toBe(-25);
		expect(cov.sectors).toHaveLength(360 / SECTOR_DEG);
		expect(cov.cells).toHaveLength(2);
		expect(cov.samples).toBe(20);
		expect(cov.receiver.estimated).toBe(true);
	});

	it("merges the altitude bands of a place unless one band is asked for", () => {
		const rows = [cell(45, 150, { alt_band: 1, samples: 2, rssi_samples: 2, rssi_sum: -40 }), cell(45, 150, { alt_band: 3, samples: 2, rssi_samples: 0, rssi_sum: 0 })];
		// each band alone has too few positions; together they count
		expect(analyseCoverage(rows, null).cells).toEqual([expect.objectContaining({ samples: 4, rssi_dbfs: -20 })]);
		expect(analyseCoverage(rows, 1).cells).toEqual([]);
		expect(analyseCoverage(rows, 3).samples).toBe(2);
	});

	it("ignores cells with too few positions, which may be decoding errors", () => {
		const cov = analyseCoverage([cell(12, 100), cell(12, 600, { samples: 1 })], null);
		expect(cov.sectors.find((s) => s.from_deg === 10)!.range_km).toBeLessThan(110);
		expect(cov.samples).toBe(11);
	});

	it("flags sectors with no data or a range well below the median", () => {
		const rows = Array.from({ length: 72 }, (_, i) => cell(i * 5 + 2.5, i === 40 ? 80 : 300)).filter((_, i) => i !== 10);
		const cov = analyseCoverage(rows, null);
		expect(cov.median_range_km).toBeGreaterThan(290);
		expect(cov.sectors.filter((s) => s.reduced).map((s) => s.from_deg)).toEqual([50, 200]);
		expect(cov.sectors[10]!.range_km).toBeNull();
	});

	it("handles an empty grid", () => {
		const cov = analyseCoverage([], null);
		expect(cov.max_range_km).toBeNull();
		expect(cov.median_range_km).toBeNull();
		expect(cov.sectors.every((s) => !s.reduced && s.range_km === null)).toBe(true);
		expect(cov.since).toBeNull();
	});
});
