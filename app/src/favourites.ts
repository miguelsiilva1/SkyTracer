/**
 * Favourites (US19) and their alerts (US13). A favourite is an aircraft (its ICAO address, so the
 * same airframe on any flight) or a flight (its callsign, so the same route whichever aircraft
 * flies it). A favourite with its alert on fires once when it appears and fires again only after
 * it has disappeared. Favourites are kept on the device.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import type { LiveAircraft } from "./types";
import { load, save } from "./storage";

export type FavouriteKind = "aircraft" | "flight";

export interface Favourite {
	kind: FavouriteKind;
	id: string; // ICAO address in lower case (aircraft) or callsign in upper case (flight)
	name: string; // registration or callsign, as shown in the list
	detail: string; // aircraft type or route when saved
	alert: boolean;
}

interface FavouriteSettings {
	list: Favourite[];
	notify: boolean; // alerts also as browser notifications
}

export interface Alert {
	id: number;
	hex: string;
	label: string;
	kind: FavouriteKind;
	name: string;
	at: Date;
}

const DEFAULTS: FavouriteSettings = { list: [], notify: false };
const STORAGE_KEY = "skytracer.favourites";
const MAX_SHOWN = 4;
const MAX_FAVOURITES = 20; // the server takes up to 20 identifiers to send from anywhere

const callsignOf = (a: LiveAircraft) => a.callsign?.trim().toUpperCase() || null;
const keyOf = (f: Pick<Favourite, "kind" | "id">) => `${f.kind}:${f.id}`;

function loadSettings(): FavouriteSettings {
	try {
		const saved = JSON.parse(load(STORAGE_KEY) ?? "null") as Partial<FavouriteSettings> | null;
		return saved ? { list: Array.isArray(saved.list) ? saved.list : [], notify: saved.notify === true } : DEFAULTS;
	} catch {
		return DEFAULTS;
	}
}

/** The favourite of this kind that an aircraft would be saved as (null: a flight without callsign). */
function favouriteOf(a: LiveAircraft, kind: FavouriteKind): Favourite | null {
	if (kind === "aircraft") {
		return { kind, id: a.hex, name: a.registration ?? a.hex.toUpperCase(), detail: a.type_name ?? a.icao_type ?? "", alert: false };
	}
	const callsign = callsignOf(a);
	if (!callsign) return null;
	const route = [a.origin_iata ?? a.origin_icao, a.dest_iata ?? a.dest_icao].filter(Boolean).join(" → ");
	return { kind, id: callsign, name: callsign, detail: route, alert: false };
}

export function matches(f: Favourite, a: LiveAircraft): boolean {
	return f.kind === "aircraft" ? a.hex === f.id : callsignOf(a) === f.id;
}

/** `describe` gives the text of a browser notification, in the interface language. */
export function useFavourites(aircraft: LiveAircraft[], enabled: boolean, describe: (alert: Alert) => string) {
	const [settings, setSettingsState] = useState<FavouriteSettings>(loadSettings);
	const [alerts, setAlerts] = useState<Alert[]>([]);
	const active = useRef(new Set<string>()); // favourites that already fired and are still received
	const nextId = useRef(1);

	const update = useCallback((change: (s: FavouriteSettings) => FavouriteSettings) => {
		setSettingsState((s) => {
			const next = change(s);
			save(STORAGE_KEY, JSON.stringify(next));
			return next;
		});
	}, []);

	const isSaved = useCallback(
		(a: LiveAircraft, kind: FavouriteKind) => settings.list.some((f) => f.kind === kind && matches(f, a)),
		[settings.list],
	);

	/** Saves the aircraft as a favourite of this kind (up to 20), or removes it when already saved. */
	const toggle = useCallback(
		(a: LiveAircraft, kind: FavouriteKind) => {
			const fav = favouriteOf(a, kind);
			if (!fav) return;
			update((s) => {
				const saved = s.list.some((f) => keyOf(f) === keyOf(fav));
				if (!saved && s.list.length >= MAX_FAVOURITES) return s;
				return { ...s, list: saved ? s.list.filter((f) => keyOf(f) !== keyOf(fav)) : [...s.list, fav] };
			});
		},
		[update],
	);

	const remove = useCallback((fav: Favourite) => update((s) => ({ ...s, list: s.list.filter((f) => keyOf(f) !== keyOf(fav)) })), [update]);
	const setAlert = useCallback(
		(fav: Favourite, alert: boolean) => update((s) => ({ ...s, list: s.list.map((f) => (keyOf(f) === keyOf(fav) ? { ...f, alert } : f)) })),
		[update],
	);
	const setNotify = useCallback((notify: boolean) => update((s) => ({ ...s, notify })), [update]);

	// each favourite with the aircraft that matches it now, if any
	const entries = useMemo(
		() => settings.list.map((fav) => ({ fav, aircraft: aircraft.find((a) => matches(fav, a)) })),
		[settings.list, aircraft],
	);

	// identifiers the server also sends from anywhere, not only from the area shown
	const watch = useMemo(() => settings.list.map((f) => f.id.toUpperCase()), [settings.list]);

	useEffect(() => {
		if (!enabled) return;
		const received = new Set<string>();
		const fired: Alert[] = [];
		for (const { fav, aircraft: a } of entries) {
			if (!fav.alert || !a) continue;
			received.add(keyOf(fav));
			if (active.current.has(keyOf(fav))) continue;
			fired.push({
				id: nextId.current++,
				hex: a.hex,
				label: a.callsign ?? a.registration ?? a.hex.toUpperCase(),
				kind: fav.kind,
				name: fav.name,
				at: new Date(),
			});
		}
		active.current = received; // a favourite that disappears can fire again when it comes back
		if (!fired.length) return;
		setAlerts((list) => [...fired, ...list].slice(0, MAX_SHOWN));
		if (settings.notify && Platform.OS === "web" && "Notification" in window && Notification.permission === "granted") {
			for (const f of fired) new Notification(`SkyTracer: ${f.label}`, { body: describe(f), tag: f.hex });
		}
	}, [entries, settings.notify, enabled, describe]);

	const dismiss = useCallback((id: number) => setAlerts((list) => list.filter((a) => a.id !== id)), []);

	return { entries, watch, notify: settings.notify, isSaved, toggle, remove, setAlert, setNotify, alerts, dismiss };
}

export type Favourites = ReturnType<typeof useFavourites>;
