/**
 * What the sheet's attacks need beside their row (sheet/tab-sheet/fight/AttackBlock.tsx): the Cast button of a spell that is not
 * running yet, the symbol before an attack, who can make an Opportunity Attack, what an attack is made against and the worked-out
 * attacks of a sheet with library links.
 */

import React from 'react';
import type { FifthEditionAttack, FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import type { EffectView } from '@/types/effects';
import { UNARMED_STRIKE, type AttackTarget, type DerivedAttack, type SourcedModifier } from '@/utils/rules/effects';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { useLibraryReadable, useLinkedItems, useLinkedSpells } from './LibraryLink';
import { useSpellCast, type CastBlock } from './useSpellCast';
import type { CastableExtra } from './attackParts';
import type { SheetLive } from '../sheetLive';
import type { SpellSummary } from '@/types/spells';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import { carriedSymbol, classPicture, itemSymbol } from '@/utils/libraryRowContent';
import type { ItemSummary } from '@/types/items';
import type { SlotPool } from '@/utils/sheetMechanics';
import type { SheetRollHandler } from '../../useSheetRolls';

type Attack = FifthEditionAttack;

/** What the Cast rows need beside the sheet, as the Spells tab is given it: the taps, the campaign (its library and edition) and a form's word on casting. */
interface SheetCasting { live: SheetLive; campaignId: string | null; edition?: string; outOfUse?: { note: React.ReactNode; off: boolean } }
/** The same as one list hands it to its rows: the rule on the buttons, the dice's roll, and the one row whose window is open. */
export type RowCasting = SheetCasting & { block: CastBlock | null; onRollDamage?: SheetRollHandler; owner: string | null; claim: (row: string) => void };

/** Up to 10 ft (a reach weapon) or no range given: melee. */
const isMelee = (attack: Attack) => attack.range == null || attack.range <= 10;

/** A rider switched onto the next roll: `id` names the use, so that a save tried again spends nothing twice; `level` and `spend` the slot a smite takes. */
interface RiderPick { name: string; id: string; level?: number; spend?: boolean; /** Which kind of slot, where the sheet has both. */ pool?: SlotPool; /** The smite's switch, set by hand (rider.versus). */ versus?: boolean; /** The switch was shown with the kind unknown: the roll does not ask again. */ versusShown?: boolean; /** Taken back with Undo; kept for its id (the slot may be spent already). */ undone?: boolean; /** Real dice on the new sheet: the turn its switch spent it in. */ turn?: string | null }
/** The picks of each attack's next damage roll, as useState holds them: the sheet keeps it across a tab or a form page. */
export type RiderPicks = [Record<string, RiderPick[]>, React.Dispatch<React.SetStateAction<Record<string, RiderPick[]>>>];

/**
 * A spell that adds dice to a weapon's damage while it runs, not running yet: the Spells tab's own Cast button and the cast flow it
 * opens (useSpellCast), drawn by the attack block. Once the spell runs the row is a switch.
 */
interface CastRowProps { extra: CastableExtra; sheet: FifthEditionCharacterData; casting: RowCasting; mods: readonly SourcedModifier[]; draw: (button: React.ReactNode, panel: React.ReactNode) => React.ReactNode }
const CastRowBody: React.FC<CastRowProps & { linked: SpellSummary | null }> = ({ extra, sheet, casting, mods, linked, draw }) => {
  const id = React.useId();
  const { button, panel, focusHeld } = useSpellCast({
    spell: extra.spell, linked, spellcasting: sheet.spellcasting ?? {}, sheet, live: casting.live, held: sheet.concentration ?? null, mods,
    castBlock: casting.block, characterLevel: sheet.level ?? 1, campaignId: casting.campaignId, onRollDamage: casting.onRollDamage,
    single: { mine: casting.owner === id, claim: () => casting.claim(id) },
  });
  // The cast puts the spell in force and this row becomes its switch: the keyboard goes there instead of nowhere.
  React.useLayoutEffect(() => () => {
    const list = focusHeld()?.closest('ul, [data-attack-entry]');
    if (!list) return;
    queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      Array.from(list.querySelectorAll('[data-attack-switch]')).find((row) => row.getAttribute('data-attack-switch') === extra.name)?.querySelector('button')?.focus({ preventScroll: true });
    });
  }, [focusHeld, extra.name]);
  return draw(button, panel);
};
/** The library spell is read only for a linked row, as the Spells tab does, so a sheet without a campaign never asks the server. */
const LinkedCastRow: React.FC<CastRowProps> = (props) => {
  const { linked } = useLinkedSpells(props.casting.campaignId, [props.extra.spell]);
  return <CastRowBody {...props} linked={linked[0]} />;
};
export const CastRow: React.FC<CastRowProps> = (props) =>
  useLibraryReadable(props.casting.campaignId) && props.extra.spell.librarySpellId ? <LinkedCastRow {...props} /> : <CastRowBody {...props} linked={null} />;

