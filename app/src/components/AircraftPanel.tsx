/**
 * Aircraft panel laid out as an ATC flight progress strip (US07): callsign and identification,
 * route (US03), live values in ruled boxes; the photo with its credit (US04) comes first on wide
 * screens and after the strip in the bottom sheet. The values keep updating with every WebSocket message.
 * The star next to the callsign saves the aircraft or the flight as a favourite (US19).
 */
import { useEffect, useMemo, useState } from "react";
import { Image, Linking, Platform, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { altitudeColor } from "../altitude";
import type { FavouriteKind } from "../favourites";
import { floating, font, type Palette, radius, size, space } from "../theme";
import { type MessageKey, useT } from "../i18n";
import { useTheme } from "../ThemeContext";
import type { LiveAircraft, Metar } from "../types";
import { CATEGORY_COLORS, isOutdated, NO_CATEGORY_COLOR, useRouteWeather, windText } from "../weather";

const EMERGENCY = new Set(["7500", "7600", "7700"]);

const num = (n: number | null, digits = 0) => (n === null ? "—" : n.toLocaleString("en-GB", { maximumFractionDigits: digits }));

const ADSBFI = "https://adsb.fi";

/** Current weather at one end of the route: category, wind, temperature and QNH, from its METAR. */
function RouteMetar({ m, s }: { m?: Metar; s: ReturnType<typeof makeStyles> }) {
	const { t } = useT();
	if (!m) return <View style={s.wx} />;
	const old = isOutdated(m);
	const temp = m.temp_c === null ? "—" : `${Math.round(m.temp_c)}°C`;
	return (
		<View style={s.wx}>
			<View style={s.wxHead}>
				<Text style={s.wxStation}>{m.station}</Text>
				<View style={[s.wxCat, { backgroundColor: m.category ? (CATEGORY_COLORS[m.category] ?? NO_CATEGORY_COLOR) : NO_CATEGORY_COLOR }]}>
					<Text style={s.wxCatText}>{m.category ?? "—"}</Text>
				</View>
			</View>
			<Text style={s.wxLine}>{windText(m, t("weather.calm"))}</Text>
			<Text style={s.wxLine}>
				{temp}
				{m.qnh_hpa === null ? "" : `  Q${Math.round(m.qnh_hpa)}`}
			</Text>
			{old ? <Text style={[s.wxLine, { color: s.wxOld.color }]}>{t("panel.wxOld")}</Text> : null}
		</View>
	);
}

/** Renders a translated text whose `{network}` placeholder becomes the adsb.fi link. */
function WithNetworkLink({ text, linkStyle }: { text: string; linkStyle: object }) {
	const [before, after = ""] = text.split("{network}");
	return (
		<>
			{before}
			<Text style={linkStyle} accessibilityRole="link" onPress={() => Linking.openURL(ADSBFI)}>
				adsb.fi
			</Text>
			{after}
		</>
	);
}

interface AircraftPanelProps {
	aircraft: LiveAircraft;
	onClose: () => void;
	isFavourite: (aircraft: LiveAircraft, kind: FavouriteKind) => boolean;
	onFavourite: (aircraft: LiveAircraft, kind: FavouriteKind) => void; // saves or removes
	/** In the bottom sheet (narrow screens): the strip comes before the photo, so it shows when half open. */
	sheet?: boolean;
	onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
	scrollable?: boolean;
	/** Opens the 3D view of the aircraft (US16); absent when the 3D view is not available. */
	onView3d?: () => void;
}

export default function AircraftPanel({ aircraft: a, onClose, isFavourite, onFavourite, sheet = false, onScroll, scrollable = true, onView3d }: AircraftPanelProps) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const routeWx = useRouteWeather(a.origin_icao, a.dest_icao);
	const emergency = a.squawk && EMERGENCY.has(a.squawk) ? t(`emergency.${a.squawk}` as MessageKey) : undefined;
	const hasRoute = Boolean(a.origin_iata || a.origin_icao || a.dest_iata || a.dest_icao);
	const edge = altitudeColor(a.altitude_ft, a.on_ground);
	const climbing = a.vert_rate_fpm !== null && Math.abs(a.vert_rate_fpm) >= 300;
	const fromReceiver = a.source === "receiver";
	const savedAircraft = isFavourite(a, "aircraft");
	const savedFlight = isFavourite(a, "flight");
	const [choosing, setChoosing] = useState(false); // the aircraft or flight choice under the header
	useEffect(() => setChoosing(false), [a.hex]);
	const x = a.extra;
	const extras: { label: string; value: string; unit?: string }[] = x
		? [
				{ label: t("extra.altGeom"), value: num(x.alt_geom_ft), unit: "ft" },
				{ label: t("extra.tas"), value: num(x.tas_kt), unit: "kt" },
				{ label: t("extra.ias"), value: num(x.ias_kt), unit: "kt" },
				{ label: t("extra.mach"), value: x.mach === null ? "—" : x.mach.toFixed(3) },
				{
					label: t("extra.wind"),
					value: x.wind_dir_deg === null || x.wind_speed_kt === null ? "—" : `${Math.round(x.wind_dir_deg)}° / ${Math.round(x.wind_speed_kt)}`,
					unit: "kt",
				},
				{ label: t("extra.oat"), value: num(x.oat_c), unit: "°C" },
			].filter((e) => e.value !== "—")
		: [];

	// a render function, not a component, like favouriteOption below: the boxes are not rebuilt on every update
	const box = ({ i, label, value, unit, code, tint }: { i: number; label: string; value: string; unit?: string; code?: boolean; tint?: string }) => (
		<View key={i} style={[s.box, i % 2 === 0 && s.boxLeft, i >= 6 && s.boxLast]}>
			<Text style={s.label}>{label}</Text>
			<Text style={[code ? s.code : s.value, tint ? { color: tint } : null]}>
				{value}
				{unit && value !== "—" ? <Text style={s.unit}> {unit}</Text> : null}
			</Text>
		</View>
	);

	// a render function, not a component: elements keep their identity across updates
	const favouriteOption = (kind: FavouriteKind, on: boolean, title: string, value: string, hint: string) => (
		<Pressable key={kind} onPress={() => onFavourite(a, kind)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={s.option}>
			<View style={[s.check, on && s.checkOn]}>{on ? <Text style={s.tick}>✓</Text> : null}</View>
			<View style={{ flex: 1 }}>
				<Text style={s.optionTitle}>
					{title} <Text style={s.optionValue}>{value}</Text>
				</Text>
				<Text style={s.optionHint}>{hint}</Text>
			</View>
		</Pressable>
	);

	// the aircraft's own photo; otherwise a photo of its type, labelled as such
	const own = a.photo_url ? { url: a.photo_url, credit: a.photo_credit, link: a.photo_link } : null;
	const shown = own ?? (a.type_photo ? { url: a.type_photo.url, credit: a.type_photo.credit, link: a.type_photo.link } : null);
	// only web pages are opened: a link from the data in any other scheme is ignored
	const link = shown?.link && /^https?:\/\//i.test(shown.link) ? shown.link : null;
	const host = link ? (link.match(/^https?:\/\/(?:www\.)?([^/]+)/)?.[1] ?? "") : "";
	const creditText = !shown
		? ""
		: !own
			? t("panel.typePhoto", { type: a.icao_type ?? a.type_name ?? "" })
			: shown.credit && host && !host.endsWith(shown.credit)
				? t("panel.photoBy", { name: shown.credit, site: host })
				: t("panel.photoFrom", { site: host || (shown.credit ?? "") });
	const photo = shown ? (
		<View style={sheet ? s.photoSheet : undefined}>
			<Image
				source={{ uri: shown.url }}
				style={[s.photo, sheet && s.photoRound]}
				resizeMode="cover"
				accessibilityLabel={t("panel.photoOf", { aircraft: a.registration ?? a.hex.toUpperCase() })}
			/>
			<Text
				style={s.credit}
				numberOfLines={1}
				accessibilityRole={link ? "link" : undefined}
				onPress={link ? () => Linking.openURL(link) : undefined}
			>
				{creditText}
			</Text>
		</View>
	) : null;

	return (
		<View style={[s.panel, sheet && s.panelSheet]}>
			<ScrollView
				contentContainerStyle={[s.scroll, sheet && s.scrollSheetPad]}
				onScroll={onScroll}
				scrollEventThrottle={16}
				scrollEnabled={scrollable}
				style={sheet ? s.scrollSheet : undefined}
			>
				{sheet ? null : photo}
				<View style={s.strip}>
					<View style={[s.edge, { backgroundColor: edge }]} />
					<View style={{ flex: 1 }}>
						<View style={[s.header, !sheet && !shown && s.headerRoom]}>
							<View style={{ flex: 1 }}>
								<View style={s.titleRow}>
									<Text style={s.callsign}>{a.callsign ?? a.hex.toUpperCase()}</Text>
									<Pressable
										onPress={() => setChoosing(!choosing)}
										accessibilityRole="button"
										accessibilityLabel={t("fav.save")}
										accessibilityState={{ expanded: choosing, selected: savedAircraft || savedFlight }}
										style={(state) => [s.star, (state as { hovered?: boolean }).hovered && s.starHover]}
									>
										<Text style={[s.starText, (savedAircraft || savedFlight) && s.starOn]}>{savedAircraft || savedFlight ? "★" : "☆"}</Text>
									</Pressable>
								</View>
								<Text style={s.identity}>
									{[a.registration, a.type_name ?? a.icao_type].filter(Boolean).join("  ") || t("panel.notIdentified")}
								</Text>
								{a.airline_name || a.operator ? <Text style={s.operator}>{a.airline_name ?? a.operator}</Text> : null}
							</View>
						</View>

						{choosing ? (
							<View style={s.favourites}>
								{favouriteOption("aircraft", savedAircraft, t("fav.aircraft"), [a.registration, a.type_name ?? a.icao_type].filter(Boolean).join("  ") || a.hex.toUpperCase(), t("fav.aircraft.hint"))}
								{a.callsign ? favouriteOption("flight", savedFlight, t("fav.flight"), a.callsign, t("fav.flight.hint")) : null}
							</View>
						) : null}

						{onView3d ? (
							<Pressable
								accessibilityRole="button"
								onPress={onView3d}
								style={(state) => [s.view3d, (state as { hovered?: boolean }).hovered && { opacity: 0.85 }]}
							>
								<Text style={s.view3dText}>{t("view3d.open")}</Text>
							</Pressable>
						) : null}

						<View style={[s.source, fromReceiver ? s.sourceReceiver : s.sourceNetwork]}>
							<View style={[s.mark, fromReceiver ? { backgroundColor: c.text } : s.markOutline]} />
							<Text style={s.sourceText}>
								{fromReceiver ? t("source.receiver") : <WithNetworkLink text={t("source.network")} linkStyle={s.link} />}
							</Text>
						</View>

						{emergency ? (
							<View style={s.alert}>
								<Text style={s.alertText}>
									{t("emergency.banner", { code: a.squawk as string, meaning: emergency })}
								</Text>
							</View>
						) : null}

						{hasRoute ? (
							<View style={s.route}>
								<View style={s.airport}>
									<Text style={s.iata}>{a.origin_iata ?? a.origin_icao ?? "—"}</Text>
									<Text style={s.airportName} numberOfLines={2}>{a.origin_name ?? ""}</Text>
								</View>
								<View style={s.leg} accessibilityLabel={t("panel.routeTo")}>
									<View style={s.legLine} />
									<View style={s.legDot} />
								</View>
								<View style={[s.airport, { alignItems: "flex-end" }]}>
									<Text style={s.iata}>{a.dest_iata ?? a.dest_icao ?? "—"}</Text>
									<Text style={[s.airportName, { textAlign: "right" }]} numberOfLines={2}>{a.dest_name ?? ""}</Text>
								</View>
							</View>
						) : (
							<Text style={s.noRoute}>{t("panel.routeUnknown")}</Text>
						)}
						{routeWx.origin || routeWx.dest ? (
							<View style={s.wxRow} accessibilityLabel={t("panel.routeWeather")}>
								<RouteMetar m={routeWx.origin} s={s} />
								<RouteMetar m={routeWx.dest} s={s} />
							</View>
						) : null}

						<View style={s.grid}>
							{box({ i: 0, label: t("panel.altitude"), value: a.on_ground ? t("panel.onGround") : num(a.altitude_ft), unit: "ft", tint: edge })}
							{box({ i: 1, label: t("panel.groundSpeed"), value: num(a.speed_kt), unit: "kt" })}
							{box({ i: 2, label: t("panel.track"), value: a.track_deg === null ? "—" : `${Math.round(a.track_deg)}°` })}
							{box({
								i: 3,
								label: climbing ? t(a.vert_rate_fpm! > 0 ? "panel.climbing" : "panel.descending") : t("panel.verticalRate"),
								value: num(a.vert_rate_fpm),
								unit: "ft/min",
							})}
							{box({ i: 4, label: t("panel.squawk"), value: a.squawk ?? "—", code: true, tint: emergency ? c.danger : undefined })}
							{box({ i: 5, label: t("panel.icao"), value: a.hex.toUpperCase(), code: true })}
							{box({ i: 6, label: t("panel.signal"), value: fromReceiver ? num(a.rssi_dbfs, 1) : "—", unit: "dBFS" })}
							{box({ i: 7, label: t("panel.positionFrom"), value: a.mlat ? "MLAT" : "ADS-B" })}
						</View>

						{extras.length ? (
							<View style={s.extra}>
								<Text style={s.extraTitle}>
									<WithNetworkLink text={t("extra.title")} linkStyle={s.link} />
								</Text>
								<View style={s.extraGrid}>
									{extras.map((e) => (
										<View key={e.label} style={s.extraItem}>
											<Text style={s.label}>{e.label}</Text>
											<Text style={s.value}>
												{e.value}
												{e.unit ? <Text style={s.unit}> {e.unit}</Text> : null}
											</Text>
										</View>
									))}
								</View>
							</View>
						) : null}
					</View>
				</View>
				{sheet ? photo : null}
			</ScrollView>
			{sheet ? null : (
				<Pressable
					onPress={onClose}
					accessibilityRole="button"
					accessibilityLabel={t("panel.close")}
					style={(state) => [s.close, (state as { hovered?: boolean }).hovered && s.closeHover]}
				>
					<Text style={s.closeText}>✕</Text>
				</Pressable>
			)}
		</View>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		// a card floating over the map; in the bottom sheet it fills the sheet
		panel: { flex: 1, backgroundColor: c.surface, borderRadius: radius.lg, overflow: "hidden", ...floating },
		panelSheet: { borderRadius: 0, boxShadow: "none", elevation: 0 } as object,
		scroll: { paddingBottom: space[4] },
		scrollSheetPad: { paddingHorizontal: space[4], gap: space[4] },
		strip: { flexDirection: "row" },
		edge: { width: 4, marginVertical: space[3], borderRadius: 2 },
		header: { flexDirection: "row", alignItems: "flex-start", padding: space[3] },
		headerRoom: { paddingRight: space[6] + space[4] }, // clear of the close button when there is no photo
		titleRow: { flexDirection: "row", alignItems: "center", gap: space[2] },
		star: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
		starHover: { backgroundColor: c.surfaceSunk },
		starText: { fontSize: size.lg, lineHeight: size.lg + 4, color: c.textMuted },
		starOn: { color: c.blue },
		favourites: { marginHorizontal: space[3], marginBottom: space[3], padding: space[2], gap: space[1], borderRadius: radius.md, backgroundColor: c.surfaceSunk },
		option: { flexDirection: "row", alignItems: "flex-start", gap: space[2], padding: space[1] },
		check: { width: 14, height: 14, marginTop: 2, borderWidth: 1, borderColor: c.textMuted, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
		checkOn: { backgroundColor: c.text, borderColor: c.text },
		tick: { fontSize: 10, lineHeight: 12, color: c.surface, fontWeight: "700" },
		optionTitle: { fontFamily: font.text, fontSize: size.sm, color: c.text },
		optionValue: { fontFamily: font.code, fontSize: size.sm, fontWeight: "700", color: c.text },
		optionHint: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		callsign: { fontFamily: font.code, fontSize: size.xl, fontWeight: "700", color: c.text, letterSpacing: 1 },
		identity: { fontFamily: font.text, fontSize: size.sm, color: c.text, marginTop: space[1] },
		operator: { fontFamily: font.text, fontSize: size.sm, color: c.textMuted, marginTop: 2 },
		// round button over the top corner of the panel (the photo, or the strip when there is none)
		close: {
			position: "absolute",
			top: space[3],
			right: space[3],
			width: 32,
			height: 32,
			borderRadius: 16,
			alignItems: "center",
			justifyContent: "center",
			backgroundColor: c.chip,
			...(Platform.OS === "web" ? ({ transitionProperty: "background-color", transitionDuration: "150ms" } as object) : null),
		},
		closeHover: { backgroundColor: c.surfaceSunk },
		closeText: { fontSize: size.sm, lineHeight: size.sm, color: c.text },
		// the page does not bounce or reload when the sheet is pulled down at the top
		scrollSheet: Platform.OS === "web" ? ({ overscrollBehavior: "contain" } as object) : {},
		alert: { backgroundColor: c.danger, paddingVertical: space[2], paddingHorizontal: space[3], borderRadius: radius.md, marginHorizontal: space[3], marginBottom: space[2] },
		alertText: { fontFamily: font.text, fontSize: size.sm, fontWeight: "700", color: c.surface },
		route: {
			flexDirection: "row",
			alignItems: "flex-start",
			gap: space[2],
			marginHorizontal: space[3],
			marginBottom: space[3],
			padding: space[3],
			borderRadius: radius.md,
			backgroundColor: c.surfaceSunk,
		},
		airport: { flex: 1 },
		iata: { fontFamily: font.code, fontSize: size.xxl, fontWeight: "700", color: c.text },
		airportName: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted, marginTop: 2 },
		leg: { width: 56, height: 40, justifyContent: "center" },
		legLine: { height: 2, backgroundColor: c.magenta },
		legDot: { position: "absolute", right: 0, width: 8, height: 8, borderRadius: 4, backgroundColor: c.magenta },
		wxRow: { flexDirection: "row", gap: space[2], marginHorizontal: space[3], marginTop: -space[2], marginBottom: space[3] },
		wx: { flex: 1, gap: 2, padding: space[2], borderRadius: radius.md, backgroundColor: c.surfaceSunk },
		wxHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
		wxStation: { fontFamily: font.code, fontSize: size.sm, fontWeight: "700", color: c.text },
		wxCat: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.sm },
		wxCatText: { fontFamily: font.text, fontSize: size.xs, fontWeight: "700", color: "#FFFFFF" },
		wxLine: { fontFamily: font.code, fontSize: size.xs, color: c.textMuted },
		wxOld: { color: c.warning },
		view3d: {
			alignSelf: "stretch",
			alignItems: "center",
			marginHorizontal: space[3],
			marginBottom: space[3],
			paddingVertical: space[2],
			borderRadius: radius.md,
			backgroundColor: c.blue,
		},
		view3dText: { fontFamily: font.text, fontSize: size.sm, fontWeight: "700", color: c.surface },
		noRoute: {
			fontFamily: font.text,
			fontSize: size.sm,
			color: c.textMuted,
			paddingHorizontal: space[3],
			paddingBottom: space[3],
		},
		grid: { flexDirection: "row", flexWrap: "wrap", gap: space[2], paddingHorizontal: space[3] },
		box: {
			flexBasis: "45%",
			flexGrow: 1,
			paddingVertical: space[2],
			paddingHorizontal: space[3],
			borderRadius: radius.md,
			backgroundColor: c.surfaceSunk,
		},
		boxLeft: {},
		boxLast: {},
		label: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		value: { fontFamily: font.text, fontSize: size.lg, color: c.text, marginTop: 2 },
		code: { fontFamily: font.code, fontSize: size.lg, color: c.text, marginTop: 2 },
		unit: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		source: { flexDirection: "row", alignItems: "flex-start", gap: space[2], paddingBottom: space[3], paddingHorizontal: space[3] },
		sourceReceiver: {},
		sourceNetwork: {},
		sourceText: { flex: 1, fontFamily: font.text, fontSize: size.xs, color: c.text },
		mark: { width: 10, height: 10, borderRadius: 5, marginTop: 2 },
		markOutline: { borderWidth: 1.5, borderColor: c.text },
		link: { color: c.magenta, textDecorationLine: "underline" },
		extra: { margin: space[3], marginBottom: 0, padding: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: c.rule, gap: space[2] },
		extraTitle: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		extraGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: space[2] },
		extraItem: { width: "50%" },
		note: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted, paddingHorizontal: space[3], paddingTop: space[3] },
		photo: { width: "100%", aspectRatio: 16 / 9, backgroundColor: c.surfaceSunk },
		photoSheet: { marginTop: space[2] },
		photoRound: { borderRadius: radius.md },
		// the credit sits on the photo, as a small label in its corner
		credit: {
			position: "absolute",
			left: space[2],
			bottom: space[2],
			maxWidth: "80%",
			fontFamily: font.text,
			fontSize: size.xs - 1,
			color: "#FFFFFF",
			backgroundColor: "rgba(8, 16, 24, 0.6)",
			borderRadius: radius.sm,
			paddingVertical: 2,
			paddingHorizontal: space[2],
			overflow: "hidden",
		},
	});
