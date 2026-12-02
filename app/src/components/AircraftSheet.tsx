/**
 * Bottom sheet for the aircraft panel on narrow screens. It opens half way, so the map stays
 * visible above it. Swiping up anywhere on it opens it fully; swiping down (once the panel is
 * scrolled to the top) brings it back half way or closes it; a tap on the handle switches between
 * the two heights. Every change is animated, closing included.
 */
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, type PanResponderGestureState, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { useT } from "../i18n";
import { type Palette, radius, space } from "../theme";
import { useTheme } from "../ThemeContext";

type Snap = "half" | "full";
const HALF = 0.45; // of the screen height
const FULL = 0.85;
const DURATION_MS = 220;
const native = Platform.OS !== "web";

interface Props {
	onClose: () => void;
	/**
	 * The panel, given the animated close, a scroll handler (the sheet follows the scroll position)
	 * and whether it may scroll: only when fully open, so a half open sheet moves instead.
	 */
	children: (close: () => void, onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => void, scrollable: boolean) => ReactNode;
}

export default function AircraftSheet({ onClose, children }: Props) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const { height: screen } = useWindowDimensions();
	const full = screen * FULL;
	const half = screen * HALF;
	// translateY of a sheet `full` tall: 0 = fully open, full - half = half open, full = hidden
	const offset = useCallback((snap: Snap) => (snap === "full" ? 0 : full - half), [full, half]);
	const y = useRef(new Animated.Value(full)).current;
	const [snap, setSnap] = useState<Snap>("half");
	const current = useRef<Snap>("half");

	const move = useCallback(
		(to: number, done?: () => void) =>
			Animated.timing(y, { toValue: to, duration: DURATION_MS, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start(done),
		[y],
	);
	const go = useCallback(
		(to: Snap) => {
			current.current = to;
			setSnap(to);
			move(offset(to));
		},
		[move, offset],
	);
	const close = useCallback(() => move(full, onClose), [move, full, onClose]);

	useEffect(() => go(current.current), [go]); // opens, and follows screen rotations

	const start = useRef(0);
	const scrollTop = useRef(0);
	const pan = useMemo(() => {
		const handlers = {
			onPanResponderGrant: () => {
				y.stopAnimation((v) => (start.current = v));
			},
			onPanResponderMove: (_: unknown, g: PanResponderGestureState) => y.setValue(Math.min(full, Math.max(0, start.current + g.dy))),
			onPanResponderRelease: (_: unknown, g: PanResponderGestureState) => {
				if (Math.abs(g.dy) < 4) return go(current.current === "half" ? "full" : "half"); // a tap on the handle
				const shown = full - (start.current + g.dy);
				if (g.vy > 1 || shown < half * 0.6) close();
				else if (g.vy < -0.5 || shown > (half + full) / 2) go("full");
				else go("half");
			},
			onPanResponderTerminationRequest: () => false,
		};
		return {
			// the handle takes any touch: a tap or a drag
			handle: PanResponder.create({ onStartShouldSetPanResponder: () => true, ...handlers }),
			// the rest of the sheet takes vertical swipes the panel cannot scroll: any while half open,
			// and downward ones once the panel is at its top
			sheet: PanResponder.create({
				onMoveShouldSetPanResponderCapture: (_, g) =>
					Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5 && (current.current === "half" || (g.dy > 0 && scrollTop.current <= 0)),
				...handlers,
			}),
		};
	}, [y, full, half, go, close]);

	const onScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
		scrollTop.current = e.nativeEvent.contentOffset.y;
	}, []);

	return (
		<Animated.View
			{...pan.sheet.panHandlers}
			onAccessibilityEscape={close}
			style={[s.sheet, { height: full, transform: [{ translateY: y }] }]}
		>
			<View
				{...pan.handle.panHandlers}
				accessible
				accessibilityRole="button"
				accessibilityLabel={snap === "half" ? t("sheet.expand") : t("sheet.collapse")}
				onAccessibilityTap={() => go(snap === "half" ? "full" : "half")}
				style={s.handleArea}
			>
				<View style={s.handle} />
			</View>
			<View style={s.body}>{children(close, onScroll, snap === "full")}</View>
		</Animated.View>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		sheet: {
			position: "absolute",
			left: 0,
			right: 0,
			bottom: 0,
			backgroundColor: c.bg,
			borderTopWidth: 1,
			borderColor: c.rule,
			borderTopLeftRadius: radius.md * 2,
			borderTopRightRadius: radius.md * 2,
			overflow: "hidden",
			zIndex: 5,
		},
		handleArea: { alignItems: "center", paddingVertical: space[3], ...(Platform.OS === "web" ? ({ cursor: "grab", touchAction: "none" } as object) : null) },
		handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: c.rule },
		body: { flex: 1 },
	});
