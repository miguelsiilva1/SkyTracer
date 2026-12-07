/** Date and time of the replay (UTC) on the web: the browser's date and time field. */
import { createElement } from "react";
import { useT } from "../i18n";
import { font, radius, size, space } from "../theme";
import { useTheme } from "../ThemeContext";

export interface ReplayTimeFieldProps {
	at: number;
	min: number;
	max: number;
	onSeek: (t: number) => void;
}

export default function ReplayTimeField({ at, min, max, onSeek }: ReplayTimeFieldProps) {
	const { c } = useTheme();
	const { t } = useT();
	return createElement("input", {
		type: "datetime-local",
		"aria-label": t("replay.jump"),
		value: new Date(at).toISOString().slice(0, 16),
		min: new Date(min).toISOString().slice(0, 16),
		max: new Date(max).toISOString().slice(0, 16),
		onChange: (e: { target: { value: string } }) => {
			const v = Date.parse(`${e.target.value}Z`);
			if (Number.isFinite(v)) onSeek(v);
		},
		style: {
			fontFamily: font.text,
			fontSize: size.xs,
			color: c.text,
			background: c.surfaceSunk,
			border: `1px solid ${c.rule}`,
			borderRadius: radius.md,
			padding: `${space[1]}px ${space[2]}px`,
			colorScheme: "light dark",
		},
	});
}
