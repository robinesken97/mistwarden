// Added for Mistwarden on 2026-12-25.
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';

/** The character's token and its map: the one in the fight, else the one on the map viewed; null without either. */
export function useOwnToken(characterId: string): { tokenId: string; mapId: string } | null {
  const viewed = useOptionalCampaign()?.viewedMap?.id;
  const fighting = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.characterId === characterId) : undefined));
  const placed = useGameStore((s) => Object.values(s.tokens).find((t) => t.characterId === characterId && (t.layer ?? 'token') === 'token')?.id);
  if (fighting) return { tokenId: fighting.tokenId, mapId: fighting.mapId };
  return placed && viewed ? { tokenId: placed, mapId: viewed } : null;
}
