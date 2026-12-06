// Added for Mistwarden on 2026-12-06.
/**
 * The builder's items and spells drawn as the Library draws them (LibraryRow):
 * symbol, name, type pill, line 2, the details below on a tap. An entry is
 * matched to the campaign's library by name (a spell by its id first); one
 * without a match gets the generic symbol and no details. The left edge
 * carries the entry's origin colour.
 */

import { useState } from 'react';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import LibraryRow, { useLibraryColumns } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { ItemDescription } from '@/components/campaign/ItemLibrary';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { KIND_WORDS, LEVEL_WORDS, RARITY_WORDS, SCHOOL_WORDS, itemLine, itemSymbol, itemType, spellLine, spellSymbol, spellType, type RowLine } from '@/utils/libraryRowContent';
import { levelInWords } from '@/utils/spells';
import { cn } from '@/utils/cn';
import type { ItemSummary } from '@/types/items';
import type { BuilderSpell, Origin } from '@/utils/characterBuilder';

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
export function EntryList({ campaignId, kind, children }: { campaignId: string; kind: 'items' | 'spells'; children: React.ReactNode }) {
  const items = useCampaignItemsQuery(kind === 'items' ? campaignId : null).data ?? [];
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

export function ItemEntry({ campaignId, name, origin }: { campaignId: string; name: string; origin: Origin }) {
  const item = libraryItem(useCampaignItemsQuery(campaignId).data ?? [], name);
  return (
    <Entry origin={origin} name={name}
      symbol={<SymbolDisc {...(item ? itemSymbol(item.kind, item.rarity) : itemSymbol('', null))} className="size-10" />}
      type={item ? itemType(item.rarity) : null} line={item ? itemLine(item) : NO_LINE}>
      {item ? <ItemDescription campaignId={campaignId} item={item} /> : 'Not in the Item Library.'}
    </Entry>
  );
}

export function SpellEntry({ campaignId, spell, origin, onRemove }: { campaignId: string; spell: BuilderSpell; origin: Origin; onRemove: () => void }) {
  const list = useCampaignSpellsQuery(campaignId).data ?? [];
  const row = list.find((s) => s.id === spell.librarySpellId) ?? list.find((s) => s.name.toLowerCase() === spell.name.toLowerCase());
  return (
    <Entry origin={origin} name={spell.name}
      action={<button type="button" onClick={onRemove} aria-label={`Remove ${spell.name}`} className="touch-target inline-flex items-center text-xs text-brand-ink hover:underline">Remove</button>}
      symbol={<SymbolDisc {...spellSymbol(row?.school)} className="size-10" />}
      type={spellType(row?.school)} line={row ? spellLine(row) : { value: levelInWords(spell.level), facts: [] }}>
      {row ? <SpellDetails campaignId={campaignId} spell={row} /> : 'Not in the Spell Library.'}
    </Entry>
  );
}
