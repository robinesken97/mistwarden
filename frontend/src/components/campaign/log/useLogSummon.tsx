// Added for Mistwarden on 2026-12-25.
// ============================================
// Place creatures, under a summoning cast in the log: the cast's combat event,
// or, from a sheet without a token on the map, its chat line "Maren casts
// Conjure Animals (3rd level)". Under
// each caster's newest cast alone, and gone once its creatures stand. A line
// somebody typed offers the DM no more than the window; the server judges.
// ============================================

import { useCallback, useMemo } from 'react';
import { PawPrint } from 'lucide-react';
import { useGameStore } from '@/stores/gameStore';
import { usePlacedSummons } from '@/stores/summonStore';
import { CampaignRole, type Campaign, type Token } from '@/types';
import { playedGameSystem } from '@/constants/game-systems';
import { spellKey } from '@/utils/rules/effects/summons';
import { requestSummon, saidSummon, summonAt, summonSpell, type SummonCast } from '@/utils/summoning';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import type { LogBlock, LogMessage } from './model';
import { CAP } from './parts';
import { LOG_BUTTON } from './Said';

type Table = Pick<Campaign, 'gameSystem' | 'characters' | 'memberships'>;

/** The character a line names: by its sheet's name or its token's, and only one its sender plays unless the DM sent it. */
function casterOf(name: string, senderId: string | null, campaign: Table, tokens: readonly Token[]): string | null {
  const dm = campaign.memberships?.some((m) => m.userId === senderId && m.role === CampaignRole.GM);
  const theirs = (campaign.characters ?? []).filter((c) => dm || c.userId === senderId);
  const named = theirs.filter((c) => c.name.trim() === name.trim());
  const found = named.length > 0 ? named : theirs.filter((c) => tokens.some((t) => t.characterId === c.id && tokenDisplayName(t) === name));
  return found.length === 1 ? found[0].id : null;
}

/** The casts whose creatures the DM may still place, by the key of their line. */
export function openSummons(blocks: readonly LogBlock[], campaign: Table, tokens: readonly Token[], placed: readonly string[]): Map<string, SummonCast> {
  const newest = new Map<string, SummonCast>();
  for (const block of blocks) {
    if (block.kind === 'group') {
      for (const { key, cast, status } of block.entries) {
        const summon = cast && status?.kind !== 'cancelled' ? summonAt(cast.spell, cast.slotLevel) : null;
        if (cast && summon) newest.set(cast.characterId, { casterCharacterId: cast.characterId, ...summon, logKey: key });
      }
    }
    if (block.kind !== 'message' || block.whisper || block.state.kind !== 'sent') continue;
    const said = saidSummon(block.text);
    const caster = said && casterOf(said.caster, (block as LogMessage).message.userId, campaign, tokens);
    if (said && caster) newest.set(caster, { casterCharacterId: caster, spell: said.spell, slotLevel: said.slotLevel, logKey: block.key });
  }
  return new Map([...newest.values()]
    .filter((cast) => !placed.includes(cast.logKey!)
      // Conjured creatures on the map are this cast's: an older one's went with its concentration. The raised stay, so they say nothing.
      && !(summonSpell(cast.spell!)!.types.length > 0 && tokens.some((t) => t.summon?.casterCharacterId === cast.casterCharacterId && spellKey(t.summon.spell) === spellKey(cast.spell!))))
    .map((cast) => [cast.logKey!, cast]));
}

export function PlaceCreaturesButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={LOG_BUTTON} onClick={onClick}>
      <PawPrint aria-hidden="true" size={16} strokeWidth={1.6} absoluteStrokeWidth />
      <span className={CAP}>Place creatures</span>
    </button>
  );
}

const NONE: ReadonlyMap<string, SummonCast> = new Map();

/** What LogStream's `under` takes, for the DM of a 5E campaign; the same function until an offer comes or goes. */
export function useLogSummon({ blocks, campaign, role }: { blocks: readonly LogBlock[]; campaign: Table | null | undefined; role: CampaignRole | null | undefined }) {
  const offered = role === CampaignRole.GM && !!campaign && playedGameSystem(campaign.gameSystem) === 'FIFTH_EDITION';
  const placed = usePlacedSummons((s) => s.placed);
  const tokens = useGameStore((s) => (offered ? s.tokens : null));
  const casts = useMemo(() => (offered && campaign && tokens ? openSummons(blocks, campaign, Object.values(tokens), placed) : NONE), [offered, campaign, tokens, blocks, placed]);
  // Tokens move all the time: the function changes only with what is offered.
  const signature = JSON.stringify([...casts.values()]);
  return useCallback((key: string) => {
    const cast = (JSON.parse(signature) as SummonCast[]).find((c) => c.logKey === key);
    return cast ? <PlaceCreaturesButton onClick={() => requestSummon(cast)} /> : null;
  }, [signature]);
}
