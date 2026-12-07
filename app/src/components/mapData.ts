/**
 * Map data shared by the web map (maplibre-gl) and the native one (MapLibre Native): the props,
 * the GeoJSON of the aircraft and of the selected track, and the theme tint of the base map.
 */
import type { Feature, FeatureCollection } from "geojson";
import type { LayerSpecification } from "maplibre-gl";
import { altitudeColor } from "../altitude";
import type { Palette } from "../theme";
import type { LiveAircraft, TrackPoint } from "../types";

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
