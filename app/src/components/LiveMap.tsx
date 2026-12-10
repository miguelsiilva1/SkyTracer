/**
 * Live map for Android and iOS (MapLibre Native), with the same base maps, layers and behaviour
 * as the web map: aircraft rotated by their track and coloured by altitude (US06), the selected
 * aircraft with a ring and its track (US10), the receiver coverage (US17), the weather layer (a colour
 * field and wind arrows) and the theme tint of the base map.
 */
import { Camera, type CameraRef, GeoJSONSource, Images, Layer, type LayerProps, Map, type MapRef } from "@maplibre/maplibre-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { MAP_CENTER, MAP_ZOOM } from "../config";
import { font, mapStyles, type Palette, size, space, type ThemeName, tintMap } from "../theme";
import { useTheme } from "../ThemeContext";
import {
	AIRCRAFT_CREDIT,
	aircraftFeatures,
	baseMapTint,
	coverageFeatures,
	coverageLayers,
	EMPTY,
	isHiddenBaseLayer,
	type LiveMapProps,
	overlayLayers,
	routeFeatures,
	trackFeatures,
	weatherFeatures,
	weatherLayers,
	wxArrowFeatures,
	wxFieldFeatures,
	wxNativeLayers,
} from "./mapData";

export type { LiveMapProps, MapFocus } from "./mapData";

const IMAGES = {
	plane: { source: require("../../assets/map/plane.png"), sdf: true },
	"plane-outline": { source: require("../../assets/map/plane-outline.png"), sdf: true },
	// stretched around the label text; only the middle stretches, so the corners stay round
	wind: { source: require("../../assets/map/wind.png"), sdf: true },
	chip: { source: require("../../assets/map/chip.png"), sdf: true, stretchX: [[4, 12]], stretchY: [[4, 12]], content: [4, 4, 12, 12] },
};

type Style = { layers: { id: string; type: string; paint?: Record<string, unknown> }[] } & Record<string, unknown>;

/** The theme's base map, downloaded once and tinted like the web map; null while it loads. */
function useBaseMap(name: ThemeName, c: Palette): Style | null {
	const [styles, setStyles] = useState<Partial<Record<ThemeName, Style>>>({});
	const raw = styles[name];
	useEffect(() => {
		if (raw) return;
		const ctrl = new AbortController();
		fetch(mapStyles[name], { signal: ctrl.signal })
			.then((r) => r.json())
			.then((style: Style) => setStyles((all) => ({ ...all, [name]: style })))
			.catch(() => {});
		return () => ctrl.abort();
	}, [name, raw]);
	return useMemo(() => {
		if (!raw || !tintMap[name]) return raw ?? null;
		const tints = new globalThis.Map(baseMapTint(raw.layers, c).map((t) => [t.id, t]));
		return {
			...raw,
			layers: raw.layers
				.filter((l) => !isHiddenBaseLayer(l))
				.map((l) => {
					const t = tints.get(l.id);
					return t ? { ...l, paint: { ...l.paint, [t.property]: t.value } } : l;
				}),
		};
	}, [raw, name, c]);
}

