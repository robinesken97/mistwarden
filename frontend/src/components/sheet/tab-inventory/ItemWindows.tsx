// Added for Mistwarden on 2026-12-25.
/**
 * What adds and edits the Inventory's rows: the "Add item" row at the end of Carried, the app's item picker (picks are
 * saved at Done, in one save; Cancel saves nothing), and the window over one row, with the editor's own fields (ItemFields),
 * for an item typed by hand or one changed.
 */

import { useState } from 'react';
import { Package, Plus } from 'lucide-react';
import ItemFields from '@/components/character-sheets/fifth-edition/components/ItemFields';
import { FIELD_BOX } from '@/components/campaign/npcEditor/shared';
import { ItemPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { listFullMessage, listIsFull } from '@/components/character-sheets/ListLimitNote';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { Button, Field, Input, Modal } from '@/components/ui';
import { Row } from '@/components/ui/Row';
import { CAP } from '@/components/ui/SettingsBlocks';
import { SHEET_LIST_MAX, SHEET_SHORT_TEXT_MAX } from '@/constants/sheetLimits';
import type { FifthEditionInventoryItem as InventoryItem } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import { cn } from '@/utils/cn';
import { withLibraryItem } from '@/utils/libraryRows';
import { useUnsaved } from '@/components/common/useUnsaved';

/** `onHand`: a second way beside the library's, an item typed by hand (where the row itself opens the library). */
export function AddItemRow({ inventory, onPress, onHand }: { inventory: InventoryItem[]; onPress: () => void; onHand?: () => void }) {
  const full = listIsFull(inventory);
  return (
    <div data-row-item="">
      <Row
        className="relative"
        lead={<span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-dashed border-ink/30 text-ink-secondary"><Plus className="size-5" /></span>}
        title={(
          <button type="button" disabled={full} onClick={onPress}
            className={cn(CAP, 'block min-h-0! min-w-0! text-left text-ink-secondary outline-hidden after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-brand disabled:opacity-50')}>
            Add item
          </button>
        )}
        line={full ? listFullMessage(SHEET_LIST_MAX) : undefined}
        trailing={onHand && <Button variant="soft" className="relative z-10" disabled={full} aria-label="Add an item by hand" onClick={onHand}>By hand</Button>}
      />
    </div>
  );
}

export function ItemLibrary({ inventory, campaignId, addItems, onClose }: {
  inventory: InventoryItem[];
  campaignId: string;
  addItems: NonNullable<SheetLive['addItems']>;
  onClose: () => void;
}) {
  const [picks, setPicks] = useState<ItemSummary[]>([]);
  return (
    <ItemPicker
      campaignId={campaignId}
      onClose={onClose}
      onDone={() => {
        if (picks.length) void addItems((stored) => picks.reduce(withLibraryItem, stored));
        onClose();
      }}
      rowState={(item) => ({ chosen: picks.some((p) => p.id === item.id) })}
      toggles={{ onUnpick: (item) => setPicks(picks.filter((p) => p.id !== item.id)) }}
      onPick={(item) => {
        const before = picks.reduce(withLibraryItem, inventory);
        const next = withLibraryItem(before, item);
        if (next.length > before.length && next.length > SHEET_LIST_MAX) return { refused: listFullMessage(SHEET_LIST_MAX) };
        setPicks([...picks, item]);
        return next.length > before.length ? `Added ${item.name}.` : `One more ${item.name}.`;
      }}
    />
  );
}

/** One row of the inventory in a window. `onSave` says whether it was taken; refused, the window stays as it is. */
export function ItemWindow({ title, done, start, campaignId, onSave, onClose }: {
  title: string;
  done: string;
  start: InventoryItem;
  campaignId: string | null;
  onSave: (item: InventoryItem) => Promise<boolean>;
  onClose: () => void;
}) {
  const [item, setItem] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (path: string, value: unknown) => {
    setProblem(null);
    setItem((before) => {
      const [field, inner] = path.split('.');
      if (!field) return value as InventoryItem;
      return { ...before, [field]: inner ? { ...(before[field as keyof InventoryItem] as object), [inner]: value } : value };
    });
  };
  const unsaved = useUnsaved(JSON.stringify(item) !== JSON.stringify(start), onClose, { busy });
  const save = async () => {
    const name = item.name.trim();
    if (!name) return setProblem('Name this item.');
    setBusy(true);
    if (await onSave({ ...item, name })) onClose();
    else setBusy(false);
  };
  return (
    <Modal mid open onClose={unsaved.close} title={title} icon={Package} size="sm" phoneSheet
      footer={(
        <>
          <Button variant="soft" onClick={unsaved.close}>Cancel</Button>
          <Button variant="soft-accent" loading={busy} onClick={() => void save()}>{done}</Button>
        </>
      )}>
      {unsaved.dialog}
      <div className="flex flex-col gap-6">
        <Field label="Name" error={problem ?? undefined}>
          {(props) => <Input {...props} value={item.name} className={cn(FIELD_BOX, 'w-full')} onChange={(e) => set('name', e.target.value)} maxLength={SHEET_SHORT_TEXT_MAX} autoComplete="off" data-autofocus={start.name ? undefined : ''} />}
        </Field>
        <ItemFields item={item} id="item-window" campaignId={campaignId} set={set} />
      </div>
    </Modal>
  );
}
