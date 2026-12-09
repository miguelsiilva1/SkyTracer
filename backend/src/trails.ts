/**
 * Recent tracks of the aircraft seen only by the adsb.fi network (US10). Their positions are never
 * stored, so a short trail is kept in memory instead: one point every 15 s at most, for the last
 * 30 minutes, dropped 5 minutes after the aircraft was last seen. The number of aircraft is capped
 * (the least recently seen goes first), which bounds the memory used.
 */
import type { AircraftState } from "./dump1090";

export interface TrackPoint {
	ts: string;
	lat: number;
	lon: number;
	altitude_ft: number | null;
	speed_kt: number | null;
	track_deg: number | null;
	on_ground: boolean;
}

const POINT_INTERVAL_MS = 15_000;
const KEEP_MS = 30 * 60_000;
const DROP_AFTER_MS = 5 * 60_000;
const MAX_AIRCRAFT = 2000; // at most 121 points each

interface Trail {
	seen: number;
	points: { at: number; point: TrackPoint }[];
}

export class Trails {
	// insertion order = least recently seen first
	private readonly trails = new Map<string, Trail>();

	/** Adds the current position of an aircraft (if it has one), at most one point every 15 s. */
	record(s: AircraftState, now: number): void {
		if (s.lat === null || s.lon === null || s.posTs === null) return;
		const trail = this.trails.get(s.hex) ?? { seen: now, points: [] };
		this.trails.delete(s.hex);
		this.trails.set(s.hex, trail);
		trail.seen = now;
		const last = trail.points.at(-1);
		if (!last || s.posTs - last.at >= POINT_INTERVAL_MS) {
			trail.points.push({
				at: s.posTs,
				point: {
					ts: new Date(s.posTs).toISOString(),
					lat: s.lat,
					lon: s.lon,
					altitude_ft: s.altitudeFt,
					speed_kt: s.speedKt,
					track_deg: s.trackDeg,
					on_ground: s.onGround,
				},
			});
		}
		while (trail.points.length && trail.points[0]!.at < now - KEEP_MS) trail.points.shift();
		if (this.trails.size > MAX_AIRCRAFT) this.trails.delete(this.trails.keys().next().value!);
	}

	/** Drops the aircraft not seen for 5 minutes. */
	prune(now: number): void {
		for (const [hex, trail] of this.trails) {
			if (trail.seen >= now - DROP_AFTER_MS) break; // the rest were seen later
			this.trails.delete(hex);
		}
	}

	/** Points since `since` (ms), oldest first; empty when the aircraft has no trail. */
	get(hex: string, since: number): TrackPoint[] {
		return (this.trails.get(hex)?.points ?? []).filter((p) => p.at > since).map((p) => p.point);
	}
}
