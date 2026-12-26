// Added for Mistwarden on 2026-12-23.
/** The sheet's attacks as the old view hands them to AttacksList: the stored rows, then the worked-out ones; in a form, the creature's and a running spell's. */

import { useLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { TabProps } from '../../types';

export function useSheetAttacks({ core, props }: Pick<TabProps, 'core' | 'props'>) {
  const { data, form } = core;
  const inventory = form ? [] : data.inventory ?? [];
  const campaignId = props.character.campaignId ?? null;
  const { linked } = useLinkedItems(campaignId, inventory);
  const target = useAttackTarget(props.character.id);
  // A form's stat block lists the creature's attacks; what the character's own gear and features work out is on its own sheet.
  // With a mind of its own the attack of a spell already cast goes on (SRD 5.1, Wild Shape).
  const worked = form && form.mind !== 'own' ? [] : sheetDerivedAttacks(form ? { ...data, inventory } : data, linked, { applied: core.mods.applied, target });
  const derived = form ? worked.filter((a) => a.spellAttack) : worked;
  return { list: data.attacks ?? [], derived, inventory, linked, target };
}
