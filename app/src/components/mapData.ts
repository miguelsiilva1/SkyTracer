/**
 * Map data shared by the web map (maplibre-gl) and the native one (MapLibre Native): the props,
 * the GeoJSON of the aircraft, of the selected track, of the receiver coverage and of the weather
 * layer, and the theme tint of the base map.
 */
import type { Feature, FeatureCollection } from "geojson";
import type { LayerSpecification } from "maplibre-gl";
import { altitudeColor } from "../altitude";
import type { Palette } from "../theme";
import type { Coverage, LiveAircraft, Metar, TrackPoint, WeatherGrid } from "../types";
import { CATEGORY_COLORS, NO_CATEGORY_COLOR, windText } from "../weather";
import { colourOf, FIELD_OPACITY, sample, WX_FIELD, type WxQuantity, type WxSettings } from "../weatherLayer";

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
	weather?: Metar[];
	onSelectStation?: (station: string) => void;
	/** Weather layer: the grid over the area shown and what to draw of it. */
	wx?: { grid: WeatherGrid | null; settings: WxSettings };
	focus?: MapFocus | null;
	/** Area shown, with a margin around it: [west, south, east, north]. */
	onViewport?: (bbox: [number, number, number, number]) => void;
	onSelect: (hex: string | null) => void;
}

export const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Credit required by the adsb.fi terms, next to the map. */
export const AIRCRAFT_CREDIT = "Aircraft: STAER receiver (Porto) and adsb.fi";

const EMERGENCY_SQUAWKS = new Set(["7500", "7600", "7700"]);
/** Ring around military aircraft, shared with the legend. */
export const MILITARY_COLOR = "#8C9A45";

/** Flight level as shown on a radar data block: "370", "GND" or "---". */
function flightLevel(a: LiveAircraft): string {
	if (a.on_ground) return "GND";
	return a.altitude_ft === null ? "---" : String(Math.max(0, Math.round(a.altitude_ft / 100))).padStart(3, "0");
}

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
				fl: flightLevel(a),
				speed: a.speed_kt === null ? "" : `${Math.round(a.speed_kt)} kt`,
				track: a.track_deg ?? 0,
				color: altitudeColor(a.altitude_ft, a.on_ground),
				// emergencies first, then military: the highlight ring shows one of them
				flag: a.squawk && EMERGENCY_SQUAWKS.has(a.squawk) ? "emergency" : a.military ? "military" : "",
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

/**
 * Airport weather stations (US11): a dot in the flight category colour, an arrow showing where the
 * wind blows to, and a label with the station and the wind.
 */
export function weatherFeatures(metars: Metar[] | undefined): FeatureCollection {
	return {
		type: "FeatureCollection",
		features: (metars ?? []).map((m) => ({
			type: "Feature",
			geometry: { type: "Point", coordinates: [m.lon, m.lat] },
			properties: {
				station: m.station,
				color: (m.category && CATEGORY_COLORS[m.category]) || NO_CATEGORY_COLOR,
				// the arrow is drawn only for a steady wind
				arrow: m.wind_dir_deg !== null && (m.wind_speed_kt ?? 0) > 0 ? (m.wind_dir_deg + 180) % 360 : -1,
				wind: windText(m, "0 kt"),
			},
		})),
	};
}

/** Layers drawn from the "weather" source, over the coverage and under the aircraft. */
export function weatherLayers(c: Palette): LayerSpecification[] {
	return [
		{
			id: "weather-wind",
			type: "symbol",
			source: "weather",
			filter: [">=", ["get", "arrow"], 0],
			layout: {
				"icon-image": "wind",
				"icon-size": 1,
				"icon-anchor": "bottom",
				"icon-rotate": ["get", "arrow"],
				"icon-rotation-alignment": "map",
				"icon-allow-overlap": true,
				"icon-ignore-placement": true,
			},
			paint: { "icon-color": c.text, "icon-halo-color": c.bg, "icon-halo-width": 1 },
		},
		{
			id: "weather-station",
			type: "circle",
			source: "weather",
			paint: { "circle-radius": 6, "circle-color": ["get", "color"], "circle-stroke-color": c.bg, "circle-stroke-width": 2 },
		},
		{
			id: "weather-label",
			type: "symbol",
			source: "weather",
			minzoom: 5,
			layout: {
				"icon-image": "chip",
				"icon-text-fit": "both",
				"icon-text-fit-padding": [3, 6, 3, 6],
				"text-field": ["format", ["get", "station"], {}, "\n", {}, ["get", "wind"], { "font-scale": 0.85 }],
				"text-font": ["noto_sans_bold"],
				"text-size": 10.5,
				"text-line-height": 1.15,
				"text-justify": "right",
				"text-anchor": "top-right",
				"text-offset": [-0.9, 0.6],
			},
			paint: { "icon-color": c.chip, "icon-opacity": 0.92, "icon-halo-color": c.rule, "icon-halo-width": 1, "text-color": c.text },
		},
	];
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

/**
 * Dashed great-circle line from the selected aircraft to its destination airport, when the route is
 * known: where it is heading, next to the solid track of where it has been.
 */
export function routeFeatures(a: LiveAircraft | undefined): FeatureCollection {
	if (!a || a.on_ground || a.dest_lat == null || a.dest_lon == null) return EMPTY;
	const r = Math.PI / 180;
	const [φ1, λ1, φ2, λ2] = [a.lat * r, a.lon * r, a.dest_lat * r, a.dest_lon * r];
	const d = 2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2));
	if (d < 1e-4) return EMPTY;
	const coords: [number, number][] = [];
	const steps = 48;
	for (let i = 0; i <= steps; i++) {
		const f = i / steps;
		const A = Math.sin((1 - f) * d) / Math.sin(d);
		const B = Math.sin(f * d) / Math.sin(d);
		const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
		const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
		const z = A * Math.sin(φ1) + B * Math.sin(φ2);
		coords.push([Math.atan2(y, x) / r, Math.atan2(z, Math.hypot(x, y)) / r]);
	}
	return {
		type: "FeatureCollection",
		features: [
			{ type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: {} },
			{ type: "Feature", geometry: { type: "Point", coordinates: [a.dest_lon, a.dest_lat] }, properties: { code: a.dest_iata ?? a.dest_icao ?? "" } },
		],
	};
}

