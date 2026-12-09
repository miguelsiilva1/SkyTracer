/**
 * Receiver coverage (US17), the settings section of the title block: show it on the map, choose
 * the altitude band, and read the range, the sectors with reduced range and the RSSI scale.
 */
import { LinearGradient } from "expo-linear-gradient";
import { useMemo } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import type { Coverage, CoverageSector } from "../types";
import type { CoverageSettings } from "../useCoverage";
import { rssiStops } from "./mapData";
import { Row } from "./SearchFilters";
import Segmented from "./Segmented";

const BANDS = ["all", "1", "2", "3", "4"] as const;
type Band = (typeof BANDS)[number];
const COLORS = rssiStops.map(([, col]) => col) as unknown as readonly [string, string, ...string[]];
const gradient = `linear-gradient(90deg, ${COLORS.join(", ")})`;

/** Consecutive reduced sectors joined into ranges of bearings, e.g. "200°–230°". */
export function reducedRanges(sectors: CoverageSector[], step: number): string[] {
	const out: [number, number][] = [];
	for (const s of sectors) {
		if (!s.reduced) continue;
		const last = out[out.length - 1];
		if (last && last[1] === s.from_deg) last[1] = s.from_deg + step;
		else out.push([s.from_deg, s.from_deg + step]);
	}
	// a range that crosses north joins the one that starts at 0°
	if (out.length > 1 && out[0]![0] === 0 && out[out.length - 1]![1] === 360) out[0]![0] = out.pop()![0] - 360;
	return out.map(([a, b]) => `${(a + 360) % 360}°–${b}°`);
}

interface CoverageControlsProps {
	settings: CoverageSettings;
	onChange: (s: CoverageSettings) => void;
	data: Coverage | null;
	loading: boolean;
	error: boolean;
}

export function CoverageControls({ settings, onChange, data, loading, error }: CoverageControlsProps) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const band: Band = settings.band === null ? "all" : (String(settings.band) as Band);
	const reduced = data ? reducedRanges(data.sectors, data.sector_deg) : [];

	let summary = null;
	if (!settings.show) summary = <Text style={s.note}>{t("coverage.hint")}</Text>;
	else if (error) summary = <Text style={[s.note, { color: c.warning }]}>{t("coverage.error")}</Text>;
	else if (loading && !data) summary = <Text style={s.note}>{t("coverage.loading")}</Text>;
	else if (data && data.max_range_km === null) summary = <Text style={s.note}>{t("coverage.empty")}</Text>;
	else if (data)
		summary = (
			<>
				<Text style={s.text}>
					{t("coverage.range", { max: Math.round(data.max_range_km ?? 0), median: Math.round(data.median_range_km ?? 0) })}
				</Text>
				<Text style={s.text}>
					{t("coverage.reduced")}{" "}
					<Text style={s.code}>{reduced.length ? reduced.join(", ") : t("coverage.none")}</Text>
				</Text>
				<View>
					{Platform.OS === "web" ? (
						<View style={[s.scale, { backgroundImage: gradient } as object]} />
					) : (
						<LinearGradient colors={COLORS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.scale} />
					)}
					<View style={s.ticks}>
						<Text style={s.note}>{t("coverage.weak", { dbfs: rssiStops[0]![0] })}</Text>
						<Text style={s.note}>{t("coverage.strong", { dbfs: rssiStops[rssiStops.length - 1]![0] })}</Text>
					</View>
				</View>
				<Text style={s.note}>
					{t("coverage.basis", {
						samples: data.samples.toLocaleString(),
						since: data.since?.slice(0, 10) ?? "–",
						until: data.until?.slice(0, 10) ?? "–",
					})}
				</Text>
			</>
		);

	return (
		<View style={s.wrap}>
			<Row label={t("coverage.show")}>
				<Segmented
					label={t("coverage.show")}
					options={[
						{ value: "off", label: t("coverage.off") },
						{ value: "on", label: t("coverage.on") },
					]}
					value={settings.show ? "on" : "off"}
					onChange={(v) => onChange({ ...settings, show: v === "on" })}
				/>
			</Row>
			<Row label={t("coverage.band")}>
				<Segmented
					label={t("coverage.band")}
					options={BANDS.map((b) => ({ value: b, label: t(`coverage.band.${b}`) }))}
					value={band}
					onChange={(v) => onChange({ ...settings, band: v === "all" ? null : Number(v) })}
				/>
			</Row>
			{summary}
		</View>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		wrap: { gap: space[3] },
		text: { fontFamily: font.text, fontSize: size.xs, color: c.text },
		code: { fontFamily: font.code, fontSize: size.xs, color: c.danger },
		note: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		scale: { height: 6, borderRadius: radius.sm },
		ticks: { flexDirection: "row", justifyContent: "space-between", marginTop: space[1] },
	});
