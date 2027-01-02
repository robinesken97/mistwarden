// Added for Mistwarden on 2026-12-14.
// ============================================
// A placed area in words, for the meta lines of the DM's "Areas on this
// scene" and of the token card's zone rows (mock aura-zone 13 and 14).
// ============================================

import { turnWords } from './trapRules';
import { HiddenMark } from '@/components/ui/HiddenMark';
import type { ReactNode } from 'react';
import type { MapArea } from '@/types/areas';
import type { Token } from '@/types';
import { DAMAGE_TYPES, type DamageType, type Effect } from '@/utils/rules/effects/model';
import { roundsInWords } from '@/utils/spells';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import DiceTerm from '@/components/ui/DiceTerm';
import DcPart from '@/components/ui/DcPart';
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
  // A trigger (p10): its dice, Stays where it is kept after it fired (once only is the default), and Hidden while the players are not sent it.
  if (area.kind === 'trigger') {
    // The save stays in the card: the row keeps to one line beside End.
    return [...triggerParts(area.damage, area.damageType, null), !area.onceOnly && 'Stays', area.turnOrder && turnWords(area.turnOrder), area.remainingRounds !== null && roundsInWords(area.remainingRounds), area.hiddenFromPlayers && <HiddenMark />].filter(Boolean);
  }
  const follow = area.followTokenId ? tokens.find((t) => t.id === area.followTokenId) : undefined;
  const type = damageType(area.damageType);
  return [
    (area.followTokenId || !area.damage) && area.effect !== 'protection' && areaSizeLabel(area),
    !area.followTokenId && area.damage && <span className="whitespace-nowrap"><DiceTerm groups={[{ expression: area.damage, type }]} size={18} /></span>,
    area.followTokenId ? <span>Follows <b className="font-semibold">{follow ? tokenDisplayName(follow) : 'a token'}</b></span> : 'Stays',
    area.remainingRounds !== null ? roundsInWords(area.remainingRounds) : null,
  ].filter(Boolean);
}

/** A trigger's dice with its type's symbol, and its save, for a meta line: "🔥 5d8", "DC 14 DEX". `named` false inside a button: no tooltip of its own there. */
export function triggerParts(dice: string | null, type: string | null, save: { ability: string | null; dc: number | null } | null, named = true): ReactNode[] {
  return [
    dice && <span className="whitespace-nowrap"><DiceTerm groups={[{ expression: dice, type: damageType(type) }]} size={18} tap={named} /></span>,
    save?.ability && (save.dc !== null ? <><DcPart save dc={save.dc} /><span className="ml-1">{save.ability.toUpperCase()}</span></> : save.ability.toUpperCase()),
  ].filter(Boolean);
}

/** What a trap is called where its label is empty, as in the DM's list of areas. */
export const trapName = (area: Pick<MapArea, 'label'> | undefined) => area?.label ?? 'Trap';
/** Whether the players have this trap on their map (the server's areaSentTo). */
export const playersHave = (area: Pick<MapArea, 'audience' | 'hiddenFromPlayers'>) => area.audience === 'ALL' && !area.hiddenFromPlayers;

/** What a check to disarm a trap came to, as the server answered it. */
export const disarmWords = (done: { disabled: boolean; setOff?: boolean }) => (done.disabled ? 'The trap is disabled.' : done.setOff ? 'The check fails and the trap goes off.' : 'The check fails. The trap stays armed.');
