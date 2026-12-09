/**
 * Weather layer drawing for the web map: the colour field painted into an image, and the wind
 * particles animated on a canvas that covers the area shown. Both are placed on the map in
 * geographic corners, so rows of pixels are spaced in Web Mercator, as the map is.
 */
import type { Map as MapLibre } from "maplibre-gl";
import type { WeatherGrid } from "../types";
import { colourOf, sample, windComponents, WX_FIELD, WX_STOPS, type WxQuantity } from "../weatherLayer";

export type Corners = [[number, number], [number, number], [number, number], [number, number]];

const RAD = Math.PI / 180;
const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const latOf = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RAD;

/** A transparent pixel: the image of the field before there is data. */
export const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
export const NOWHERE: Corners = [[0, 0.001], [0.001, 0.001], [0.001, 0], [0, 0]];

const corners = (w: number, s: number, e: number, n: number): Corners => [[w, n], [e, n], [e, s], [w, s]];

/** Colours of each quantity in 256 steps over its scale (RGBA), computed once instead of for every pixel. */
const tables = new Map<WxQuantity, { min: number; span: number; rgba: Uint8ClampedArray }>();
function tableOf(q: WxQuantity) {
	let t = tables.get(q);
	if (!t) {
		const stops = WX_STOPS[q];
		const min = stops[0]![0];
		const span = stops[stops.length - 1]![0] - min;
		const rgba = new Uint8ClampedArray(256 * 4);
		for (let i = 0; i < 256; i++) rgba.set(colourOf(q, min + (span * i) / 255), i * 4);
		t = { min, span, rgba };
		tables.set(q, t);
	}
	return t;
}

/** The field of one quantity as an image (data URL) and its corners; values between grid points are interpolated. */
export function paintField(g: WeatherGrid, q: WxQuantity): { url: string; coordinates: Corners } {
	const values = g[WX_FIELD[q]];
	const east = g.west + (g.nx - 1) * g.step;
	const north = g.south + (g.ny - 1) * g.step;
	const width = Math.min(512, Math.max(64, g.nx * 24));
	const height = Math.min(512, Math.max(64, g.ny * 24));
	const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
	ctx.canvas.width = width;
	ctx.canvas.height = height;
	const img = ctx.createImageData(width, height);
	const { min, span, rgba } = tableOf(q);
	const top = mercY(north);
	const bottom = mercY(g.south);
	for (let y = 0; y < height; y++) {
		const lat = latOf(top - ((y + 0.5) / height) * (top - bottom));
		for (let x = 0; x < width; x++) {
			const v = sample(g, values, g.west + ((x + 0.5) / width) * (east - g.west), lat);
			if (v === null) continue;
			const i = Math.max(0, Math.min(255, Math.round(((v - min) / span) * 255))) * 4;
			const k = (y * width + x) * 4;
			img.data[k] = rgba[i]!;
			img.data[k + 1] = rgba[i + 1]!;
			img.data[k + 2] = rgba[i + 2]!;
			img.data[k + 3] = rgba[i + 3]!;
		}
	}
	ctx.putImageData(img, 0, 0);
	return { url: ctx.canvas.toDataURL(), coordinates: corners(g.west, g.south, east, north) };
}

const SPEED = 0.14; // pixels per drawing for each knot (at FPS drawings a second)
/** Drawings a second: enough for smooth trails, half the map repaints of following the screen. */
const FPS = 30;
const TRAIL_FADE = 0.85; // share of a trail kept from one drawing to the next
const PIXELS_PER_PARTICLE = 700;
const MAX_PARTICLES = 3500;

interface Particle {
	x: number;
	y: number;
	age: number;
	life: number;
}

/**
 * Particles carried by the wind over the area shown, leaving short fading trails (as on wind maps).
 * They move at a speed on the screen proportional to the wind, whatever the zoom.
 */
export class WindParticles {
	readonly canvas = document.createElement("canvas");
	private readonly ctx = this.canvas.getContext("2d") as CanvasRenderingContext2D;
	private grid: WeatherGrid | null = null;
	private wind: { u: (number | null)[]; v: (number | null)[] } | null = null;
	private area: [number, number, number, number] | null = null; // west, south, east, north
	private particles: Particle[] = [];
	private frame = 0;
	private drawing = false;
	private drawnAt = 0;
	colour = "#FFFFFF";
	/** Called after each drawing, so the map copies the canvas and repaints only then. */
	onFrame: (() => void) | null = null;

	setGrid(g: WeatherGrid | null) {
		this.grid = g;
		this.wind = g ? windComponents(g) : null;
	}

	/** Places the canvas over the area shown and starts the particles anew; returns its corners. */
	fit(m: MapLibre): Corners {
		const b = m.getBounds();
		const el = m.getCanvas();
		this.canvas.width = Math.max(1, el.clientWidth);
		this.canvas.height = Math.max(1, el.clientHeight);
		this.area = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
		const n = Math.min(MAX_PARTICLES, Math.round((this.canvas.width * this.canvas.height) / PIXELS_PER_PARTICLE));
		this.particles = Array.from({ length: n }, () => this.spawn({ x: 0, y: 0, age: 0, life: 0 }, true));
		return corners(...this.area);
	}

	/** Draws while the map is still; the trails are cleared when it moves. */
	start() {
		this.drawing = true;
		if (!this.frame) this.frame = requestAnimationFrame(this.step);
	}

	stop() {
		this.drawing = false;
		cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
		this.onFrame?.();
	}

	private spawn(p: Particle, anyAge = false): Particle {
		p.x = Math.random() * this.canvas.width;
		p.y = Math.random() * this.canvas.height;
		p.life = 20 + Math.random() * 30; // drawings
		p.age = anyAge ? Math.random() * p.life : 0;
		return p;
	}

	private readonly step = (now: number) => {
		this.frame = this.drawing ? requestAnimationFrame(this.step) : 0;
		// at most FPS drawings a second: each one makes the whole map repaint
		if (now - this.drawnAt < 1000 / FPS - 2) return;
		this.drawnAt = now;
		const { ctx, canvas, grid, wind, area } = this;
		if (!grid || !wind || !area) return;
		const [west, south, east, north] = area;
		const top = mercY(north);
		const bottom = mercY(south);
		const w = canvas.width;
		const h = canvas.height;

		ctx.globalCompositeOperation = "destination-in";
		ctx.fillStyle = `rgba(0, 0, 0, ${TRAIL_FADE})`;
		ctx.fillRect(0, 0, w, h);
		ctx.globalCompositeOperation = "source-over";
		ctx.strokeStyle = this.colour;
		ctx.lineWidth = 1.2;
		ctx.beginPath();
		for (const p of this.particles) {
			if (++p.age > p.life) {
				this.spawn(p);
				continue;
			}
			const lon = west + (p.x / w) * (east - west);
			const lat = latOf(top - (p.y / h) * (top - bottom));
			const u = sample(grid, wind.u, lon, lat);
			const v = sample(grid, wind.v, lon, lat);
			if (u === null || v === null) {
				this.spawn(p);
				continue;
			}
			const x = p.x + u * SPEED;
			const y = p.y - v * SPEED;
			if (x < 0 || y < 0 || x > w || y > h) {
				this.spawn(p);
				continue;
			}
			ctx.moveTo(p.x, p.y);
			ctx.lineTo(x, y);
			p.x = x;
			p.y = y;
		}
		ctx.stroke();
		this.onFrame?.();
	};
}
