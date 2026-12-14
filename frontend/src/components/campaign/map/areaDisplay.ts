// Added for Mistwarden on 2026-12-14.
// ============================================
// Which placed areas this device draws (Display on this device › Show on
// map, page p04): auras (an area that follows a token), the other zones and
// spell areas, their names, and the dots on a token for each area it stands
// in. Only the drawing: what an area does to the creatures in it is the
// server's and goes on. Kept per device (localStorage), as areaAnimation.ts.
// ============================================

import { optionalStorage } from '@/utils/optionalStorage';

export interface AreaShow {
  auras: boolean;
  zones: boolean;
  names: boolean;
  dots: boolean;
}

export const AREA_SHOW_KEY = 'mistwarden.areaShow';
/** Sent when this device's choice changes, so the map redraws without a reload. */
export const AREA_SHOW_EVENT = 'mistwarden:areashow';

const ALL_SHOWN: AreaShow = { auras: true, zones: true, names: true, dots: true };

/** This device's choice; everything shown unless turned off. */
export function areaShow(): AreaShow {
  try {
    const kept = JSON.parse(optionalStorage.getItem(AREA_SHOW_KEY) ?? '{}') as Partial<Record<keyof AreaShow, unknown>>;
    return { auras: kept.auras !== false, zones: kept.zones !== false, names: kept.names !== false, dots: kept.dots !== false };
  } catch {
    return ALL_SHOWN;
  }
}

export function setAreaShow(change: Partial<AreaShow>): void {
  optionalStorage.setItem(AREA_SHOW_KEY, JSON.stringify({ ...areaShow(), ...change }));
  window.dispatchEvent(new Event(AREA_SHOW_EVENT));
}

/** Whether this device draws the area: an aura (it follows a token) or any other zone. */
export const areaDrawn = (area: { followTokenId: string | null }, show: AreaShow): boolean => (area.followTokenId ? show.auras : show.zones);
