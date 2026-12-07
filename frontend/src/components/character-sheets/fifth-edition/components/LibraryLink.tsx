/**
 * Under a 5E sheet's row linked to the Item or Spell Library: what the
 * library says of it, read live (the sheet keeps only the fields it copied),
 * and in the editor "Library changed — apply?" once the library row it
 * resolves to changed since it was copied. Draws nothing for a link the
 * campaign's list does not show (a deleted row, or a hidden item another
 * player holds).
 */

import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useCampaignItemsQuery, useCampaignSpellsQuery } from '@/hooks/queries';
import api from '@/services/api';
import { SpellDetails } from '@/components/campaign/SpellLibrary';
import { libraryChanged, linkedItem, linkedSpell, itemSummary } from '@/utils/libraryRows';
import type { FifthEditionInventoryItem, FifthEditionSpell } from '@/types/game-systems';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

export function LinkedItem({ campaignId, row, onApply }: {
  campaignId: string;
  row: FifthEditionInventoryItem;
  /** The editor's: copies the library's fields onto the row. */
  onApply?: (item: ItemSummary) => void;
}) {
  const items = useCampaignItemsQuery(campaignId);
  const item = items.data ? linkedItem(items.data, row) : null;
  if (!item) return null;
  return (
    <LinkedRow name={row.name} changed={!!onApply && libraryChanged(row, item)} onApply={() => onApply?.(item)}>
      <ItemDetails campaignId={campaignId} item={item} />
    </LinkedRow>
  );
}

export function LinkedSpell({ campaignId, row, onApply }: {
  campaignId: string;
  row: FifthEditionSpell;
  onApply?: (spell: SpellSummary) => void;
}) {
  const spells = useCampaignSpellsQuery(campaignId);
  const spell = spells.data ? linkedSpell(spells.data, row) : null;
  if (!spell) return null;
  return (
    <LinkedRow name={row.name} changed={!!onApply && libraryChanged(row, spell)} onApply={() => onApply?.(spell)}>
      <SpellDetails campaignId={campaignId} spell={spell} />
    </LinkedRow>
  );
}

function LinkedRow({ name, changed, onApply, children }: { name: string; changed: boolean; onApply: () => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="w-full space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="touch-target inline-flex items-center gap-1 rounded-sm text-xs text-brand-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
        >
          {open ? <ChevronDown className="w-3 h-3" aria-hidden="true" /> : <ChevronRight className="w-3 h-3" aria-hidden="true" />}
          From the library
        </button>
        {changed && (
          <span className="inline-flex flex-wrap items-center gap-2 text-xs text-warning-ink">
            <span>Library changed — apply?</span>
            <Button type="button" variant="secondary" size="sm" onClick={onApply} aria-label={`Apply the library's changes to ${name}`}>
              Apply
            </Button>
          </span>
        )}
      </div>
      {open && children}
    </div>
  );
}

/** The item as the library has it now, its description read from the server. */
function ItemDetails({ campaignId, item }: { campaignId: string; item: ItemSummary }) {
  const full = useQuery({ queryKey: ['campaign-item', campaignId, item.id, item.updatedAt], queryFn: () => api.getCampaignItem(campaignId, item.id) });
  const facts: Array<[string, string | null]> = [
    ['Type', [item.subtype ?? item.kind, item.rarity].filter(Boolean).join(', ')],
    ['Attunement', item.requiresAttunement ? (item.attunementNote ? `Required (${item.attunementNote})` : 'Required') : null],
    ['Stats', itemSummary(item) || null],
  ];
  return (
    <div className="pb-1 space-y-2 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        {facts.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-ink-muted">{k}</dt><dd className="text-ink">{v}</dd></div>
        ))}
      </dl>
      {full.isLoading && <p className="text-xs text-ink-muted">Loading description...</p>}
      {full.data?.description && <div className="prose-notes text-xs text-ink"><Markdown>{full.data.description}</Markdown></div>}
      {full.data && full.data.description === null && <p className="text-xs text-ink-muted italic">Description available to the GM</p>}
    </div>
  );
}
