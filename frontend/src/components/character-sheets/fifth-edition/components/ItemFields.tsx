// Added for Mistwarden on 2026-12-25.
/**
 * The fields of one inventory row, below its name: the sheet editor's rows and the new sheet's "Edit item" window
 * (components/sheet/tab-inventory). `set` writes one field by its path within the row; '' is the whole row.
 */

import { useState } from 'react';
import { Weight, Shield } from 'lucide-react';
import { Select } from '@/components/ui/Input';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { CoinIcon } from '@/components/ui/Price';
import { EditorField } from '@/components/campaign/EditorWindow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import LibraryField from '@/components/ui/LibraryField';
import { slotPart } from '@/components/ui/nameSymbol';
import { spellSymbol } from '@/utils/libraryRowContent';
import { levelInWords } from '@/utils/spells';
import { scrollSpellOf } from '@/utils/rules/itemUse';
import CheckChip from '@/components/ui/CheckChip';
import NumberField from '@/components/ui/NumberField';
import { FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { appliedItem } from '@/utils/libraryRows';
import { itemAsInLibrary, itemDiffers } from '@/utils/sheetDefaults';
import { MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE, takenOffRow } from '@/utils/rules/fifthEdition';
import { LinkedItem, useLibraryReadable, useLinkedSpells } from './LibraryLink';
import { SpellPicker } from './LibraryPicker';

/** A row typed by hand, before anything is written in it. */
export const NEW_ITEM: FifthEditionInventoryItem = { name: '', quantity: 1, weight: 0, notes: '', equipped: false, requiresAttunement: false, attuned: false, value: 0 };

const ARMOR_BASE_DEFAULT = { light: 11, medium: 14, heavy: 16, shield: 2 } as const;

interface Props {
  item: FifthEditionInventoryItem;
  /** Unique on the page: the fields' ids start with it. */
  id: string;
  campaignId?: string | null;
  set: (path: string, value: unknown) => void;
}

/** A Spell Scroll's spell, picked from the library; a name that gives it ("Spell Scroll (Fireball)") fills the field too. */
function ScrollSpell({ item, scroll, campaignId, set }: {
  item: FifthEditionInventoryItem; scroll: NonNullable<ReturnType<typeof scrollSpellOf>>; campaignId: string | null; set: Props['set'];
}) {
  const [picking, setPicking] = useState(false);
  const [spell] = useLinkedSpells(campaignId, scroll.spell ? [{ byName: scroll.spell }] : []).linked;
  const level = scroll.level ?? spell?.level;
  if (!useLibraryReadable(campaignId)) return null;
  return (
    <EditorField label="Spell">
      <LibraryField
        symbol={scroll.spell && <SymbolDisc {...spellSymbol(spell ?? { name: scroll.spell })} className="size-10" />}
        name={scroll.spell ?? undefined}
        parts={level === undefined ? [] : [level > 0 ? slotPart(levelInWords(level)) : levelInWords(level)]}
        placeholder="Choose a spell"
        onClick={() => setPicking(true)}
      />
      {picking && (
        <SpellPicker campaignId={campaignId} title="Choose a spell" action="Use" chosenId={spell?.id} initialLevel={scroll.level ?? undefined}
          onClose={() => setPicking(false)}
          onPick={(picked) => {
            // The level the name or subtype gives is the scroll's own: an upcast scroll stays one.
            const written = scrollSpellOf({ ...item, scroll: undefined })?.level ?? 0;
            set('scroll', { spell: picked.name, level: Math.max(written, picked.level) });
            setPicking(false);
            return '';
          }} />
      )}
    </EditorField>
  );
}

const BOX = cn(FIELD_BOX, 'w-full');
const NUMBER = cn(NUMBER_BOX, 'w-full');

export default function ItemFields({ item, id, campaignId, set }: Props) {
  const scroll = scrollSpellOf(item);
  const readable = useLibraryReadable(campaignId ?? null);
  return (
    <>
      {scroll && <ScrollSpell item={item} scroll={scroll} campaignId={campaignId ?? null} set={set} />}
      <div className="field-row grid grid-cols-3 gap-2">
        <EditorField label="Quantity" htmlFor={`${id}-quantity`}>
          <NumberField id={`${id}-quantity`} min={0} value={item.quantity} onChange={(v) => set('quantity', v)} className={NUMBER} fallback={1} placeholder="1" />
        </EditorField>
        <EditorField label="Weight (lb)" icon={<Weight />} htmlFor={`${id}-weight`}>
          {/* The one genuinely fractional field on the sheet: half a pound of rations is a real weight. */}
          <NumberField id={`${id}-weight`} min={0} step="0.1" integer={false} value={item.weight} onChange={(v) => set('weight', v)} className={NUMBER} fallback={0} />
        </EditorField>
        <EditorField label="Value (gp)" icon={<CoinIcon coin="gp" />} htmlFor={`${id}-value`}>
          {/* Prices run to silver and copper: 5 sp is 0.5 gp. */}
          <NumberField id={`${id}-value`} min={0} step="0.01" integer={false} value={item.value} onChange={(v) => set('value', v)} className={NUMBER} fallback={0} />
        </EditorField>
      </div>
      <EditorField label="Notes" htmlFor={`${id}-notes`}>
        <input id={`${id}-notes`} type="text" value={item.notes || ''} onChange={(e) => set('notes', e.target.value)}
          placeholder="Item description or notes" className={cn(BOX, 'text-left!')} />
      </EditorField>
      {/* What the sheet works out Armor Class and speed from: the weight class, what it gives, a magic bonus, the Strength it asks for. */}
      <div className="grid grid-cols-2 gap-x-2 gap-y-6">
        <EditorField label="Armor" htmlFor={`${id}-armor-kind`}>
          <Select
            id={`${id}-armor-kind`}
            value={item.armor?.kind ?? ''}
            onChange={(e) => {
              const kind = e.target.value as NonNullable<typeof item.armor>['kind'] | '';
              set('armor', kind ? { ...item.armor, kind, base: item.armor?.base ?? ARMOR_BASE_DEFAULT[kind] } : undefined);
              // The row is worn or carried; nothing else about it changes.
              if (kind) {
                set('equippable', true);
                // An armor row has its own magic bonus: a flat AC bonus on top would count twice.
                set('acBonus', undefined);
              }
            }}
            className={SELECT_BOX}
          >
            <option value="">None</option>
            <option value="light">Light</option>
            <option value="medium">Medium</option>
            <option value="heavy">Heavy</option>
            <option value="shield">Shield</option>
          </Select>
        </EditorField>
        {/* A flat Armor Class bonus from a row that is not armor (a ring, a cloak): counted while equipped, and attuned where it asks. */}
        {!item.armor && (
          <EditorField label="AC bonus" icon={<Shield />} htmlFor={`${id}-ac-bonus`}>
            <NumberField id={`${id}-ac-bonus`} min={MIN_BONUS_OVERRIDE} max={MAX_BONUS_OVERRIDE} value={item.acBonus ?? 0}
              onChange={(v) => {
                set('acBonus', v === 0 ? undefined : v);
                if (v !== 0) set('equippable', true);
              }}
              className={NUMBER} fallback={0} />
          </EditorField>
        )}
        {item.armor && (
          <>
            <EditorField label={item.armor.kind === 'shield' ? 'Armor Class' : 'Base AC'} icon={<Shield />} htmlFor={`${id}-armor-base`}>
              <NumberField id={`${id}-armor-base`} min={0} max={30} signed={item.armor.kind === 'shield'} value={item.armor.base} onChange={(v) => set('armor.base', v)} className={NUMBER} fallback={0} />
            </EditorField>
            <EditorField label="Magic bonus" htmlFor={`${id}-armor-bonus`}>
              <NumberField id={`${id}-armor-bonus`} min={-5} max={10} value={item.armor.bonus ?? 0}
                onChange={(v) => set('armor.bonus', v === 0 ? undefined : v)} className={NUMBER} fallback={0} />
            </EditorField>
            {item.armor.kind !== 'shield' && (
              <EditorField label="Strength" icon={<AbilityIcon ability="strength" />} htmlFor={`${id}-armor-str`}>
                <NumberField id={`${id}-armor-str`} min={0} max={30} value={item.armor.strengthReq ?? 0}
                  onChange={(v) => set('armor.strengthReq', v === 0 ? undefined : v)} className={NUMBER} fallback={0} />
              </EditorField>
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
        <CheckChip checked={item.equipped || false} onChange={(e) => set('', { ...takenOffRow(item), equipped: e.target.checked })}>
          Equipped
        </CheckChip>
        <CheckChip tone="spirit" checked={item.requiresAttunement || false}
          onChange={(e) => {
            set('requiresAttunement', e.target.checked);
            // An item that needs no attunement is not attuned, and would otherwise go on taking one of the three slots.
            if (!e.target.checked) set('attuned', false);
          }}>
          Requires Attunement
        </CheckChip>
        {/* Also on an item stored attuned without requiring it, so that can be cleared. */}
        {(item.requiresAttunement || item.attuned) && (
          <CheckChip tone="spirit" checked={item.attuned || false} onChange={(e) => set('attuned', e.target.checked)}>
            Attuned
          </CheckChip>
        )}
        <CheckChip checked={item.heals || false} onChange={(e) => set('heals', e.target.checked)}>
          Heals when used
        </CheckChip>
      </div>
      {readable && item.libraryItemId && (
        <LinkedItem campaignId={campaignId ?? null} row={item} onApply={(lib) => set('', appliedItem(item, lib))}
          differs={itemDiffers} onReset={(lib) => set('', itemAsInLibrary(item, lib))} />
      )}
    </>
  );
}