/** Paint change of one base map layer. */
export interface Tint {
	id: string;
	property: "background-color" | "fill-color" | "line-color";
	value: string;
}

/** Paint changes that tint the base map's land and water with the theme, so map and panels read as one surface. */
export function baseMapTint(layers: { id: string; type: string }[], c: Palette): Tint[] {
	return layers.flatMap((l): Tint[] => {
		if (l.type === "background" && l.id === "background") return [{ id: l.id, property: "background-color", value: c.land }];
		// roads and railways stay as quiet context, without competing with the aircraft
		if (l.type === "line" && /^(street|bridge|tunnel|way|transport)/.test(l.id)) return [{ id: l.id, property: "line-color", value: c.road }];
		if (l.type !== "fill") return [];
		if (l.id.includes("water") && !/dam|pier/.test(l.id)) return [{ id: l.id, property: "fill-color", value: c.water }];
		// land cover and land use take the land colour, so the coast and borders read clearly and the aircraft stand out
		if (/^(land-|landcover-land-)/.test(l.id) && l.id !== "land-glacier") return [{ id: l.id, property: "fill-color", value: c.land }];
		return [];
	});
}

/**
 * Base map layers left out when the map is tinted: once tinted they draw the same colour as what lies
 * under them (road casings, land cover on the land colour), or they are detail a flight map does not
 * need (tunnels, buildings, points of interest). Each layer costs a draw per tile on every frame, so
 * leaving them out keeps panning and zooming smooth.
 */
export function isHiddenBaseLayer(l: { id: string; type: string }): boolean {
	if (l.id.endsWith(":outline") && /^(street|bridge|tunnel|way|transport)/.test(l.id)) return true;
	if (l.type === "fill" && /^(land-|landcover-land-)/.test(l.id) && l.id !== "land-glacier") return true;
	return /^(tunnel|building|poi|site|aerialway)/.test(l.id);
}

/**
 * Layers drawn over the base map from the "route", "track" and "aircraft" sources, on the web and on
 * native: the dashed line to the destination, the flown track (with a casing that keeps it legible on
 * any base map), highlight rings for emergencies and military aircraft, the selection ring, the
 * aircraft and their radar data blocks.
 */
