/** Settings kept on the device (theme, language, favourites): the browser's localStorage. */
export function load(key: string): string | null {
	try {
		return window.localStorage.getItem(key);
	} catch {
		return null; // storage unavailable (private mode, blocked cookies)
	}
}

export function save(key: string, value: string): void {
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// not persisted; the setting still applies to this visit
	}
}
