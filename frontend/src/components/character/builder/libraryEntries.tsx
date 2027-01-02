// Added for Mistwarden on 2026-12-06.
/**
 * The builder's items and spells on the shared Row: symbol, name, one line of facts, the control at the row's end;
 * a press opens the entry's text on the lighter surface. An entry is matched to the campaign's library by name
 * (a spell by its id first); one without a match gets the generic symbol and no details.
 */

import Unfold from '@/components/ui/Unfold';
import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import { RarityRing } from '@/components/campaign/LibraryRow';
import { Row } from '@/components/ui/Row';
import QuantitySelect from '@/components/ui/QuantitySelect';
import RuleText from '@/components/ui/RuleText';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { ItemDescription } from '@/components/campaign/ItemLibrary';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { itemDisplayName, itemSymbol, itemType, rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { levelInWords } from '@/utils/spells';
import { srdArmorByName } from '@/utils/rules/fifthEdition';
import { srdWeaponByName } from '@/utils/rules/effects/attacks';
import { gearNamed } from '@/utils/gearNames';
import { cn } from '@/utils/cn';
import type { ItemSummary } from '@/types/items';
import type { BuilderItem, BuilderSpell } from '@/utils/characterBuilder';
import { OPENED, BUTTON_ROW } from './lists';

/** "A pouch of 10 darts (spare)" → "pouch of 10 darts": no article, count or note. */
const plainName = (name: string) => name.toLowerCase().replace(/\(.*?\)/g, '').replace(/^(?:an?|the|\d+|one|two|three|four|five|ten|twenty)\s+/, '').trim();

/** The library item of that name (utils/gearNames.ts), as it is written, then without its count, singular or plural. A class's "bolts" are a crossbow's. */
export function libraryItem(items: ItemSummary[], name: string): ItemSummary | undefined {
  const want = plainName(name).replace(/^bolts?$/, 'crossbow bolts');
  for (const form of [name, want, want.replace(/s$/, ''), want.replace(/es$/, '')]) {
    const item = gearNamed(items, form);
    if (item) return item;
  }
  return undefined;
}

/** A row's second line, its parts set apart. */
export const rowParts = (parts: Array<string | null | undefined | false>) => {
  const kept = parts.filter((p): p is string => !!p);
  return kept.length ? <span className="library-row-parts">{kept.map((p) => <span key={p}>{p}</span>)}</span> : undefined;
};

/** One ruled row: a press opens `children` below it; `control` stands at its end, beside the press, `below` stays under it. */
export function Entry({ lead, title, line, control, children, below, peek }: {
  lead: ReactNode; title: ReactNode; line?: ReactNode; control?: ReactNode; children?: ReactNode; below?: ReactNode;
  /** The line is the short of what opens: gone while open, and a chevron says that there is more. */
  peek?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = open && !!children;
  const Chevron = shown ? ChevronDown : ChevronRight;
  return (
    <div data-row-item="" data-open={shown ? '' : undefined} className={cn(shown && OPENED)}>
      <div className="flex items-center gap-2">
        {/* Nothing to open (a row that only holds a choice below it): no button. */}
        <Row {...(children ? { ...BUTTON_ROW, 'aria-expanded': open, onClick: () => setOpen(!open) } : {})} lead={lead} title={title} line={peek && shown ? undefined : line}
          trailing={peek && children ? <Chevron className={cn('size-5', shown ? 'text-brand-ink' : 'text-ink-secondary')} aria-hidden="true" /> : undefined}
          className="min-w-0 flex-1 text-left focus-visible:rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" />
        {control}
      </div>
      {/* A choice under the opened details keeps the closed row's air: the last line ends on its baseline, 12 px under it. */}
      <Unfold open={shown}><div className={cn('ml-13 flex flex-col items-start gap-2 text-sm leading-5 text-ink-secondary empty:hidden', !!below && 'pb-3 [&>:last-child]:[text-box:trim-end_cap_alphabetic]')}>{children}</div></Unfold>
      {below && <div className="ml-13 pb-3">{below}</div>}
    </div>
  );
}

const REMOVE = 'touch-target inline-flex items-center text-sm font-semibold text-danger-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand';

/** `showWeight` off: the campaign does not track encumbrance, so neither line nor details name a weight (p12). */
function itemFacts(item: ItemSummary | undefined, showWeight: boolean) {
  if (!item) return undefined;
  const rarity = item.rarity ? itemType(item.rarity).label : null;
  return rowParts([rarity, showWeight && item.weightLb != null && `${item.weightLb} lb`]);
}
/** The symbol of an item the library does not hold, by what its name says it is: as the inventory draws it, the sack for any other. */
function namedSymbol(name: string) {
  const plain = plainName(name);
  const kind = srdWeaponByName(plain) || /\bweapons?\b/.test(plain) ? 'weapon' : srdArmorByName(plain) ? 'armor' : /\bpotion\b/.test(plain) ? 'potion' : '';
  return itemSymbol(kind, { name: plain });
}
export const itemLead = (item: ItemSummary | undefined, name: string) => (item ? <RarityRing item={item} /> : <SymbolDisc {...namedSymbol(name)} className="size-10" />);

export function ItemEntry({ campaignId, name, showWeight = true }: { campaignId: string | null; name: string; showWeight?: boolean }) {
  const item = libraryItem(useCampaignItemsQuery(campaignId, true).data ?? [], name);
  return (
    <Entry title={itemDisplayName(name)} lead={itemLead(item, name)} line={itemFacts(item, showWeight)}>
      {item ? <ItemDescription campaignId={campaignId} item={item} showWeight={showWeight} /> : <p>Not in the Item Library.</p>}
    </Entry>
  );
}

/** An added item: its quantity at the row's end, Remove in the opened row. */
export function AddedItem({ campaignId, item, onQuantity, onRemove, showWeight = true }: {
  campaignId: string | null; item: BuilderItem; onQuantity: (n: number) => void; onRemove: () => void; showWeight?: boolean;
}) {
  const items = useCampaignItemsQuery(campaignId, true).data ?? [];
  const row = items.find((i) => i.id === item.libraryItemId) ?? libraryItem(items, item.name);
  return (
    <Entry title={itemDisplayName(item.name)} lead={itemLead(row, item.name)} line={itemFacts(row, showWeight)}
      control={<QuantitySelect value={item.quantity} onChange={(n) => onQuantity(Math.min(999, Math.max(1, Math.floor(n) || 1)))} aria-label={`Quantity of ${item.name}`} />}>
      {row ? <ItemDescription campaignId={campaignId} item={row} showWeight={showWeight} /> : <p>Not in the Item Library.</p>}
      <button type="button" onClick={onRemove} aria-label={`Remove ${item.name}`} className={REMOVE}>Remove</button>
    </Entry>
  );
}

/** A chosen spell: the row as the spell picker draws it; its check takes the pick back. */
export function SpellEntry({ campaignId, spell, onRemove, removeLabel = `Remove ${spell.name}`, withLevel }: { campaignId: string | null; spell: BuilderSpell; onRemove: () => void; removeLabel?: string; /** Its level first on the line: a list not grouped by level. */ withLevel?: boolean }) {
  const list = useCampaignSpellsQuery(campaignId, true).data ?? [];
  const row = list.find((s) => s.id === spell.librarySpellId) ?? list.find((s) => s.name.toLowerCase() === spell.name.toLowerCase());
  // A normal action goes without saying; a longer casting time stays in words.
  const facts = row
    ? [row.ritual ? 'Ritual' : row.school, row.castingTime && !/^1 action$/i.test(row.castingTime) && row.castingTime, row.range && rangeInBrief(row.range)]
    : [levelInWords(spell.level)];
  return (
    <Entry title={spell.name} lead={<SymbolDisc {...spellSymbol(row ?? { name: spell.name })} className="size-10" />} line={rowParts(withLevel && row ? [levelInWords(spell.level), ...facts] : facts)}
      control={(
        <button type="button" onClick={onRemove} aria-label={removeLabel}
          className="-mr-3 grid size-11 shrink-0 place-items-center rounded-full text-brand-ink hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand">
          <Check className="size-5" aria-hidden="true" />
        </button>
      )}>
      {spell.description ? <p className="whitespace-pre-wrap"><RuleText text={spell.description} /></p> : row ? <SpellDetails campaignId={campaignId} spell={row} bare /> : <p>Not in the Spell Library.</p>}
    </Entry>
  );
}
