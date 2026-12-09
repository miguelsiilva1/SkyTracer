/**
 * Map legend: the altitude colour scale; when network aircraft are shown, the two sources (filled:
 * received in Porto; outlined: adsb.fi); the highlight rings (emergency, military); and the airport
 * weather stations. Floats over the map corner on wide screens and sits in the menu on narrow ones.
 */
import { useMemo } from "react";
import { LinearGradient } from "expo-linear-gradient";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { altitudeStops, floating, font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import { CATEGORY_COLORS } from "../weather";
import { MILITARY_COLOR } from "./mapData";

const COLORS = altitudeStops.map(([, col]) => col) as unknown as readonly [string, string, ...string[]];
const LOCATIONS = altitudeStops.map((_, i) => i / (altitudeStops.length - 1)) as unknown as readonly [number, number, ...number[]];
const gradient = `linear-gradient(90deg, ${altitudeStops.map(([, col], i) => `${col} ${(i / (altitudeStops.length - 1)) * 100}%`).join(", ")})`;

export default function Legend({ showSources, floating = false }: { showSources: boolean; floating?: boolean }) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	return (
		<View style={[s.legend, floating && s.floating]} accessibilityLabel={floating ? t("section.legend") : undefined}>
			<View>
				{Platform.OS === "web" ? (
					<View style={[s.scale, { backgroundImage: gradient } as object]} />
				) : (
					<LinearGradient colors={COLORS} locations={LOCATIONS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.scale} />
				)}
				<View style={s.ticks}>
					{altitudeStops.map(([ft]) => (
						<Text key={ft} style={s.tick}>
							{ft / 1000}
						</Text>
					))}
				</View>
				<Text style={s.caption}>{t("scale.caption")}</Text>
			</View>
			<View style={s.sources}>
				<View style={s.item}>
					<View style={[s.ring, { borderColor: c.danger }]} />
					<Text style={s.text}>{t("legend.emergency")}</Text>
				</View>
				<View style={s.item}>
					<View style={[s.ring, { borderColor: MILITARY_COLOR }]} />
					<Text style={s.text}>{t("legend.military")}</Text>
				</View>
			</View>
			<View style={s.item}>
				<View style={s.station}>
					{Object.values(CATEGORY_COLORS).map((col) => (
						<View key={col} style={[s.dot, { backgroundColor: col }]} />
					))}
				</View>
				<Text style={[s.text, { flex: 1 }]}>{t("legend.weather")}</Text>
			</View>
			{showSources ? (
				<View style={s.sources}>
					<View style={s.item}>
						<View style={[s.mark, { backgroundColor: c.text }]} />
						<Text style={s.text}>{t("legend.receiver")}</Text>
					</View>
					<View style={s.item}>
						<View style={[s.mark, s.markOutline]} />
						<Text style={s.text}>{t("legend.network")}</Text>
					</View>
				</View>
			) : null}
		</View>
	);
}

/** Width of the floating legend, so the replay bar can start after it. */
export const LEGEND_WIDTH = 240;

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		legend: { gap: space[2] },
		floating: {
			position: "absolute",
			left: space[4],
			bottom: space[4],
			width: LEGEND_WIDTH,
			backgroundColor: c.surface,
			borderRadius: radius.lg,
			padding: space[3],
			...floating,
		},
		scale: { height: 6, borderRadius: radius.sm },
		ticks: { flexDirection: "row", justifyContent: "space-between", marginTop: space[1] },
		tick: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		caption: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted, marginTop: space[1] },
		sources: { flexDirection: "row", flexWrap: "wrap", columnGap: space[4], rowGap: space[1] },
		item: { flexDirection: "row", alignItems: "center", gap: space[2] },
		mark: { width: 10, height: 10, borderRadius: 5 },
		markOutline: { borderWidth: 1.5, borderColor: c.text },
		ring: { width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
		station: { flexDirection: "row", gap: 2 },
		dot: { width: 6, height: 6, borderRadius: 3 },
		text: { fontFamily: font.text, fontSize: size.xs, color: c.text },
	});
