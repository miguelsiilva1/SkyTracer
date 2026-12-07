import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { Appearance, Platform } from "react-native";
import { load, save } from "./storage";
import { type Palette, palettes, type ThemeName } from "./theme";

const STORAGE_KEY = "skytracer.theme";

interface ThemeValue {
	name: ThemeName;
	c: Palette;
	setTheme: (name: ThemeName) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

const THEMES: ThemeName[] = ["light", "dark", "standard"];

function initialTheme(): ThemeName {
	const saved = load(STORAGE_KEY) as ThemeName | null;
	if (saved && THEMES.includes(saved)) return saved;
	// otherwise the system preference
	return Appearance.getColorScheme() === "light" ? "light" : "dark";
}

/** Light, dark or standard map theme, remembered on the device. */
export function ThemeProvider({ children }: { children: ReactNode }) {
	const [name, setTheme] = useState<ThemeName>(initialTheme);

	useEffect(() => {
		save(STORAGE_KEY, name);
		if (Platform.OS === "web") document.documentElement.style.colorScheme = name === "dark" ? "dark" : "light";
	}, [name]);

	const value = useMemo(() => ({ name, c: palettes[name], setTheme }), [name]);
	return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
	const value = useContext(ThemeContext);
	if (!value) throw new Error("useTheme outside ThemeProvider");
	return value;
}
