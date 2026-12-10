/**
 * Traffic menu: the Porto Airport board (US14) and the statistics of a day (US15). The board is
 * derived from the live state and refreshed while the menu is open; the statistics come from the
 * stored positions of the Porto receiver.
 */
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { fetchAirport, fetchStats } from "../api";
import { type MessageKey, useT } from "../i18n";
import { font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import type { AirportBoard, BoardRow, DailyStats, DayRecord } from "../types";
import Segmented from "./Segmented";

const BOARD_REFRESH_MS = 15_000;
const MAX_ROWS = 12;
type Tab = "arrivals" | "departures" | "stats";

const hhmm = (iso: string | null) => (iso ? iso.slice(11, 16) : "—");

/** Loads `load` while mounted, again every `every` ms if given, and whenever `key` changes. */
function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, key: string, every?: number) {
	const [data, setData] = useState<T | null>(null);
	const [error, setError] = useState(false);
	useEffect(() => {
		const ctrl = new AbortController();
		const run = () =>
			load(ctrl.signal)
				.then((d) => {
					setData(d);
					setError(false);
				})
				.catch(() => !ctrl.signal.aborted && setError(true));
		run();
		const timer = every ? setInterval(run, every) : undefined;
		return () => {
			ctrl.abort();
			clearInterval(timer);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is recreated every render; `key` says when it changes
	}, [key, every]);
	return { data, error };
}

export function TrafficControls({ onPick }: { onPick: (hex: string, lat: number, lon: number) => void }) {
	const { t } = useT();
	const [tab, setTab] = useState<Tab>("arrivals");
	return (
		<View style={{ gap: space[3] }}>
			<Segmented
				label={t("section.traffic")}
				options={(["arrivals", "departures", "stats"] as const).map((v) => ({ value: v, label: t(`traffic.${v}`) }))}
				value={tab}
				onChange={setTab}
			/>
			{tab === "stats" ? <Stats /> : <Board side={tab} onPick={onPick} />}
		</View>
	);
}

function Board({ side, onPick }: { side: "arrivals" | "departures"; onPick: (hex: string, lat: number, lon: number) => void }) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const { data, error } = useLoad<AirportBoard>(fetchAirport, "airport", BOARD_REFRESH_MS);

	if (error && !data) return <Text style={[s.note, { color: c.warning }]}>{t("traffic.error")}</Text>;
	if (!data) return <Text style={s.note}>{t("traffic.loading")}</Text>;
	const rows = data[side].slice(0, MAX_ROWS);
	return (
		<View style={{ gap: space[2] }}>
			<Text style={s.note}>{t(side === "arrivals" ? "traffic.arrivalsAt" : "traffic.departuresFrom", { airport: `${data.airport.name} (${data.airport.iata})` })}</Text>
			{rows.length === 0 ? <Text style={s.note}>{t(side === "arrivals" ? "traffic.noArrivals" : "traffic.noDepartures")}</Text> : null}
			{rows.map((r) => (
				<BoardLine key={`${r.status}:${r.hex}:${r.time}`} row={r} s={s} onPick={onPick} />
			))}
			<Text style={s.note}>{t("traffic.boardNote")}</Text>
		</View>
	);
}

function BoardLine({ row, s, onPick }: { row: BoardRow; s: Styles; onPick: (hex: string, lat: number, lon: number) => void }) {
	const { c } = useTheme();
	const { t } = useT();
	const canPick = row.live && row.lat !== null && row.lon !== null;
	const place = row.airport_iata ?? row.airport_icao ?? "—";
	const statusColour = row.status === "approaching" || row.status === "airborne" ? c.blue : c.textMuted;
	return (
		<Pressable
			disabled={!canPick}
			onPress={() => canPick && onPick(row.hex, row.lat!, row.lon!)}
			accessibilityRole="button"
			accessibilityState={{ disabled: !canPick }}
			style={(state) => [s.line, canPick && (state as { hovered?: boolean }).hovered && s.lineHover]}
		>
			<Text style={s.time} numberOfLines={1}>{hhmm(row.time)}</Text>
			<View style={s.main}>
				<Text style={s.callsign} numberOfLines={1}>
					{row.callsign ?? row.registration ?? row.hex.toUpperCase()}
					<Text style={s.place}>  {place}</Text>
				</Text>
				<Text style={s.detail} numberOfLines={1}>
					{[row.airline_name, row.airport_name].filter(Boolean).join(" · ") || row.type_name || row.icao_type || "—"}
				</Text>
			</View>
			<View style={s.right}>
				<Text style={[s.status, { color: statusColour }]}>{t(`traffic.status.${row.status}` as MessageKey)}</Text>
				{row.live && row.distance_km !== null ? <Text style={s.detail}>{Math.round(row.distance_km)} km</Text> : null}
			</View>
		</Pressable>
	);
}

