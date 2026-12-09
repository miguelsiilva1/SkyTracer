/**
 * Map data shared by the web map (maplibre-gl) and the native one (MapLibre Native): the props,
 * the GeoJSON of the aircraft, of the selected track and of the receiver coverage, and the theme
 * tint of the base map.
 */
import type { Feature, FeatureCollection } from "geojson";
import type { LayerSpecification } from "maplibre-gl";
import { altitudeColor } from "../altitude";
import type { Palette } from "../theme";
import type { Coverage, LiveAircraft, TrackPoint } from "../types";

/** Where to centre the map; a new `key` moves it again to the same place. */
export interface MapFocus {
	lon: number;
	lat: number;
	key: number;
}

export interface LiveMapProps {
	aircraft: LiveAircraft[];
	selectedHex: string | null;
	track: TrackPoint[];
	coverage?: Coverage | null;
	focus?: MapFocus | null;
	/** Area shown, with a margin around it: [west, south, east, north]. */
	onViewport?: (bbox: [number, number, number, number]) => void;
	onSelect: (hex: string | null) => void;
}

export const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Credit required by the adsb.fi terms, next to the map. */
export const AIRCRAFT_CREDIT = "Aircraft: STAER receiver (Porto) and adsb.fi";

export function aircraftFeatures(list: LiveAircraft[]): FeatureCollection {
	return {
		type: "FeatureCollection",
		features: list.map((a) => ({
			type: "Feature",
			geometry: { type: "Point", coordinates: [a.lon, a.lat] },
			properties: {
				hex: a.hex,
				source: a.source,
				priority: a.source === "receiver" ? 1 : 0,
				label: a.callsign ?? a.registration ?? a.hex.toUpperCase(),
				track: a.track_deg ?? 0,
				color: altitudeColor(a.altitude_ft, a.on_ground),
			},
		})),
	};
}

/** One segment per pair of points, so each can carry the colour of its altitude. */
export function trackFeatures(points: TrackPoint[], live: LiveAircraft | undefined): FeatureCollection {
	const all = live ? [...points, { lat: live.lat, lon: live.lon, altitude_ft: live.altitude_ft, on_ground: live.on_ground }] : points;
	const features: Feature[] = [];
	for (let i = 1; i < all.length; i++) {
		const a = all[i - 1]!;
		const b = all[i]!;
		features.push({
			type: "Feature",
			geometry: { type: "LineString", coordinates: [[a.lon, a.lat], [b.lon, b.lat]] },
			properties: { color: altitudeColor(b.altitude_ft, b.on_ground) },
		});
	}
	return { type: "FeatureCollection", features };
}

/** Point `km` away from `lat`, `lon` along `bearing` (degrees from north), on the sphere. */
function destination(lat: number, lon: number, bearing: number, km: number): [number, number] {
	const r = Math.PI / 180;
	const d = km / 6371;
	const φ1 = lat * r;
	const θ = bearing * r;
	const φ2 = Math.asin(Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(θ));
	const λ2 = lon * r + Math.atan2(Math.sin(θ) * Math.sin(d) * Math.cos(φ1), Math.cos(d) - Math.sin(φ1) * Math.sin(φ2));
	return [λ2 / r, φ2 / r];
}

/**
 * Receiver coverage (US17) as features told apart by `kind`: the grid cells coloured by mean RSSI,
 * the reduced sectors shaded from their range to the median range, the range outline and the receiver.
 */
export function coverageFeatures(cov: Coverage | null | undefined): FeatureCollection {
	if (!cov) return EMPTY;
	const { lat, lon } = cov.receiver;
	const d = cov.cell_deg;
	const features: Feature[] = cov.cells.map((cell) => ({
		type: "Feature",
		geometry: {
			type: "Polygon",
			coordinates: [[[cell.lon, cell.lat], [cell.lon + d, cell.lat], [cell.lon + d, cell.lat + d], [cell.lon, cell.lat + d], [cell.lon, cell.lat]]],
		},
		properties: { kind: "cell", rssi: cell.rssi_dbfs ?? -99 },
	}));
	const median = cov.median_range_km ?? 0;
	const outline: [number, number][] = [];
	for (const s of cov.sectors) {
		const end = s.from_deg + cov.sector_deg;
		// each sector is drawn as an arc at its range, so the outline steps from one sector to the next
		outline.push(destination(lat, lon, s.from_deg, s.range_km ?? 0), destination(lat, lon, end, s.range_km ?? 0));
		// a reduced sector is shaded where the signal is missing: from its range out to the median range
		if (s.reduced && median) {
			const inner = s.range_km ?? 0;
			const ring = [
				destination(lat, lon, s.from_deg, inner),
				destination(lat, lon, s.from_deg, median),
				destination(lat, lon, end, median),
				destination(lat, lon, end, inner),
			];
			features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [[...ring, ring[0]!]] }, properties: { kind: "reduced" } });
		}
	}
	if (outline.length) features.push({ type: "Feature", geometry: { type: "LineString", coordinates: [...outline, outline[0]!] }, properties: { kind: "range" } });
	features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { kind: "receiver" } });
	return { type: "FeatureCollection", features };
}