export function overlayLayers(c: Palette): LayerSpecification[] {
	return [
		{
			id: "route",
			type: "line",
			source: "route",
			filter: ["==", ["geometry-type"], "LineString"],
			layout: { "line-cap": "round" },
			paint: { "line-color": c.text, "line-opacity": 0.55, "line-width": 1.5, "line-dasharray": [2, 3] },
		},
		{
			id: "route-dest",
			type: "circle",
			source: "route",
			filter: ["==", ["geometry-type"], "Point"],
			paint: { "circle-radius": 4, "circle-color": c.surface, "circle-stroke-color": c.text, "circle-stroke-width": 1.5 },
		},
		{
			id: "track-casing",
			type: "line",
			source: "track",
			layout: { "line-cap": "round", "line-join": "round" },
			paint: { "line-color": c.bg, "line-width": 5, "line-opacity": 0.7 },
		},
		{
			id: "track",
			type: "line",
			source: "track",
			layout: { "line-cap": "round", "line-join": "round" },
			paint: { "line-color": ["get", "color"], "line-width": 2.5 },
		},
		{
			id: "highlight",
			type: "circle",
			source: "aircraft",
			filter: ["!=", ["get", "flag"], ""],
			paint: {
				"circle-radius": 14,
				"circle-color": ["match", ["get", "flag"], "emergency", c.danger, MILITARY_COLOR],
				"circle-opacity": 0.18,
				"circle-stroke-color": ["match", ["get", "flag"], "emergency", c.danger, MILITARY_COLOR],
				"circle-stroke-width": 2,
			},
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
			// radar data block: callsign and flight level on one line; ground speed added when zoomed in
			id: "aircraft-label",
			type: "symbol",
			source: "aircraft",
			minzoom: 6.5,
			layout: {
				"icon-image": "chip",
				"icon-text-fit": "both",
				"icon-text-fit-padding": [2, 5, 2, 5],
				"text-field": [
					"step",
					["zoom"],
					["format", ["get", "label"], {}, "  ", {}, ["get", "fl"], { "font-scale": 0.9, "text-color": c.textMuted }],
					8.5,
					["format", ["get", "label"], {}, "  ", {}, ["get", "fl"], { "font-scale": 0.9, "text-color": c.textMuted }, "\n", {}, ["get", "speed"], { "font-scale": 0.85, "text-color": c.textMuted }],
				],
				"text-font": ["noto_sans_bold"],
				"text-size": 10,
				"text-line-height": 1.2,
				// the block sits beside the aircraft, on whichever side is free
				"text-variable-anchor": ["left", "right", "top", "bottom"],
				"text-radial-offset": 1.3,
				"text-justify": "auto",
				"text-padding": 3,
				"symbol-sort-key": ["-", 1, ["get", "priority"]],
			},
			paint: {
				"icon-color": c.chip,
				"icon-opacity": 0.85,
				"text-color": ["match", ["get", "flag"], "emergency", c.danger, c.text],
			},
		},
		{
			id: "aircraft",
			type: "symbol",
			source: "aircraft",
			layout: {
				"icon-image": ["match", ["get", "source"], "receiver", "plane", "plane-outline"],
				"icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.55, 9, 0.75],
				"icon-rotate": ["get", "track"],
				"icon-rotation-alignment": "map",
				"symbol-sort-key": ["-", 1, ["get", "priority"]],
				"icon-allow-overlap": true,
				"icon-ignore-placement": true,
			},
			paint: {
				"icon-color": ["get", "color"],
				"icon-halo-color": c.bg,
				"icon-halo-width": 1.5,
			},
		},
	];
}


/** Cells of the native weather field per grid step: the grid is refined this many times. */
const FIELD_REFINE = 3;

/**
 * Weather field for the native map, which has no image drawing: small cells around points between
 * the grid points, each filled with the colour of its interpolated value.
 */
export function wxFieldFeatures(g: WeatherGrid | null, q: WxQuantity | null): FeatureCollection {
	if (!g || !q) return EMPTY;
	const values = g[WX_FIELD[q]];
	const d = g.step / FIELD_REFINE;
	const features: Feature[] = [];
	for (let j = 0; j <= (g.ny - 1) * FIELD_REFINE; j++)
		for (let i = 0; i <= (g.nx - 1) * FIELD_REFINE; i++) {
			const lon = g.west + i * d;
			const lat = g.south + j * d;
			const v = sample(g, values, lon, lat);
			if (v === null) continue;
			const [r, gr, b, a] = colourOf(q, v);
			if (a < 8) continue;
			const [w, s, e, n] = [lon - d / 2, lat - d / 2, lon + d / 2, lat + d / 2];
			features.push({
				type: "Feature",
				geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
				properties: { color: `rgb(${Math.round(r)}, ${Math.round(gr)}, ${Math.round(b)})`, opacity: (a / 255) * FIELD_OPACITY },
			});
		}
	return { type: "FeatureCollection", features };
}

/** Wind arrows at the grid points for the native map (the web map animates particles instead). */
export function wxArrowFeatures(g: WeatherGrid | null): FeatureCollection {
	if (!g) return EMPTY;
	const features: Feature[] = [];
	g.wind_kt.forEach((kt, k) => {
		const from = g.wind_dir_deg[k];
		if (kt === null || from === null || from === undefined || kt < 1) return;
		features.push({
			type: "Feature",
			geometry: { type: "Point", coordinates: [g.west + (k % g.nx) * g.step, g.south + Math.floor(k / g.nx) * g.step] },
			properties: { to: (from + 180) % 360, kt },
		});
	});
	return { type: "FeatureCollection", features };
}

/** Layers of the native weather field ("wx-field" source) and wind arrows ("wx-wind" source). */
export function wxNativeLayers(c: Palette): LayerSpecification[] {
	return [
		{ id: "wx-field", type: "fill", source: "wx-field", paint: { "fill-color": ["get", "color"], "fill-opacity": ["get", "opacity"], "fill-antialias": false } },
		{
			id: "wx-wind",
			type: "symbol",
			source: "wx-wind",
			layout: {
				"icon-image": "wind",
				"icon-size": ["interpolate", ["linear"], ["get", "kt"], 0, 0.45, 30, 0.9],
				"icon-rotate": ["get", "to"],
				"icon-rotation-alignment": "map",
				"icon-allow-overlap": true,
				"icon-ignore-placement": true,
			},
			paint: { "icon-color": c.text, "icon-opacity": 0.75 },
		},
	];
}
