/**
 * 3D view (US16) on Android and iOS: CesiumJS only runs in a browser, so the mobile app opens the
 * web app's 3D view of the same aircraft.
 */
import { useEffect } from "react";
import { Linking } from "react-native";
import { SITE_URL } from "../config";
import type { LiveAircraft, TrackPoint } from "../types";

export interface View3DProps {
	hex: string;
	aircraft: LiveAircraft[];
	track: TrackPoint[];
	onClose: () => void;
	onPick?: (hex: string | null) => void;
	compact?: boolean;
}

export default function View3D({ hex, onClose }: View3DProps) {
	useEffect(() => {
		Linking.openURL(`${SITE_URL}?view3d=${encodeURIComponent(hex)}`).catch(() => {});
		onClose();
	}, [hex, onClose]);
	return null;
}
