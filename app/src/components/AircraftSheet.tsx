/**
 * Bottom sheet for the aircraft panel on narrow screens. It opens half way, so the map stays
 * visible above it. Swiping up anywhere on it opens it fully; swiping down (once the panel is
 * scrolled to the top) brings it back half way or closes it; a tap on the handle switches between
 * the two heights. Every change is animated, closing included.
 */
import { type ComponentRef, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, type PanResponderGestureState, Platform, StyleSheet, View } from "react-native";
import { useT } from "../i18n";
import { type Palette, radius, space } from "../theme";
import { useTheme } from "../ThemeContext";

type Snap = "half" | "full";
const HALF = 0.5; // of the area under the top bar
const MAP_STRIP = 56; // map left visible above a fully open sheet, so its handle is never hidden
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

/** Measures the area under the top bar and only then draws the sheet, sized to it. */
export default function AircraftSheet(props: Props) {
	const [area, setArea] = useState(0);
	return (
		<View style={StyleSheet.absoluteFill} pointerEvents="box-none" onLayout={(e) => setArea(e.nativeEvent.layout.height)}>
			{area ? <Sheet {...props} area={area} /> : null}
		</View>
	);
}

function Sheet({ onClose, children, area }: Props & { area: number }) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const full = Math.max(area - MAP_STRIP, area * HALF);
	const half = area * HALF;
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

	useEffect(() => go(current.current), [go]); // opens, and follows rotations and resizes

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
				const from = current.current;
				// a quick swipe moves one step (full → half → closed); a slow drag settles on the nearest height
				if (g.vy > 0.8) return from === "full" && shown > half * 0.6 ? go("half") : close();
				if (g.vy < -0.5) return go("full");
				if (shown < half * 0.6) close();
				else go(shown > (half + full) / 2 ? "full" : "half");
			},
			onPanResponderTerminationRequest: () => false,
			// the browser took the gesture over: settle on the nearest height
			onPanResponderTerminate: () => go(current.current),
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

	// mobile browsers start their own scroll (or the iOS bounce) on the same touch, and then cancel
	// it for the sheet; when the sheet should move instead, the browser scroll is prevented
	const content = useRef<ComponentRef<typeof View>>(null);
	useEffect(() => {
		const node = content.current as unknown as HTMLElement | null; // a DOM element on the web
		if (Platform.OS !== "web" || !node) return;
		let startY = 0;
		const touchStart = (e: TouchEvent) => (startY = e.touches[0]?.clientY ?? 0);
		const touchMove = (e: TouchEvent) => {
			const dy = (e.touches[0]?.clientY ?? startY) - startY;
			if (current.current === "half" || (dy > 0 && scrollTop.current <= 0)) e.preventDefault();
		};
		node.addEventListener("touchstart", touchStart, { passive: true });
		node.addEventListener("touchmove", touchMove, { passive: false });
		return () => {
			node.removeEventListener("touchstart", touchStart);
			node.removeEventListener("touchmove", touchMove);
		};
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
			<View ref={content} style={s.body}>
				{children(close, onScroll, snap === "full")}
			</View>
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
