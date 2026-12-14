// Added for Mistwarden on 2026-12-14.
import { create } from 'zustand';
import type { MapArea } from '@/types/areas';

/**
 * The spell areas of the map on screen, as useMapAreas holds them, for what
 * stands outside the map's canvas and reads them: the token card's zone rows
 * (what an area does to the token) and the dev harness. MapCanvas writes it.
 */
export const useAreasOnScreen = create<{ areas: readonly MapArea[] }>(() => ({ areas: [] }));
