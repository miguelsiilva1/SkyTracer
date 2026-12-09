/**
 * Wikipedia: a representative photo of an aircraft TYPE, used only when no photo of the aircraft
 * itself is known. It is never stored as the aircraft's photo: the API returns it in a separate
 * field (`type_photo`). Images are credited to Wikipedia with a link to the article, where the
 * author and licence of the image are shown.
 */

export interface TypePhoto {
	url: string;
	credit: string;
	link: string;
}

/** Articles of the most common ICAO types; other types are found by searching their name. */
const TYPE_TITLES: Record<string, string> = {
	A318: "Airbus A318",
	A319: "Airbus A319",
	A320: "Airbus A320 family",
	A321: "Airbus A321",
	A19N: "Airbus A320neo family",
	A20N: "Airbus A320neo family",
	A21N: "Airbus A321neo",
	BCS1: "Airbus A220",
	BCS3: "Airbus A220",
	A332: "Airbus A330",
	A333: "Airbus A330",
	A338: "Airbus A330neo",
	A339: "Airbus A330neo",
	A343: "Airbus A340",
	A346: "Airbus A340",
	A359: "Airbus A350",
	A35K: "Airbus A350",
	A388: "Airbus A380",
	A400: "Airbus A400M Atlas",
	B733: "Boeing 737 Classic",
	B734: "Boeing 737 Classic",
	B735: "Boeing 737 Classic",
	B736: "Boeing 737 Next Generation",
	B737: "Boeing 737 Next Generation",
	B738: "Boeing 737 Next Generation",
	B739: "Boeing 737 Next Generation",
	B37M: "Boeing 737 MAX",
	B38M: "Boeing 737 MAX",
	B39M: "Boeing 737 MAX",
	B3XM: "Boeing 737 MAX",
	B744: "Boeing 747-400",
	B748: "Boeing 747-8",
	B752: "Boeing 757",
	B763: "Boeing 767",
	B764: "Boeing 767",
	B772: "Boeing 777",
	B77L: "Boeing 777",
	B77W: "Boeing 777",
	B773: "Boeing 777",
	B788: "Boeing 787 Dreamliner",
	B789: "Boeing 787 Dreamliner",
	B78X: "Boeing 787 Dreamliner",
	E170: "Embraer E-Jet family",
	E175: "Embraer E-Jet family",
	E190: "Embraer E-Jet family",
	E195: "Embraer E-Jet family",
	E290: "Embraer E-Jet E2 family",
	E295: "Embraer E-Jet E2 family",
	AT43: "ATR 42",
	AT45: "ATR 42",
	AT46: "ATR 42",
	AT72: "ATR 72",
	AT75: "ATR 72",
	AT76: "ATR 72",
	DH8D: "De Havilland Canada Dash 8",
	CRJ2: "Bombardier CRJ100/200",
	CRJ7: "Bombardier CRJ700 series",
	CRJ9: "Bombardier CRJ700 series",
	CRJX: "Bombardier CRJ700 series",
	C130: "Lockheed C-130 Hercules",
	C172: "Cessna 172",
	PC12: "Pilatus PC-12",
};

export const ICAO_TYPE = /^[A-Z0-9]{2,4}$/;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);

/** The value when it is an absolute https URL (external data never reaches the app otherwise). */
export function httpsUrl(v: unknown): string | null {
	if (typeof v !== "string") return null;
	try {
		return new URL(v).protocol === "https:" ? v : null;
	} catch {
		return null;
	}
}

/**
 * The request that finds the photo of a type: the article summary when the article is known,
 * otherwise a search by name (letters, digits, spaces and `-./` only, at most 60 characters).
 */
export function typeRequest(base: string, icaoType: string, name: string | null): { url: string; search: boolean } | null {
	if (!ICAO_TYPE.test(icaoType)) return null;
	const title = TYPE_TITLES[icaoType];
	if (title) return { url: `${base}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`, search: false };
	const text = (name ?? "").replace(/[^A-Za-z0-9 .\-/]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
	if (!manufacturerWord(text)) return null;
	const params = new URLSearchParams({
		action: "query",
		format: "json",
		formatversion: "2",
		generator: "search",
		gsrsearch: `${text} aircraft`,
		gsrnamespace: "0",
		gsrlimit: "1",
		prop: "pageimages|info",
		piprop: "thumbnail",
		pithumbsize: "640",
		inprop: "url",
	});
	return { url: `${base}/w/api.php?${params}`, search: true };
}

/** First word of at least three letters of a name (the manufacturer, e.g. "Airbus" in "AIRBUS A-320"). */
function manufacturerWord(name: string): string | null {
	return name.split(" ").find((w) => /^[A-Za-z]{3,}$/.test(w))?.toLowerCase() ?? null;
}

/** Photo of a REST page summary; disambiguation pages and pages without an image give null. */
export function parseSummary(payload: unknown): TypePhoto | null {
	const p = obj(payload);
	if (!p || p.type === "disambiguation") return null;
	const url = httpsUrl(obj(p.thumbnail)?.source);
	const link = httpsUrl(obj(obj(p.content_urls)?.desktop)?.page);
	return url && link ? { url, credit: "Wikipedia", link } : null;
}

/**
 * Photo of the first search result, accepted only when its title names the manufacturer, so an
 * unrelated article found by a vague name is not shown as the aircraft.
 */
export function parseSearch(payload: unknown, name: string | null): TypePhoto | null {
	const pages = obj(obj(payload)?.query)?.pages;
	const page = Array.isArray(pages) ? obj(pages[0]) : null;
	const word = manufacturerWord((name ?? "").replace(/[^A-Za-z0-9 ]/g, " "));
	if (!page || !word || typeof page.title !== "string" || !page.title.toLowerCase().includes(word)) return null;
	const url = httpsUrl(obj(page.thumbnail)?.source);
	const link = httpsUrl(page.fullurl);
	return url && link ? { url, credit: "Wikipedia", link } : null;
}
