// ============================================
// The GM's own view of the map: device settings, offered in the View menu
// under the eye (Mistwarden: and markers and lighting in the Grid card too),
// that change only the GM's screen. They apply while looking through
// nobody; looking through someone shows what that player is sent.
//
// Markers: the wall and window lines, wall endpoints and light icons. Off
// unless turned on, so the picture shows through; the doors stay, as the GM
// opens them by clicking, and a wall or light tool shows its markers
// whatever this says.
//
// Lighting preview: the map as its lights fall on it, dimmed where nothing
// lights it, without looking through any token (Mistwarden: the fog tint is
// its own switch). Nothing is recorded as explored (MapCanvas).
//
// Fog tint (Mistwarden): the tint over what fog hides from players; on
// unless turned off. The fog tool shows it whatever this says.
//
// Hidden tokens (Mistwarden): tokens hidden from players, drawn faded; on
// unless turned off. Off, they are neither drawn nor picked by a click.
// ============================================

import { optionalStorage } from '@/utils/optionalStorage';

export const GM_MARKERS_KEY = 'mistwarden.gmMarkers';
export const GM_LIGHTING_PREVIEW_KEY = 'mistwarden.gmLightingPreview';
export const GM_FOG_TINT_KEY = 'mistwarden.gmFogTint';
export const GM_HIDDEN_TOKENS_KEY = 'mistwarden.gmHiddenTokens';
/** Sent when any of these choices changes, so the map redraws without a reload. */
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

/** This device's choice; the tint shows unless it was turned off. */
export const gmFogTint = (): boolean => optionalStorage.getItem(GM_FOG_TINT_KEY) !== 'off';

export function setGmFogTint(on: boolean): void {
  optionalStorage.setItem(GM_FOG_TINT_KEY, on ? 'on' : 'off');
  window.dispatchEvent(new Event(GM_VIEW_EVENT));
}

/** This device's choice; hidden tokens show unless it was turned off. */
export const gmHiddenTokensShown = (): boolean => optionalStorage.getItem(GM_HIDDEN_TOKENS_KEY) !== 'off';

export function setGmHiddenTokensShown(on: boolean): void {
  optionalStorage.setItem(GM_HIDDEN_TOKENS_KEY, on ? 'on' : 'off');
  window.dispatchEvent(new Event(GM_VIEW_EVENT));
}
