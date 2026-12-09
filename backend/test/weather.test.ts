import { describe, expect, it } from "vitest";
import { parseMetars } from "../src/weather";

const porto = {
	icaoId: "LPPR",
	obsTime: 1796806800,
	wdir: "VRB",
	wspd: 2,
	visib: "6+",
	temp: 7,
	dewp: 4,
	altim: 1031,
	rawOb: "METAR LPPR 090900Z VRB02KT CAVOK 07/04 Q1031",
	lat: 41.235,
	lon: -8.684,
	name: "Porto/Cameriro Arpt, PT, PT",
	cover: "CAVOK",
	clouds: [],
	fltCat: "VFR",
};

describe("parseMetars", () => {
	it("decodes wind, visibility, clouds and the observation time", () => {
		const [m] = parseMetars([porto]);
		expect(m).toMatchObject({
			station: "LPPR",
			name: "Porto",
			observed: "2026-12-09T09:00:00.000Z",
			wind_dir_deg: null,
			wind_variable: true,
			wind_speed_kt: 2,
			visibility_km: 10,
			visibility_more: true,
			cavok: true,
			clouds: [],
			temp_c: 7,
			qnh_hpa: 1031,
			category: "VFR",
		});
	});

	it("converts visibility from statute miles and keeps only real cloud layers", () => {
		const [m] = parseMetars([
			{ ...porto, wdir: 240, wgst: 28, visib: 3, cover: "BKN", clouds: [{ cover: "SCT", base: 1200 }, { cover: "BKN", base: 2500 }, { cover: "CLR" }], rawOb: "METAR LPPR 091000Z 24015G28KT 4800 SCT012 BKN025 Q1012", fltCat: "MVFR" },
		]);
		expect(m).toMatchObject({ wind_dir_deg: 240, wind_variable: false, wind_gust_kt: 28, visibility_km: 4.8, visibility_more: false, cavok: false });
		expect(m!.clouds).toEqual([{ cover: "SCT", base_ft: 1200 }, { cover: "BKN", base_ft: 2500 }]);
	});

	it("leaves out malformed entries", () => {
		expect(parseMetars([{ ...porto, icaoId: "lppr; drop" }, { ...porto, lat: null }, null, porto])).toHaveLength(1);
		expect(parseMetars({ error: "x" })).toEqual([]);
	});
});
