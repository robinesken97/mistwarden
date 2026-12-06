// ============================================
// The AoE panel's From spell: a spell from the campaign's Spell Library
// fills the template's shape and size, and the area's look and label. A
// spell without an area takes one of its name from below (withFallbackArea);
// one still without is listed greyed, so a search for it says why.
// ============================================

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import { Select } from '@/components/ui';
import { areaInWords, levelInWords, spellAoE, withFallbackArea, type SpellAoE } from '@/utils/spells';

/** How many matches the list shows at once; a search narrows the rest. */
const SHOWN = 40;

export default function SpellAreaPicker({ campaignId, onPick }: { campaignId: string; onPick: (aoe: SpellAoE) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex shrink-0 flex-col gap-u8">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-u8 self-start text-sm font-medium text-brand-ink hover:underline"
      >
        {open ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
        From spell…
      </button>
      {open && <SpellSearch campaignId={campaignId} onPick={onPick} />}
    </div>
  );
}

/** The search, asked of the server only once From spell is opened. */
function SpellSearch({ campaignId, onPick }: { campaignId: string; onPick: (aoe: SpellAoE) => void }) {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const spells = useCampaignSpellsQuery(campaignId);

  const matches = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    return (spells.data ?? []).filter((s) => (!wanted || s.name.toLowerCase().includes(wanted)) && (level === '' || s.level === Number(level)));
  }, [spells.data, search, level]);

  return (
    <>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Spell name"
        aria-label="Spell name"
        className="input-field h-10 pointer-coarse:h-11 w-full text-sm pointer-coarse:text-base"
      />
      <Select aria-label="Spell level" value={level} onChange={(e) => setLevel(e.target.value)} className="text-sm pointer-coarse:text-base">
        <option value="">All levels</option>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
      </Select>
      {spells.isLoading && <p className="text-xs text-stone-gray">Loading spells...</p>}
      {spells.isSuccess && matches.length === 0 && <p className="text-xs text-stone-gray">No spell of that name.</p>}
      {/* Its focus rings drawn inside the buttons: the list scrolls, which would cut off a ring outside them. */}
      <ul aria-label="Spells" className="max-h-48 overflow-y-auto overscroll-contain space-y-u4">
        {matches.slice(0, SHOWN).map((listed) => {
          const spell = withFallbackArea(listed, spells.data ?? []);
          const aoe = spellAoE(spell);
          return (
            <li key={spell.id}>
              <button
                type="button"
                disabled={!aoe}
                onClick={() => aoe && onPick(aoe)}
                className="touch-target w-full text-left px-u8 py-u4 rounded-sm text-xs hover:bg-moss-green/10 disabled:opacity-50 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
              >
                <span className="block font-medium text-ink">{spell.name}</span>
                <span className="block text-ink-muted">{spell.area ? areaInWords(spell.area) : 'no area'}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
