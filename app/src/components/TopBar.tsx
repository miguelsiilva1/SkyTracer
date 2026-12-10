/**
 * Application bar across the top of the screen: title and connection state, search, and menus
 * (filters, favourites, traffic, coverage, weather, settings) that open under it; replay starts from the bar. On narrow screens
 * the search goes to a second row and the menus are grouped in a single one.
 */
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Filters } from "../filters";
import { type Language, type MessageKey, useT } from "../i18n";
import { floating, font, type Palette, radius, size, space, type ThemeName } from "../theme";
import { useTheme } from "../ThemeContext";
import type { ConnectionStatus, LiveAircraft } from "../types";
import type { Favourites } from "../favourites";
import type { Coverage, WeatherGrid } from "../types";
import type { WxSettings } from "../weatherLayer";
import type { CoverageSettings } from "../useCoverage";
import { CoverageControls } from "./Coverage";
import { FavouriteControls } from "./Favourites";
import Legend from "./Legend";
import { activeFilters, FilterControls, Row, SearchBox } from "./SearchFilters";
import Segmented from "./Segmented";
import { TrafficControls } from "./Traffic";
import { WxControls } from "./WeatherLayer";

const utc = (d: Date) => d.toISOString().slice(11, 19);
const THEMES: ThemeName[] = ["light", "dark", "standard"];
const LANGUAGES: { value: Language; label: string }[] = [
	{ value: "en", label: "EN" },
	{ value: "pt", label: "PT" },
];

/** Pointer over a button: React Native Web adds `hovered` to the Pressable state. */
const hovered = (state: object) => (state as { hovered?: boolean }).hovered === true;

export type SourceFilter = "all" | "receiver";
type Menu = "filters" | "favourites" | "traffic" | "coverage" | "weather" | "settings" | "all";

interface TopBarProps {
	receiverCount: number;
	networkCount: number;
	updatedAt: Date | null;
	status: ConnectionStatus;
	receiverDown: boolean;
	sources: SourceFilter;
	onSources: (value: SourceFilter) => void;
	filters: Filters;
	onFilters: (filters: Filters) => void;
	matches: LiveAircraft[];
	total: number;
	onPick: (aircraft: LiveAircraft) => void;
	onPickHex: (hex: string, lat: number, lon: number) => void; // a flight of the airport board
	compact: boolean;
	replayAt: number | null; // replay time, or null when live
	onReplay: () => void;
	favourites: Favourites;
	coverage: { settings: CoverageSettings; data: Coverage | null; loading: boolean; error: boolean };
	onCoverage: (s: CoverageSettings) => void;
	wx: { settings: WxSettings; grid: WeatherGrid | null; loading: boolean; error: boolean };
	onWx: (s: WxSettings) => void;
}

