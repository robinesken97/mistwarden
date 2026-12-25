// Added for Mistwarden on 2026-12-25.
/**
 * A character's opportunity attack from its reaction card (TurnPrompts.tsx): the melee attacks of its sheet, and the send
 * of one against the creature that moved, as the sheet's row sends it (useWeaponAim.ts).
 */

import { useMemo } from 'react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useEffectsOfCharacter, useGameStore, useTokenConditions } from '@/stores/gameStore';
import { useLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { addableRiders, typedWeaponAttack } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { attackTargetOf, opportunityAttacks } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { sheetDerivedAttacks, sheetRiders } from '@/utils/sheetAttacks';
import { OFF_HAND, UNARMED_STRIKE, type DerivedAttack } from '@/utils/rules/effects';
import { alwaysPicks } from '@/utils/featureBlocks';
import type { Character, Token } from '@/types';
import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { sheetCore } from '../model/core';
import { riderAdds, weaponInput } from '../tab-sheet/fight/model';
import { sendPress, weaponPress } from './request';
import { useAimPlace } from './useWeaponAim';
import { whenHit } from './hits';

export function useReactionAttack(reactor: Token | undefined, sheet: FifthEditionCharacterData | undefined, moverTokenId: string | null, realDice: boolean) {
  const campaign = useOptionalCampaign()?.campaign;
  const socket = useOptionalWebSocket()?.socket;
  const characterId = reactor?.characterId ?? '';
  const effects = useEffectsOfCharacter(characterId);
  const tokenConditions = useTokenConditions(characterId);
  const mover = useGameStore((s) => (moverTokenId ? s.tokens[moverTokenId] : undefined));
  const rollRules = useMemo(
    () => ({ automation: campaign?.automation, rules: campaign?.rules, tokenConditions, secret: reactor?.visible === false, edition: campaign?.edition }),
    [campaign, tokenConditions, reactor?.visible],
  );
  const core = useMemo(() => (characterId && sheet ? sheetCore({ character: { id: characterId, data: sheet } as unknown as Character, rollRules }, effects) : null), [characterId, sheet, rollRules, effects]);
  const place = useAimPlace({ character: { id: characterId }, rollRules, realDice }, core);
  const inventory = sheet?.inventory ?? [];
  const { linked } = useLinkedItems(campaign?.id ?? null, inventory);

  // Every melee attack to hand: the stored rows that count (opportunityAttacks), then the worked-out ones.
  const applied = core?.mods.applied ?? [];
  const target = attackTargetOf(mover, characterId);
  const stored = sheet?.attacks ?? [];
  const able = new Set(sheet ? opportunityAttacks(stored, inventory) : []);
  const riders = sheet ? sheetRiders(sheet, { applied, target }) : [];
  const worked = sheet ? sheetDerivedAttacks(sheet, linked, { applied, target }) : [];
  const rows: { attack: Omit<FifthEditionAttack, 'mode'>; derived?: DerivedAttack }[] = [
    ...stored.filter((attack) => able.has(attack.name)).map((attack) => ({ attack })),
    ...worked.filter((d) => d.range <= 10 && d.derivedFrom.feature !== OFF_HAND && !stored.some((a) => a.name === d.name)).map((d) => ({ attack: d, derived: d })),
  ];
  // A bare fist (no damage die) is no choice beside a weapon; a monk's or a brawler's strike is.
  const armed = rows.filter(({ attack }) => attack.name !== UNARMED_STRIKE || /d/.test(attack.damageRoll ?? ''));
  const offered = armed.length ? armed : rows;
  const weapons = offered.map(({ attack }) => ({ name: attack.name, bonus: attack.attackBonus, reach: attack.range ?? 5 }));

  /** Sends the attack; null where nothing is sent for it (no map, real dice, damage by hand) and the card rolls it plainly. */
  const strike = (name: string, targetId: string) => {
    const row = offered.find((r) => r.attack.name === name);
    if (!place || !row || place.ctx.actorTokenId !== reactor?.id) return null;
    const on = (row.derived?.riders ?? riders).filter((r) => r.effectId);
    const item = row.derived?.derivedFrom.inventoryIndex;
    // Improved Divine Smite is on without a press. shortcut: no other pick (Sneak Attack, a slot's smite) from the card, only the sheet's row asks them.
    const known = row.derived ?? typedWeaponAttack(name);
    const menu = known ? addableRiders(known, sheet) : [];
    const added = alwaysPicks([] as { name: string; id: string }[], menu).flatMap((pick) => {
      const damage = riderAdds(menu.find((o) => o.name === pick.name)!, sheet, undefined, target?.creatureType);
      return 'expression' in damage ? [{ label: pick.name, expression: damage.expression.slice(1), type: damage.type ?? null }] : [];
    });
    const options = { item: item === undefined ? undefined : linked[item] ?? undefined, on: Object.fromEntries(on.map((r) => [r.name, r.on])), added };
    const attack = weaponInput(row.attack, row.derived, on);
    // No reach: the mover is already past it.
    const press = weaponPress(place.ctx, () => ({ attack, options }), (id, picked) => place.situationOf(id, null, picked, name));
    const decision = place.decide(press);
    if (decision.way === 'plain') return null;
    return sendPress({
      pressed: decision.pressed, ask: place.ask,
      after: (built, [eventId]) => whenHit(eventId, () => { for (const r of built.spent ?? []) if (r.effectId) socket?.emitEffectEnd(r.effectId); }),
    })([targetId]);
  };

  return { weapons, strike };
}
