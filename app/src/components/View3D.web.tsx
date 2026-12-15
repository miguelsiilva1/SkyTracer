/**
 * 3D view of the selected aircraft (US16), on the web: CesiumJS over Google Photorealistic 3D Tiles
 * (through Cesium ion). The aircraft and the traffic around it are drawn as 3D models that move in
 * real time: each WebSocket position becomes a time sample, and the scene runs a few seconds behind
 * the clock, so the models glide between samples instead of jumping. The camera follows the
 * selected aircraft and can be orbited with the mouse or a finger; a tap on an aircraft opens its details.
 * On a phone the camera can also follow the phone's orientation (gyroscope): pointing the phone turns
 * the view around the aircraft. The other aircraft are labelled with their callsign, level, type and distance.
 */
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { altitudeColor } from "../altitude";
import { CESIUM_ION_TOKEN } from "../config";
import { type MessageKey, useT } from "../i18n";
import { floating, font, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import type { LiveAircraft, TrackPoint } from "../types";

// CesiumJS is loaded from its official release CDN on first use, so it adds nothing to the app bundle
const CESIUM_VERSION = "1.148";
const CESIUM_BASE = `https://cesium.com/downloads/cesiumjs/releases/${CESIUM_VERSION}/Build/Cesium`;
// the browser refuses the files if they differ from this release (subresource integrity)
const CESIUM_JS_SRI = "sha384-V4Z1bgAL4EiJkSWxPEQELrlT66V2qpcIouGr9spPQWhLZhfGEW+PN7fBvJ+KWKIz";
const CESIUM_CSS_SRI = "sha384-ghEeMdcWWzRv/BPeUcX835vcKDGrxvROXisl/Btpv3GeekBUXTSPVcFJpI1Tcrgp";
const MODEL_URL = `${process.env.EXPO_BASE_URL ?? ""}/models/airliner.glb`;

/** The scene runs this far behind real time, so there is always a later sample to move towards. */
const DELAY_S = 4;
/** Other traffic drawn around the selected aircraft. */
const NEARBY_KM = 100;
const NEARBY_MAX = 40;
/** Barometric altitude to height above the WGS84 ellipsoid: the geoid lies about 55 m above it around Porto. */
const GEOID_M = 55;
const FT = 0.3048;
/** A tap this close to an aircraft on the screen picks it: the models are small for a finger. */
const PICK_PX = 32;
/** Frames drawn a second. */
const TARGET_FPS = 30;
/** Detail of the 3D tiles: larger is coarser and lighter (Cesium's default is 16). */
const TILE_DETAIL_PX = 24;
/** Distance of the camera from the aircraft while it follows the phone's orientation. */
const GYRO_RANGE_M = 260;
/** Share of the way to the new orientation taken on each reading, to steady the sensor noise. */
const GYRO_SMOOTHING = 0.2;

/**
 * Only a touch device with an orientation sensor gets the gyroscope option, so it never shows on a
 * computer (whose browser may expose the event without having a sensor).
 */
const GYRO_AVAILABLE =
	typeof window !== "undefined" && "DeviceOrientationEvent" in window && window.matchMedia?.("(pointer: coarse)").matches === true;

type OrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number };
type PermissionApi = { requestPermission?: () => Promise<"granted" | "denied"> };