export default function LiveMap({ aircraft, selectedHex, track, coverage, weather, wx, onSelectStation, focus, onViewport, onSelect }: LiveMapProps) {
	const { name, c } = useTheme();
	const style = useBaseMap(name, c);
	const map = useRef<MapRef>(null);
	const camera = useRef<CameraRef>(null);
	const layers = useMemo(() => overlayLayers(c), [c]);
	const coverageSpecs = useMemo(() => coverageLayers(c), [c]);
	const coverageData = useMemo(() => coverageFeatures(coverage), [coverage]);
	const weatherSpecs = useMemo(() => weatherLayers(c), [c]);
	const weatherData = useMemo(() => weatherFeatures(weather), [weather]);
	const wxGrid = wx?.grid ?? null;
	const wxLayer = wx?.settings.layer ?? "off";
	const wxSpecs = useMemo(() => wxNativeLayers(c), [c]);
	const wxField = useMemo(() => wxFieldFeatures(wxGrid, wxLayer === "off" ? null : wxLayer), [wxGrid, wxLayer]);
	const wxWind = useMemo(() => (wxLayer === "off" || !wx?.settings.particles ? EMPTY : wxArrowFeatures(wxGrid)), [wxGrid, wxLayer, wx?.settings.particles]);
	const live = aircraft.find((a) => a.hex === selectedHex);

	useEffect(() => {
		if (!focus) return;
		map.current
			?.getZoom()
			.then((zoom) => camera.current?.flyTo({ center: [focus.lon, focus.lat], zoom: Math.max(zoom, 8) }))
			.catch(() => {});
	}, [focus]);

	if (!style) return <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]} />;

	// the "selected" layer shows a ring around the selected aircraft only
	const layer = (id: string) => {
		const spec = layers.find((l) => l.id === id)!;
		const props = (id === "selected" ? { ...spec, filter: ["==", ["get", "hex"], selectedHex ?? ""] } : spec) as LayerProps;
		return <Layer key={id} {...props} />;
	};

	return (
		<View style={StyleSheet.absoluteFill}>
			<Map
				ref={map}
				style={StyleSheet.absoluteFill}
				mapStyle={style as never}
				logo={false}
				compass={false}
				attributionPosition={{ bottom: space[2], right: space[2] }}
				onPress={() => onSelect(null)}
				onRegionDidChange={(e) => {
					// the area shown, with a quarter of its size as margin, so small pans need no update
					const [west, south, east, north] = e.nativeEvent.bounds;
					const dx = (east - west) / 4;
					const dy = (north - south) / 4;
					onViewport?.([west - dx, Math.max(-90, south - dy), east + dx, Math.min(90, north + dy)]);
				}}
			>
				<Camera ref={camera} initialViewState={{ center: MAP_CENTER, zoom: MAP_ZOOM }} />
				<Images images={IMAGES} />
				<GeoJSONSource id="coverage" data={coverageData}>
					{coverageSpecs.map((spec) => (
						<Layer key={spec.id} {...(spec as LayerProps)} />
					))}
				</GeoJSONSource>
				<GeoJSONSource id="wx-field" data={wxField}>
					<Layer {...(wxSpecs[0] as LayerProps)} />
				</GeoJSONSource>
				<GeoJSONSource id="wx-wind" data={wxWind}>
					<Layer {...(wxSpecs[1] as LayerProps)} />
				</GeoJSONSource>
				<GeoJSONSource
					id="weather"
					data={weatherData}
					onPress={(e) => {
						e.stopPropagation();
						const station = e.nativeEvent.features[0]?.properties?.station;
						if (station) onSelectStation?.(String(station));
					}}
				>
					{weatherSpecs.map((spec) => (
						<Layer key={spec.id} {...(spec as LayerProps)} />
					))}
				</GeoJSONSource>
				<GeoJSONSource id="route" data={routeFeatures(live)}>
					{layer("route")}
					{layer("route-dest")}
				</GeoJSONSource>
				<GeoJSONSource id="track" data={selectedHex ? trackFeatures(track, live) : EMPTY}>
					{layer("track-casing")}
					{layer("track")}
				</GeoJSONSource>
				<GeoJSONSource
					id="aircraft"
					data={aircraftFeatures(aircraft)}
					onPress={(e) => {
						e.stopPropagation();
						const hex = e.nativeEvent.features[0]?.properties?.hex;
						if (hex) onSelect(String(hex));
					}}
				>
					{layer("highlight")}
					{layer("selected")}
					{layer("aircraft-label")}
					{layer("aircraft")}
				</GeoJSONSource>
			</Map>
			<Text style={[styles.credit, { color: c.textMuted, backgroundColor: c.surface }]}>
				{AIRCRAFT_CREDIT.replace(" adsb.fi", " ")}
				<Text style={{ color: c.magenta }} accessibilityRole="link" onPress={() => Linking.openURL("https://adsb.fi")}>
					adsb.fi
				</Text>
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	credit: { position: "absolute", left: space[2], bottom: space[2], fontFamily: font.text, fontSize: size.xs - 2, paddingHorizontal: space[1], borderRadius: 2 },
});
