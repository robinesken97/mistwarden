// Added for Mistwarden on 2026-12-14.
// ============================================
// A placed area in words, for the meta lines of the DM's "Areas on this
// scene" and of the token card's zone rows (mock aura-zone 13 and 14).
// ============================================

import type { ReactNode } from 'react';
import type { MapArea } from '@/types/areas';
import type { Token } from '@/types';
import { DAMAGE_TYPES, type DamageType, type Effect } from '@/utils/rules/effects/model';
import { roundsInWords } from '@/utils/spells';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { areaSizeLabel } from './layers/drawOverlays';

const damageType = (type: string | null): DamageType | null => ((DAMAGE_TYPES as readonly string[]).includes(type ?? '') ? type as DamageType : null);

/** What an area does to a creature in it, short: "Speed halved", "3d8 radiant"; null for one that only marks the map. */
export function zoneDoes(area: Pick<MapArea, 'effect' | 'damage' | 'damageType'>): string | null {
  if (area.effect === 'slowed') return 'Speed halved';
  if (area.damage) return [area.damage, area.damageType].filter(Boolean).join(' ');
  return null;
}

/**
 * A zone row's meta line on the token card (mock 14): whom the area follows,
 * then what it does, "+3 saves" for Aura of Protection, "Speed halved";
 * `area` is left out where this viewer is not sent it.
 */
export function zoneRowParts(effect: Effect, by: string | undefined, area: MapArea | undefined): string[] {
  const save = effect.modifiers.find((m) => m.kind === 'bonus' && m.target === 'save.all');
  const amount = save && 'amount' in save && typeof save.amount === 'number' ? save.amount : null;
  return [by, amount !== null ? `+${amount} saves` : area ? zoneDoes(area) : null].filter((p): p is string => !!p);
}

/**
 * The DM list's meta line, one line at 360 (mock 13): for an area that stays,
 * its dice with their type's symbol, else its size; for one that follows a
 * token, its size (none for Aura of Protection, whose size is its rule's) and
 * whom it follows in the accent; then the time left.
 */
export function areaParts(area: MapArea, tokens: readonly Token[]): ReactNode[] {
  const follow = area.followTokenId ? tokens.find((t) => t.id === area.followTokenId) : undefined;
  const type = damageType(area.damageType);
  return [
    (area.followTokenId || !area.damage) && area.effect !== 'protection' && areaSizeLabel(area),
    !area.followTokenId && area.damage && (
      <span className="inline-flex items-center gap-1">
        {type && <DamageTypeIcon type={type} size={14} named />}
        {area.damage}
      </span>
    ),
    area.followTokenId ? <span className="text-brand-ink">Follows {follow ? tokenDisplayName(follow) : 'a token'}</span> : 'Stays',
    area.remainingRounds !== null ? roundsInWords(area.remainingRounds) : null,
  ].filter(Boolean);
}
