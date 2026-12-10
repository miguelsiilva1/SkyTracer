import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchTrack } from "./src/api";
import { useFavourites } from "./src/favourites";
import { applyFilters, type Filters, NO_FILTERS } from "./src/filters";
import AircraftPanel from "./src/components/AircraftPanel";
import AircraftSheet from "./src/components/AircraftSheet";
import View3D from "./src/components/View3D";
import Legend from "./src/components/Legend";
import LiveMap, { type MapFocus } from "./src/components/LiveMap";
import { AlertToasts, useDescribeAlert } from "./src/components/Favourites";
import ReplayBar from "./src/components/ReplayBar";
import TopBar, { type SourceFilter } from "./src/components/TopBar";
import { CESIUM_ION_TOKEN, TRACK_MINUTES, TRACK_REFRESH_MS } from "./src/config";
import { useAppFonts } from "./src/fonts";
import { LanguageProvider } from "./src/i18n";
import { ThemeProvider, useTheme } from "./src/ThemeContext";
import type { LiveAircraft, TrackPoint } from "./src/types";
import { useLiveAircraft } from "./src/useLiveAircraft";
import { type CoverageSettings, useCoverage } from "./src/useCoverage";
import { useReceiverDown } from "./src/useReceiverDown";
import WeatherCard from "./src/components/WeatherCard";
import { useWeather } from "./src/weather";
import { useWeatherGrid, type WxSettings } from "./src/weatherLayer";
import { WxScale } from "./src/components/WeatherLayer";
import { useReplay } from "./src/useReplay";

const FONTS = "https://fonts.googleapis.com/css2?family=B612:wght@400;700&family=B612+Mono:wght@400;700&display=swap";
const WIDE = 768;
/** Half the side, in degrees of latitude, of the area received around the aircraft of the 3D view (its 100 km and some margin). */
const AREA_3D_DEG = 1.2;

