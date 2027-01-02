// Added for Mistwarden on 2026-12-14.
import { create } from 'zustand';
import type { MapArea } from '@/types/areas';
import type { CampaignMap } from '@/types';
import type { WallSegment } from '@/types/walls';

/**
 * The spell areas of the map on screen, as useMapAreas holds them, for what
 * stands outside the map's canvas and reads them: the token card's zone rows
 * (what an area does to the token) and the dev harness. MapCanvas writes it. With them the map's walls, whose secret doors a check
 * the DM asks for may find (campaign/checkPurposes.ts).
 */
export const useAreasOnScreen = create<{ areas: readonly MapArea[]; walls: readonly WallSegment[]; map: CampaignMap | null }>(() => ({ areas: [], walls: [], map: null }));
