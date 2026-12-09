/**
 * Replay controls (US12): a floating timeline at the bottom of the map. Play and pause, the replay
 * time in UTC, a three-hour timeline that is dragged or tapped to move the time (and pans when
 * dragged past its edges), the speed, a date and time field for distant jumps, and the way back
 * to live. The playhead uses the warning colour, as the map is not showing the present.
 * Nothing is animated, so reduced motion needs no special case.
 */
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { type GestureResponderEvent, PanResponder, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useT } from "../i18n";
import { floating, font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import { RETENTION_MS, type Speed, SPEEDS } from "../useReplay";
import { LEGEND_WIDTH } from "./Legend";
import ReplayTimeField from "./ReplayTimeField";
import Segmented from "./Segmented";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SPAN = 3 * HOUR; // visible part of the timeline
const TICK = 15 * MINUTE;
const KEY_STEP = 5 * MINUTE;
const PLAY_STEP_MAX = 15_000; // one playback tick at 60×; larger changes are jumps
const web = Platform.OS === "web";

interface ReplayBarProps {
	at: number;
	playing: boolean;
	speed: Speed;
	loading: boolean;
	error: boolean;
	empty: boolean;
	onSeek: (t: number) => void;
	onPlay: (playing: boolean) => void;
	onSpeed: (speed: Speed) => void;
	onLive: () => void;
	wide: boolean; // leave room for the title block on wide screens
}

/** History exists for the last 7 days and never in the future. */
const bounds = () => {
	const now = Date.now();
	return { min: now - RETENTION_MS, max: now };
};
const clampTime = (t: number) => {
	const { min, max } = bounds();
	return Math.min(max, Math.max(min, t));
};
const clampFrom = (from: number) => {
	const { min, max } = bounds();
	return Math.min(max - SPAN, Math.max(min, from));
};

export default function ReplayBar(p: ReplayBarProps) {
	const { c } = useTheme();
	const { t, language } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const locale = language === "pt" ? "pt-PT" : "en-GB";
	// weekday and month formatted alone, as some locales turn a combined date into a numeric one
	const names = useMemo(
		() => ({
			weekday: new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short" }),
			month: new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short" }),
		}),
		[locale],
	);
	const day = (x: number) => `${new Date(x).getUTCDate()} ${names.month.format(x)}`;

	const [from, setFrom] = useState(() => clampFrom(p.at - SPAN / 2));
	const [picking, setPicking] = useState(false);
	const dragging = useRef(false);

	// bring the replay time back into view when playback crosses an edge or after a jump; a window
	// moved away with the chevrons stays where it is during playback
	const prevAt = useRef(p.at);
	useEffect(() => {
		const prev = prevAt.current;
		prevAt.current = p.at;
		const inView = (x: number) => x >= from && x <= from + SPAN;
		const jumped = Math.abs(p.at - prev) > PLAY_STEP_MAX;
		if (!dragging.current && !inView(p.at) && (inView(prev) || jumped)) setFrom(clampFrom(p.at - SPAN / 2));
	}, [p.at]);

	// the responder is created once, so it reads the current values through a ref
	const track = useRef<ComponentRef<typeof View>>(null);
	const box = useRef({ x: 0, width: 1 });
	const live = useRef({ from, onSeek: p.onSeek, grantFrom: from });
	live.current.from = from;
	live.current.onSeek = p.onSeek;

	const measure = () => track.current?.measure((_x, _y, width, _h, pageX) => (box.current = { x: pageX, width: width || 1 }));

	const pan = useMemo(() => {
		const seekAt = (pageX: number) => {
			const { grantFrom, onSeek } = live.current;
			const raw = grantFrom + ((pageX - box.current.x) / box.current.width) * SPAN;
			const next = clampTime(Math.round(raw / MINUTE) * MINUTE);
			// past an edge the window follows the finger
			if (next < grantFrom) setFrom(clampFrom(next));
			else if (next > grantFrom + SPAN) setFrom(clampFrom(next - SPAN));
			onSeek(next);
		};
		return PanResponder.create({
			onStartShouldSetPanResponder: () => true,
			onMoveShouldSetPanResponder: () => true,
			onPanResponderTerminationRequest: () => false, // the map must not take over a drag
			onPanResponderGrant: (_e: GestureResponderEvent, g) => {
				dragging.current = true;
				live.current.grantFrom = live.current.from;
				measure();
				seekAt(g.x0);
			},
			onPanResponderMove: (_e, g) => seekAt(g.moveX),
			onPanResponderRelease: () => (dragging.current = false),
			onPanResponderTerminate: () => (dragging.current = false),
		});
	}, []);

	const step = (ms: number) => p.onSeek(clampTime(p.at + ms));
	const shift = (ms: number) => setFrom(clampFrom(from + ms));
	const onKeyDown = (e: { key: string; preventDefault: () => void }) => {
		const moves: Record<string, number> = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP, PageDown: -HOUR, PageUp: HOUR };
		const ms = moves[e.key];
		if (ms === undefined) return;
		e.preventDefault();
		step(ms);
	};

	const { min, max } = bounds();
	const canEarlier = from > min + MINUTE;
	const canLater = from + SPAN < max - MINUTE;

	const iso = new Date(p.at).toISOString();
	const pct = (t: number): `${number}%` => `${((t - from) / SPAN) * 100}%`;
	const ticks: number[] = [];
	for (let x = Math.ceil(from / TICK) * TICK; x <= from + SPAN; x += TICK) ticks.push(x);

	let note: string | null = null;
	if (p.error) note = t("replay.error");
	else if (p.loading) note = t("replay.loading");
	else if (p.empty) note = t("replay.empty");
	const noteText = note ? (
		<Text style={[s.note, p.error && { color: c.danger }]} numberOfLines={1} accessibilityLiveRegion="polite">
			{note}
		</Text>
	) : null;

	const press = (state: { pressed: boolean }) => state.pressed && s.pressed;

	const chevron = (dir: -1 | 1) => {
		const enabled = dir < 0 ? canEarlier : canLater;
		return (
			<Pressable
				onPress={() => shift(dir * HOUR)}
				disabled={!enabled}
				accessibilityRole="button"
				accessibilityLabel={t(dir < 0 ? "replay.earlier" : "replay.later")}
				accessibilityState={{ disabled: !enabled }}
				hitSlop={6}
				style={(st) => [s.iconButton, s.chevronButton, press(st), !enabled && s.disabled]}
			>
				<View style={[s.chevron, dir < 0 ? s.chevronLeft : s.chevronRight]} />
			</Pressable>
		);
	};

	const speed = (
		<Segmented
			label={t("replay.speed")}
			options={SPEEDS.map((v) => ({ value: String(v), label: `${v}×` }))}
			value={String(p.speed)}
			onChange={(v) => p.onSpeed(Number(v) as Speed)}
		/>
	);

	// on the web a button reveals the browser's field; on Android the field is itself a button
	const date = web ? (
		<View style={s.row}>
			<Pressable
				onPress={() => setPicking((v) => !v)}
				accessibilityRole="button"
				accessibilityLabel={t("replay.jump")}
				accessibilityState={{ expanded: picking }}
				style={(st) => [s.iconButton, press(st), picking && s.iconButtonOn]}
			>
				<View style={s.calendar}>
					<View style={s.calendarDot} />
				</View>
			</Pressable>
			{picking ? <ReplayTimeField at={p.at} min={min} max={max} onSeek={p.onSeek} /> : null}
		</View>
	) : (
		<ReplayTimeField at={p.at} min={min} max={max} onSeek={p.onSeek} />
	);

	const backToLive = (
		<Pressable onPress={p.onLive} accessibilityRole="button" style={(st) => [s.ghost, press(st)]}>
			<View style={s.liveDot} />
			<Text style={s.ghostText}>{t("replay.live")}</Text>
		</Pressable>
	);

	return (
		<View style={[s.dock, p.wide ? s.dockWide : s.dockCompact]} pointerEvents="box-none">
			<View style={[s.card, p.wide ? s.cardWide : s.cardCompact]} accessibilityRole="toolbar" accessibilityLabel={t("replay.tag")}>
				<View style={s.row}>
					<Pressable
						onPress={() => p.onPlay(!p.playing)}
						accessibilityRole="button"
						accessibilityLabel={p.playing ? t("replay.pause") : t("replay.play")}
						style={(st) => [s.play, st.pressed && s.playPressed]}
					>
						{p.playing ? (
							<View style={s.pauseIcon}>
								<View style={s.pauseBar} />
								<View style={s.pauseBar} />
							</View>
						) : (
							<View style={s.playIcon} />
						)}
					</Pressable>
					<View>
						<Text style={s.time}>{iso.slice(11, 19)}</Text>
						<Text style={s.date}>{names.weekday.format(p.at)} {day(p.at)} {new Date(p.at).getUTCFullYear()} · UTC</Text>
					</View>
					<View style={s.grow} />
					{p.wide ? (
						<>
							{speed}
							{date}
						</>
					) : null}
					{backToLive}
				</View>

				<View style={s.row}>
					{chevron(-1)}
					<View
						ref={track}
						onLayout={measure}
						style={s.track}
						{...pan.panHandlers}
						focusable
						accessible
						accessibilityRole="adjustable"
						accessibilityLabel={t("replay.timeline")}
						accessibilityValue={{ text: `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` }}
						accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
						onAccessibilityAction={(e) => step(e.nativeEvent.actionName === "increment" ? KEY_STEP : -KEY_STEP)}
						{...(web ? ({ onKeyDown } as object) : null)}
					>
						<View style={s.axis} pointerEvents="none" />
						{ticks.map((x) => {
							const hour = x % HOUR === 0;
							const half = !hour && x % (HOUR / 2) === 0;
							const left = pct(x);
							const share = (x - from) / SPAN;
							const label = hour && share > 0.06 && share < 0.94;
							const midnight = x % 86_400_000 === 0;
							return (
								<View key={x} pointerEvents="none" style={[s.tickBox, { left }]}>
									<View style={[s.tick, hour ? s.tickHour : half ? s.tickHalf : null]} />
									{label ? (
										<Text style={[s.tickLabel, midnight && s.tickLabelDay]} numberOfLines={1}>
											{midnight ? day(x) : new Date(x).toISOString().slice(11, 16)}
										</Text>
									) : null}
								</View>
							);
						})}
						<View pointerEvents="none" style={[s.playhead, { left: pct(p.at) }]}>
							<View style={s.playheadLine} />
							<View style={s.knob} />
						</View>
					</View>
					{chevron(1)}
				</View>

				{p.wide ? null : (
					<View style={s.row}>
						{speed}
						{date}
					</View>
				)}
				{noteText}
			</View>
		</View>
	);
}

