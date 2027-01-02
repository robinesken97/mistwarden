// Added for Mistwarden on 2026-12-25.
// ============================================
// After a summoning or raising spell (drawing /dev/flows?f=summon&s=window):
// how many creatures and which, from the campaign's library, as the spell and
// its slot allow. The slot is filled from the log's line and can be changed,
// since a line somebody typed reads like a cast's. Opened from the caster's
// token it asks for the spell too. DM only.
// ============================================

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, PawPrint, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { ELEMENT_SYMBOLS, slotPart } from '@/components/ui/nameSymbol';
import { creatureParts } from '@/components/campaign/identityParts';
import { InlineGlyph } from '@/components/campaign/OptionIcon';
import Modal from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { SettingsRow } from '@/components/ui/SettingsBlocks';
import { GHOST_IN_ROW } from './cardParts';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { useSheetOf } from '@/hooks/useSheetOf';
import { api } from '@/services/api';
import type { CreatureTemplate } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { creatureTypeWord } from '@/utils/rules/fifthEdition';
import { levelName } from '@/utils/sheetMechanics';
import { cn } from '@/utils/cn';
import { creaturesFor, crWord, summonCr, summonOptions, summonSpell, SUMMON_SPELLS, type SummonCast } from '@/utils/summoning';
import type { SummonPick } from './useSummon';
import { selectSymbol, symbolOf } from '@/components/ui/TermParts';

const PAGE = 100;

/** Every creature of the campaign's library that the spell may bring, whatever its rating: the choice sorts them out. */
async function libraryFor(campaignId: string, spellName: string): Promise<CreatureTemplate[]> {
  const all = async (query: { type?: string; search?: string }) => {
    const out: CreatureTemplate[] = [];
    for (;;) {
      const page = await api.listCreatures(campaignId, { ...query, gameSystem: 'FIFTH_EDITION', limit: PAGE, offset: out.length });
      out.push(...page.creatures);
      if (page.creatures.length === 0 || out.length >= page.total) return out;
    }
  };
  const { types } = summonSpell(spellName)!;
  if (types.length === 0) {
    const forms = [...new Set([3, 6, 7, 8, 9].flatMap((slot) => summonOptions(spellName, slot)).flatMap((o) => o.forms ?? []))];
    return (await Promise.all(forms.map((form) => all({ search: form })))).flat();
  }
  // The library names its types as its rows do ("Beast", "Swarm of Tiny beasts").
  const { creatureKinds = [] } = await api.listCreatures(campaignId, { gameSystem: 'FIFTH_EDITION', limit: 1 });
  return (await Promise.all(creatureKinds.filter((kind) => types.includes(creatureTypeWord(kind) ?? '')).map((type) => all({ type })))).flat();
}

/** The spell the caster most likely means: the one concentrated on, else the first of the sheet's. */
function likelySpell(sheet: FifthEditionCharacterData | undefined): string {
  const names = [sheet?.concentration?.spell, ...(sheet?.spellcasting?.spells ?? []).map((s) => s.name)];
  return names.map((name) => name && summonSpell(name)?.name).find(Boolean) ?? 'Conjure Animals';
}

export interface SummonWindowProps {
  campaignId: string;
  cast: SummonCast;
  onPlace: (pick: SummonPick) => void;
  onClose: () => void;
}

const ROW_IN_COLUMNS = 'col-span-full grid-cols-subgrid!';
// 6 px more beside the word, so the longest name keeps the chevron at the usual distance; every spell symbol 18 px, the room "pl-8.5" holds for none.
const SELECT_IN_COLUMN = `${GHOST_IN_ROW} flex-1 [&>span]:px-1.5 [&>svg:first-child]:size-4.5!`;