function Stats() {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const [day, setDay] = useState<string | null>(null);
	const { data, error } = useLoad<DailyStats>((signal) => fetchStats(day, signal), day ?? "today");

	if (error && !data) return <Text style={[s.note, { color: c.warning }]}>{t("stats.error")}</Text>;
	if (!data) return <Text style={s.note}>{t("traffic.loading")}</Text>;
	const peak = Math.max(1, ...data.hourly.map((h) => h.aircraft));
	const busiest = data.hourly.reduce((a, b) => (b.aircraft > a.aircraft ? b : a), data.hourly[0]!);
	const record = (key: "highest" | "fastest", r: DayRecord | undefined) =>
		r ? (
			<Text style={s.text}>
				{t(`stats.${key}`)} <Text style={s.code}>{key === "highest" ? `${Math.round(r.value).toLocaleString("en-GB")} ft` : `${Math.round(r.value)} kt`}</Text>
				{"  "}
				{r.callsign ?? r.registration ?? r.hex.toUpperCase()}
				{r.type_name || r.icao_type ? <Text style={s.detail}> · {r.type_name ?? r.icao_type}</Text> : null}
				<Text style={s.detail}> · {hhmm(r.ts)}</Text>
			</Text>
		) : null;

	return (
		<View style={{ gap: space[3] }}>
			<View style={s.days}>
				{data.days.map((d, i) => {
					const on = d === data.day;
					return (
						<Pressable key={d} onPress={() => setDay(i === 0 ? null : d)} style={[s.day, on && s.dayOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
							<Text style={[s.dayText, on && s.dayTextOn]}>{i === 0 ? t("stats.today") : d.slice(8, 10) + "/" + d.slice(5, 7)}</Text>
						</Pressable>
					);
				})}
			</View>
			<Text style={s.text}>{t("stats.summary", { aircraft: data.aircraft, flights: data.flights })}</Text>
			{data.aircraft === 0 ? (
				<Text style={s.note}>{t("stats.empty")}</Text>
			) : (
				<>
					{record("highest", data.records.highest)}
					{record("fastest", data.records.fastest)}
					<View style={{ gap: space[1] }}>
						<Text style={s.heading}>{t("stats.hourly", { hour: String(busiest.hour).padStart(2, "0") })}</Text>
						<View style={s.chart} accessibilityLabel={t("stats.hourly", { hour: String(busiest.hour).padStart(2, "0") })}>
							{data.hourly.map((h) => (
								<View key={h.hour} style={s.barSlot}>
									<View style={[s.bar, { height: `${(h.aircraft / peak) * 100}%`, backgroundColor: h.hour === busiest.hour ? c.blue : c.textMuted }]} />
								</View>
							))}
						</View>
						<View style={s.axis}>
							{["00", "06", "12", "18", "23"].map((h) => (
								<Text key={h} style={s.note}>
									{h}
								</Text>
							))}
						</View>
					</View>
					<View style={{ gap: space[1] }}>
						<Text style={s.heading}>{t("stats.airlines")}</Text>
						{data.top_airlines.map((a, i) => (
							<View key={a.icao} style={s.airline}>
								<Text style={s.rank}>{i + 1}</Text>
								<Text style={[s.text, { flex: 1 }]} numberOfLines={1}>
									{a.name ?? a.icao}
									<Text style={s.detail}>  {a.iata ?? a.icao}</Text>
								</Text>
								<Text style={s.code}>{a.flights}</Text>
							</View>
						))}
					</View>
				</>
			)}
			<Text style={s.note}>{t("stats.basis", { positions: data.positions.toLocaleString("en-GB") })}</Text>
		</View>
	);
}

type Styles = ReturnType<typeof makeStyles>;

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		note: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		text: { fontFamily: font.text, fontSize: size.xs, color: c.text },
		heading: { fontFamily: font.text, fontSize: size.xs, fontWeight: "700", color: c.text },
		code: { fontFamily: font.code, fontSize: size.xs, fontWeight: "700", color: c.text },
		detail: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		line: { flexDirection: "row", alignItems: "center", gap: space[3], paddingVertical: space[1], paddingHorizontal: space[1], borderRadius: radius.md },
		lineHover: { backgroundColor: c.surfaceSunk },
		time: { width: 52, fontFamily: font.code, fontSize: size.sm, fontWeight: "700", color: c.text },
		main: { flex: 1, minWidth: 0 },
		callsign: { fontFamily: font.code, fontSize: size.sm, fontWeight: "700", color: c.text },
		place: { fontFamily: font.code, fontSize: size.xs, fontWeight: "400", color: c.textMuted },
		right: { alignItems: "flex-end" },
		status: { fontFamily: font.text, fontSize: size.xs, fontWeight: "700" },
		days: { flexDirection: "row", flexWrap: "wrap", gap: space[1] },
		day: { paddingVertical: 2, paddingHorizontal: space[2], borderRadius: radius.md, backgroundColor: c.surfaceSunk },
		dayOn: { backgroundColor: c.blue },
		dayText: { fontFamily: font.code, fontSize: size.xs, color: c.text },
		dayTextOn: { color: c.surface, fontWeight: "700" },
		chart: { flexDirection: "row", alignItems: "flex-end", height: 56, gap: 2 },
		barSlot: { flex: 1, height: "100%", justifyContent: "flex-end" },
		bar: { borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm, minHeight: 1 },
		axis: { flexDirection: "row", justifyContent: "space-between" },
		airline: { flexDirection: "row", alignItems: "center", gap: space[2] },
		rank: { width: 16, fontFamily: font.code, fontSize: size.xs, color: c.textMuted },
	});