/** The symbol before an attack: its item's, as the Inventory draws it; without an item of a known kind the fist for an Unarmed Strike, the weapon's for any other (a creature's, a typed one). */
export function attackSymbol(name: string, index: number | undefined, inventory: readonly FifthEditionInventoryItem[], linked: readonly (ItemSummary | null)[] | undefined, properties?: readonly string[]) {
  const named = (item: FifthEditionInventoryItem) => item.name.trim().toLowerCase() === name.trim().toLowerCase();
  const found = index ?? inventory.findIndex((item) => named(item) && item.equipped);
  const at = found >= 0 ? found : inventory.findIndex(named);
  // A row that says no kind (typed, unlinked) would show the Inventory's bag: before an attack it is a weapon.
  if (linked?.[at]?.kind ?? inventory[at]?.kind) return carriedSymbol(inventory[at], linked?.[at]);
  const weapon = itemSymbol('weapon', { name, properties });
  return name.trim().toLowerCase() === UNARMED_STRIKE.toLowerCase() ? { ...weapon, src: classPicture({ name: 'monk' })! } : weapon;
}

/** The melee attacks to hand: an attack named as an inventory item counts while it is equipped; one named as none (a fist, a bite) always. */
export function opportunityAttacks(attacks: readonly Attack[], inventory: readonly FifthEditionInventoryItem[] = []): string[] {
  const named = (attack: Attack) => inventory.filter((item) => item.name.trim().toLowerCase() === attack.name.trim().toLowerCase());
  return attacks.filter((attack) => isMelee(attack) && (named(attack).length === 0 || named(attack).some((item) => item.equipped))).map((attack) => attack.name);
}

/** "A", "A or B", "A, B or C". */
export const orList = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);

/**
 * The creature an attack from this character is made against: the token selected on the map, where it is not one of
 * the character's own. A marked rider (Hunter's Mark) is on against it and off against another; Move puts the mark on it.
 * `masked`: an obscured token the player may not name, which can take no mark.
 */
export function useAttackTarget(characterId: string | null | undefined): (AttackTarget & { name: string; masked?: boolean }) | undefined {
  const token = useGameStore((s) => (s.selectedTokenId ? s.tokens[s.selectedTokenId] : undefined));
  return React.useMemo(() => attackTargetOf(token, characterId), [token, characterId]);
}

/** `token` as what `characterId` attacks; undefined for none and for one of its own. */
export function attackTargetOf(token: Token | null | undefined, characterId: string | null | undefined): (AttackTarget & { name: string; masked?: boolean }) | undefined {
  if (!token || (characterId && token.characterId === characterId)) return undefined;
  const creatureType = (token.statBlock as { creatureType?: unknown } | null | undefined)?.creatureType;
  return {
    tokenId: token.id,
    characterId: token.characterId ?? null,
    ...(typeof creatureType === 'string' && creatureType ? { creatureType } : {}),
    name: tokenDisplayName(token),
    ...(token.obscured && !token.name && { masked: true }),
  };
}

/** Draws nothing: reads the library items of a sheet's linked weapons and reports its worked-out attacks (for the roll picker, which holds no list of its own). */
export const LinkedDerivedAttacks: React.FC<{ data: FifthEditionCharacterData; campaignId: string | null; applied?: readonly EffectView[]; target?: AttackTarget; onChange: (attacks: DerivedAttack[]) => void }> = ({ data, campaignId, applied, target, onChange }) => {
  const { linked } = useLinkedItems(campaignId, data.inventory ?? []);
  const key = JSON.stringify(sheetDerivedAttacks(data, linked, { applied, target }));
  React.useEffect(() => onChange(JSON.parse(key) as DerivedAttack[]), [key, onChange]);
  return null;
};

/**
 * The sheet's worked-out attacks for whoever draws them (the editor's Own values): with the library links read where the sheet has some, as the
 * attacks do, so a sheet without a campaign never asks the server.
 */
const LinkedWorkedOut: React.FC<{ data: FifthEditionCharacterData; campaignId: string | null; children: (derived: DerivedAttack[]) => React.ReactNode }> = ({ data, campaignId, children }) => {
  const { linked } = useLinkedItems(campaignId, data.inventory ?? []);
  return <>{children(sheetDerivedAttacks(data, linked))}</>;
};
export const WorkedOutAttacks: React.FC<{ data: FifthEditionCharacterData; campaignId: string | null; children: (derived: DerivedAttack[]) => React.ReactNode }> = ({ data, campaignId, children }) => {
  const rows = data.inventory ?? [];
  return useLibraryReadable(campaignId) && rows.some((row) => row.libraryItemId || row.libraryAppliedId)
    ? <LinkedWorkedOut data={data} campaignId={campaignId} children={children} />
    : <>{children(sheetDerivedAttacks(data, rows.map(() => null)))}</>;
};
