/**
 * Weather layer controls: the menu section (quantity shown and wind particles) and the colour
 * scale that floats over the map while a layer is on.
 */
import { LinearGradient } from "expo-linear-gradient";
import { useMemo } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { type MessageKey, useT } from "../i18n";
import { floating, font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import type { WeatherGrid } from "../types";
import { WX_LAYERS, WX_STOPS, type WxQuantity, type WxSettings } from "../weatherLayer";
import { Row } from "./SearchFilters";
import Segmented from "./Segmented";

interface WxControlsProps {
	settings: WxSettings;
	onChange: (s: WxSettings) => void;
	grid: WeatherGrid | null;
	loading: boolean;
	error: boolean;
}

export function WxControls({ settings, onChange, grid, loading, error }: WxControlsProps) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const on = settings.layer !== "off";

	let note: string;
	if (!on) note = t("wx.hint");
	else if (error && !grid) note = t("wx.error");
	else if (loading && !grid) note = t("wx.loading");
	else note = t("wx.source", { time: grid?.time?.slice(11, 16) ?? "–" });

	return (
		<View style={s.wrap}>
			<View style={s.field}>
				<Text style={s.label}>{t("wx.layer")}</Text>
				<Segmented
					label={t("wx.layer")}
					options={WX_LAYERS.map((l) => ({ value: l, label: t(`wx.${l}` as MessageKey) }))}
					value={settings.layer}
					onChange={(layer) => onChange({ ...settings, layer })}
				/>
			</View>
			<Row label={t(Platform.OS === "web" ? "wx.particles" : "wx.arrows")}>
				<Segmented
					label={t(Platform.OS === "web" ? "wx.particles" : "wx.arrows")}
					options={[
						{ value: "off", label: t("coverage.off") },
						{ value: "on", label: t("coverage.on") },
					]}
					value={settings.particles ? "on" : "off"}
					onChange={(v) => onChange({ ...settings, particles: v === "on" })}
				/>
			</Row>
			{on ? <WxScale quantity={settings.layer as WxQuantity} /> : null}
			<Text style={[s.note, error && on && { color: c.warning }]}>{note}</Text>
		</View>
	);
}

const rgba = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${a})`;

/** Colour scale of a quantity, with its stops evenly spaced and its unit; floats over the map when `floating`. */
export function WxScale({ quantity, floating: float = false }: { quantity: WxQuantity; floating?: boolean }) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const stops = WX_STOPS[quantity];
	const colours = stops.map(([, col, a]) => rgba(col, a)) as unknown as readonly [string, string, ...string[]];
	const locations = stops.map((_, i) => i / (stops.length - 1)) as unknown as readonly [number, number, ...number[]];
	const gradient = `linear-gradient(90deg, ${colours.map((col, i) => `${col} ${locations[i]! * 100}%`).join(", ")})`;
	return (
		<View style={[s.scaleWrap, float && s.floating]} pointerEvents="none">
			{Platform.OS === "web" ? (
				<View style={[s.scale, { backgroundImage: gradient } as object]} />
			) : (
				<LinearGradient colors={colours} locations={locations} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.scale} />
			)}
			<View style={s.ticks}>
				{stops.map(([v]) => (
					<Text key={v} style={s.tick}>
						{v}
					</Text>
				))}
			</View>
			<Text style={s.note}>{t(`wx.caption.${quantity}` as MessageKey)}</Text>
		</View>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		wrap: { gap: space[3] },
		field: { gap: space[2] },
		label: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		note: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		scaleWrap: { gap: space[1] },
		floating: {
			position: "absolute",
			bottom: space[5],
			alignSelf: "center",
			width: 300,
			maxWidth: "70%",
			backgroundColor: c.surface,
			borderRadius: radius.lg,
			paddingVertical: space[2],
			paddingHorizontal: space[3],
			...floating,
		},
		scale: { height: 8, borderRadius: radius.sm, borderWidth: 1, borderColor: c.rule },
		ticks: { flexDirection: "row", justifyContent: "space-between" },
		tick: { fontFamily: font.code, fontSize: size.xs - 1, color: c.text },
	});
