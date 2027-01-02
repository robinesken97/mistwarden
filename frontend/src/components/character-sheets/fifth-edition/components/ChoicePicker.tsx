// Added for Mistwarden on 2026-12-19.
/**
 * A feature's choice as the shared picker (LibraryPicker's PickerDialog): Fighting Style, Eldritch Invocations, Pact Boon,
 * Metamagic, Favored Enemy, Natural Explorer, Draconic Ancestry. The rows are the server's view of the choice (ChoiceView):
 * the picked options, checked, and the ones still on offer, each with its prerequisites on the second line. An unmet
 * prerequisite and a pick past the count warn over the footer and stop nothing: the DM has the last word. Only an option another choice holds is off.
 *
 * A press changes a draft only (Robin 19.12.: Cancel and Done below, everywhere). The draft holds what goes out and what comes
 * in, never a copy of the list, so a list read again under it (another device, a lost answer) is the new ground it stands on:
 * what is there already is not sent again. Done sends the difference as one request, which the server checks and writes as a
 * whole; its refusal is shown and the draft stays. Cancel, the X and Escape drop the draft.
 *
 * The count is the closing button's: off it reads "1 of 3 chosen", complete it is "Done" in the primary colour (Robin 20.12.), so no line over the
 * list carries the number. What else the picker has to say stands where it belongs: "Name the humanoids to finish." in a line under the search field (only
 * while it applies), a replace's notes directly under the sub-header of the group they explain, a refusal or a warning over the footer. In the spells' step "Remove one to choose another." is
 * no line at all (it appeared with the last pick and pushed the list down by about 45 px): it is the off Choose buttons' description and tooltip.
 *
 * Where the server offers a swap (`swapOpen`: Eldritch Invocations on a warlock level) the count has a Replace one button, pressed
 * while it is on: the known options stand first, each to Replace (the one going out struck through, Keep takes that back), the
 * others under them for its replacement. Done sends it as `swap`, which the server allows once per class level.
 *
 * An option that lets the character pick spells (Pact of the Tome: three cantrips from any class's list) asks for them after Done,
 * as a second step of the same draft: one Cancel, one request. LearnPicker is that step alone, for an option picked before.
 */

import { useId, useState } from 'react';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import { Hint } from '@/components/ui/Block';
import { Input } from '@/components/ui/Input';
import { apiErrorMessage } from '@/utils/errors';
import { noteWords, overNote, unmetNote, type RuleNote } from '@/utils/spellTask';
import { ChoiceGlyph, choiceDisc } from '@/components/campaign/OptionIcon';
import type { ChoiceOptionView, ChoicePrereq, ChoiceView } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import type { SpellSummary } from '@/types/spells';
import { PickerDialog, SpellPicker } from './LibraryPicker';

/** From this many options the search field is drawn (rules §4: a search from about 8). */
const SEARCH_FROM = 8;

/** The prerequisite as the server words an unmet one (ChoiceOptionView.unmet): "level 12", an option or a spell by name. */
const prereqWords = (p: ChoicePrereq | undefined): string[] => (p ? [p.level !== undefined ? `level ${p.level}` : '', p.option ?? '', p.spell ?? ''].filter(Boolean) : []);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** An option's second line: its prerequisites, the unmet ones in the warning colour with their reason ("Needs level 12"), and a group's "Taken already". */
export function optionParts(o: ChoiceOptionView): React.ReactNode[] {
  const parts: React.ReactNode[] = prereqWords(o.prereq).map((word) => (
    o.unmet.includes(word) ? <span key={word} className="text-warning-ink">Needs {word}</span> : capital(word)
  ));
  if (o.unmet.includes('taken already')) parts.push(<span key="taken" className="text-danger-ink">Taken already</span>);
  return parts;
}

/** What a picked option lacks, in the words an offered one has. */
export const lacking = (unmet: readonly string[] = []): React.ReactNode[] => unmet.map((word) => <span key={word} className="text-warning-ink">Needs {word}</span>);

