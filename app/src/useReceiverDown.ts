import { useEffect, useState } from "react";
import { fetchReceiverRead } from "./api";

const CHECK_INTERVAL_MS = 30_000;
const MAX_SILENCE_MS = 90_000; // the backend reads the receiver every 3 s

/**
 * Whether the course receiver is unavailable: the backend has not read it for MAX_SILENCE_MS.
 * The map then shows only the adsb.fi aircraft, and returns to the receiver by itself when it is back.
 */
export function useReceiverDown(): boolean {
	const [down, setDown] = useState(false);
	useEffect(() => {
		const ctrl = new AbortController();
		const check = () =>
			fetchReceiverRead(ctrl.signal)
				.then((at) => setDown(!at || Date.now() - at.getTime() > MAX_SILENCE_MS))
				.catch(() => {}); // a backend that cannot be reached is shown by the connection state
		check();
		const timer = setInterval(check, CHECK_INTERVAL_MS);
		return () => {
			ctrl.abort();
			clearInterval(timer);
		};
	}, []);
	return down;
}
