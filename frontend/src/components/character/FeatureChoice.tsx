// Added for Mistwarden on 2026-12-25.
/**
 * What a gained feature lets the player choose, under the feature's row in the level-up and in the builder: a proficiency
 * offer (GrantPicker) or one of the sheet's choices (ChoicePart: Fighting Style, invocations, Metamagic and the rest),
 * with the sheet's own picker for the long lists.
 */
import { useRef, useState, type ReactNode } from 'react';
import { Row, RowGroup } from '@/components/ui/Row';
import { BlockRows } from '@/components/ui/Block';
import { Input } from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { PartsLine } from '@/components/ui/TermParts';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { choiceDisc } from '@/components/campaign/OptionIcon';
import { Warnings } from '@/components/character/StepTask';
import { ChoiceRow, grantIcon, TwoUp } from '@/components/character/builder/lists';
import { ClassRing } from '@/components/character/builder/originSteps';
import { EXPERTISE_ICON, PROFICIENCY_ICON } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { ChoicePicker, choiceNotes, lacking, optionParts } from '@/components/character-sheets/fifth-edition/components/ChoicePicker';
import { changeChoices, type ChoiceOptionView, type ChoiceStep, type ChoiceView, type MappingRow } from '@/utils/rules/effects';
import { offerHead, offerLabel, type GrantOffer } from '@/utils/profGrants';
import type { ChoiceChange } from '@/services/api';
import type { SpellSummary } from '@/types/spells';
import { cn } from '@/utils/cn';
import { noteWords, overNote } from '@/utils/spellTask';

const CAP = '[text-box:trim-both_cap_alphabetic]';

// What already stands above a head, so that 28 is what one sees (index.css, .group-head).
export const HEAD_UNDER_ROW = '[&>.group-head]:[--sub-above:0rem]! [&>.group-head]:[--sub-air:var(--row-air)]!';
export const HEAD_UNDER_LIST = '[&>.group-head]:[--sub-above:0rem]! [&>.group-head]:[--sub-air:0rem]!';

/** A choice of proficiencies a feature gives: pills up to five, else checked rows (a free line where the feature names none), and a warning past the number it allows. Leaving it empty grants nothing; the sheet can be edited by hand. `title`: the head's word where no row above names the feature. */
export function GrantPicker({ offer, onPick, title = offerHead(offer), className }: { offer: GrantOffer; onPick: (names: string[]) => void; title?: string; className?: string }) {
  const toggle = (name: string) => onPick(offer.chosen.includes(name) ? offer.chosen.filter((n) => n !== name) : [...offer.chosen, name]);
  const over = overNote('count', offer.chosen.length, offer.count);
  const label = `${offer.feature}: choose ${offerLabel(offer)}`;
  const Mark = offer.expertise ? EXPERTISE_ICON : PROFICIENCY_ICON;
  return (
    <RowGroup as="div" headAs="h4" title={title} icon={Mark} count={`${offer.chosen.length} of ${offer.count}`} note="You can pick this later in Edit, under All fields." className={className}>
      {!offer.from ? (
        <Input aria-label={label} className="min-h-11" maxLength={100} placeholder={offer.count > 1 ? 'Names, separated by commas' : 'Name'}
          defaultValue={offer.chosen.join(', ')} onChange={(e) => onPick(e.target.value.split(',').map((n) => n.trim()).filter(Boolean))} />
      ) : offer.from.length > 5 ? (
        <div role="group" aria-label={label} className="@container">
          <TwoUp items={offer.from} render={(name) => <ChoiceRow key={name} bare={grantIcon(offer.what, name)} title={name} selected={offer.chosen.includes(name)} onClick={() => toggle(name)} />} />
        </div>
      ) : (
        <div role="group" aria-label={label} className="flex flex-wrap gap-2">
          {offer.from.map((name) => {
            const on = offer.chosen.includes(name);
            const Icon = grantIcon(offer.what, name);
            return (
              <button key={name} type="button" aria-pressed={on} onClick={() => toggle(name)}
                className={cn('inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand', on ? 'border-brand bg-brand/14 text-brand-ink' : 'border-hairline text-ink-muted hover:text-ink')}>
                <Icon size={14} className="size-3.5 shrink-0" aria-hidden="true" /><span className={CAP}>{name}</span>
              </button>
            );
          })}
        </div>
      )}
      <div role="status"><Warnings of={over ? [noteWords(over)] : []} /></div>
    </RowGroup>
  );
}

/** From this many options the list opens the sheet's picker window. */
const WINDOW_FROM = 8;

/**
 * One of the sheet's choices: a short list stands here with each option's prerequisites, a long one (and one whose option
 * takes a text or spells, or may replace a pick) shows what is chosen and opens the picker. Every change is made on `sheet`
 * (the sheet with the picks so far) before it is kept. Past the count or without a prerequisite a pick stays, with a warning.
 */