/** What goes past the rules in a choice, as warnings: the count, and each pick whose prerequisites are not met. */
export const choiceNotes = (count: number, picked: ReadonlyArray<{ name: string; unmet?: readonly string[] }>): RuleNote[] =>
  [overNote('count', picked.length, count), ...picked.map((p) => (p.unmet?.length ? unmetNote(p.name, p.unmet) : null))].filter((n): n is RuleNote => !!n);

/** Why the Choose buttons are off when the spells to pick are full: their description and tooltip, never a line of its own (it would push the list down by the last pick). */
const FULL = 'Remove one to choose another.';

/** Saves a draft's changes: one request at a time, the dialog closed once it is written, the server's refusal kept until the next press. */
function useSave(change: Change, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [tried, setTried] = useState(false);
  const save = async (changes: ChoiceChange[]) => {
    // Nothing to change; after a failed try that is an answer that got lost: what was sent is there, and the sheet is read again (`change` with nothing).
    if (changes.length === 0 && !tried) { onClose(); return; }
    setBusy(true);
    setProblem(undefined);
    try {
      await change(changes);
      onClose();
    } catch (error) {
      setTried(true);
      setProblem(apiErrorMessage(error) ?? 'The choice could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, save, clear: () => setProblem(undefined) };
}
/** A draft's changes as one; throws the server's refusal (hooks/useCharacterChoices). */
type Change = (changes: readonly ChoiceChange[]) => Promise<unknown>;

const without = <T,>(set: ReadonlySet<T>, id: T) => new Set([...set].filter((x) => x !== id));
const plus = <T,>(set: ReadonlySet<T>, id: T) => new Set([...set, id]);

// ── The spells an option lets the character pick ──

/** A spell draft over the spells learned through the option: names (lower case) going out, and coming in with their library id. */
export interface SpellDraft { out: ReadonlySet<string>; in: ReadonlyMap<string, string> }
const NO_SPELLS: SpellDraft = { out: new Set(), in: new Map() };
const low = (s: string) => s.trim().toLowerCase();
const spellChanges = (draft: SpellDraft, saved: readonly string[], of: { feature: string; option: string }): ChoiceChange[] => [
  ...saved.filter((n) => draft.out.has(low(n))).map((spell): ChoiceChange => ({ action: 'forget', ...of, spell })),
  ...[...draft.in].filter(([name]) => !saved.some((n) => low(n) === name)).map(([, spellId]): ChoiceChange => ({ action: 'learn', ...of, spellId })),
];

/** The shared spell picker over the campaign's library, up to the level the server gives (0: cantrips only) and on the list it names (any where none), over a draft. */
/** The library picker a lesson's spells are chosen in: a choice option's on the sheet, a species' or a feat's in the builder (`onSpell` hands it the spell picked). */
export function SpellStep({ choice, option, name, subtitle, learn, saved, draft, onDraft, campaignId, busy, problem, onClose, onDone, onSpell }: {
  subtitle?: string | readonly string[];
  choice: Pick<ChoiceView, 'className' | 'feature'>; option: string; name: string;
  learn: NonNullable<ChoiceOptionView['learn']>;
  /** The spells the sheet has from this option. */
  saved: readonly string[];
  draft: SpellDraft; onDraft: (draft: SpellDraft) => void;
  campaignId: string | null; busy?: boolean; problem?: string; onClose: () => void; onDone: () => void; onSpell?: (spell: SpellSummary) => void;
}) {
  const countId = useId();
  const chosen = new Set([...saved.map(low).filter((n) => !draft.out.has(n)), ...draft.in.keys()]);
  const full = chosen.size >= learn.count;
  return (
    <SpellPicker
      campaignId={campaignId}
      title={name}
      subtitle={subtitle}
      action="Choose"
      maxLevel={learn.level}
      ritual={learn.ritual}
      classLists={learn.list ? [learn.list] : learn.lists}
      // Any class's list (no list asked): the cantrips stand under their classes; one list: by level as ever.
      byClass={!learn.list}
      // The dialog is about one option: its own symbol.
      icon={<ChoiceGlyph className={choice.className} feature={choice.feature} option={option} />}
      onPick={(spell) => {
        const id = low(spell.name);
        onSpell?.(spell);
        onDraft(draft.out.has(id) ? { ...draft, out: without(draft.out, id) } : { ...draft, in: new Map(draft.in).set(id, spell.id) });
        return '';
      }}
      onClose={onClose}
      onDone={onDone}
      rowState={(spell) => {
        const is = chosen.has(low(spell.name));
        return { chosen: is, disabled: busy || (!is && full), ...(!is && full && { describedBy: countId }) };
      }}
      toggles={{
        onUnpick: (spell) => {
          const id = low(spell.name);
          const left = new Map(draft.in);
          left.delete(id);
          onDraft({ in: left, out: saved.some((n) => low(n) === id) ? plus(draft.out, id) : draft.out });
        },
        problem,
        busy,
        // Off while picks are open; SpellPicker turns it on where the whole library has nothing left to choose.
        complete: full && (chosen.size <= learn.count || !draft.in.size),
        countId,
        count: { picked: chosen.size, of: learn.count },
        offReason: full ? FULL : undefined,
      }}
    />
  );
}

/** The spells of an option picked before (its row on the sheet). */
export function LearnPicker({ choice, option, campaignId, change, onClose, subtitle }: {
  subtitle?: string | readonly string[];
  choice: ChoiceView;
  /** The picked option (its id) whose spells these are. */
  option: string;
  campaignId: string | null;
  change: Change;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(NO_SPELLS);
  const { busy, problem, save, clear } = useSave(change, onClose);
  const pick = choice.picked.find((p) => p.option === option);
  const learn = pick?.learn;
  if (!pick || !learn) return null;
  return (
    <SpellStep subtitle={subtitle} choice={choice} option={option} name={pick.name} learn={learn} saved={learn.spells} draft={draft} onDraft={(d) => { clear(); setDraft(d); }}
      campaignId={campaignId} busy={busy} problem={problem} onClose={onClose}
      onDone={() => void save(spellChanges(draft, learn.spells, { feature: choice.feature, option: pick.name }))} />
  );
}

// ── The options of a choice ──

/** Options going out and coming in (ids), and the swap being made (null: none; `out` first, then `in`). An option both out and in is a picked one whose text is written anew. */
interface Draft { out: ReadonlySet<string>; in: ReadonlySet<string>; swap: { out?: string; in?: string } | null }

export function ChoicePicker({ choice, change, campaignId, onClose, subtitle, replacing = false, onSpell }: {
  subtitle?: string | readonly string[];
  choice: ChoiceView;
  change: Change;
  /** Whose library the spells of an option come from (null: the instance's). */
  campaignId: string | null;
  onClose: () => void;
  /** Opens with Replace one on, where the choice offers a swap (the dev page's picture of it). */
  replacing?: boolean;
  /** Hands on a spell picked for an option (a level-up keeps its facts until the save). */
  onSpell?: (spell: SpellSummary) => void;
}) {
  const countId = useId();
  const textId = useId();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Draft>({ out: new Set(), in: new Set(), swap: replacing && choice.swapOpen ? {} : null });
  /** The text an option takes (Favored Enemy's humanoids), by option. */
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [spells, setSpells] = useState<Record<string, SpellDraft>>({});
  /** 0: the options; n: the spells of the nth option coming in that lets the character pick some. */
  const [step, setStep] = useState(0);
  const { busy, problem, save, clear } = useSave(change, onClose);
  const edit = (next: Partial<Draft>) => { clear(); setDraft((d) => ({ ...d, ...next })); };

  const { swap } = draft;
  const picked = new Map(choice.picked.map((p) => [p.option, p]));
  const offered = new Map(choice.options.map((o) => [o.option, o]));
  const nameOf = (id: string) => picked.get(id)?.name ?? offered.get(id)?.name ?? id;
  const textOf = (id: string) => texts[id] ?? picked.get(id)?.detail ?? '';
  // What the sheet would have: the picks that stay and the ones coming in, the swap made once both its options are chosen.
  const chosen = new Set([...choice.picked.map((p) => p.option).filter((id) => !draft.out.has(id)), ...draft.in]);
  if (swap?.in) { chosen.delete(swap.out!); chosen.add(swap.in); }
  const full = chosen.size >= choice.count;
  const coming = [...draft.in, ...(swap?.in ? [swap.in] : [])];
  const asking = coming.filter((id) => offered.get(id)?.detail === 'required' || picked.get(id)?.detail !== undefined);
  const untold = asking.some((id) => !textOf(id).trim());
  // Complete: no pick is open, or none of the options can be taken (an unmet prerequisite would keep the button off for ever). Judged on the whole choice, never on the rows a search leaves.
  const complete = (full || ![...picked.keys(), ...offered.keys()].some((id) => !chosen.has(id) && !offered.get(id)?.unmet.length)) && !untold && (!swap || !!swap.in);
  // A prerequisite may be met by another option of this draft.
  const lacks = (id: string) => (picked.get(id)?.unmet ?? offered.get(id)?.unmet ?? []).filter((word) => ![...chosen].some((c) => low(nameOf(c)) === low(word)));
  const warning = choiceNotes(choice.count, [...chosen].map((id) => ({ name: nameOf(id), unmet: lacks(id) }))).map(noteWords).join(' ');

  const changes = (): ChoiceChange[] => {
    const { feature } = choice;
    const told = (id: string) => (asking.includes(id) ? { detail: textOf(id).trim() } : {});
    // A picked option out and in again with the text it had is no change.
    const same = (id: string) => draft.in.has(id) && picked.get(id)?.detail === textOf(id).trim();
    return [
      ...[...draft.out].filter((id) => picked.has(id) && !same(id)).map((id): ChoiceChange => ({ action: 'unpick', feature, option: nameOf(id) })),
      ...(swap?.in && !(picked.has(swap.in) && !picked.has(swap.out!)) ? [{ action: 'swap' as const, feature, out: nameOf(swap.out!), option: nameOf(swap.in), ...told(swap.in) }] : []),
      ...[...draft.in].filter((id) => !picked.has(id) || (draft.out.has(id) && !same(id))).map((id): ChoiceChange => ({ action: 'pick', feature, option: nameOf(id), ...told(id) })),
      ...coming.flatMap((id) => spellChanges(spells[id] ?? NO_SPELLS, picked.get(id)?.learn?.spells ?? [], { feature, option: nameOf(id) })),
    ];
  };

  // The options coming in that ask for spells, one step each.
  const lessons = coming.flatMap((id) => { const learn = offered.get(id)?.learn; return learn ? [{ id, learn }] : []; });
  const lesson = step > 0 ? lessons[step - 1] : undefined;
  const done = () => {
    const at = lesson ? step : 0;
    if (lessons[at]) { clear(); setStep(at + 1); } else void save(changes());
  };
  if (lesson) {
    return (
      <SpellStep key={lesson.id} subtitle={subtitle} choice={choice} option={lesson.id} name={nameOf(lesson.id)} learn={lesson.learn} saved={[]} draft={spells[lesson.id] ?? NO_SPELLS}
        onDraft={(d) => { clear(); setSpells((all) => ({ ...all, [lesson.id]: d })); }} campaignId={campaignId} busy={busy} problem={problem} onClose={onClose} onDone={done} onSpell={onSpell} />
    );
  }

  const choose = (id: string) => {
    if (swap?.out && !swap.in) edit({ swap: { ...swap, in: id } });
    // Picked before and taken back in this draft: it stays after all, with its spells; one with a text can have it written anew.
    else if (draft.out.has(id) && picked.get(id)?.detail === undefined) edit({ out: without(draft.out, id) });
    else edit({ in: plus(draft.in, id) });
  };
  const takeBack = (id: string) => {
    if (swap?.in === id) edit({ swap: { out: swap.out } });
    else edit({ in: without(draft.in, id), out: picked.has(id) ? plus(draft.out, id) : draft.out });
  };

  // Where a pick can be replaced, the saved picks stand first under "Chosen" (with "Replace one" in its head), the rest under the choice's name.
  const known = swap || choice.swapOpen ? choice.picked.map((p) => p.option).filter((id) => !draft.out.has(id)) : [];
  const rows = [...new Set([...picked.keys(), ...offered.keys()])].map((id) => {
    const o = offered.get(id);
    const detail = picked.get(id)?.detail;
    const row = { id, name: nameOf(id), symbol: choiceDisc(choice.className, choice.feature, id), parts: o ? optionParts(o) : [detail, ...lacking(picked.get(id)?.unmet)].filter(Boolean) };
    if (swap && known.includes(id)) {
      const out = swap.out === id;
      return { ...row, group: 'Chosen', struck: out, action: out ? 'Keep' : 'Replace', disabled: busy };
    }
    const taken = !!o?.unmet.includes('taken already');
    const wait = swap && !swap.out;
    return { ...row, ...(swap ? { group: 'Others' } : known.length > 0 && { group: known.includes(id) ? 'Chosen' : choice.name }), chosen: chosen.has(id), disabled: busy || (!chosen.has(id) && (taken || !!wait)), ...(!chosen.has(id) && wait && !taken && { describedBy: countId }) };
  }).sort((a, b) => Number(known.includes(b.id)) - Number(known.includes(a.id)) || a.name.localeCompare(b.name));

  // A replace's notes belong to the group they explain: the one to replace under "Chosen", the replacement under "Others" (the known options stand first),
  // and a swap ready to go names both options, as their rows may be a screen apart.
  const groupNote = swap
    ? swap.in ? { group: 'Chosen', text: `Replacing ${nameOf(swap.out!)} with ${nameOf(swap.in)}.` }
      : swap.out ? { group: 'Others', text: 'Choose its replacement.' } : { group: 'Chosen', text: 'Choose one to replace.' }
    : undefined;
  // Outside a replace: a text still missing keeps Done off, so a line says so (the text field it asks for comes with it).
  const note = swap || !untold ? undefined : `Name the ${nameOf(asking.find((id) => !textOf(id).trim())!).toLowerCase()} to finish.`;
  return (
    <PickerDialog
      title={choice.name}
      subtitle={subtitle}
      // The class's symbol, as its feature rows on the sheet carry it; a species' choice has the species' icon.
      icon={<ChoiceGlyph className={choice.className} feature={choice.feature} />}
      what="options"
      action="Choose"
      search={search}
      onSearch={setSearch}
      filters={null}
      query={{ isLoading: false, isError: false, error: null }}
      total={rows.length}
      rows={rows.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()))}
      onPick={(id) => {
        if (swap && known.includes(id)) edit({ swap: swap.out === id ? {} : { ...swap, out: id } });
        else choose(id);
        return '';
      }}
      onClose={onClose}
      onDone={done}
      toggles={{
        onUnpick: takeBack,
        problem,
        busy,
        complete,
        countId: untold ? `${countId} ${textId}` : countId,
        warning,
        // No count in a replace: its Done is off while the swap is open, and "3 of 3 chosen" on a grey button would read as done.
        count: swap ? undefined : { picked: chosen.size, of: choice.count },
        noSearch: rows.length < SEARCH_FROM,
        // Pressed again it leaves the swap; the rest of the draft stays.
        beside: (choice.swapOpen || swap) && <Button type="button" variant="ghost" aria-pressed={!!swap} className={cn('touch-hit inline-flex h-auto! min-h-0! items-center px-0! py-0! text-base', swap && 'text-brand-ink!')} disabled={busy} onClick={() => edit({ swap: swap ? null : {} })}><span className="[text-box:trim-both_cap_alphabetic]">Replace one</span></Button>,
        groupNote: groupNote && { ...groupNote, id: countId },
        summary: (
          <>
            {note && <Hint id={countId} className="lining-nums">{note}</Hint>}
            {asking.length > 0 && (
              <div id={textId} className="fields-mid mt-3 flex flex-col gap-6">
                {asking.map((id) => (
                  <Field key={id} label={`Which ${nameOf(id).toLowerCase()}?`}>
                    {(props) => <Input {...props} value={textOf(id)} onChange={(e) => { clear(); setTexts((all) => ({ ...all, [id]: e.target.value })); }} disabled={busy} maxLength={100} autoFocus />}
                  </Field>
                ))}
              </div>
            )}
          </>
        ),
      }}
    />
  );
}