export default function SummonWindow({ campaignId, cast, onPlace, onClose }: SummonWindowProps) {
  const sheet = useSheetOf(cast.spell === null ? cast.casterCharacterId : null);
  const [asked, setAsked] = useState<string | null>(null);
  const [slot, setSlot] = useState(cast.slotLevel);
  const [at, setAt] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const spell = summonSpell(cast.spell ?? asked ?? likelySpell(sheet))!;
  const slotLevel = Math.max(slot ?? 0, spell.level);
  const options = summonOptions(spell.name, slotLevel);
  // The most creatures at first, as the drawing has it; a spell that raises the dead starts with its first form.
  const option = at !== null && at < options.length ? at : spell.types.length > 0 ? options.length - 1 : 0;
  const choice = options[option];

  const library = useQuery({ queryKey: ['summon-library', campaignId, spell.name], queryFn: () => libraryFor(campaignId, spell.name), staleTime: 60_000, retry: false });
  const rows = creaturesFor(spell, choice, library.data ?? []);
  const creature = rows.find((c) => c.id === picked) ?? rows[0];

  return (
    <Modal mid open onClose={onClose} title={spell.name} icon={PawPrint} size="sm" phoneSheet fitContent
      footer={(
        <>
          <Button type="button" variant="soft" onClick={onClose}>Cancel</Button>
          <Button type="button" variant="soft-accent" disabled={!creature}
            onClick={() => creature && onPlace({ spell: spell.name, slotLevel, option, count: choice.count, creature })}>
            {`Place ${choice.count}`}
          </Button>
        </>
      )}>
      <div className="-mx-4 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-1.5">
        {/* One column for both selects, as wide as the spell's name needs: their words share its line. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto]">
          {cast.spell === null && (
            <SettingsRow className={ROW_IN_COLUMNS} label="Spell" hint="The one that was cast.">
              <Select aria-label="Spell" value={spell.name} onChange={(e) => { setAsked(e.target.value); setAt(null); }} optionIcon={(name, closed) => selectSymbol(symbolOf({ kind: 'spell', label: name, amount: 0 }), closed)} className={SELECT_IN_COLUMN}>
                {SUMMON_SPELLS.map(({ name }) => <option key={name} value={name}>{name}</option>)}
              </Select>
            </SettingsRow>
          )}
          <SettingsRow className={ROW_IN_COLUMNS} label={slotPart('Slot')} hint="The level it was cast at.">
            <Select aria-label="Slot" value={slotLevel} onChange={(e) => { setSlot(Number(e.target.value)); setAt(null); }} className={cn(SELECT_IN_COLUMN, cast.spell === null && 'pl-8.5!')}>
              {Array.from({ length: 10 - spell.level }, (_, i) => spell.level + i).map((level) => <option key={level} value={level}>{levelName(level)}</option>)}
            </Select>
          </SettingsRow>
        </div>
        {options.length > 1 && (
          <ChoiceSegments label="How many" value={String(option)} options={options.map((o, i) => [String(i), String(o.count)] as const)} onChange={(i) => setAt(Number(i))} />
        )}
        <RowGroup title={spell.title} className="[--sub-above:1rem]"
          count={choice.maxCr === undefined ? undefined : <span data-head-value=""><InlineGlyph icon={ELEMENT_SYMBOLS.challenge as LucideIcon}>{`up to CR ${crWord(choice.maxCr)}`}</InlineGlyph></span>}>
          {rows.map((c) => {
            const cr = summonCr(c);
            const on = c.id === creature?.id;
            return (
              <Row key={c.id} as="button" className="w-full text-left" aria-pressed={on} onClick={() => setPicked(c.id)}
                lead={<TokenSymbolAvatar token={{ name: c.name, statBlock: c.statBlock, characterId: null }} type="npc" disposition="friendly" className="size-10" />}
                title={c.name} line={cr === null ? undefined : creatureParts([`CR ${crWord(cr)}`])[0]}
                trailing={<Check className={on ? 'size-5 text-brand-ink' : 'size-5 invisible'} aria-hidden="true" />} />
            );
          })}
          {library.isPending && <Hint>Loading the library.</Hint>}
          {library.isError && <Hint className="text-danger-ink">The library could not be loaded. Close the window and open it again.</Hint>}
          {library.isSuccess && rows.length === 0 && <Hint>The library has no creature this spell brings.</Hint>}
        </RowGroup>
      </div>
    </Modal>
  );
}
