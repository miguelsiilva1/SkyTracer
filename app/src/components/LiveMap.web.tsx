/**
 * Live map for the web (maplibre-gl). Aircraft are drawn as icons rotated by their track and
 * coloured by altitude (US06); the selected aircraft gets a ring and its track (US10); the receiver
 * coverage (US17) is drawn under them when it is shown. The base map follows the day / night theme.
 */
import {
	type GeoJSONSource,
	Map as MapLibre,
	type MapLayerMouseEvent,
	type MapMouseEvent,
	NavigationControl,
	setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { MAP_CENTER, MAP_ZOOM } from "../config";
import { mapStyles, type Palette, type ThemeName, tintMap } from "../theme";
import { useTheme } from "../ThemeContext";
import {
	AIRCRAFT_CREDIT,
	aircraftFeatures,
	baseMapTint,
	coverageFeatures,
	coverageLayers,
	EMPTY,
	type LiveMapProps,
	overlayLayers,
	trackFeatures,
} from "./mapData";

export type { LiveMapProps, MapFocus } from "./mapData";

// worker copied to public/ by scripts/copy-maplibre-worker.mjs
setWorkerUrl(`${process.env.EXPO_BASE_URL ?? ""}/maplibre-gl-worker.mjs`);

/**
 * Aircraft silhouette pointing north, used as an SDF icon so it can be tinted per altitude:
 * filled for the course receiver, outlined for aircraft seen only by the adsb.fi network.
 */
function planeIcon(outline = false): ImageData {
	const s = 48;
	const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
	ctx.canvas.width = ctx.canvas.height = s;
	ctx.fillStyle = "#fff";
	ctx.beginPath();
	// fuselage, swept wings and tailplane
	const shape: [number, number][] = [
		[24, 3], [26.5, 8], [26.5, 19], [44, 30], [44, 33.5], [26.5, 27.5], [26.5, 37], [32, 41.5],
		[32, 44.5], [24, 42], [16, 44.5], [16, 41.5], [21.5, 37], [21.5, 27.5], [4, 33.5], [4, 30],
		[21.5, 19], [21.5, 8],
	];
	shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
	ctx.closePath();
	if (outline) {
		ctx.strokeStyle = "#fff";
		ctx.lineWidth = 3;
		ctx.lineJoin = "round";
		ctx.stroke();
	} else ctx.fill();
	return ctx.getImageData(0, 0, s, s);
}

/** Tints the base map's land and water with the theme, so map and panels read as one surface. */
function tintBaseMap(m: MapLibre, c: Palette) {
	for (const t of baseMapTint(m.getStyle().layers, c)) m.setPaintProperty(t.id, t.property, t.value);
}

/** Icon, sources and layers on top of the base map; added again after every style change. */
function addOverlay(m: MapLibre, c: Palette, theme: ThemeName) {
	if (tintMap[theme]) tintBaseMap(m, c);
	if (!m.hasImage("plane")) m.addImage("plane", planeIcon(), { sdf: true });
	if (!m.hasImage("plane-outline")) m.addImage("plane-outline", planeIcon(true), { sdf: true });
	m.addSource("coverage", { type: "geojson", data: EMPTY });
	m.addSource("track", { type: "geojson", data: EMPTY });
	m.addSource("aircraft", { type: "geojson", data: EMPTY });
	for (const layer of [...coverageLayers(c), ...overlayLayers(c)]) m.addLayer(layer);
}

export default function LiveMap({ aircraft, selectedHex, track, coverage, focus, onViewport, onSelect }: LiveMapProps) {
	const { name, c } = useTheme();
	const container = useRef<HTMLDivElement>(null);
	const map = useRef<MapLibre | null>(null);
	const palette = useRef(c);
	palette.current = c;
	const select = useRef(onSelect);
	select.current = onSelect;
	const viewport = useRef(onViewport);
	viewport.current = onViewport;
	const styleName = useRef(name);
	// incremented each time the overlay is (re)created, so the data is applied again
	const [overlay, setOverlay] = useState(0);

	useEffect(() => {
		const m = new MapLibre({
			container: container.current as HTMLDivElement,
			style: mapStyles[styleName.current],
			center: MAP_CENTER,
			zoom: MAP_ZOOM,
			attributionControl: {
				compact: true,
				// adsb.fi terms: cite adsb.fi with a link to its home page
				customAttribution: AIRCRAFT_CREDIT.replace("adsb.fi", '<a href="https://adsb.fi" target="_blank" rel="noopener">adsb.fi</a>'),
			},
		});
		m.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
		m.on("style.load", () => {
			addOverlay(m, palette.current, styleName.current);
			setOverlay((n) => n + 1);
		});
		m.on("click", "aircraft", (e: MapLayerMouseEvent) => {
			const hex = e.features?.[0]?.properties?.hex;
			if (hex) select.current(String(hex));
		});
		m.on("click", (e: MapMouseEvent) => {
			if (!m.getLayer("aircraft")) return;
			if (!m.queryRenderedFeatures(e.point, { layers: ["aircraft"] }).length) select.current(null);
		});
		// report the area shown, with a quarter of its size as margin, so small pans need no update
		const report = () => {
			const b = m.getBounds();
			const dx = (b.getEast() - b.getWest()) / 4;
			const dy = (b.getNorth() - b.getSouth()) / 4;
			viewport.current?.([b.getWest() - dx, Math.max(-90, b.getSouth() - dy), b.getEast() + dx, Math.min(90, b.getNorth() + dy)]);
		};
		m.on("load", report);
		m.on("moveend", report);
		m.on("mouseenter", "aircraft", () => (m.getCanvas().style.cursor = "pointer"));
		m.on("mouseleave", "aircraft", () => (m.getCanvas().style.cursor = ""));
		map.current = m;
		return () => m.remove();
	}, []);

	useEffect(() => {
		const m = map.current;
		if (!m || styleName.current === name) return;
		styleName.current = name;
		m.setStyle(mapStyles[name]);
	}, [name]);

	useEffect(() => {
		const m = map.current;
		if (!m || !overlay || !m.getSource("aircraft")) return;
		(m.getSource("aircraft") as GeoJSONSource).setData(aircraftFeatures(aircraft));
		m.setFilter("selected", ["==", ["get", "hex"], selectedHex ?? ""]);
		const live = aircraft.find((a) => a.hex === selectedHex);
		(m.getSource("track") as GeoJSONSource).setData(selectedHex ? trackFeatures(track, live) : EMPTY);
	}, [overlay, aircraft, selectedHex, track]);

	useEffect(() => {
		const m = map.current;
		if (!m || !overlay || !m.getSource("coverage")) return;
		(m.getSource("coverage") as GeoJSONSource).setData(coverageFeatures(coverage));
	}, [overlay, coverage]);

	useEffect(() => {
		const m = map.current;
		if (!m || !focus) return;
		m.flyTo({ center: [focus.lon, focus.lat], zoom: Math.max(m.getZoom(), 8) });
	}, [focus]);

	return <div ref={container} style={{ position: "absolute", inset: 0, background: c.bg }} />;
}
