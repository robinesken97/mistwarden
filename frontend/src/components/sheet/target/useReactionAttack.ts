// Added for Mistwarden on 2026-12-25.
/**
 * A character's opportunity attack from its reaction card (TurnPrompts.tsx): the melee attacks of its sheet, and the send
 * of one against the creature that moved, as the sheet's row sends it (useWeaponAim.ts).
 */

import { useMemo } from 'react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useEffectsOfCharacter, useGameStore, useTokenConditions } from '@/stores/gameStore';
import { useSheetForm } from '@/components/character/useSheetForm';
import { heldForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { useLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { addableRiders, typedWeaponAttack } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { attackTargetOf, opportunityAttacks } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { sheetDerivedAttacks, sheetRiders } from '@/utils/sheetAttacks';
import { OFF_HAND, UNARMED_STRIKE, type DerivedAttack } from '@/utils/rules/effects';
import { alwaysPicks } from '@/utils/featureBlocks';
import type { Character, Token } from '@/types';
import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { sheetCore } from '../model/core';
import { useSheetRollTerms } from '../useSheetRollTerms';
import { riderAdds, weaponInput } from '../tab-sheet/fight/model';
import { sendPress, weaponPress } from './request';
import { useAimPlace } from './useWeaponAim';
import { openHit, whenHit } from './hits';
import { withFaces } from './TypedDice';
import { useCombatEvents } from '@/stores/combatEventsStore';

const nothing = () => {};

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
  // With its campaign, so that a form counts (sheetForm.ts heldForm): the form's page is read as the sheet reads it.
  const character = useMemo(() => ({ id: characterId, campaignId: campaign?.id, gameSystem: 'FIFTH_EDITION', data: sheet ?? {} }) as unknown as Character, [characterId, campaign?.id, sheet]);
  const { form, reading: unread, refused } = useSheetForm({ character, socket, canEdit: false, effects, reload: nothing, warn: nothing });
  const core = useMemo(() => (characterId && sheet ? sheetCore({ character, form, rollRules }, effects) : null), [characterId, sheet, character, form, rollRules, effects]);
  const rollTerms = useSheetRollTerms(character);
  const place = useAimPlace({ character, rollRules, rollTerms, realDice }, core, true);
  // In a form the creature's attacks alone, as on the sheet (useSheetAttacks); none until its page is read, never the character's own.
  const held = !!sheet && !!heldForm(character);
  const data = core?.data ?? sheet;
  const inventory = held ? [] : sheet?.inventory ?? [];
  const { linked } = useLinkedItems(campaign?.id ?? null, inventory);

  // Every melee attack to hand: the stored rows that count (opportunityAttacks), then the worked-out ones.
  const applied = core?.mods.applied ?? [];
  const target = attackTargetOf(mover, characterId);
  const stored = core?.onOwnPage ? [] : data?.attacks ?? [];
  const able = new Set(sheet ? opportunityAttacks(stored, inventory) : []);
  const riders = data ? sheetRiders(data, { applied, target }) : [];
  // Only a row offered here stands in a worked-out one's place: a stored ranged "Spear" leaves the melee one.
  const worked = sheet && !held ? sheetDerivedAttacks({ ...sheet, attacks: stored.filter((attack) => able.has(attack.name)) }, linked, { applied, target }) : [];
  const rows: { attack: Omit<FifthEditionAttack, 'mode'>; derived?: DerivedAttack }[] = [
    ...stored.filter((attack) => able.has(attack.name)).map((attack) => ({ attack })),
    ...worked.filter((d) => d.range <= 10 && d.derivedFrom.feature !== OFF_HAND && !d.spellAttack).map((d) => ({ attack: d, derived: d })),
  ];
  // A bare fist (no damage die) is no choice beside a weapon; a monk's or a brawler's strike is.
  const armed = rows.filter(({ attack }) => attack.name !== UNARMED_STRIKE || /d/.test(attack.damageRoll ?? ''));
  const offered = armed.length ? armed : rows;
  const weapons = offered.map(({ attack }) => ({ name: attack.name, bonus: attack.attackBonus, reach: attack.range ?? 5 }));

  /** The attack as a press; null where nothing is sent for it (no map, damage by hand) and the card rolls it plainly. */
  const pressOf = (name: string) => {
    const row = offered.find((r) => r.attack.name === name);
    if (!place || !data || !row || place.ctx.actorTokenId !== reactor?.id) return null;
    const on = (row.derived?.riders ?? riders).filter((r) => r.effectId);
    const item = row.derived?.derivedFrom.inventoryIndex;
    // Improved Divine Smite is on without a press. shortcut: no other pick (Sneak Attack, a slot's smite) from the card, only the sheet's row asks them.
    const known = row.derived ?? typedWeaponAttack(name);
    const menu = known ? addableRiders(known, data, applied) : [];
    const added = alwaysPicks([] as { name: string; id: string }[], menu).flatMap((pick) => {
      const damage = riderAdds(menu.find((o) => o.name === pick.name)!, data, undefined, target?.creatureType);
      return 'expression' in damage ? [{ label: pick.name, expression: damage.expression.slice(1), type: damage.type ?? null }] : [];
    });
    const options = { item: item === undefined ? undefined : linked[item] ?? undefined, on: Object.fromEntries(on.map((r) => [r.name, r.on])), added };
    const attack = weaponInput(row.attack, row.derived, on);
    // No reach: the mover is already past it, and neither cover nor sight where it stands now counts.
    const press = weaponPress(place.ctx, () => ({ attack, options }), (id, picked) => place.situationOf(id, null, picked, name, true));
    const decision = place.decide(press);
    return decision.way === 'plain' ? null : { pressed: decision.pressed, ask: place.ask };
  };

  /** Real dice: the d20 this attack is sent with, to be thrown before the reaction is spent; null where it is rolled plainly. */
  const d20For = (name: string, targetId: string): string | null => {
    const built = pressOf(name)?.pressed.build([targetId]);
    const request = built?.ok ? built.requests[0] : undefined;
    return request?.kind === 'attack' ? request.roll.expression : null;
  };

  /** Sends the attack, with what its d20s showed where they were thrown; null as pressOf. */
  const strike = (name: string, targetId: string, faces?: readonly number[]) => {
    const press = pressOf(name);
    return press && sendPress({
      ...press, ...(faces && { thrown: async (requests) => withFaces(requests, faces) }),
      after: (built, [eventId]) => whenHit(eventId, () => {
        for (const r of built.spent ?? []) if (r.effectId) socket?.emitEffectEnd(r.effectId);
        // The card is gone by now: the damage of real dice is asked for in the sheet.
        const event = useCombatEvents.getState().events[eventId];
        if (faces && event) openHit(event);
      }),
    })([targetId]);
  };

  // `unread`: a form's page is under way, so its attacks are not known yet; `refused`: it will not come.
  return { weapons, strike, d20For, unread, refused };
}
