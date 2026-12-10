/**
 * Live map for the web (maplibre-gl). Aircraft are drawn as icons rotated by their track and
 * coloured by altitude (US06); the selected aircraft gets a ring and its track (US10); the receiver
 * coverage (US17) is drawn under them when it is shown, and so is the weather layer: a colour field
 * and wind particles. The base map follows the day / night theme.
 */
import {
	type CanvasSource,
	type GeoJSONSource,
	type ImageSource,
	type LayerSpecification,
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
import { FIELD_OPACITY } from "../weatherLayer";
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
} from "./mapData";
import { BLANK, NOWHERE, paintField, WindParticles } from "./weatherCanvas";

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

/** Rounded rectangle behind the map labels, stretched around their text (only the middle stretches). */
const CHIP_SIZE = 32;
const CHIP_RADIUS = 8;
function chipImage(): ImageData {
	const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
	ctx.canvas.width = ctx.canvas.height = CHIP_SIZE;
	ctx.fillStyle = "#fff";
	ctx.beginPath();
	ctx.roundRect(0, 0, CHIP_SIZE, CHIP_SIZE, CHIP_RADIUS);
	ctx.fill();
	return ctx.getImageData(0, 0, CHIP_SIZE, CHIP_SIZE);
}
const CHIP_OPTIONS = {
	sdf: true,
	pixelRatio: 2,
	stretchX: [[CHIP_RADIUS, CHIP_SIZE - CHIP_RADIUS]] as [number, number][],
	stretchY: [[CHIP_RADIUS, CHIP_SIZE - CHIP_RADIUS]] as [number, number][],
	content: [CHIP_RADIUS, CHIP_RADIUS, CHIP_SIZE - CHIP_RADIUS, CHIP_SIZE - CHIP_RADIUS] as [number, number, number, number],
};

/** Arrow pointing north, rotated to the direction the wind blows to. */
function windIcon(): ImageData {
	const s = 64;
	const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
	ctx.canvas.width = ctx.canvas.height = s;
	ctx.fillStyle = "#fff";
	ctx.beginPath();
	const shape: [number, number][] = [[32, 6], [48, 26], [37, 26], [37, 58], [27, 58], [27, 26], [16, 26]];
	shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
	ctx.closePath();
	ctx.fill();
	return ctx.getImageData(0, 0, s, s);
}

/** Tints the base map's land and water with the theme, so map and panels read as one surface. */
function tintBaseMap(m: MapLibre, c: Palette) {
	const layers = m.getStyle().layers;
	for (const l of layers) if (isHiddenBaseLayer(l)) m.removeLayer(l.id);
	for (const t of baseMapTint(layers, c)) if (m.getLayer(t.id)) m.setPaintProperty(t.id, t.property, t.value);
}

/** Colour field and wind particles of the weather layer, between the coverage and the airport stations. */
const wxLayers: LayerSpecification[] = [
	{ id: "wx-field", type: "raster", source: "wx-field", layout: { visibility: "none" }, paint: { "raster-opacity": FIELD_OPACITY, "raster-fade-duration": 0 } },
	{ id: "wx-particles", type: "raster", source: "wx-particles", layout: { visibility: "none" }, paint: { "raster-opacity": 0.9, "raster-fade-duration": 0 } },
];

/** Icon, sources and layers on top of the base map; added again after every style change. */
function addOverlay(m: MapLibre, c: Palette, theme: ThemeName, particles: HTMLCanvasElement) {
	if (tintMap[theme]) tintBaseMap(m, c);
	if (!m.hasImage("plane")) m.addImage("plane", planeIcon(), { sdf: true });
	if (!m.hasImage("plane-outline")) m.addImage("plane-outline", planeIcon(true), { sdf: true });
	if (!m.hasImage("chip")) m.addImage("chip", chipImage(), CHIP_OPTIONS);
	if (!m.hasImage("wind")) m.addImage("wind", windIcon(), { sdf: true, pixelRatio: 2 });
	m.addSource("coverage", { type: "geojson", data: EMPTY });
	m.addSource("wx-field", { type: "image", url: BLANK, coordinates: NOWHERE });
	// not animated: the particles tell the map when they have drawn (see WindParticles.onFrame), so
	// the map is repainted at their rate instead of on every screen refresh
	m.addSource("wx-particles", { type: "canvas", canvas: particles, coordinates: NOWHERE, animate: false });
	m.addSource("weather", { type: "geojson", data: EMPTY });
	m.addSource("route", { type: "geojson", data: EMPTY });
	m.addSource("track", { type: "geojson", data: EMPTY });
	m.addSource("aircraft", { type: "geojson", data: EMPTY });
	for (const layer of [...coverageLayers(c), ...wxLayers, ...weatherLayers(c), ...overlayLayers(c)]) m.addLayer(layer);
}

