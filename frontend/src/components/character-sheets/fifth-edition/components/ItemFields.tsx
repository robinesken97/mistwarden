// Added for Mistwarden on 2026-12-25.
/**
 * The fields of one inventory row, below its name: the sheet editor's rows and the new sheet's "Edit item" window
 * (components/sheet/tab-inventory). `set` writes one field by its path within the row; '' is the whole row.
 */

import { Select } from '@/components/ui/Input';
import CheckChip from '@/components/ui/CheckChip';
import NumberField from '@/components/ui/NumberField';
import { FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { appliedItem } from '@/utils/libraryRows';
import { MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE, takenOffRow } from '@/utils/rules/fifthEdition';
import { LinkedItem } from './LibraryLink';

/** A row typed by hand, before anything is written in it. */
export const NEW_ITEM: FifthEditionInventoryItem = { name: '', quantity: 1, weight: 0, notes: '', equipped: false, requiresAttunement: false, attuned: false, value: 0 };

const ARMOR_BASE_DEFAULT = { light: 11, medium: 14, heavy: 16, shield: 2 } as const;

interface Props {
  item: FifthEditionInventoryItem;
  /** Unique on the page: the fields' ids start with it. */
  id: string;
  campaignId?: string | null;
  set: (path: string, value: unknown) => void;
  /** In the new sheet's window: the app's field look, 24 px between the fields' rows (the window's gap), nothing wider than two or three boxes. */
  inWindow?: boolean;
  /** In a row of the sheet editor: the window's layout in the editor's boxes, everything in the middle. */
  inEditor?: boolean;
}

const LABEL = 'block text-xs font-semibold text-ink-secondary mb-1';
const BOX = 'w-full px-2 py-1 border border-ink/20 rounded-sm focus:outline-hidden focus:ring-2 focus:ring-brand';
/** A label 12 px of ink over its box (design rules §1). */
const WINDOW_LABEL = 'mb-3 block text-sm font-semibold text-ink [text-box:trim-both_cap_alphabetic]';
const WINDOW_BOX = 'input-field w-full';

export default function ItemFields({ item, id, campaignId, set, inWindow: asWindow, inEditor }: Props) {
  const inWindow = asWindow || inEditor;
  const label = cn(inWindow ? WINDOW_LABEL : LABEL, inEditor && 'text-center');
  const box = inEditor ? cn(FIELD_BOX, 'w-full') : inWindow ? WINDOW_BOX : BOX;
  const number = inEditor ? cn(NUMBER_BOX, 'w-full') : `${box} text-center`;
  const tall = inWindow ? number : `${box} h-10 text-center`;
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={`${id}-quantity`} className={label}>Quantity</label>
          <NumberField id={`${id}-quantity`} min={0} value={item.quantity} onChange={(v) => set('quantity', v)} className={number} fallback={1} placeholder="1" />
        </div>
        <div>
          <label htmlFor={`${id}-weight`} className={label}>Weight (lb)</label>
          {/* The one genuinely fractional field on the sheet: half a pound of rations is a real weight. */}
          <NumberField id={`${id}-weight`} min={0} step="0.1" integer={false} value={item.weight} onChange={(v) => set('weight', v)} className={number} fallback={0} />
        </div>
        <div>
          <label htmlFor={`${id}-value`} className={label}>Value (gp)</label>
          {/* Prices run to silver and copper: 5 sp is 0.5 gp. */}
          <NumberField id={`${id}-value`} min={0} step="0.01" integer={false} value={item.value} onChange={(v) => set('value', v)} className={number} fallback={0} />
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-notes`} className={label}>Notes</label>
        <input id={`${id}-notes`} type="text" value={item.notes || ''} onChange={(e) => set('notes', e.target.value)}
          placeholder="Item description or notes" className={box} />
      </div>
      {/* What the sheet works out Armor Class and speed from: the weight class, what it gives, a magic bonus, the Strength it asks for. */}
      <div className={inWindow ? 'grid grid-cols-2 gap-x-2 gap-y-6' : 'grid grid-cols-2 gap-2 sm:grid-cols-4'}>
        <div>
          <label htmlFor={`${id}-armor-kind`} className={label}>Armor</label>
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
            className={inEditor ? SELECT_BOX : 'w-full'}
          >
            <option value="">None</option>
            <option value="light">Light</option>
            <option value="medium">Medium</option>
            <option value="heavy">Heavy</option>
            <option value="shield">Shield</option>
          </Select>
        </div>
        {/* A flat Armor Class bonus from a row that is not armor (a ring, a cloak): counted while equipped, and attuned where it asks. */}
        {!item.armor && (
          <div>
            <label htmlFor={`${id}-ac-bonus`} className={label}>AC bonus</label>
            <NumberField id={`${id}-ac-bonus`} min={MIN_BONUS_OVERRIDE} max={MAX_BONUS_OVERRIDE} value={item.acBonus ?? 0}
              onChange={(v) => {
                set('acBonus', v === 0 ? undefined : v);
                if (v !== 0) set('equippable', true);
              }}
              className={tall} fallback={0} />
          </div>
        )}
        {item.armor && (
          <>
            <div>
              <label htmlFor={`${id}-armor-base`} className={label}>{item.armor.kind === 'shield' ? 'Adds' : 'Base AC'}</label>
              <NumberField id={`${id}-armor-base`} min={0} max={30} value={item.armor.base} onChange={(v) => set('armor.base', v)} className={tall} fallback={0} />
            </div>
            <div>
              <label htmlFor={`${id}-armor-bonus`} className={label}>Magic bonus</label>
              <NumberField id={`${id}-armor-bonus`} min={-5} max={10} value={item.armor.bonus ?? 0}
                onChange={(v) => set('armor.bonus', v === 0 ? undefined : v)} className={tall} fallback={0} />
            </div>
            {item.armor.kind !== 'shield' && (
              <div>
                <label htmlFor={`${id}-armor-str`} className={label}>Strength needed</label>
                <NumberField id={`${id}-armor-str`} min={0} max={30} value={item.armor.strengthReq ?? 0}
                  onChange={(v) => set('armor.strengthReq', v === 0 ? undefined : v)} className={tall} fallback={0} />
              </div>
            )}
          </>
        )}
      </div>
      <div className={inWindow ? cn('flex flex-wrap items-center gap-2 text-sm', inEditor && 'justify-center') : 'flex flex-wrap items-center gap-x-4 gap-y-2 text-sm sm:flex-nowrap'}>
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
      {campaignId && item.libraryItemId && (
        <LinkedItem campaignId={campaignId} row={item} onApply={(lib) => set('', appliedItem(item, lib))} />
      )}
    </>
  );
}
