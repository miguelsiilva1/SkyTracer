import Storage from "expo-sqlite/kv-store";

/**
 * Settings kept on the device (theme, language, favourites). On Android and iOS a small key-value
 * store in SQLite, read synchronously so the first render already uses the saved settings.
 */
export function load(key: string): string | null {
	try {
		return Storage.getItemSync(key);
	} catch {
		return null;
	}
}

export function save(key: string, value: string): void {
	try {
		Storage.setItemSync(key, value);
	} catch {
		// not persisted; the setting still applies until the app closes
	}
}