function Screen() {
	const { name, c } = useTheme();
	const insets = useSafeAreaInsets(); // status and navigation bars on Android and iOS
	const { aircraft, updatedAt, status, setView } = useLiveAircraft();
	const receiverDown = useReceiverDown();
	const [bbox, setBbox] = useState<[number, number, number, number] | null>(null);
	const [selected, setSelected] = useState<string | null>(null);
	const [track, setTrack] = useState<TrackPoint[]>([]);
	// aircraft shown in the 3D view (US16); the web app also opens it from a "?view3d=" link
	const [view3d, setView3d] = useState<string | null>(() => {
		if (Platform.OS !== "web" || !CESIUM_ION_TOKEN) return null;
		const hex = new URLSearchParams(window.location.search).get("view3d");
		return hex && /^[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
	});
	const closeView3d = useCallback(() => {
		setView3d(null);
		if (Platform.OS === "web" && window.location.search) window.history.replaceState(null, "", window.location.pathname);
	}, []);
	// the aircraft in the 3D view is also the selected one, so its track is loaded; its details stay
	// closed, so the scene is not covered, until an aircraft is tapped in it
	const [info3d, setInfo3d] = useState<string | null>(null);
	useEffect(() => {
		if (view3d) setSelected(view3d);
		setInfo3d(null);
	}, [view3d]);
	const [sources, setSources] = useState<SourceFilter>("all");
	const [filters, setFilters] = useState<Filters>(NO_FILTERS);
	const [focus, setFocus] = useState<MapFocus | null>(null);
	const [coverageSettings, setCoverageSettings] = useState<CoverageSettings>({ show: false, band: null });
	const coverage = useCoverage(coverageSettings);
	const weather = useWeather();
	const [wxSettings, setWxSettings] = useState<WxSettings>({ layer: "off", particles: true });
	const wx = useWeatherGrid(wxSettings.layer, bbox);
	const [station, setStation] = useState<string | null>(null);
	const metar = weather.find((m) => m.station === station);
	const { width } = useWindowDimensions();
	const wide = width >= WIDE;
	const replay = useReplay();
	// favourites (US19) and their alerts (US13) follow the live airspace only, not the replay
	const favourites = useFavourites(aircraft, !replay.active, useDescribeAlert());

	// during a replay (US12) the map shows the stored airspace instead of the live one
	const base = replay.active ? replay.aircraft : aircraft;
	const shown = useMemo(
		() => applyFilters(sources === "all" ? base : base.filter((a) => a.source === "receiver"), filters),
		[base, sources, filters],
	);
	const current = shown.find((a) => a.hex === selected);
	const open3d = CESIUM_ION_TOKEN && !replay.active ? (hex: string) => setView3d(hex) : undefined;
	const receiverCount = base.filter((a) => a.source === "receiver").length;
	const live = Boolean(current) && !replay.active;
	const shownTrack = replay.active && selected ? replay.trackOf(selected) : track;
	const in3d = Boolean(view3d) && !replay.active;
	const info = in3d ? aircraft.find((a) => a.hex === info3d) : undefined;
	// the map is hidden under the 3D view, so it keeps its last airspace instead of redrawing every update
	const mapAircraft = useRef(shown);
	if (!in3d) mapAircraft.current = shown;

	// track of the selected aircraft (US10), refreshed while it stays selected; receiver positions
	// come from the database, network-only aircraft from the backend's recent trail
	useEffect(() => {
		setTrack([]);
		if (!selected || !live) return;
		const ctrl = new AbortController();
		const load = () => fetchTrack(selected, TRACK_MINUTES, ctrl.signal).then(setTrack).catch(() => {});
		load();
		const timer = setInterval(load, TRACK_REFRESH_MS);
		return () => {
			ctrl.abort();
			clearInterval(timer);
		};
	}, [selected, live]);

	// only the adsb.fi aircraft in the area shown are received, plus the selected one, the
	// favourites and, while the military filter is on, military aircraft anywhere
	const { military } = filters;
	const { watch } = favourites;
	// in the 3D view the area is the one around the aircraft shown (its traffic within 100 km), not the
	// map's; its centre is rounded to 0.25° so the area does not change with every update
	const at3d = in3d ? aircraft.find((a) => a.hex === view3d) : undefined;
	const centre3d = at3d ? `${Math.round(at3d.lat * 4) / 4},${Math.round(at3d.lon * 4) / 4}` : null;
	const area = useMemo((): [number, number, number, number] | null => {
		if (!centre3d) return bbox;
		const [lat, lon] = centre3d.split(",").map(Number);
		const dLon = AREA_3D_DEG / Math.cos((lat * Math.PI) / 180);
		return [lon - dLon, lat - AREA_3D_DEG, lon + dLon, lat + AREA_3D_DEG];
	}, [centre3d, bbox]);
	useEffect(() => {
		if (area) setView({ bbox: area, keep: selected ? [selected] : [], military, watch });
	}, [area, selected, military, watch, setView]);

	// a search result: centre the map on it and open its panel (US09)
	const select = (hex: string | null) => {
		setSelected(hex);
		setStation(null);
	};
	const openStation = (code: string) => {
		setStation(code);
		setSelected(null);
	};

	const pick = (a: LiveAircraft) => {
		select(a.hex);
		setFocus({ lon: a.lon, lat: a.lat, key: Date.now() });
	};

	return (
		<View style={[styles.root, { backgroundColor: c.surface, paddingTop: insets.top }]}>
			<StatusBar style={name === "dark" ? "light" : "dark"} />
			<TopBar
				receiverCount={receiverCount}
				networkCount={base.length - receiverCount}
				updatedAt={updatedAt}
				status={status}
				receiverDown={receiverDown}
				sources={sources}
				onSources={setSources}
				filters={filters}
				onFilters={setFilters}
				matches={shown}
				total={base.length}
				onPick={pick}
				onPickHex={(hex, lat, lon) => {
					// an aircraft outside the area shown arrives with the next update: the selected one is always sent
					select(hex);
					setFocus({ lon, lat, key: Date.now() });
				}}
				compact={!wide}
				replayAt={replay.at}
				onReplay={() => replay.start(Date.now() - 60 * 60_000)}
				favourites={favourites}
				coverage={{ settings: coverageSettings, ...coverage }}
				onCoverage={setCoverageSettings}
				wx={{ settings: wxSettings, ...wx }}
				onWx={setWxSettings}
			/>
			<View style={styles.body}>
				<View style={styles.map}>
					<LiveMap
						aircraft={mapAircraft.current}
						selectedHex={selected}
						track={shownTrack}
						coverage={coverage.data}
						weather={weather}
						wx={{ grid: wx.grid, settings: wxSettings }}
						onSelectStation={openStation}
						focus={focus}
						onViewport={setBbox}
						onSelect={select}
					/>
					{wxSettings.layer !== "off" && wx.grid && !replay.active ? <WxScale quantity={wxSettings.layer} floating /> : null}
					{wide && !current && !metar ? <Legend showSources={base.length > receiverCount} floating /> : null}
					{current && wide ? (
						<View style={styles.side}>
							<AircraftPanel
								aircraft={current}
								onClose={() => setSelected(null)}
								isFavourite={favourites.isSaved}
								onFavourite={favourites.toggle}
								onView3d={open3d && (() => open3d(current.hex))}
							/>
						</View>
					) : null}
					{metar && wide ? (
						<View style={[styles.side, styles.sideShort]}>
							<WeatherCard metar={metar} onClose={() => setStation(null)} />
						</View>
					) : null}
					{!replay.active ? (
						<AlertToasts
							alerts={favourites.alerts}
							compact={!wide}
							onDismiss={favourites.dismiss}
							onPick={(hex) => {
								const a = aircraft.find((x) => x.hex === hex);
								if (a) pick(a);
							}}
						/>
					) : null}
					{replay.active && replay.at !== null ? (
						<ReplayBar
							at={replay.at}
							playing={replay.playing}
							speed={replay.speed}
							loading={replay.loading}
							error={replay.error}
							empty={!replay.loading && !replay.error && replay.aircraft.length === 0}
							onSeek={replay.start}
							onPlay={replay.setPlaying}
							onSpeed={replay.setSpeed}
							onLive={replay.stop}
							wide={wide}
						/>
					) : null}
				</View>

				{view3d && !replay.active ? (
					<View3D hex={view3d} aircraft={aircraft} track={selected === view3d ? track : []} onClose={closeView3d} onPick={setInfo3d} compact={!wide} />
				) : null}
				{info && wide ? (
					<View style={[styles.side, styles.side3d]}>
						<AircraftPanel
							aircraft={info}
							onClose={() => setInfo3d(null)}
							isFavourite={favourites.isSaved}
							onFavourite={favourites.toggle}
							onView3d={info.hex === view3d ? undefined : open3d && (() => open3d(info.hex))}
						/>
					</View>
				) : null}
				{info && !wide ? (
					<AircraftSheet key={info.hex} onClose={() => setInfo3d(null)}>
						{(close, onScroll, scrollable) => (
							<AircraftPanel
								aircraft={info}
								onClose={close}
								isFavourite={favourites.isSaved}
								onFavourite={favourites.toggle}
								onView3d={info.hex === view3d ? undefined : open3d && (() => open3d(info.hex))}
								sheet
								onScroll={onScroll}
								scrollable={scrollable}
							/>
						)}
					</AircraftSheet>
				) : null}
				{metar && !wide ? (
					<AircraftSheet onClose={() => setStation(null)}>{() => <WeatherCard metar={metar} onClose={() => setStation(null)} sheet />}</AircraftSheet>
				) : null}
				{current && !wide && !in3d ? (
					<AircraftSheet onClose={() => setSelected(null)}>
						{(close, onScroll, scrollable) => (
							<AircraftPanel
								aircraft={current}
								onClose={close}
								isFavourite={favourites.isSaved}
								onFavourite={favourites.toggle}
								onView3d={open3d && (() => open3d(current.hex))}
								sheet
								onScroll={onScroll}
								scrollable={scrollable}
							/>
						)}
					</AircraftSheet>
				) : null}
			</View>
		</View>
	);
}

export default function App() {
	useEffect(() => {
		if (Platform.OS !== "web" || document.getElementById("skytracer-fonts")) return;
		const link = Object.assign(document.createElement("link"), { id: "skytracer-fonts", rel: "stylesheet", href: FONTS });
		document.head.appendChild(link);
	}, []);

	if (!useAppFonts()) return null;
	return (
		<SafeAreaProvider>
			<LanguageProvider>
				<ThemeProvider>
					<Screen />
				</ThemeProvider>
			</LanguageProvider>
		</SafeAreaProvider>
	);
}

const styles = StyleSheet.create({
	root: { flex: 1 },
	body: { flex: 1, flexDirection: "row" },
	map: { flex: 1 },
	// the aircraft card floats over the left of the map, where the legend is when nothing is selected
	side: { position: "absolute", top: 16, left: 16, bottom: 16, width: 380 },
	sideShort: { bottom: undefined, maxHeight: "90%" },
	// over the 3D view, under its title card
	side3d: { top: 150 },
});
