import { useEffect, useState } from "react";
import { fetchCoverage } from "./api";
import type { Coverage } from "./types";

export interface CoverageSettings {
	show: boolean;
	band: number | null; // altitude band; null for all
}

/** Receiver coverage (US17), loaded only while it is shown and again when the band changes. */
export function useCoverage({ show, band }: CoverageSettings) {
	const [data, setData] = useState<Coverage | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState(false);
	useEffect(() => {
		if (!show) return;
		const ctrl = new AbortController();
		setLoading(true);
		setError(false);
		fetchCoverage(band, ctrl.signal)
			.then(setData)
			.catch(() => !ctrl.signal.aborted && setError(true))
			.finally(() => !ctrl.signal.aborted && setLoading(false));
		return () => ctrl.abort();
	}, [show, band]);
	// data of another band is never shown
	return { data: show && data?.band === band ? data : null, loading, error };
}
