/**
 * Favourites (US19): the list in the title block, and the alerts (US13) shown over the map when a
 * favourite with its bell on appears. Choosing a favourite that is received, or an alert, centres
 * the map on the aircraft and opens its panel.
 */
import { useCallback, useMemo } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { Alert, Favourites } from "../favourites";
import { useT } from "../i18n";
import { floating, font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import type { LiveAircraft } from "../types";

const notifications = () => Platform.OS === "web" && typeof window !== "undefined" && "Notification" in window;

/** Text of an alert, also used for browser notifications. */
export function useDescribeAlert() {
	const { t } = useT();
	return useCallback((a: Alert) => t(a.kind === "aircraft" ? "alert.aircraft" : "alert.flight", { name: a.name }), [t]);
}

/** A small bell drawn with views: filled when the alert is on, outlined when off. */
function Bell({ on, c }: { on: boolean; c: Palette }) {
	const colour = on ? c.blue : c.textMuted;
	return (
		<View style={{ alignItems: "center" }}>
			<View
				style={{
					width: 10,
					height: 10,
					borderTopLeftRadius: 5,
					borderTopRightRadius: 5,
					borderWidth: 1.5,
					borderBottomWidth: 0,
					borderColor: colour,
					backgroundColor: on ? colour : "transparent",
				}}
			/>
			<View style={{ width: 14, height: 1.5, backgroundColor: colour }} />
			<View style={{ width: 4, height: 2, marginTop: 1, borderRadius: 1, backgroundColor: colour }} />
		</View>
	);
}

export function FavouriteControls({ favourites: f, onPick }: { favourites: Favourites; onPick: (aircraft: LiveAircraft) => void }) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);

	const toggleNotify = async () => {
		if (f.notify || !notifications()) return f.setNotify(false);
		const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
		f.setNotify(permission === "granted");
	};

	return (
		<View style={s.wrap}>
			{f.entries.length ? (
				<View accessibilityRole="list">
					{f.entries.map(({ fav, aircraft: a }) => {
						let status = t("fav.unseen");
						if (a?.on_ground) status = t("fav.ground");
						else if (a) status = a.altitude_ft === null ? t("fav.received") : t("fav.air", { alt: a.altitude_ft.toLocaleString("en-GB") });
						return (
							<View key={`${fav.kind}:${fav.id}`} style={s.item}>
								<Pressable
									onPress={a ? () => onPick(a) : undefined}
									disabled={!a}
									accessibilityRole="button"
									accessibilityState={{ disabled: !a }}
									style={s.itemBody}
								>
									<Text style={s.itemTitle} numberOfLines={1}>
										{fav.name}
										<Text style={s.itemKind}>  {t(fav.kind === "aircraft" ? "fav.kind.aircraft" : "fav.kind.flight")}</Text>
									</Text>
									{fav.detail ? (
										<Text style={s.itemDetail} numberOfLines={1}>
											{fav.detail}
										</Text>
									) : null}
									<View style={s.status}>
										<View style={[s.dot, { backgroundColor: a ? c.blue : c.rule }]} />
										<Text style={[s.statusText, !a && s.muted]}>{status}</Text>
									</View>
								</Pressable>
								<Pressable
									onPress={() => f.setAlert(fav, !fav.alert)}
									accessibilityRole="switch"
									accessibilityState={{ checked: fav.alert }}
									accessibilityLabel={t("fav.alert", { name: fav.name })}
									style={s.icon}
								>
									<Bell on={fav.alert} c={c} />
								</Pressable>
								<Pressable onPress={() => f.remove(fav)} accessibilityRole="button" accessibilityLabel={t("fav.remove", { name: fav.name })} style={s.icon}>
									<Text style={s.remove}>✕</Text>
								</Pressable>
							</View>
						);
					})}
				</View>
			) : (
				<Text style={s.note}>{t("fav.empty")}</Text>
			)}
			{f.entries.length ? <Text style={s.note}>{t("fav.hint")}</Text> : null}
			{notifications() ? (
				<Pressable onPress={toggleNotify} accessibilityRole="checkbox" accessibilityState={{ checked: f.notify }} style={s.toggle}>
					<View style={[s.box, f.notify && s.boxOn]}>{f.notify ? <Text style={s.tick}>✓</Text> : null}</View>
					<Text style={s.toggleText}>{t("fav.notify")}</Text>
				</Pressable>
			) : null}
		</View>
	);
}

