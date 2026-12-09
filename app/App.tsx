import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchTrack } from "./src/api";
import { useFavourites } from "./src/favourites";
import { applyFilters, type Filters, NO_FILTERS } from "./src/filters";
import AircraftPanel from "./src/components/AircraftPanel";
import AircraftSheet from "./src/components/AircraftSheet";
import Legend from "./src/components/Legend";
import LiveMap, { type MapFocus } from "./src/components/LiveMap";
import { AlertToasts, useDescribeAlert } from "./src/components/Favourites";
import ReplayBar from "./src/components/ReplayBar";
import TopBar, { type SourceFilter } from "./src/components/TopBar";
import { TRACK_MINUTES, TRACK_REFRESH_MS } from "./src/config";
import { useAppFonts } from "./src/fonts";
import { LanguageProvider } from "./src/i18n";
import { ThemeProvider, useTheme } from "./src/ThemeContext";
import type { LiveAircraft, TrackPoint } from "./src/types";
import { useLiveAircraft } from "./src/useLiveAircraft";
import { type CoverageSettings, useCoverage } from "./src/useCoverage";
import { useReceiverDown } from "./src/useReceiverDown";
import WeatherCard from "./src/components/WeatherCard";
import { useWeather } from "./src/weather";
import { useReplay } from "./src/useReplay";

const FONTS = "https://fonts.googleapis.com/css2?family=B612:wght@400;700&family=B612+Mono:wght@400;700&display=swap";
const WIDE = 768;

function Screen() {
	const { name, c } = useTheme();
	const insets = useSafeAreaInsets(); // status and navigation bars on Android and iOS
	const { aircraft, updatedAt, status, setView } = useLiveAircraft();
	const receiverDown = useReceiverDown();
	const [bbox, setBbox] = useState<[number, number, number, number] | null>(null);
	const [selected, setSelected] = useState<string | null>(null);
	const [track, setTrack] = useState<TrackPoint[]>([]);
	const [sources, setSources] = useState<SourceFilter>("all");
	const [filters, setFilters] = useState<Filters>(NO_FILTERS);
	const [focus, setFocus] = useState<MapFocus | null>(null);
	const [coverageSettings, setCoverageSettings] = useState<CoverageSettings>({ show: false, band: null });
	const coverage = useCoverage(coverageSettings);
	const weather = useWeather();
	const [station, setStation] = useState<string | null>(null);
	const metar = weather.find((m) => m.station === station);
	const { width } = useWindowDimensions();
	const wide = width >= WIDE;
	const replay = useReplay();
	// favourites (US19) and their alerts (US13) follow the live airspace only, not the replay
	const favourites = useFavourites(aircraft, !replay.active, useDescribeAlert());

	// during a replay (US12) the map shows the stored airspace instead of the live one
	const base = replay.active ? replay.aircraft : aircraft;
	const bySource = sources === "all" ? base : base.filter((a) => a.source === "receiver");
	const shown = applyFilters(bySource, filters);
	const current = shown.find((a) => a.hex === selected);
	const receiverCount = base.filter((a) => a.source === "receiver").length;
	const live = Boolean(current) && !replay.active;
	const shownTrack = replay.active && selected ? replay.trackOf(selected) : track;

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
	useEffect(() => {
		if (bbox) setView({ bbox, keep: selected ? [selected] : [], military, watch });
	}, [bbox, selected, military, watch, setView]);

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
				compact={!wide}
				replayAt={replay.at}
				onReplay={() => replay.start(Date.now() - 60 * 60_000)}
				favourites={favourites}
				coverage={{ settings: coverageSettings, ...coverage }}
				onCoverage={setCoverageSettings}
			/>
			<View style={styles.body}>
				<View style={styles.map}>
					<LiveMap
						aircraft={shown}
						selectedHex={selected}
						track={shownTrack}
						coverage={coverage.data}
						weather={weather}
						onSelectStation={openStation}
						focus={focus}
						onViewport={setBbox}
						onSelect={select}
					/>
					{wide && !current && !metar ? <Legend showSources={base.length > receiverCount} floating /> : null}
					{current && wide ? (
						<View style={styles.side}>
							<AircraftPanel aircraft={current} onClose={() => setSelected(null)} isFavourite={favourites.isSaved} onFavourite={favourites.toggle} />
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

				{metar && !wide ? (
					<AircraftSheet onClose={() => setStation(null)}>{() => <WeatherCard metar={metar} onClose={() => setStation(null)} sheet />}</AircraftSheet>
				) : null}
				{current && !wide ? (
					<AircraftSheet onClose={() => setSelected(null)}>
						{(close, onScroll, scrollable) => (
							<AircraftPanel
								aircraft={current}
								onClose={close}
								isFavourite={favourites.isSaved}
								onFavourite={favourites.toggle}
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
});
