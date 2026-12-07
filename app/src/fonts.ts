import { B612_400Regular } from "@expo-google-fonts/b612";
import { B612Mono_400Regular } from "@expo-google-fonts/b612-mono";
import { useFonts } from "expo-font";

/** Loads B612 and B612 Mono on Android and iOS under the names used by `font` in the theme. */
export function useAppFonts(): boolean {
	const [loaded, error] = useFonts({ B612: B612_400Regular, "B612 Mono": B612Mono_400Regular });
	return loaded || error !== null; // without the fonts the app still opens, in the system font
}