export function AlertToasts({ alerts, onPick, onDismiss, compact }: { alerts: Alert[]; onPick: (hex: string) => void; onDismiss: (id: number) => void; compact: boolean }) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	const describe = useDescribeAlert();
	if (!alerts.length) return null;
	return (
		<View style={[s.toasts, compact ? s.toastsCompact : s.toastsWide]} accessibilityLiveRegion="assertive">
			{alerts.map((a) => (
				<View key={a.id} style={s.toast}>
					<Pressable onPress={() => onPick(a.hex)} accessibilityRole="button" style={s.toastBody}>
						<Text style={s.toastTitle}>
							{a.label} <Text style={s.toastTime}>{a.at.toISOString().slice(11, 16)} UTC</Text>
						</Text>
						<Text style={s.toastText}>{describe(a)}</Text>
					</Pressable>
					<Pressable onPress={() => onDismiss(a.id)} accessibilityRole="button" accessibilityLabel={t("alert.dismiss")} style={s.toastClose}>
						<Text style={s.remove}>✕</Text>
					</Pressable>
				</View>
			))}
		</View>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		wrap: { gap: space[3] },
		item: { flexDirection: "row", alignItems: "center", gap: space[1], paddingVertical: space[2], borderBottomWidth: 1, borderBottomColor: c.rule },
		itemBody: { flex: 1, gap: 2 },
		itemTitle: { fontFamily: font.code, fontSize: size.sm, fontWeight: "700", color: c.text },
		itemKind: { fontFamily: font.text, fontSize: size.xs, fontWeight: "400", color: c.textMuted },
		itemDetail: { fontFamily: font.code, fontSize: size.xs, color: c.textMuted },
		status: { flexDirection: "row", alignItems: "center", gap: space[1] },
		dot: { width: 6, height: 6, borderRadius: 3 },
		statusText: { fontFamily: font.text, fontSize: size.xs, color: c.text },
		muted: { color: c.textMuted },
		icon: { width: 32, height: 32, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
		remove: { fontSize: size.xs, color: c.textMuted },
		toggle: { flexDirection: "row", alignItems: "center", gap: space[2], paddingVertical: 2 },
		box: { width: 14, height: 14, borderWidth: 1, borderColor: c.textMuted, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
		boxOn: { backgroundColor: c.text, borderColor: c.text },
		tick: { fontSize: 10, lineHeight: 12, color: c.surface, fontWeight: "700" },
		toggleText: { fontFamily: font.text, fontSize: size.xs, color: c.text },
		note: { fontFamily: font.text, fontSize: size.xs, color: c.textMuted },
		toasts: { position: "absolute", gap: space[2] },
		toastsWide: { top: space[4], right: space[4], width: 300 },
		toastsCompact: { bottom: space[6] + space[2], left: space[2], right: space[2] },
		toast: {
			flexDirection: "row",
			backgroundColor: c.surface,
			borderLeftWidth: 4,
			borderLeftColor: c.blue,
			borderRadius: radius.md,
			...floating,
		},
		toastBody: { flex: 1, paddingVertical: space[2], paddingHorizontal: space[3], gap: 2 },
		toastTitle: { fontFamily: font.code, fontSize: size.sm, fontWeight: "700", color: c.text },
		toastTime: { fontFamily: font.text, fontSize: size.xs, fontWeight: "400", color: c.textMuted },
		toastText: { fontFamily: font.text, fontSize: size.xs, color: c.text },
		toastClose: { paddingHorizontal: space[3], justifyContent: "center" },
	});