export function ChoicePart({ choice, sheet, rows, swapOffered, campaignId, onSteps, className, frame }: {
  choice: ChoiceView;
  sheet: unknown;
  rows: readonly MappingRow[];
  swapOffered?: boolean;
  campaignId: string | null;
  onSteps: (feature: string, steps: ChoiceStep[]) => void;
  className?: string;
  /** The choice is all its feature asks: said once, in the feature's own row (`line`, `control`), with no head of its own. */
  frame?: (line: string, control: ReactNode, below: ReactNode) => ReactNode;
}) {
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The library's facts of the spells picked in the window (Pact of the Tome), by id.
  const spells = useRef(new Map<string, SpellSummary>());
  const change = async (changes: readonly ChoiceChange[]) => {
    if (!changes.length) return;
    const steps = changes.map((c): ChoiceStep => {
      if (c.action !== 'learn') return c;
      const { spellId, ...of } = c;
      const s = spells.current.get(spellId)!;
      return { ...of, spell: { name: s.name, level: s.level, classes: s.classes, ritual: s.ritual, concentration: s.concentration, librarySpellId: s.id } };
    });
    const [first, ...rest] = steps;
    const result = changeChoices(sheet, rows, [first, ...rest]);
    // The picker shows a refusal as it shows the server's.
    if (!result.ok) throw { response: { data: { message: result.error } } };
    onSteps(choice.feature, steps);
  };

  const ids = [...new Set([...choice.picked.map((p) => p.option), ...choice.options.map((o) => o.option)])];
  const offered = new Map<string, ChoiceOptionView>(choice.options.map((o) => [o.option, o]));
  const picked = new Map(choice.picked.map((p) => [p.option, p]));
  const nameOf = (id: string) => picked.get(id)?.name ?? offered.get(id)?.name ?? id;
  // By name, so that a row stays where it is when it is picked.
  ids.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const inline = ids.length < WINDOW_FROM && !swapOffered && !choice.options.some((o) => o.learn || o.detail) && !choice.picked.some((p) => p.learn || p.detail);
  const lead = (id: string) => <SymbolDisc {...choiceDisc(choice.className, choice.feature, id)} className="size-10" />;
  const line = (id: string) => {
    const parts = offered.get(id) ? optionParts(offered.get(id)!) : lacking(picked.get(id)?.unmet);
    const detail = picked.get(id)?.detail;
    const all = detail ? [detail, ...parts] : parts;
    return all.length ? <PartsLine parts={all} spoken /> : undefined;
  };
  const toggle = (id: string) => {
    const { feature } = choice;
    setProblem(null);
    void change([{ action: picked.has(id) ? 'unpick' as const : 'pick' as const, feature, option: nameOf(id) }]).catch((e: { response: { data: { message: string } } }) => setProblem(e.response.data.message));
  };

  const open = choice.open > 0 ? 'Choose' : 'Change';
  const button = (space?: string) => <Button type="button" variant="soft" aria-label={`${open} ${choice.name}`} className={space} onClick={() => setPicking(true)}>{open}</Button>;
  const list = inline ? (
    <div role="group" aria-label={choice.name} className="@container">
      <TwoUp items={ids} render={(id) => <ChoiceRow key={id} lead={lead(id)} title={nameOf(id)} line={line(id)} selected={picked.has(id)} onClick={() => toggle(id)} />} />
    </div>
  ) : choice.picked.length > 0 ? (
    <BlockRows>{choice.picked.map((p) => <ChoiceRow key={p.option} lead={lead(p.option)} title={p.name} line={line(p.option)} selected onClick={() => setPicking(true)} />)}</BlockRows>
  ) : null;
  const count = `${choice.picked.length} of ${choice.count}`;
  const notes = choiceNotes(choice.count, choice.picked).map(noteWords);
  const alert = <>
    <div role="status"><Warnings of={notes} /></div>
    {problem && <p role="alert" className="mt-2 text-sm text-danger-ink">{problem}</p>}
  </>;
  const picker = picking && <ChoicePicker choice={choice} campaignId={campaignId} change={change} onSpell={(s) => spells.current.set(s.id, s)} onClose={() => setPicking(false)} />;

  if (frame) return <>{frame(`${count} chosen`, inline ? undefined : button(), (list || notes.length > 0 || problem) ? <>{list}{alert}</> : undefined)}{picker}</>;
  return (
    <RowGroup as="div" headAs="h4" title="Options" count={count} className={className}>
      {list}
      {!inline && (choice.picked.length > 0 ? button('mt-2') : (
        // Nothing picked: a row like the short lists', never a lone button.
        <Row lead={<ClassRing name={choice.className ?? ''} plain />} title={choice.name} line="None chosen" trailing={button()} />
      ))}
      {alert}
      {picker}
    </RowGroup>
  );
}