const TRACK_H = 48;
const AXIS_Y = 22;

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		dock: { position: "absolute", bottom: space[6] + space[2], alignItems: "center" }, // above the map attribution
		dockWide: { left: LEGEND_WIDTH + space[4] * 2, right: space[6] * 2 }, // after the legend, before the zoom buttons
		dockCompact: { left: space[2], right: space[6] + space[4], bottom: space[6] + space[5] }, // clear of the zoom buttons and the wrapped attribution
		card: { width: "100%", backgroundColor: c.surface, borderRadius: radius.lg, gap: space[2], ...floating },
		cardWide: { maxWidth: 760, paddingVertical: space[3], paddingHorizontal: space[4] },
		cardCompact: { padding: space[3] },
		row: { flexDirection: "row", alignItems: "center", gap: space[3] },
		grow: { flex: 1 },
		pressed: { backgroundColor: c.surfaceSunk },
		disabled: { opacity: 0.35 },

		play: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.text, alignItems: "center", justifyContent: "center" },
		playPressed: { opacity: 0.85 },
		playIcon: {
			marginLeft: 3,
			width: 0,
			height: 0,
			borderLeftWidth: 13,
			borderTopWidth: 8,
			borderBottomWidth: 8,
			borderLeftColor: c.surface,
			borderTopColor: "transparent",
			borderBottomColor: "transparent",
		},
		pauseIcon: { flexDirection: "row", gap: 4 },
		pauseBar: { width: 4, height: 15, borderRadius: 1, backgroundColor: c.surface },

		time: { fontFamily: font.text, fontSize: size.xl, fontWeight: "700", color: c.text, fontVariant: ["tabular-nums"], lineHeight: size.xl + 4 },
		date: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		note: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },

		iconButton: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
		iconButtonOn: { backgroundColor: c.surfaceSunk },
		calendar: { width: 16, height: 15, borderWidth: 1.5, borderTopWidth: 4, borderColor: c.text, borderRadius: 3, alignItems: "flex-end", justifyContent: "flex-end", padding: 2 },
		calendarDot: { width: 3, height: 3, backgroundColor: c.text },
		chevronButton: { width: 28, height: 28, borderRadius: 14 },
		chevron: { width: 8, height: 8, borderColor: c.text, borderLeftWidth: 2, borderBottomWidth: 2 },
		chevronLeft: { marginLeft: 3, transform: [{ rotate: "45deg" }] },
		chevronRight: { marginRight: 3, transform: [{ rotate: "-135deg" }] },

		ghost: { flexDirection: "row", alignItems: "center", gap: space[2], borderRadius: radius.md, paddingVertical: space[2], paddingHorizontal: space[2] },
		liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.blue },
		ghostText: { fontFamily: font.text, fontSize: size.sm, color: c.blue },

		track: { flex: 1, height: TRACK_H, ...(web ? ({ cursor: "pointer", userSelect: "none", touchAction: "none" } as object) : null) },
		axis: { position: "absolute", left: 0, right: 0, top: AXIS_Y - 1, height: 2, borderRadius: 1, backgroundColor: c.rule },
		tickBox: { position: "absolute", top: 0, bottom: 0, width: 48, marginLeft: -24, alignItems: "center" },
		tick: { position: "absolute", top: AXIS_Y - 5, width: 1, height: 5, backgroundColor: c.rule },
		tickHalf: { top: AXIS_Y - 8, height: 8, backgroundColor: c.textMuted },
		tickHour: { top: AXIS_Y - 12, height: 12, width: 1.5, backgroundColor: c.text },
		tickLabel: { position: "absolute", top: AXIS_Y + 6, fontFamily: font.code, fontSize: size.xs - 1, color: c.textMuted },
		tickLabelDay: { fontFamily: font.text, color: c.text, fontWeight: "700" },
		playhead: { position: "absolute", top: 2, width: 16, marginLeft: -8, alignItems: "center" },
		playheadLine: { width: 2, height: AXIS_Y + 1, backgroundColor: c.warning },
		knob: { position: "absolute", top: AXIS_Y - 2 - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: c.warning, borderWidth: 2, borderColor: c.surface },
	});
