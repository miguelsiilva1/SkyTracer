/**
 * Weather at an airport (US11): its latest METAR decoded (wind, visibility, clouds, temperature,
 * QNH and flight category) with the raw report. Opens from the station on the map, in the same
 * place as the aircraft card.
 */
import { useMemo } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { floating, font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import type { Metar } from "../types";
import { CATEGORY_COLORS, isOutdated, NO_CATEGORY_COLOR, windText } from "../weather";

const SOURCE = "https://aviationweather.gov";

export default function WeatherCard({ metar: m, onClose, sheet = false }: { metar: Metar; onClose: () => void; sheet?: boolean }) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const outdated = isOutdated(m);
	const color = (m.category && CATEGORY_COLORS[m.category]) || NO_CATEGORY_COLOR;

	let visibility = "—";
	if (m.cavok) visibility = "CAVOK";
	else if (m.visibility_km !== null) visibility = `${m.visibility_more ? "≥ " : ""}${m.visibility_km.toLocaleString("en-GB")} km`;
	const clouds = m.cavok || !m.clouds.length ? t("weather.noClouds") : m.clouds.map((cl) => `${cl.cover} ${cl.base_ft === null ? "" : `${cl.base_ft.toLocaleString("en-GB")} ft`}`.trim()).join(", ");
	const temperature = m.temp_c === null ? "—" : `${m.temp_c} °C${m.dewpoint_c === null ? "" : ` / ${m.dewpoint_c} °C`}`;

	const tile = (label: string, value: string, wide = false) => (
		<View key={label} style={[s.tile, wide && s.tileWide]}>
			<Text style={s.label}>{label}</Text>
			<Text style={s.value}>{value}</Text>
		</View>
	);

	return (
		<View style={[s.card, sheet && s.cardSheet]}>
			<ScrollView style={s.scrollView} contentContainerStyle={s.scroll}>
				<View style={s.header}>
					<View style={{ flex: 1 }}>
						<Text style={s.station}>{m.station}</Text>
						{m.name ? <Text style={s.name}>{m.name}</Text> : null}
					</View>
					{m.category ? (
						<View style={[s.category, { backgroundColor: color }]}>
							<Text style={s.categoryText}>{m.category}</Text>
						</View>
					) : null}
				</View>
				<Text style={[s.observed, outdated && { color: c.warning, fontWeight: "700" }]}>
					{t(outdated ? "weather.outdated" : "weather.observed", { time: `${m.observed.slice(0, 10)} ${m.observed.slice(11, 16)}` })}
				</Text>
				<View style={s.grid}>
					{tile(t("weather.wind"), windText(m, t("weather.calm")))}
					{tile(t("weather.visibility"), visibility)}
					{tile(t("weather.temperature"), temperature)}
					{tile("QNH", m.qnh_hpa === null ? "—" : `${Math.round(m.qnh_hpa)} hPa`)}
					{tile(t("weather.clouds"), clouds, true)}
				</View>
				<View style={s.raw}>
					<Text style={s.label}>METAR</Text>
					<Text style={s.rawText} selectable>
						{m.raw}
					</Text>
				</View>
				<Text style={s.source}>
					{t("weather.source")}{" "}
					<Text style={s.link} accessibilityRole="link" onPress={() => Linking.openURL(SOURCE)}>
						aviationweather.gov
					</Text>
				</Text>
			</ScrollView>
			{sheet ? null : (
				<Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t("weather.close")} style={s.close}>
					<Text style={s.closeText}>✕</Text>
				</Pressable>
			)}
		</View>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		card: { flexShrink: 1, backgroundColor: c.surface, borderRadius: radius.lg, overflow: "hidden", ...floating },
		cardSheet: { flex: 1, borderRadius: 0, boxShadow: "none", elevation: 0 } as object,
		scrollView: { flexGrow: 0 },
		scroll: { padding: space[4], gap: space[3] },
		header: { flexDirection: "row", alignItems: "flex-start", gap: space[3], paddingRight: space[6] },
		station: { fontFamily: font.code, fontSize: size.xl, fontWeight: "700", color: c.text, letterSpacing: 1 },
		name: { fontFamily: font.text, fontSize: size.sm, color: c.textMuted, marginTop: 2 },
		category: { borderRadius: radius.md, paddingVertical: 2, paddingHorizontal: space[2], marginTop: space[1] },
		categoryText: { fontFamily: font.code, fontSize: size.xs, fontWeight: "700", color: "#FFFFFF" },
		observed: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		grid: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
		tile: { flexBasis: "45%", flexGrow: 1, paddingVertical: space[2], paddingHorizontal: space[3], borderRadius: radius.md, backgroundColor: c.surfaceSunk },
		tileWide: { flexBasis: "100%" },
		label: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		value: { fontFamily: font.text, fontSize: size.md, color: c.text, marginTop: 2 },
		raw: { padding: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: c.rule, gap: space[1] },
		rawText: { fontFamily: font.code, fontSize: size.sm, color: c.text, lineHeight: size.sm * 1.5 },
		source: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		link: { color: c.magenta, textDecorationLine: "underline" },
		close: {
			position: "absolute",
			top: space[3],
			right: space[3],
			width: 32,
			height: 32,
			borderRadius: 16,
			alignItems: "center",
			justifyContent: "center",
			backgroundColor: c.surfaceSunk,
			...(Platform.OS === "web" ? ({ cursor: "pointer" } as object) : null),
		},
		closeText: { fontSize: size.sm, lineHeight: size.sm, color: c.text },
	});
