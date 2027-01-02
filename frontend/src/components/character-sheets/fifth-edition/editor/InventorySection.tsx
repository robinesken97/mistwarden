// Added for Mistwarden on 2026-12-25.
// The sheet editor's "Inventory" section: the purse, then the items.

import { useState } from 'react';
import { BookOpen, Weight } from 'lucide-react';
import { UnitCoin, type Coin } from '@/components/ui/Price';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { RowGroup } from '@/components/ui/Row';
import { EditorHead } from '@/components/campaign/EditorWindow';
import { carriedGlyph } from '@/utils/libraryRowContent';
import ListLimitNote, { listIsFull } from '../../ListLimitNote';
import ItemFields, { NEW_ITEM } from '../components/ItemFields';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import { libraryChanged } from '@/utils/libraryRows';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { fifthEditionAttunementMax } from '@/utils/rules/fifthEdition';
import { gearWarnings } from '@/utils/sheetWarnings';
import type { ItemSummary } from '@/types/items';
import { useLibraryReadable, useLinkedItems } from '../components/LibraryLink';
import BackTo from '@/components/ui/BackTo';
import { AddRow, ListRow, NoRows, NumberEntry, TextEntry, type EditorForm } from './shared';

const COINS: readonly [Coin, string][] = [['cp', 'Copper'], ['sp', 'Silver'], ['ep', 'Electrum'], ['gp', 'Gold'], ['pp', 'Platinum']];

interface Props {
  form: EditorForm;
  onRemove: (index: number) => void;
  onAddFromLibrary: () => void;
}

/** The rows' library entries: only where the library can be read (LibraryLink.tsx useLibraryReadable). */
function LinkedItems({ campaignId, rows, children }: { campaignId: string | null; rows: readonly FifthEditionInventoryItem[]; children: (linked: readonly (ItemSummary | null | undefined)[]) => React.ReactNode }) {
  const { linked } = useLinkedItems(campaignId, rows);
  return children(linked);
}

export default function InventorySection({ form, onRemove, onAddFromLibrary }: Props) {
  const { data, errors, update, newRow, campaignId, opened } = form;
  const readable = useLibraryReadable(campaignId);
  const [open, setOpen] = useState<number | null>(null);
  const items = data.inventory ?? [];

  const list = (linked: readonly (ItemSummary | null | undefined)[]) => {
    const warned = gearWarnings(items, linked, readProficiencyGroups(data), fifthEditionAttunementMax(data));
    return (
    <RowGroup title="Items">
      {items.length === 0 && <NoRows>No items in inventory yet.</NoRows>}
      {items.map((item, index) => {
        const error = errors[`inventory.${index}.name`];
        const link = linked[index];
        return (
          <ListRow key={index}
            symbol={<SymbolGlyph src={carriedGlyph(item)} />}
            title={item.name || 'New item'}
            parts={[
              `Quantity ${item.quantity ?? 1}`,
              item.weight ? <span key="w" className="inline-flex items-center gap-1.5"><Weight aria-hidden="true" className="size-3.5" />{`${item.weight} lb`}</span> : null,
              item.equipped ? 'Equipped' : null,
              // A closed row says it too: the offer to apply it is inside.
              link && libraryChanged(item, link) ? <span key="lib" className="text-warning-ink">Library changed</span> : null,
            ].filter(Boolean)}
            warnings={[...warned.held(index), ...warned.attuned(index)]}
            open={open === index || !!error}
            onToggle={() => setOpen(open === index ? null : index)}
            removeLabel={`Remove ${item.name || 'item'}`}
            onRemove={() => { setOpen(null); onRemove(index); }}
          >
            <TextEntry label="Name" id={`item-${index}-name`} aria-label={`Name of item ${index + 1}`} placeholder="Item Name"
              autoFocus={!item.name} maxLength={SHEET_SHORT_TEXT_MAX} onFocus={() => setOpen(index)} value={item.name || ''} onChange={(value) => update(`inventory.${index}.name`, value)} error={error} />
            {!!opened.inventory?.[index]?.name && opened.inventory[index].name !== item.name && (
              <BackTo to={opened.inventory[index].name} label="Name" onClick={() => update(`inventory.${index}.name`, opened.inventory![index].name)} />
            )}
            <ItemFields item={item} id={`item-${index}`} campaignId={campaignId}
              set={(path, value) => update(path ? `inventory.${index}.${path}` : `inventory.${index}`, value)} />
          </ListRow>
        );
      })}
      <AddRow icon={BookOpen} onClick={onAddFromLibrary}>Add from library</AddRow>
      <AddRow disabled={listIsFull(data.inventory)} onClick={() => { setOpen(items.length); update('inventory', [...items, newRow({ ...NEW_ITEM })]); }}>
        Add an item
      </AddRow>
      <ListLimitNote full={listIsFull(data.inventory)} />
    </RowGroup>
    );
  };

  return (
    <>
      <EditorHead>Coins</EditorHead>
      <div className="field-row grid grid-cols-5 gap-x-2">
        {COINS.map(([coin, name]) => (
          <NumberEntry key={coin} label={<UnitCoin coin={coin} size={24} />} id={`currency-${coin}`} aria-label={`${name} (${coin.toUpperCase()})`} title={name}
            min={0} fallback={0} value={data.currency?.[coin] ?? 0}
            onChange={(v) => update(`currency.${coin}`, v)} />
        ))}
      </div>

      {readable ? <LinkedItems campaignId={campaignId} rows={items}>{list}</LinkedItems> : list([])}
    </>
  );
}
