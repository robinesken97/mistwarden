// ============================================
// The GM's own view of the map: two device settings, offered in the Grid
// card, that change only the GM's screen.
//
// Markers: the wall and window lines, wall endpoints and light icons. Off
// unless turned on, so the picture shows through; the doors stay, as the GM
// opens them by clicking, and a wall or light tool shows its markers
// whatever this says.
//
// Lighting preview: the map as its lights fall on it, dimmed where nothing
// lights it, without the hidden-fog tint and without looking through any
// token. Nothing is recorded as explored (MapCanvas).
// ============================================

import { optionalStorage } from '@/utils/optionalStorage';

export const GM_MARKERS_KEY = 'mistwarden.gmMarkers';
export const GM_LIGHTING_PREVIEW_KEY = 'mistwarden.gmLightingPreview';
/** Sent when either choice changes, so the map redraws without a reload. */
export const GM_VIEW_EVENT = 'mistwarden:gmview';

/** This device's choice; markers hidden unless it was turned on. */
export const gmMarkersShown = (): boolean => optionalStorage.getItem(GM_MARKERS_KEY) === 'on';

export function setGmMarkersShown(on: boolean): void {
  optionalStorage.setItem(GM_MARKERS_KEY, on ? 'on' : 'off');
  window.dispatchEvent(new Event(GM_VIEW_EVENT));
}

/** This device's choice; off unless it was turned on. */
export const gmLightingPreview = (): boolean => optionalStorage.getItem(GM_LIGHTING_PREVIEW_KEY) === 'on';

export function setGmLightingPreview(on: boolean): void {
  optionalStorage.setItem(GM_LIGHTING_PREVIEW_KEY, on ? 'on' : 'off');
  window.dispatchEvent(new Event(GM_VIEW_EVENT));
}