/** Mean RSSI (dBFS) scale of the coverage cells, from weak to strong; shared with its legend. */
export const rssiStops: readonly [number, string][] = [
	[-30, "#C6DBEF"],
	[-22, "#6BAED6"],
	[-15, "#2171B5"],
	[-8, "#08306B"],
];

/** Layers drawn from the "coverage" source, under the track and the aircraft. */
export function coverageLayers(c: Palette): LayerSpecification[] {
	return [
		{
			id: "coverage-cells",
			type: "fill",
			source: "coverage",
			filter: ["==", ["get", "kind"], "cell"],
			paint: {
				"fill-color": ["step", ["get", "rssi"], c.textMuted, rssiStops[0]![0] - 20, ["interpolate", ["linear"], ["get", "rssi"], ...rssiStops.flat()]],
				"fill-opacity": 0.45,
			},
		},
		{
			id: "coverage-reduced",
			type: "fill",
			source: "coverage",
			filter: ["==", ["get", "kind"], "reduced"],
			paint: { "fill-color": c.danger, "fill-opacity": 0.12 },
		},
		{
			id: "coverage-range",
			type: "line",
			source: "coverage",
			filter: ["==", ["get", "kind"], "range"],
			paint: { "line-color": c.magenta, "line-width": 2 },
		},
		{
			id: "coverage-receiver",
			type: "circle",
			source: "coverage",
			filter: ["==", ["get", "kind"], "receiver"],
			paint: { "circle-radius": 5, "circle-color": c.magenta, "circle-stroke-color": c.bg, "circle-stroke-width": 2 },
		},
	];
}

/** Paint change of one base map layer. */
export interface Tint {
	id: string;
	property: "background-color" | "fill-color";
	value: string;
}

/** Paint changes that tint the base map's land and water with the theme, so map and panels read as one surface. */
export function baseMapTint(layers: { id: string; type: string }[], c: Palette): Tint[] {
	return layers.flatMap((l): Tint[] => {
		if (l.type === "background" && l.id === "background") return [{ id: l.id, property: "background-color", value: c.bg }];
		if (l.type === "fill" && l.id.startsWith("water")) return [{ id: l.id, property: "fill-color", value: c.surfaceSunk }];
		return [];
	});
}

/** Layers drawn over the base map from the "track" and "aircraft" sources, on the web and on native. */
export function overlayLayers(c: Palette): LayerSpecification[] {
	return [
		{
			id: "track",
			type: "line",
			source: "track",
			layout: { "line-cap": "round", "line-join": "round" },
			paint: { "line-color": ["get", "color"], "line-width": 3 },
		},
		{
			id: "selected",
			type: "circle",
			source: "aircraft",
			filter: ["==", ["get", "hex"], ""],
			paint: {
				"circle-radius": 16,
				"circle-color": "transparent",
				"circle-stroke-color": c.selection,
				"circle-stroke-width": 1.5,
			},
		},
		{
			id: "aircraft",
			type: "symbol",
			source: "aircraft",
			layout: {
				"icon-image": ["match", ["get", "source"], "receiver", "plane", "plane-outline"],
				"icon-size": 0.55,
				"icon-rotate": ["get", "track"],
				"icon-rotation-alignment": "map",
				// the course receiver's aircraft are drawn on top, and their labels win placement
				"symbol-sort-key": ["-", 1, ["get", "priority"]],
				"icon-allow-overlap": true,
				"icon-ignore-placement": true,
				"text-field": ["step", ["zoom"], "", 8, ["get", "label"]],
				"text-font": ["noto_sans_regular"],
				"text-size": 11,
				"text-offset": [0, 1.6],
				"text-anchor": "top",
				"text-optional": true,
			},
			paint: {
				"icon-color": ["get", "color"],
				"icon-halo-color": c.bg,
				"icon-halo-width": 1,
				"text-color": c.text,
				"text-halo-color": c.bg,
				"text-halo-width": 1.5,
			},
		},
	];
}
