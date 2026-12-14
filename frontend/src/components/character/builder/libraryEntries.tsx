// Added for Mistwarden on 2026-12-06.
/**
 * The builder's items and spells drawn as the Library draws them (LibraryRow):
 * symbol, name, type pill, line 2, the details below on a tap. An entry is
 * matched to the campaign's library by name (a spell by its id first); one
 * without a match gets the generic symbol and no details. The left edge
 * carries the entry's origin colour.
 */

import { useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import LibraryRow, { useLibraryColumns } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { ItemDescription } from '@/components/campaign/ItemLibrary';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { KIND_WORDS, LEVEL_WORDS, RARITY_WORDS, SCHOOL_WORDS, itemLine, itemSymbol, itemType, spellLine, spellSymbol, spellType, type RowLine } from '@/utils/libraryRowContent';
import { levelInWords } from '@/utils/spells';
import { cn } from '@/utils/cn';
import type { ItemSummary } from '@/types/items';
import type { BuilderItem, BuilderSpell, Origin } from '@/utils/characterBuilder';

const ACCENT: Record<Origin, string> = {
  background: 'border-l-damage-ink', class: 'border-l-info-ink', species: 'border-l-success-ink', extra: 'border-l-warning-ink',
};
const NO_LINE: RowLine = { value: '', facts: [] };
// The builder has no room for the source pill on a phone; the book shows in the details.
const NO_SOURCE = { label: '', own: true };

/** "A pouch of 10 darts (spare)" → "pouch of 10 darts": no article, count or note. */
const plainName = (name: string) => name.toLowerCase().replace(/\(.*?\)/g, '').replace(/^(?:an?|the|\d+|one|two|three|four|five|ten|twenty)\s+/, '').trim();

/** The library item of that name, singular or plural. */
export function libraryItem(items: ItemSummary[], name: string): ItemSummary | undefined {
  const want = plainName(name);
  return items.find((i) => i.name.toLowerCase() === want) ?? items.find((i) => i.name.toLowerCase() === want.replace(/s$/, ''));
}

/** A Library list: rounded card, its columns measured over the whole library as the Library tab measures them. */
export function EntryList({ campaignId, kind, children }: { campaignId: string | null; kind: 'items' | 'spells'; children: React.ReactNode }) {
  const items = useCampaignItemsQuery(campaignId, kind === 'items').data ?? [];
  const ref = useLibraryColumns<HTMLDivElement>(kind === 'items'
    ? { line2: [KIND_WORDS, [...new Set(items.map((i) => itemLine(i).facts[0]))]], types: [...RARITY_WORDS], sources: [] }
    : { line2: [LEVEL_WORDS], types: [...SCHOOL_WORDS], sources: [] });
  return <div ref={ref} className="library-rows-typed overflow-hidden rounded-[10px] border border-ink/12"><ul>{children}</ul></div>;
}

/** A row; tapped, its details and `action` (Remove) below it, as the Library shows edit and delete. */
function Entry({ origin, children, action, ...row }: Omit<React.ComponentProps<typeof LibraryRow>, 'expanded' | 'onToggle' | 'children' | 'source'> & {
  origin: Origin; children: React.ReactNode; action?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <LibraryRow {...row} source={NO_SOURCE} expanded={open} onToggle={() => setOpen(!open)} className={cn('border-l-[3px]', ACCENT[origin])}>
      {open && <div className="space-y-2 px-4 pb-3 text-[13px] text-ink-muted">{children}{action}</div>}
    </LibraryRow>
  );
}

/** `showWeight` off: the campaign does not track encumbrance, so the details name no weight (p12). */
export function ItemEntry({ campaignId, name, origin, showWeight = true }: { campaignId: string | null; name: string; origin: Origin; showWeight?: boolean }) {
  const item = libraryItem(useCampaignItemsQuery(campaignId, true).data ?? [], name);
  return (
    <Entry origin={origin} name={name}
      symbol={<SymbolDisc {...(item ? itemSymbol(item.kind, item.rarity) : itemSymbol('', null))} className="size-10" />}
      type={item ? itemType(item.rarity) : null} line={item ? itemLine(item) : NO_LINE}>
      {item ? <ItemDescription campaignId={campaignId} item={item} showWeight={showWeight} /> : 'Not in the Item Library.'}
    </Entry>
  );
}

/** An added item, for the narrow aside: symbol and name (the details on a tap), then its quantity and Remove across the row. */
export function AddedItem({ campaignId, item, onQuantity, onRemove, showWeight = true }: {
  campaignId: string | null; item: BuilderItem; onQuantity: (n: number) => void; onRemove: () => void; showWeight?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const items = useCampaignItemsQuery(campaignId, true).data ?? [];
  const row = items.find((i) => i.id === item.libraryItemId) ?? libraryItem(items, item.name);
  const type = row?.rarity ? itemType(row.rarity) : null;
  const line = row && itemLine(row);
  const quantity = (n: number) => onQuantity(Math.min(999, Math.max(1, Math.floor(n) || 1)));
  const step = 'grid w-11 shrink-0 place-items-center text-ink hover:bg-ink/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';
  return (
    <li className={cn('border-l-[3px] border-t border-t-ink/12 first:border-t-0', ACCENT.extra)}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 p-3 pb-2 text-left hover:bg-brand/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
        <SymbolDisc {...(row ? itemSymbol(row.kind, row.rarity) : itemSymbol('', null))} className="size-10 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[1rem] leading-5 font-semibold wrap-anywhere text-ink">{item.name}</span>
          {line && (
            <span className="mt-0.5 flex items-center gap-2 text-[13px] leading-[18px] text-ink-muted">
              <span className="min-w-0 flex-1"><b className="text-ink">{line.value}</b>{line.facts.filter(Boolean).map((f, i) => <span key={i}> · {f}</span>)}</span>
              {type && <span className="library-row-type shrink-0 text-[11px] leading-4 font-semibold tracking-[.02em]" style={{ '--type': type.color } as React.CSSProperties}>{type.label}</span>}
            </span>
          )}
        </span>
      </button>
      <div className="flex gap-2 px-3 pb-3">
        <div className="flex h-11 min-w-0 flex-1 overflow-hidden rounded-[10px] border border-ink-muted/30 bg-surface-light focus-within:ring-2 focus-within:ring-brand">
          <button type="button" aria-label={`Fewer ${item.name}`} disabled={item.quantity <= 1} onClick={() => quantity(item.quantity - 1)} className={step}><Minus className="size-[18px]" aria-hidden="true" /></button>
          <input type="number" min={1} max={999} aria-label={`Quantity of ${item.name}`} value={item.quantity}
            onFocus={(e) => e.target.select()} onChange={(e) => quantity(Number(e.target.value))}
            className="input-field-number min-w-0 flex-1 border-0 bg-transparent p-0 text-center text-xl font-bold text-ink outline-none" />
          <button type="button" aria-label={`More ${item.name}`} disabled={item.quantity >= 999} onClick={() => quantity(item.quantity + 1)} className={step}><Plus className="size-[18px]" aria-hidden="true" /></button>
        </div>
        <button type="button" aria-label={`Remove ${item.name}`} onClick={onRemove}
          className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-ink-muted/30 bg-surface-light text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand">
          <Trash2 className="size-[18px]" aria-hidden="true" />
        </button>
      </div>
      {open && <div className="px-3 pb-3 text-[13px] text-ink-muted">{row ? <ItemDescription campaignId={campaignId} item={row} showWeight={showWeight} /> : 'Not in the Item Library.'}</div>}
    </li>
  );
}

export function SpellEntry({ campaignId, spell, origin, onRemove }: { campaignId: string | null; spell: BuilderSpell; origin: Origin; onRemove: () => void }) {
  const list = useCampaignSpellsQuery(campaignId, true).data ?? [];
  const row = list.find((s) => s.id === spell.librarySpellId) ?? list.find((s) => s.name.toLowerCase() === spell.name.toLowerCase());
  return (
    <Entry origin={origin} name={spell.name}
      action={<button type="button" onClick={onRemove} aria-label={`Remove ${spell.name}`} className="touch-target inline-flex items-center text-xs text-brand-ink hover:underline">Remove</button>}
      symbol={<SymbolDisc {...spellSymbol(row?.school)} className="size-10" />}
      type={spellType(row?.school)} line={row ? spellLine(row) : { value: levelInWords(spell.level), facts: [] }}>
      {spell.description ? <p className="whitespace-pre-wrap">{spell.description}</p> : row ? <SpellDetails campaignId={campaignId} spell={row} /> : 'Not in the Spell Library.'}
    </Entry>
  );
}
