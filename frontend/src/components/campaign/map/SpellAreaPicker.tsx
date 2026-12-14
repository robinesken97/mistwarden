// ============================================
// The Spell area card's From spell (mock aura-zone 5 and 6): a field with the
// spell the area was filled from (LibraryField), which opens the shared
// picker (PickerDialog). A spell from the campaign's Spell Library fills the
// template's shape and size, the area's look and label, and what it keeps
// (its duration, dice and save). A spell without an area takes one of its
// name from below (withFallbackArea); Area only, the default filter, leaves
// out the spells still without one.
// ============================================

import { useId, useMemo, useState, type ReactNode } from 'react';
import { Backpack, WandSparkles } from 'lucide-react';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import { Select } from '@/components/ui';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import LibraryField from '@/components/ui/LibraryField';
import { PickerDialog } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { spellSymbol } from '@/utils/libraryRowContent';
import { areaInBrief, durationInBrief, levelInWords, spellAoE, withFallbackArea, type SpellAoE } from '@/utils/spells';

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** The spell the area came from, as its SpellAoE names it; null while none is picked. */
export type ChosenSpell = Pick<SpellAoE, 'spellId' | 'label' | 'about'> | null;

/**
 * `trigger` (p10, mock trig-item 6): the field is the trigger's Effect, any spell may be picked (a spell without an area
 * gets a one-square one, which a trigger never reads), and it fills the dice and the save.
 */
export default function SpellAreaPicker({ campaignId, chosen, onPick, trigger = false, parts, item }: {
  campaignId: string; chosen: ChosenSpell; onPick: (aoe: SpellAoE) => void; trigger?: boolean; /** The meta line in place of the spell's level and facts (a trigger's dice and save). */ parts?: ReactNode[];
  /** The inventory item the area was placed from (terrain mock 15): From item, its symbol and meta line; a tap still picks a spell. */
  item?: SpellAoE['fromItem'] | null;
}) {
  const [picking, setPicking] = useState(false);
  const hintId = useId();
  const about = chosen?.about;
  if (item && !trigger) return (
    <Block>
      <BlockHeader as="div" icon={Backpack}>From item</BlockHeader>
      <LibraryField
        aria-label={`From item: ${item.name}`}
        aria-describedby={hintId}
        placeholder="Choose a spell"
        name={item.name}
        symbol={<SymbolDisc {...item.symbol} className="size-10" />}
        parts={item.parts}
        onClick={() => setPicking(true)}
      />
      <Hint id={hintId}>{item.hint}</Hint>
      {picking && <SpellDialog campaignId={campaignId} chosenId={chosen?.spellId ?? undefined} anySpell={false} onPick={(aoe) => { onPick(aoe); setPicking(false); }} onClose={() => setPicking(false)} />}
    </Block>
  );
  return (
    <Block>
      {trigger
        // A trigger's field label, muted 14 as the card's other labels in Trigger mode.
        ? <div className="flex h-2.5 items-center text-sm text-ink-muted"><span className="[text-box:trim-both_cap_alphabetic]">Effect</span></div>
        : <BlockHeader as="div" icon={WandSparkles}>From spell</BlockHeader>}
      <LibraryField
        aria-label={chosen ? `${trigger ? 'Effect' : 'From spell'}: ${chosen.label}` : trigger ? 'Effect' : 'From spell'}
        aria-describedby={hintId}
        placeholder="Choose a spell"
        name={chosen?.label}
        symbol={chosen && <SymbolDisc {...spellSymbol(about?.school)} className="size-10" />}
        parts={chosen && parts ? parts : about ? [levelInWords(about.level), ...about.parts] : []}
        onClick={() => setPicking(true)}
      />
      <Hint id={hintId}>{trigger ? 'Opens the spell picker. The spell fills the damage and the save' : 'The spell fills shape, size, label, duration and what the area does'}</Hint>
      {picking && <SpellDialog campaignId={campaignId} chosenId={chosen?.spellId ?? undefined} anySpell={trigger} onPick={(aoe) => { onPick(aoe); setPicking(false); }} onClose={() => setPicking(false)} />}
    </Block>
  );
}

/** The picker, asking the server for the spells only once it opens. */
function SpellDialog({ campaignId, chosenId, anySpell, onPick, onClose }: { campaignId: string; chosenId?: string; anySpell: boolean; onPick: (aoe: SpellAoE) => void; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  const [areaOnly, setAreaOnly] = useState(!anySpell);
  const spells = useCampaignSpellsQuery(campaignId, true);
  const all = useMemo(() => (spells.data ?? []).map((s) => withFallbackArea(s, spells.data ?? [])), [spells.data]);
  const wanted = search.trim().toLowerCase();
  const shown = all
    .filter((s) => (!areaOnly || s.area) && (!wanted || s.name.toLowerCase().includes(wanted)) && (level === '' || s.level === Number(level)))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  return (
    <PickerDialog
      campaignId={campaignId}
      title="Choose a spell"
      what="spells"
      action="Use"
      chosenId={chosenId}
      search={search}
      onSearch={setSearch}
      filters={<>
        <Select aria-label="Spell level" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">All levels</option>
          {LEVELS.map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
        </Select>
        <Select aria-label="Area" value={areaOnly ? 'area' : ''} onChange={(e) => setAreaOnly(e.target.value === 'area')}>
          <option value="area">Area only</option>
          <option value="">Any spell</option>
        </Select>
      </>}
      query={spells}
      total={all.length}
      rows={shown.map((s) => ({
        id: s.id, name: s.name, group: levelInWords(s.level), symbol: spellSymbol(s.school),
        parts: [s.area ? areaInBrief(s.area) : 'No area', durationInBrief(s.duration)].filter((p): p is string => !!p),
      }))}
      onPick={(id) => {
        const spell = all.find((s) => s.id === id);
        const aoe = spell && spellAoE(anySpell && !spell.area ? { ...spell, area: { shape: 'cube', sizeFt: 5 } } : spell);
        if (!aoe) return `${spell?.name ?? 'That spell'} has no area`;
        onPick(aoe);
        return '';
      }}
      onClose={onClose}
    />
  );
}