/** Label of the traffic around the selected aircraft: callsign, then level, type and distance. */
function trafficLabel(a: LiveAircraft, km: number): string {
	const name = a.callsign ?? a.registration ?? a.hex.toUpperCase();
	const level = a.on_ground ? "GND" : a.altitude_ft === null ? "—" : `FL${String(Math.round(a.altitude_ft / 100)).padStart(3, "0")}`;
	return `${name}\n${[level, a.icao_type, `${Math.round(km)} km`].filter(Boolean).join(" · ")}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cesium = any;
declare global {
	interface Window {
		Cesium?: Cesium;
	}
}

let loading: Promise<Cesium> | null = null;
function loadCesium(): Promise<Cesium> {
	if (window.Cesium) return Promise.resolve(window.Cesium);
	loading ??= new Promise((resolve, reject) => {
		const css = document.createElement("link");
		css.rel = "stylesheet";
		css.href = `${CESIUM_BASE}/Widgets/widgets.css`;
		css.integrity = CESIUM_CSS_SRI;
		css.crossOrigin = "anonymous";
		document.head.appendChild(css);
		const script = document.createElement("script");
		script.src = `${CESIUM_BASE}/Cesium.js`;
		script.integrity = CESIUM_JS_SRI;
		script.crossOrigin = "anonymous";
		script.onload = () => (window.Cesium ? resolve(window.Cesium) : reject(new Error("CesiumJS did not load")));
		script.onerror = () => {
			loading = null;
			reject(new Error("CesiumJS did not load"));
		};
		document.head.appendChild(script);
	});
	return loading;
}

/** Height above the ellipsoid: the geometric altitude when adsb.fi gives it, else the barometric one. */
function heightOf(a: { altitude_ft: number | null; on_ground: boolean }, geomFt?: number | null): number {
	if (a.on_ground) return GEOID_M;
	if (geomFt != null) return geomFt * FT;
	return (a.altitude_ft ?? 0) * FT + GEOID_M;
}

function distanceKm(a: LiveAircraft, b: LiveAircraft): number {
	const r = Math.PI / 180;
	const dLat = (b.lat - a.lat) * r;
	const dLon = (b.lon - a.lon) * r;
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
	return 12742 * Math.asin(Math.sqrt(h));
}

/** Rough place name under the aircraft (town or region), from OpenStreetMap's Nominatim. */
const PLACE_EVERY_MS = 30_000; // Nominatim allows one request per second; one every 30 s is plenty
function usePlaceBelow(lat?: number, lon?: number): string | null | undefined {
	const [place, setPlace] = useState<string | null | undefined>(undefined); // undefined until the first answer
	const at = useRef({ lat: 0, lon: 0, time: 0 });
	useEffect(() => {
		if (lat === undefined || lon === undefined) return;
		const now = Date.now();
		if (now - at.current.time < PLACE_EVERY_MS) return;
		at.current = { lat, lon, time: now };
		const lang = navigator.language || "en";
		fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&accept-language=${encodeURIComponent(lang)}`)
			.then((r) => (r.ok ? r.json() : null))
			.then((j: { address?: Record<string, string>; error?: string } | null) => {
				const a = j?.address;
				if (!a) return setPlace(null);
				const local = a.city ?? a.town ?? a.village ?? a.municipality ?? a.county ?? a.state;
				setPlace([local, a.country].filter(Boolean).join(", ") || null);
			})
			.catch(() => {});
	}, [lat, lon]);
	return place;
}

interface Tracked {
	entity: Cesium;
	position: Cesium;
	orientation: Cesium;
	last: number; // time of the last sample, ms
}

type State = "loading" | "ready" | MessageKey;

export interface View3DProps {
	hex: string;
	aircraft: LiveAircraft[];
	track: TrackPoint[];
	onClose: () => void;
	/** An aircraft was tapped (its hex), or the empty scene (null). */
	onPick?: (hex: string | null) => void;
	/** Narrow screen: the title card spans the width, with its buttons under the text. */
	compact?: boolean;
}

