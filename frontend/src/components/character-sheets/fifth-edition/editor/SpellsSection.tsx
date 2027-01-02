// Added for Mistwarden on 2026-12-25.
// The sheet editor's "Spells" section: the casting numbers, slots, cantrips and the spell list.

import { originWords } from '@/utils/originWords';
import { useState } from 'react';
import { BookOpen, ShieldCheck } from 'lucide-react';
import CheckChip from '@/components/ui/CheckChip';
import NumberField from '@/components/ui/NumberField';
import { Select } from '@/components/ui/Select';
import { Hint } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { EditorField, EditorHead } from '@/components/campaign/EditorWindow';
import { AREA_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import { overPrepared, spellsRows } from '@/components/sheet/tab-spells/model';
import { Warnings } from '@/components/character/StepTask';
import { OVER_PREPARED } from '@/utils/sheetWarnings';
import {
  ABILITY_LABELS, MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE, type fifthEditionPreparedMax,
} from '@/utils/rules/fifthEdition';
import { castingClasses, classSpellAbility } from '@/utils/rules/spellAbility';
import { resolveMapping } from '@/utils/rules/effects';
import { readFeatureEntriesForEditing } from '@/utils/featureEntries';
import { appliedSpell, libraryChanged } from '@/utils/libraryRows';
import { SHEET_LIST_MAX, SHEET_LONG_TEXT_MAX, SHEET_SHORT_TEXT_MAX, SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import BackTo from '@/components/ui/BackTo';
import { defaultSlots, defaultSpellcasting, sameAbility, spellDiffers, withSlots } from '@/utils/sheetDefaults';
import { cn } from '@/utils/cn';
import ListLimitNote, { listIsFull } from '../../ListLimitNote';
import { LinkedSpell, useLibraryReadable, useLinkedSpells } from '../components/LibraryLink';
import type { FifthEditionSpell } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { nameSymbol } from '@/components/ui/nameSymbol';
import { classSymbol } from '@/utils/libraryRowContent';
import { classIcon, AddRow, ListRow, NoRows, NumberEntry, signed, TextEntry, Worked, type EditorForm } from './shared';

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
const TRIM = '[text-box:trim-both_cap_alphabetic]';

interface Props {
  form: EditorForm;
  spellSaveDC: number;
  spellAttackBonus: number;
  spellAbilityModifier: number;
  dcOtherBonusMin: number;
  preparedLimit: ReturnType<typeof fifthEditionPreparedMax>;
  cantripsText: string;
  /** The cantrips list is full, or the last change was turned away for being one too many. */
  cantripsFull: boolean;
  onCantrips: (text: string) => void;
  onAddFromLibrary: () => void;
}

type Linked = ReadonlyArray<SpellSummary | null | undefined>;
/** The rows' library entries: only where the library can be read (LibraryLink.tsx useLibraryReadable). */
function LinkedSpells({ campaignId, rows, children }: { campaignId: string | null; rows: readonly FifthEditionSpell[]; children: (linked: Linked) => React.ReactNode }) {
  const { linked } = useLinkedSpells(campaignId, rows);
  return children(linked);
}

export default function SpellsSection({
  form, spellSaveDC, spellAttackBonus, spellAbilityModifier, dcOtherBonusMin, preparedLimit, cantripsText, cantripsFull, onCantrips, onAddFromLibrary,
}: Props) {
  const { data, errors, update, fieldError, newRow, campaignId, opened, forgetRow, library } = form;
  const readable = useLibraryReadable(campaignId);
  const given = defaultSpellcasting(data);
  const classSlots = defaultSlots(data, library);
  const [open, setOpen] = useState<number | null>(null);
  const casting = castingClasses(data);
  const speciesAbility = readFeatureEntriesForEditing(data.featuresAndTraits)
    .map((f) => (f.origin?.kind === 'species' ? resolveMapping(f.origin, f.name, [])?.mapping.learn?.ability : undefined))
    .find(Boolean);
  const spells = data.spellcasting?.spells ?? [];
  const pact = data.spellcasting?.pactSlots;
  const abilitySum = `proficiency ${signed(data.proficiencyBonus ?? 0)} + ability ${signed(spellAbilityModifier)}`;

  const slotGrid = (levels: readonly (typeof LEVELS)[number][]) => (
    <div className="grid grid-cols-[2.75rem_repeat(5,minmax(0,1fr))] items-center gap-x-1 gap-y-2">
      <span />
      {levels.map((level) => <span key={level} className={cn(TRIM, 'pb-1 text-center text-sm text-ink-muted')}>{ORDINAL[level - 1]}</span>)}
      {levels.length < 5 && <span />}
      {(['total', 'expended'] as const).map((key) => [
        <span key={key} className={cn(TRIM, 'text-sm text-ink-muted')}>{key === 'total' ? 'Total' : 'Used'}</span>,
        ...levels.map((level) => {
          const slot = data.spellcasting?.slots?.[level] || { total: 0, expended: 0 };
          return (
            <NumberField
              key={`${key}-${level}`}
              id={`spell-slots-${level}-${key === 'total' ? 'total' : 'used'}`}
              aria-label={`Level ${level} slots ${key === 'total' ? 'total' : 'used'}`}
              min={0}
              max={key === 'total' ? SPELL_SLOTS_MAX : slot.total}
              // Used shows no higher than the total. The stored count is brought down on save, so typing a new total digit by digit does not lose it.
              value={key === 'total' ? slot.total : Math.min(slot.expended, slot.total)}
              fallback={0}
              onChange={(v) => {
                update(`spellcasting.slots.${level}.${key}`, v);
                if (key === 'total') update('slotsMode', 'manual');
              }}
              className={cn(NUMBER_BOX, 'w-full px-1!')}
            />
          );
        }),
        levels.length < 5 && <span key={`${key}-pad`} />,
      ])}
    </div>
  );

  const withLinked = (draw: (linked: Linked) => React.ReactNode) => (readable ? <LinkedSpells campaignId={campaignId} rows={spells}>{draw}</LinkedSpells> : draw([]));
  const list = (linked: Linked) => (
    <RowGroup title="Spells" note={casting.length > 1 ? 'Each spell uses the spellcasting ability of its class. One without a class follows the class spell lists.' : undefined}>
      {spells.length === 0 && <NoRows>No spells added yet.</NoRows>}
      {spells.map((spell, index) => {
        const error = errors[`spellcasting.spells.${index}.name`];
        const link = linked[index];
        const was = opened.spellcasting?.spells?.[index];
        const picked = casting.find((c) => c.name.toLowerCase() === spell.class?.trim().toLowerCase());
        return (
          <ListRow key={index}
            symbol={<SpellSymbol row={{ spell, linked: null, index }} />}
            tone={ringOf(spell)}
            title={spell.name || 'New spell'}
            parts={[
              spell.level ? `Level ${spell.level}` : 'Cantrip',
              spell.alwaysPrepared ? 'Always prepared' : spell.prepared ? 'Prepared' : null,
              spell.ritual ? 'Ritual' : null,
              // A closed row says it too: the offer to apply it is inside.
              link && libraryChanged(spell, link) ? <span key="lib" className="text-warning-ink">Library changed</span> : null,
              spell.concentration ? 'Concentration' : null,
            ].filter(Boolean)}
            open={open === index || !!error}
            onToggle={() => setOpen(open === index ? null : index)}
            removeLabel={`Remove ${spell.name || 'spell'}`}
            onRemove={() => { setOpen(null); forgetRow('spells', index); update('spellcasting.spells', spells.filter((_, at) => at !== index)); }}
          >
            <div className="field-row grid grid-cols-[5rem_minmax(0,1fr)] gap-x-2">
              <NumberEntry label="Level" id={`spell-${index}-level`} aria-label={`Level of spell ${index + 1}`} title="Spell Level" min={0} max={9} fallback={0}
                value={spell.level} onChange={(v) => update(`spellcasting.spells.${index}.level`, v)} />
              <TextEntry label="Name" id={`spell-${index}-name`} aria-label={`Name of spell ${index + 1}`} placeholder="Spell Name" maxLength={SHEET_SHORT_TEXT_MAX}
                autoFocus={!spell.name} onFocus={() => setOpen(index)} value={spell.name || ''} onChange={(value) => update(`spellcasting.spells.${index}.name`, value)} error={error} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <CheckChip chip="box" title="Prepared" checked={spell.prepared || false} onChange={(e) => update(`spellcasting.spells.${index}.prepared`, e.target.checked)}>Prepared</CheckChip>
              <CheckChip chip="box" title="Always prepared: a domain, oath or subclass spell. It does not count toward the maximum."
                checked={spell.alwaysPrepared || false} onChange={(e) => update(`spellcasting.spells.${index}.alwaysPrepared`, e.target.checked || undefined)}>Always</CheckChip>
              <CheckChip chip="box" tone="info" title="Ritual" checked={spell.ritual || false} onChange={(e) => update(`spellcasting.spells.${index}.ritual`, e.target.checked)}>Ritual</CheckChip>
              <CheckChip chip="box" tone="spirit" title="Concentration" checked={spell.concentration || false}
                onChange={(e) => update(`spellcasting.spells.${index}.concentration`, e.target.checked)}>Concentration</CheckChip>
            </div>
            {casting.length > 1 && !spell.fromChoice && (
              <EditorField label="Class">
                <Select aria-label={`Class of spell ${index + 1}`}
                  optionIcon={(value, closed) => (casting.some((c) => c.name === value) ? <SymbolGlyph src={classSymbol({ name: value }).src} className={closed ? 'size-3.5' : 'size-4'} /> : null)} className={cn(SELECT_BOX, 'text-left')}
                  value={picked?.name ?? (!spell.class && speciesAbility && spell.ability === speciesAbility ? ' species' : '')}
                  onChange={(e) => {
                    const chosen = casting.find((c) => c.name === e.target.value);
                    const ability = e.target.value === ' species' ? speciesAbility : chosen && !classSpellAbility(chosen.name) ? chosen.ability : undefined;
                    update(`spellcasting.spells.${index}`, { ...spell, class: chosen?.name, ability });
                  }}>
                  <option value="">{spell.ability && !spell.class && spell.ability !== speciesAbility ? ABILITY_LABELS[spell.ability] : 'No class'}</option>
                  {speciesAbility && <option value=" species">{`${originWords(library.edition).One} (${ABILITY_LABELS[speciesAbility]})`}</option>}
                  {casting.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </Select>
              </EditorField>
            )}
            {spell.description !== undefined && (
              <EditorField label="Description" htmlFor={`spell-${index}-text`}>
                <textarea id={`spell-${index}-text`} aria-label={`Description of spell ${index + 1}`} rows={5} maxLength={SHEET_LONG_TEXT_MAX}
                  value={spell.description} onChange={(e) => update(`spellcasting.spells.${index}.description`, e.target.value)} className={AREA_BOX} />
                {was?.description !== undefined && was.description !== spell.description && (
                  <BackTo to="the text from before" label={`Description of ${spell.name}`} onClick={() => update(`spellcasting.spells.${index}.description`, was.description)} />
                )}
              </EditorField>
            )}
            {readable && spell.librarySpellId && (
              <LinkedSpell campaignId={campaignId} row={spell} differs={spellDiffers} onApply={(lib) => update(`spellcasting.spells.${index}`, appliedSpell(spell, lib))} />
            )}
          </ListRow>
        );
      })}
      <AddRow icon={BookOpen} disabled={listIsFull(data.spellcasting?.spells)} onClick={onAddFromLibrary}>Add from library</AddRow>
      <AddRow disabled={listIsFull(data.spellcasting?.spells)}
        onClick={() => { setOpen(spells.length); update('spellcasting.spells', [...spells, newRow({ level: 1, name: '', prepared: false, ritual: false, concentration: false })]); }}>
        Add a spell
      </AddRow>
      <ListLimitNote full={listIsFull(data.spellcasting?.spells)} max={SHEET_LIST_MAX} />
    </RowGroup>
  );

  return (
    <>
      <EditorHead>Spellcasting</EditorHead>
      <div className="field-row relative grid grid-cols-2 gap-x-2">
        <TextEntry label="Class" id="spellcasting-class" icon={classIcon(data.spellcasting?.class)} aria-label="Spellcasting Class" placeholder="e.g. Wizard" maxLength={SHEET_SHORT_TEXT_MAX}
          value={data.spellcasting?.class || ''} onChange={(value) => update('spellcasting.class', value)} />
        <TextEntry label="Ability" id="spellcasting-ability" icon={nameSymbol(data.spellcasting?.ability ?? '', { what: 'ability' })} aria-label="Spellcasting Ability" placeholder="e.g. Intelligence" maxLength={SHEET_SHORT_TEXT_MAX}
          value={data.spellcasting?.ability || ''} onChange={(value) => update('spellcasting.ability', value)} />
      {given && (data.spellcasting?.class?.trim().toLowerCase() !== given.class.toLowerCase() || !sameAbility(data.spellcasting?.ability, given.ability)) && (
        // At the end of the labels' line, its middle on theirs: the two boxes keep their width whether it stands there or not.
        <BackTo bare className="absolute! right-0 top-[calc((1cap-2rem)/2)] text-sm" to={`${given.class}, ${given.ability}`} label="Spellcasting" onClick={() => { update('spellcasting.class', given.class); update('spellcasting.ability', given.ability); }} />
      )}
      </div>
      <Hint className="-mt-3 text-center">The class is the heading on your sheet. Leave both blank if you don&apos;t cast.</Hint>
      <div className="field-row grid grid-cols-2 gap-x-2">
        <Worked label="Spell Save DC" id="fifth-edition-spell-dc-label" icon={<ShieldCheck />} value={spellSaveDC} title={`8 + ${abilitySum}`} />
        <NumberEntry label="Other bonus" id="spell-dc-other" aria-label="Spell save DC other bonus" min={dcOtherBonusMin} max={MAX_BONUS_OVERRIDE} fallback={0}
          value={data.spellcasting?.spellSaveDCOtherBonus} onChange={(v) => update('spellcasting.spellSaveDCOtherBonus', v)}>
          {fieldError('spellcasting.spellSaveDCOtherBonus')}
          {!!data.spellcasting?.spellSaveDCOtherBonus && <BackTo to={0} label="Spell save DC other bonus" onClick={() => update('spellcasting.spellSaveDCOtherBonus', 0)} />}
        </NumberEntry>
      </div>
      <div className="field-row grid grid-cols-2 gap-x-2">
        <Worked label="Spell Attack Bonus" id="fifth-edition-spell-attack-label" value={signed(spellAttackBonus)} title={abilitySum} />
        <NumberEntry label="Other bonus" id="spell-attack-other" aria-label="Spell attack other bonus" min={MIN_BONUS_OVERRIDE} max={MAX_BONUS_OVERRIDE} fallback={0}
          value={data.spellcasting?.spellAttackOtherBonus} onChange={(v) => update('spellcasting.spellAttackOtherBonus', v)}>
          {!!data.spellcasting?.spellAttackOtherBonus && <BackTo to={0} label="Spell attack other bonus" onClick={() => update('spellcasting.spellAttackOtherBonus', 0)} />}
        </NumberEntry>
      </div>
      <Hint className="-mt-3 text-center">Both are worked out from your proficiency bonus and spellcasting ability. Use &quot;Other bonus&quot; for anything else that changes them: a Wand of the War Mage, a Robe of the Archmagi.</Hint>

      {preparedLimit.prepares && (
        <NumberEntry label="Number of prepared spells" id="fifth-edition-prepared-max" min={0} max={99} fallback={0} value={preparedLimit.max}
          onChange={(v) => { update('preparedMax', v); update('preparedMaxMode', 'manual'); }}
          hint={preparedLimit.mode === 'computed' && preparedLimit.computed
            ? `Worked out from your classes: ${preparedLimit.computed.terms.map((term) => `${term.label}\u00a0${term.amount}`).join(' + ')}.`
            : 'Typed by hand. Going over it is allowed, and the sheet only says so.'}>
          {preparedLimit.mode === 'manual' && preparedLimit.computed && (
            <BackTo to={preparedLimit.computed.total} label="Number of prepared spells" onClick={() => update('preparedMaxMode', 'computed')} />
          )}
          {withLinked((linked) => overPrepared(data, spellsRows(data, linked), library.edition) && <Warnings of={[OVER_PREPARED]} className="justify-center" />)}
        </NumberEntry>
      )}

      <EditorHead>Cantrips</EditorHead>
      <textarea aria-label="Cantrips" rows={3} value={cantripsText} onChange={(e) => onCantrips(e.target.value)}
        placeholder="e.g. Fire Bolt, Mage Hand" className={AREA_BOX} />
      <ListLimitNote full={cantripsFull} />

      <RowGroup title="Spell slots">
        <div className="flex flex-col gap-4">
          {slotGrid(LEVELS.slice(0, 5))}
          {slotGrid(LEVELS.slice(5))}
        </div>
      </RowGroup>

      {/* Pact Magic's slots, kept apart: all of one level, back on a short rest. A total of 0 stores none. */}
      <RowGroup title="Spell slots (Pact Magic)">
        <div className="field-row grid grid-cols-3 gap-x-2">
          {([['total', 'Total', SPELL_SLOTS_MAX], ['expended', 'Used', pact?.total ?? 0], ['level', 'Level', 5]] as const).map(([key, label, most]) => (
            <NumberEntry key={key} label={label} id={`pact-slots-${key}`} aria-label={`Pact Magic slots ${label.toLowerCase()}`} min={key === 'level' ? 1 : 0} max={most}
              value={key === 'level' ? pact?.level ?? 1 : Math.min(pact?.[key] ?? 0, key === 'expended' ? most : SPELL_SLOTS_MAX)} fallback={key === 'level' ? 1 : 0}
              onChange={(v) => {
                update(`spellcasting.pactSlots.${key}`, v);
                if (key !== 'expended') update('slotsMode', 'manual');
              }} />
          ))}
        </div>
      </RowGroup>
      <Hint className="-mt-3 text-center">{data.slotsMode === 'manual' ? 'Typed by hand: a level-up leaves the totals as they are.' : 'A level-up sets the totals from your classes.'}</Hint>
      {data.slotsMode === 'manual' && (
        <BackTo to="the slots of your classes" onClick={() => {
          // Until the library is read only the next level-up can set them.
          if (classSlots && data.spellcasting) update('spellcasting', withSlots(data.spellcasting, classSlots));
          update('slotsMode', 'computed');
        }} />
      )}

      {withLinked(list)}
    </>
  );
}