export default function LiveMap({ aircraft, selectedHex, track, coverage, weather, wx, onSelectStation, focus, onViewport, onSelect }: LiveMapProps) {
	const { name, c } = useTheme();
	const container = useRef<HTMLDivElement>(null);
	const map = useRef<MapLibre | null>(null);
	const palette = useRef(c);
	palette.current = c;
	const select = useRef(onSelect);
	select.current = onSelect;
	const selectStation = useRef(onSelectStation);
	selectStation.current = onSelectStation;
	const viewport = useRef(onViewport);
	viewport.current = onViewport;
	const styleName = useRef(name);
	const [particles] = useState(() => new WindParticles());
	// the particles are drawn while the map is still, and placed again over the area shown after it moves
	const particlesOn = useRef(false);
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
			addOverlay(m, palette.current, styleName.current, particles.canvas);
			setOverlay((n) => n + 1);
		});
		const stations = ["weather-station", "weather-label"];
		const pickable = ["aircraft", "aircraft-label", ...stations];
		m.on("click", pickable, (e: MapLayerMouseEvent) => {
			const p = e.features?.[0]?.properties;
			if (p?.hex) select.current(String(p.hex));
			else if (p?.station) selectStation.current?.(String(p.station));
		});
		m.on("click", (e: MapMouseEvent) => {
			if (!m.getLayer("aircraft")) return;
			if (!m.queryRenderedFeatures(e.point, { layers: pickable }).length) select.current(null);
		});
		// report the area shown, with a quarter of its size as margin, so small pans need no update
		const report = () => {
			const b = m.getBounds();
			const dx = (b.getEast() - b.getWest()) / 4;
			const dy = (b.getNorth() - b.getSouth()) / 4;
			viewport.current?.([b.getWest() - dx, Math.max(-90, b.getSouth() - dy), b.getEast() + dx, Math.min(90, b.getNorth() + dy)]);
		};
		m.on("load", report);
		// on a phone the credits start folded behind their button, so they do not cover the map
		m.on("load", () => {
			if (m.getContainer().clientWidth < 768) m.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
		});
		m.on("moveend", report);
		m.on("movestart", () => particlesOn.current && particles.stop());
		m.on("moveend", () => {
			const src = m.getSource("wx-particles") as CanvasSource | undefined;
			if (!particlesOn.current || !src) return;
			src.setCoordinates(particles.fit(m));
			particles.start();
		});
		// copy the new particles into the map's texture and repaint once
		particles.onFrame = () => {
			const src = m.getSource("wx-particles") as CanvasSource | undefined;
			if (!src) return;
			src.play();
			src.pause();
		};
		m.on("mouseenter", pickable, () => (m.getCanvas().style.cursor = "pointer"));
		m.on("mouseleave", pickable, () => (m.getCanvas().style.cursor = ""));
		map.current = m;
		return () => {
			particles.onFrame = null;
			particles.stop();
			m.remove();
		};
	}, [particles]);

	useEffect(() => {
		const m = map.current;
		if (!m || styleName.current === name) return;
		styleName.current = name;
		m.setStyle(mapStyles[name]);
	}, [name]);

	// each source is updated only when its own data changes
	useEffect(() => {
		const m = map.current;
		if (!m || !overlay || !m.getSource("aircraft")) return;
		(m.getSource("aircraft") as GeoJSONSource).setData(aircraftFeatures(aircraft));
	}, [overlay, aircraft]);

	useEffect(() => {
		const m = map.current;
		if (!m || !overlay || !m.getLayer("selected")) return;
		m.setFilter("selected", ["==", ["get", "hex"], selectedHex ?? ""]);
	}, [overlay, selectedHex]);

	const live = selectedHex ? aircraft.find((a) => a.hex === selectedHex) : undefined;
	useEffect(() => {
		const m = map.current;
		if (!m || !overlay || !m.getSource("track")) return;
		(m.getSource("track") as GeoJSONSource).setData(selectedHex ? trackFeatures(track, live) : EMPTY);
		(m.getSource("route") as GeoJSONSource).setData(routeFeatures(live));
	}, [overlay, selectedHex, live, track]);

	useEffect(() => {
		const m = map.current;
		if (!m || !overlay || !m.getSource("weather")) return;
		(m.getSource("weather") as GeoJSONSource).setData(weatherFeatures(weather));
	}, [overlay, weather]);

	const wxGrid = wx?.grid ?? null;
	const wxLayer = wx?.settings.layer ?? "off";
	const wxParticles = wx?.settings.particles ?? false;
	useEffect(() => {
		const m = map.current;
		if (!m || !overlay || !m.getSource("wx-field")) return;
		const show = wxGrid !== null && wxLayer !== "off";
		if (show) (m.getSource("wx-field") as ImageSource).updateImage(paintField(wxGrid, wxLayer));
		m.setLayoutProperty("wx-field", "visibility", show ? "visible" : "none");
	}, [overlay, wxGrid, wxLayer]);

	useEffect(() => {
		const m = map.current;
		const src = m?.getSource("wx-particles") as CanvasSource | undefined;
		if (!m || !overlay || !src) return;
		const on = wxGrid !== null && wxLayer !== "off" && wxParticles;
		particlesOn.current = on;
		particles.colour = name === "dark" ? "rgba(255, 255, 255, 0.9)" : "rgba(28, 39, 49, 0.8)";
		particles.setGrid(wxGrid);
		m.setLayoutProperty("wx-particles", "visibility", on ? "visible" : "none");
		if (on) {
			src.setCoordinates(particles.fit(m));
			particles.start();
		} else {
			particles.stop();
		}
	}, [overlay, wxGrid, wxLayer, wxParticles, name, particles]);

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