export default function View3D({ hex, aircraft, track, onClose, onPick, compact = false }: View3DProps) {
	const { t } = useT();
	const { c } = useTheme();
	const container = useRef<HTMLDivElement | null>(null);
	const viewer = useRef<Cesium>(null);
	const tracked = useRef(new Map<string, Tracked>());
	const [state, setState] = useState<State>(CESIUM_ION_TOKEN ? "loading" : "view3d.noToken");
	const selected = aircraft.find((a) => a.hex === hex);
	const pick = useRef(onPick);
	pick.current = onPick;
	// camera driven by the phone's orientation instead of following behind the aircraft
	const [gyro, setGyro] = useState(false);
	const gyroOn = useRef(false);
	gyroOn.current = gyro;
	const [gyroDenied, setGyroDenied] = useState(false);
	const place = usePlaceBelow(selected?.lat, selected?.lon);

	// viewer and Google Photorealistic 3D Tiles, once
	useEffect(() => {
		if (!CESIUM_ION_TOKEN || !container.current) return;
		let cancelled = false;
		let handler: Cesium = null;
		const map = tracked.current;
		loadCesium()
			.then(async (C) => {
				if (cancelled || !container.current) return;
				C.Ion.defaultAccessToken = CESIUM_ION_TOKEN;
				const v = new C.Viewer(container.current, {
					globe: false,
					geocoder: false,
					baseLayerPicker: false,
					animation: false,
					timeline: false,
					homeButton: false,
					sceneModePicker: false,
					navigationHelpButton: false,
					fullscreenButton: false,
					infoBox: false,
					selectionIndicator: false,
					// a steady 30 frames a second is smooth for aircraft and halves the work of following the
					// screen; FXAA smooths edges at a small part of the cost of 4× multisampling
					targetFrameRate: TARGET_FPS,
					msaaSamples: 1,
				});
				v.scene.postProcessStages.fxaa.enabled = true;
				viewer.current = v;
				v.scene.skyAtmosphere.show = true;
				v.clock.shouldAnimate = true;
				v.clock.clockStep = C.ClockStep.SYSTEM_CLOCK_MULTIPLIER;
				v.clock.multiplier = 1;
				v.clock.currentTime = C.JulianDate.addSeconds(C.JulianDate.now(), -DELAY_S, new C.JulianDate());
				// a tap picks the aircraft under it, or else the nearest one on the screen within PICK_PX
				handler = new C.ScreenSpaceEventHandler(v.scene.canvas);
				const toWindow = C.SceneTransforms.worldToWindowCoordinates ?? C.SceneTransforms.wgs84ToWindowCoordinates;
				handler.setInputAction((e: { position: Cesium }) => {
					const hit = v.scene.pick(e.position)?.id;
					if (hit && map.has(hit.id)) return pick.current?.(hit.id);
					let best: string | null = null;
					let bestPx = PICK_PX;
					for (const [h, tr] of map) {
						const at = tr.entity.position?.getValue(v.clock.currentTime);
						const px = at && toWindow(v.scene, at);
						if (!px) continue;
						const d = Math.hypot(px.x - e.position.x, px.y - e.position.y);
						if (d < bestPx) {
							bestPx = d;
							best = h;
						}
					}
					pick.current?.(best);
				}, C.ScreenSpaceEventType.LEFT_CLICK);
				// the aircraft and the camera start at once; the 3D tiles stream in as soon as they are set up
				setState("ready");
				// Google tiles may only be shown with the Google geocoder; this view has no geocoder at all
				const tiles = await C.createGooglePhotorealistic3DTileset(
					{ onlyUsingWithGoogleGeocoder: true },
					{ maximumScreenSpaceError: TILE_DETAIL_PX },
				);
				if (cancelled || v.isDestroyed()) return;
				v.scene.primitives.add(tiles);
			})
			.catch(() => !cancelled && setState("view3d.error"));
		return () => {
			cancelled = true;
			map.clear();
			if (handler && !handler.isDestroyed()) handler.destroy();
			if (viewer.current && !viewer.current.isDestroyed()) viewer.current.destroy();
			viewer.current = null;
		};
	}, []);

	// every new position becomes a sample of the aircraft's path; traffic out of range is removed
	useEffect(() => {
		const v = viewer.current;
		const C = window.Cesium;
		if (state !== "ready" || !v || !C || !selected) return;
		const shown = aircraft
			.filter((a) => a.hex === hex || distanceKm(selected, a) <= NEARBY_KM)
			.sort((a, b) => distanceKm(selected, a) - distanceKm(selected, b))
			.slice(0, NEARBY_MAX + 1);
		const keep = new Set(shown.map((a) => a.hex));
		for (const [h, tr] of tracked.current) {
			if (!keep.has(h)) {
				v.entities.remove(tr.entity);
				tracked.current.delete(h);
			}
		}
		for (const a of shown) {
			const time = Date.parse(a.pos_at ?? a.seen_at);
			let tr = tracked.current.get(a.hex);
			const isSelected = a.hex === hex;
			if (!tr) {
				const position = new C.SampledPositionProperty();
				position.forwardExtrapolationType = C.ExtrapolationType.EXTRAPOLATE;
				position.forwardExtrapolationDuration = 30;
				// before its first sample (the scene runs DELAY_S behind) the aircraft waits at it, so the
				// camera finds it at once instead of showing the whole globe for a few seconds
				position.backwardExtrapolationType = C.ExtrapolationType.HOLD;
				const orientation = new C.SampledProperty(C.Quaternion);
				orientation.forwardExtrapolationType = C.ExtrapolationType.HOLD;
				orientation.backwardExtrapolationType = C.ExtrapolationType.HOLD;
				const entity = v.entities.add({
					id: a.hex,
					position,
					orientation,
					model: {
						uri: MODEL_URL,
						minimumPixelSize: isSelected ? 56 : 28,
						maximumScale: 2000,
						color: C.Color.fromCssColorString(isSelected ? "#FFFFFF" : altitudeColor(a.altitude_ft, a.on_ground)),
						colorBlendMode: C.ColorBlendMode.MIX,
						colorBlendAmount: isSelected ? 0 : 0.55,
						silhouetteColor: C.Color.fromCssColorString("#FFFFFF"),
						silhouetteSize: isSelected ? 1.5 : 0,
						heightReference: a.on_ground ? C.HeightReference.CLAMP_TO_GROUND : C.HeightReference.NONE,
					},
					label: isSelected
						? undefined
						: {
								text: trafficLabel(a, distanceKm(selected, a)),
								font: "600 12px B612, sans-serif",
								fillColor: C.Color.WHITE,
								showBackground: true,
								backgroundColor: C.Color.fromCssColorString("#1A232D").withAlpha(0.78),
								backgroundPadding: new C.Cartesian2(6, 4),
								verticalOrigin: C.VerticalOrigin.BOTTOM,
								pixelOffset: new C.Cartesian2(0, -22),
								// far labels shrink a little but stay readable, and are never hidden by buildings or hills
								scaleByDistance: new C.NearFarScalar(2_000, 1, 120_000, 0.75),
								disableDepthTestDistance: Number.POSITIVE_INFINITY,
								distanceDisplayCondition: new C.DistanceDisplayCondition(0, NEARBY_KM * 1000 * 1.5),
							},
				});
				tr = { entity, position, orientation, last: 0 };
				tracked.current.set(a.hex, tr);
			}
			if (time <= tr.last) continue;
			tr.last = time;
			// a position older than the scene's clock (an aircraft heard rarely) is placed at the clock, so it
			// is shown at once at its last known place rather than only extrapolated or not at all
			const at = C.JulianDate.fromDate(new Date(time));
			const when = C.JulianDate.lessThan(at, v.clock.currentTime) ? C.JulianDate.clone(v.clock.currentTime) : at;
			const where = C.Cartesian3.fromDegrees(a.lon, a.lat, heightOf(a, a.extra?.alt_geom_ft));
			tr.position.addSample(when, where);
			// nose along the track, pitched by the climb or descent angle
			const speed = Math.max((a.speed_kt ?? 0) * 101.27, 1); // ft/min
			const pitch = a.on_ground ? 0 : Math.atan2(a.vert_rate_fpm ?? 0, speed);
			const hpr = new C.HeadingPitchRoll(C.Math.toRadians((a.track_deg ?? 0) - 90), pitch, 0);
			tr.orientation.addSample(when, C.Transforms.headingPitchRollQuaternion(where, hpr));
			tr.entity.model.heightReference = a.on_ground ? C.HeightReference.CLAMP_TO_GROUND : C.HeightReference.NONE;
			if (!isSelected) {
				// a new text makes Cesium draw the label again, so it is set only when it changes
				const text = trafficLabel(a, distanceKm(selected, a));
				if (tr.entity.label.text?.getValue() !== text) tr.entity.label.text = text;
			}
			if (isSelected && !v.trackedEntity && !gyroOn.current) {
				// chase camera: the offset is in the aircraft's own frame (nose along +x), behind and above it
				tr.entity.trackingReferenceFrame = C.TrackingReferenceFrame.INERTIAL;
				tr.entity.viewFrom = new C.Cartesian3(-240, 0, 60);
				v.trackedEntity = tr.entity;
			}
		}
	}, [aircraft, hex, selected, state]);

	// the flown track, as a thin dashed line in the air that ends at the aircraft: the stored track is
	// only refreshed every few seconds, so its last point is joined to where the aircraft is drawn
	useEffect(() => {
		const v = viewer.current;
		const C = window.Cesium;
		if (state !== "ready" || !v || !C || track.length < 2) return;
		const flown = track.map((p) => C.Cartesian3.fromDegrees(p.lon, p.lat, heightOf(p)));
		const line = v.entities.add({
			polyline: {
				positions: new C.CallbackProperty((time: unknown) => {
					const at = tracked.current.get(hex)?.entity.position?.getValue(time);
					return at ? [...flown, at] : flown;
				}, false),
				width: 2,
				material: new C.PolylineDashMaterialProperty({
					color: C.Color.WHITE.withAlpha(0.7),
					dashLength: 12,
				}),
			},
		});
		return () => {
			if (!v.isDestroyed()) v.entities.remove(line);
		};
		// the line is redrawn when the track is refreshed, not with every position
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [track, state]);

	// the camera follows the phone's orientation: its compass heading turns the view around the
	// aircraft and its tilt raises or lowers it (phone upright = looking level)
	useEffect(() => {
		const v = viewer.current;
		const C = window.Cesium;
		if (!gyro || state !== "ready" || !v || !C) return;
		const view = { heading: NaN, pitch: -10 };
		const absolute = "ondeviceorientationabsolute" in window;
		const onOrientation = (e: Event) => {
			const o = e as OrientationEvent;
			if (o.beta === null || (o.webkitCompassHeading === undefined && o.alpha === null)) return;
			const angle = window.screen.orientation?.angle ?? 0;
			const heading = ((o.webkitCompassHeading ?? 360 - (o.alpha ?? 0)) + angle + 360) % 360;
			const pitch = Math.max(-85, Math.min(15, o.beta - 90));
			if (Number.isNaN(view.heading)) view.heading = heading;
			view.heading = (view.heading + ((((heading - view.heading) % 360) + 540) % 360 - 180) * GYRO_SMOOTHING + 360) % 360;
			view.pitch += (pitch - view.pitch) * GYRO_SMOOTHING;
		};
		const event = absolute ? "deviceorientationabsolute" : "deviceorientation";
		window.addEventListener(event, onOrientation);
		v.trackedEntity = undefined;
		const stopFrame = v.scene.preRender.addEventListener(() => {
			const at = tracked.current.get(hex)?.entity.position?.getValue(v.clock.currentTime);
			if (!at || Number.isNaN(view.heading)) return;
			v.camera.lookAt(at, new C.HeadingPitchRange(C.Math.toRadians(view.heading), C.Math.toRadians(view.pitch), GYRO_RANGE_M));
		});
		return () => {
			window.removeEventListener(event, onOrientation);
			stopFrame();
			if (v.isDestroyed()) return;
			v.camera.lookAtTransform(C.Matrix4.IDENTITY);
			const tr = tracked.current.get(hex);
			if (tr) v.trackedEntity = tr.entity;
		};
	}, [gyro, state, hex]);

	// iOS asks the user for access to the motion sensors, and only from a tap
	const toggleGyro = async () => {
		if (gyro) return setGyro(false);
		const api = window.DeviceOrientationEvent as unknown as PermissionApi;
		if (api.requestPermission) {
			const answer = await api.requestPermission().catch(() => "denied" as const);
			if (answer !== "granted") return setGyroDenied(true);
		}
		setGyroDenied(false);
		setGyro(true);
	};

	const recentre = () => {
		setGyro(false);
		const v = viewer.current;
		const tr = tracked.current.get(hex);
		if (!v || !tr) return;
		v.trackedEntity = undefined;
		v.trackedEntity = tr.entity;
	};

	const s = styles;
	const label = selected ? (selected.callsign ?? selected.registration ?? selected.hex.toUpperCase()) : hex.toUpperCase();
	const altitude = !selected ? "" : selected.on_ground ? t("panel.onGround") : selected.altitude_ft === null ? "—" : `${selected.altitude_ft.toLocaleString("en-GB")} ft`;
	return (
		<View style={[StyleSheet.absoluteFill, { backgroundColor: "#0B1016" }]}>
			<div ref={container} style={{ position: "absolute", inset: 0 }} />
			<View style={[s.card, compact && s.cardCompact, { backgroundColor: c.surface }, floating]}>
				<View style={compact ? undefined : { flex: 1 }}>
					<Text style={[s.title, { color: c.text }]}>{label}</Text>
					<Text style={[s.meta, { color: c.textMuted }]}>
						{selected ? `${altitude}   ${selected.speed_kt === null ? "—" : `${Math.round(selected.speed_kt)} kt`}` : t("view3d.lost")}
					</Text>
					{selected && (selected.origin_iata || selected.origin_icao || selected.dest_iata || selected.dest_icao) ? (
						<Text style={[s.route, { color: c.text }]} numberOfLines={2}>
							{`${selected.origin_iata ?? selected.origin_icao ?? "—"} → ${selected.dest_iata ?? selected.dest_icao ?? "—"}`}
							<Text style={{ color: c.textMuted }}>
								{selected.origin_name || selected.dest_name ? `   ${selected.origin_name ?? "—"} → ${selected.dest_name ?? "—"}` : ""}
							</Text>
						</Text>
					) : null}
					{gyroDenied ? <Text style={[s.meta, { color: c.warning }]}>{t("view3d.gyroDenied")}</Text> : null}
					{selected && place !== undefined ? (
						<Text style={[s.meta, { color: c.textMuted }]} numberOfLines={1}>
							{t("view3d.over", { place: place ?? t("view3d.overSea") })}
						</Text>
					) : null}
				</View>
				<View style={[s.buttons, compact && s.buttonsCompact]}>
					<Pressable accessibilityRole="button" onPress={recentre} style={[s.button, compact && s.buttonCompact, { backgroundColor: c.surfaceSunk }]}>
						<Text style={[s.buttonText, { color: c.text }]}>{t("view3d.follow")}</Text>
					</Pressable>
					{GYRO_AVAILABLE ? (
						<Pressable
							accessibilityRole="switch"
							accessibilityState={{ checked: gyro }}
							onPress={toggleGyro}
							style={[s.button, compact && s.buttonCompact, { backgroundColor: gyro ? c.text : c.surfaceSunk }]}
						>
							<Text style={[s.buttonText, { color: gyro ? c.surface : c.text }]}>{t("view3d.gyro")}</Text>
						</Pressable>
					) : null}
					<Pressable accessibilityRole="button" onPress={onClose} style={[s.button, compact && s.buttonCompact, { backgroundColor: c.blue }]}>
						<Text style={[s.buttonText, { color: c.surface }]}>{t("view3d.close")}</Text>
					</Pressable>
				</View>
			</View>
			{state !== "ready" ? (
				<View style={s.status} pointerEvents="none">
					<Text style={s.statusText}>{t(state === "loading" ? "view3d.loading" : state)}</Text>
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		position: "absolute",
		top: space[4],
		left: space[4],
		maxWidth: 520,
		flexDirection: "row",
		alignItems: "center",
		gap: space[2],
		paddingVertical: space[2],
		paddingLeft: space[4],
		paddingRight: space[2],
		borderRadius: radius.lg,
	},
	// narrow screens: across the width, text above and the buttons in a row under it
	cardCompact: {
		top: space[2],
		left: space[2],
		right: space[2],
		maxWidth: undefined,
		flexDirection: "column",
		alignItems: "stretch",
		paddingVertical: space[3],
		paddingHorizontal: space[3],
	},
	buttons: { flexDirection: "row", gap: space[2] },
	buttonsCompact: { marginTop: space[1] },
	buttonCompact: { flex: 1, alignItems: "center" },
	title: { fontFamily: font.code, fontSize: size.lg, fontWeight: "700" },
	meta: { fontFamily: font.code, fontSize: size.xs, marginTop: 2 },
	route: { fontFamily: font.text, fontSize: size.xs, fontWeight: "700", marginTop: space[1] },
	button: { paddingVertical: space[2], paddingHorizontal: space[3], borderRadius: radius.md },
	buttonText: { fontFamily: font.text, fontSize: size.sm, fontWeight: "700" },
	status: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
	statusText: { fontFamily: font.text, fontSize: size.md, color: "#E3E8ED", maxWidth: 420, textAlign: "center" },
});