export default function TopBar(p: TopBarProps) {
	const { name, c, setTheme } = useTheme();
	const { language, setLanguage, t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const [menu, setMenu] = useState<Menu | null>(null);
	const bar = useRef<ComponentRef<typeof View>>(null);
	// the notice only applies to the live airspace: a replay shows stored receiver data
	const receiverDown = p.receiverDown && p.status === "live" && p.replayAt === null;
	const dot = p.status === "live" && p.replayAt === null && !receiverDown ? c.blue : c.warning;
	const hasNetwork = p.networkCount > 0;
	const nFilters = activeFilters(p.filters, p.sources);

	// on the web a menu closes with a click outside the bar or the Escape key
	useEffect(() => {
		if (!menu || Platform.OS !== "web") return;
		const node = bar.current as unknown as HTMLElement | null; // a DOM element on the web
		const down = (e: PointerEvent) => node && !node.contains(e.target as Node) && setMenu(null);
		const key = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
		document.addEventListener("pointerdown", down);
		document.addEventListener("keydown", key);
		return () => {
			document.removeEventListener("pointerdown", down);
			document.removeEventListener("keydown", key);
		};
	}, [menu]);

	let text: string;
	if (p.replayAt !== null) {
		const iso = new Date(p.replayAt).toISOString();
		text = t("replay.status", { time: `${iso.slice(0, 10)} ${iso.slice(11, 16)}` });
	} else if (p.status === "connecting") text = t("status.connecting");
	else if (p.status === "reconnecting") text = t("status.reconnecting");
	else if (p.compact) {
		const total = p.receiverCount + p.networkCount;
		text = p.updatedAt ? t("status.short", { total, time: utc(p.updatedAt).slice(0, 5) }) : String(total);
	} else {
		const n = hasNetwork
			? t("status.count", { receiver: p.receiverCount, network: p.networkCount })
			: t("status.countReceiver", { receiver: p.receiverCount });
		text = p.updatedAt ? t("status.updated", { count: n, time: utc(p.updatedAt) }) : n;
	}

	const filters = (
		<FilterControls
			filters={p.filters}
			onChange={p.onFilters}
			sources={p.sources}
			onSources={p.onSources}
			showSources={hasNetwork}
			shown={p.matches.length}
			total={p.total}
		/>
	);
	const favourites = (
		<FavouriteControls
			favourites={p.favourites}
			onPick={(a) => {
				setMenu(null);
				p.onPick(a);
			}}
		/>
	);
	const traffic = (
		<TrafficControls
			onPick={(hex, lat, lon) => {
				setMenu(null);
				p.onPickHex(hex, lat, lon);
			}}
		/>
	);
	const coverage = <CoverageControls {...p.coverage} onChange={p.onCoverage} />;
	const weather = <WxControls {...p.wx} onChange={p.onWx} />;
	const settings = (
		<View style={s.settings}>
			<Row label={t("theme.label")}>
				<Segmented
					label={t("theme.group")}
					options={THEMES.map((th) => ({ value: th, label: t(`theme.${th}` as MessageKey) }))}
					value={name}
					onChange={setTheme}
				/>
			</Row>
			<Row label={t("language.group")}>
				<Segmented label={t("language.group")} options={LANGUAGES} value={language} onChange={setLanguage} />
			</Row>
		</View>
	);

	const section = (key: string, title: string, children: ReactNode, first = false) => (
		<View key={key} style={[s.section, first && s.sectionFirst]}>
			<Text style={s.sectionTitle}>{title}</Text>
			{children}
		</View>
	);

	// a render function, not a component: elements keep their identity across updates
	const menuButton = (id: Menu, label: string, count = 0) => {
		const on = menu === id;
		return (
			<Pressable
				key={id}
				onPress={() => setMenu(on ? null : id)}
				accessibilityRole="button"
				accessibilityState={{ expanded: on }}
				style={(state) => [s.button, hovered(state) && !on && s.buttonHover, on && s.buttonOn]}
			>
				<Text style={[s.buttonText, on && s.buttonTextOn]}>
					{label}
					{count ? <Text style={[s.count, on && s.buttonTextOn]}> {count}</Text> : null}
				</Text>
			</Pressable>
		);
	};

	const replayButton =
		p.replayAt === null ? (
			<Pressable
				onPress={() => {
					setMenu(null);
					p.onReplay();
				}}
				accessibilityRole="button"
				accessibilityLabel={t("replay.open")}
				style={(state) => [s.button, hovered(state) && s.buttonHover]}
			>
				<Text style={s.buttonText}>{t("replay.tag")}</Text>
			</Pressable>
		) : null;

	const brand = (
		<View style={s.brand}>
			<Text style={s.title}>SkyTracer</Text>
			<View style={s.status}>
				<View style={[s.dot, { backgroundColor: dot }]} />
				<Text style={s.statusText} numberOfLines={1}>
					{text}
				</Text>
			</View>
		</View>
	);

	const search = <SearchBox filters={p.filters} onChange={p.onFilters} matches={p.matches} onPick={p.onPick} floating />;

	let dropdown: ReactNode = null;
	if (menu === "all")
		dropdown = (
			<>
				{section("filters", t("section.filters"), filters, true)}
				{section("favourites", t("section.favourites"), favourites)}
				{section("traffic", t("section.traffic"), traffic)}
				{section("coverage", t("section.coverage"), coverage)}
				{section("weather", t("section.weather"), weather)}
				{section("legend", t("section.legend"), <Legend showSources={hasNetwork} />)}
				{section("settings", t("section.settings"), settings)}
			</>
		);
	else if (menu === "filters") dropdown = filters;
	else if (menu === "favourites") dropdown = favourites;
	else if (menu === "traffic") dropdown = traffic;
	else if (menu === "coverage") dropdown = coverage;
	else if (menu === "weather") dropdown = weather;
	else if (menu === "settings") dropdown = settings;

	return (
		<View ref={bar} style={s.wrap}>
			{p.compact ? (
				<View style={s.barCompact}>
					<View style={s.rowCompact}>
						{brand}
						{replayButton}
						{menuButton("all", t("menu.open"), nFilters)}
					</View>
					{search}
				</View>
			) : (
				<View style={s.bar}>
					{brand}
					<View style={s.search}>{search}</View>
					<View style={s.menus}>
						<View style={s.group}>
							{menuButton("filters", t("section.filters"), nFilters)}
							{menuButton("favourites", t("section.favourites"), p.favourites.entries.length)}
							{menuButton("traffic", t("section.traffic"))}
							{menuButton("coverage", t("section.coverage"), p.coverage.settings.show ? 1 : 0)}
							{menuButton("weather", t("section.weather"), p.wx.settings.layer !== "off" ? 1 : 0)}
						</View>
						{replayButton}
						{menuButton("settings", t("section.settings"))}
					</View>
				</View>
			)}
			{receiverDown ? (
				<View style={s.notice}>
					<Text style={s.noticeText}>{t("status.receiverDown")}</Text>
				</View>
			) : null}
			{dropdown && p.compact ? (
				<View style={[s.dropdown, s.dropdownCompact]}>
					<ScrollView contentContainerStyle={s.dropdownScroll} keyboardShouldPersistTaps="handled">
						{dropdown}
					</ScrollView>
				</View>
			) : dropdown ? (
				<View style={[s.dropdown, s.dropdownWide]}>{dropdown}</View>
			) : null}
		</View>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		wrap: { zIndex: 10, backgroundColor: c.surface, borderBottomWidth: 1, borderColor: c.rule },
		bar: { flexDirection: "row", alignItems: "center", gap: space[5], paddingVertical: space[2], paddingHorizontal: space[4] },
		barCompact: { gap: space[2], paddingVertical: space[2], paddingHorizontal: space[3] },
		rowCompact: { flexDirection: "row", alignItems: "center", gap: space[2] },
		brand: { flexShrink: 1, minWidth: 0 },
		title: { fontFamily: font.text, fontSize: size.md, fontWeight: "700", color: c.text },
		status: { flexDirection: "row", alignItems: "center", gap: space[2] },
		dot: { width: 8, height: 8, borderRadius: 4 },
		statusText: { flexShrink: 1, fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		search: { flexGrow: 1, flexShrink: 1, minWidth: 200, maxWidth: 420 },
		menus: { flexDirection: "row", alignItems: "center", gap: space[2], marginLeft: "auto" },
		// the panels that open under the bar sit together, as one segmented control
		group: { flexDirection: "row", gap: 2, padding: 3, borderRadius: radius.lg, backgroundColor: c.surfaceSunk },
		button: { borderRadius: radius.md + 2, paddingVertical: space[1] + 2, paddingHorizontal: space[3] },
		buttonHover: { backgroundColor: c.bg },
		buttonOn: { backgroundColor: c.blue },
		buttonText: { fontFamily: font.text, fontSize: size.sm, color: c.text },
		buttonTextOn: { color: c.surface, fontWeight: "700" },
		count: { fontFamily: font.code, fontSize: size.xs, color: c.blue, fontWeight: "700" },
		notice: { borderTopWidth: 1, borderColor: c.rule, paddingVertical: space[1], paddingHorizontal: space[4] },
		noticeText: { fontFamily: font.text, fontSize: size.xs, fontWeight: "700", color: c.warning },
		dropdown: {
			position: "absolute",
			top: "100%",
			marginTop: space[2],
			backgroundColor: c.surface,
			borderRadius: radius.lg,
			padding: space[4],
			gap: space[3],
			...floating,
		},
		dropdownWide: { right: space[4], width: 340 },
		dropdownCompact: { left: space[2], right: space[2], maxHeight: 520, padding: 0 },
		dropdownScroll: { paddingHorizontal: space[4] },
		section: { gap: space[3], paddingVertical: space[4], borderTopWidth: 1, borderColor: c.rule },
		sectionFirst: { borderTopWidth: 0 },
		sectionTitle: { fontFamily: font.text, fontSize: size.xs, fontWeight: "700", color: c.textMuted, letterSpacing: 0.6, textTransform: "uppercase" },
		settings: { flexDirection: "row", flexWrap: "wrap", columnGap: space[5], rowGap: space[3] },
	});
