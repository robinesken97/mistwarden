// Added for Mistwarden on 2027-01-02.
/** What a 5E sheet says of its gear and prepared spells that goes past the rules, in the words the sheet and its editor share. Nothing here stops anything. */
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { equipProficiency } from '@/utils/equipProficiency';
import { equipPlaces, equipSlotWarnings } from '@/utils/rules/fifthEdition';
import { CampaignRole } from '@/types';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';

const FINE = `Fine if your ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]} allows it.`;

export const OVER_PREPARED = `Over your maximum. ${FINE}`;

/** The warnings of each row of an inventory: `held` for what is on the body or in the hands, `attuned` for its attunement. */
export function gearWarnings(inventory: readonly FifthEditionInventoryItem[], linked: ReadonlyArray<ItemSummary | null | undefined>, proficiencies: { armor: string; weapons: string }, attunementMax: number) {
  const places = equipPlaces(inventory);
  const slots = equipSlotWarnings(inventory);
  return {
    held(index: number): string[] {
      const row = inventory[index];
      const proficiency = row.equipped ? equipProficiency(row, linked[index] ?? null, proficiencies) : null;
      // The main hand keeps its item, so too many hands are the others' to say.
      const slot = index === places.main ? undefined : slots.get(index);
      return [
        ...(proficiency && !proficiency.proficient ? [`Not proficient. ${FINE} ${proficiency.effect}`] : []),
        ...(slot ? [`${slot}. ${FINE}`] : []),
      ];
    },
    attuned: (index: number): string[] => (places.attuned.indexOf(index) >= attunementMax ? [`${places.attuned.length} of ${attunementMax} attuned.`] : []),
  };
}
