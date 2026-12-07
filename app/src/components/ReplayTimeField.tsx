/**
 * Date and time of the replay (UTC) on Android: a button that opens the system date picker and
 * then the time picker. iOS gets its picker with the iOS build; until then the jumps are used.
 */
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useMemo } from "react";
import { Platform, Pressable, StyleSheet, Text } from "react-native";
import { useT } from "../i18n";
import { font, type Palette, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";
import type { ReplayTimeFieldProps } from "./ReplayTimeField.web";

export default function ReplayTimeField({ at, min, max, onSeek }: ReplayTimeFieldProps) {
	const { c } = useTheme();
	const { t } = useT();
	const s = useMemo(() => makeStyles(c), [c]);
	if (Platform.OS !== "android") return null;

	const clamp = (v: number) => Math.min(max, Math.max(min, v));
	const pick = () =>
		DateTimePickerAndroid.open({
			mode: "date",
			value: new Date(at),
			timeZoneName: "UTC",
			minimumDate: new Date(min),
			maximumDate: new Date(max),
			onValueChange: (_, day) =>
				DateTimePickerAndroid.open({
					mode: "time",
					value: day,
					timeZoneName: "UTC",
					is24Hour: true,
					onValueChange: (__, time) => onSeek(clamp(time.getTime())),
				}),
		});

	return (
		<Pressable onPress={pick} accessibilityRole="button" accessibilityLabel={t("replay.jump")} style={s.button}>
			<Text style={s.text}>{t("replay.pick")}</Text>
		</Pressable>
	);
}

const makeStyles = (c: Palette) =>
	StyleSheet.create({
		button: { borderWidth: 1, borderColor: c.rule, borderRadius: radius.md, backgroundColor: c.surfaceSunk, paddingVertical: space[1], paddingHorizontal: space[2] },
		text: { fontFamily: font.text, fontSize: size.xs, color: c.text },
	});
