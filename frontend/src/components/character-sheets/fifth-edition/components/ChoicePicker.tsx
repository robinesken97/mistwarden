// Added for Mistwarden on 2026-12-19.
/**
 * A feature's choice as the shared picker (LibraryPicker's PickerDialog): Fighting Style, Eldritch Invocations, Pact Boon,
 * Metamagic, Favored Enemy, Natural Explorer, Draconic Ancestry. The rows are the server's view of the choice (ChoiceView):
 * the picked options, checked, and the ones still on offer, each with its prerequisites on the second line and a
 * Choose button that is off where the server says an option cannot be taken.
 *
 * A press changes a draft only (Robin 19.12.: Cancel and Done below, everywhere). The draft holds what goes out and what comes
 * in, never a copy of the list, so a list read again under it (another device, a lost answer) is the new ground it stands on:
 * what is there already is not sent again. Done sends the difference as one request, which the server checks and writes as a
 * whole; its refusal is shown and the draft stays. Cancel, the X and Escape drop the draft. Only "full" and "room again" are
 * worked out here; an option whose prerequisite is another option of the same list (none of the SRD's) stays off until that one is saved.
 *
 * Where the server offers a swap (`swapOpen`: Eldritch Invocations on a warlock level) the count has a Replace one button, pressed
 * while it is on: the known options stand first, each to Replace (the one going out struck through, Keep takes that back), the
 * others under them for its replacement. Done sends it as `swap`, which the server allows once per class level.
 *
 * An option that lets the character pick spells (Pact of the Tome: three cantrips from any class's list) asks for them after Done,
 * as a second step of the same draft: one Cancel, one request. LearnPicker is that step alone, for an option picked before.
 */

import { useId, useState, type ReactNode } from 'react';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import { Hint } from '@/components/ui/Block';
import { Input } from '@/components/ui/Input';
import { apiErrorMessage } from '@/utils/errors';
import { ChoiceGlyph, choiceDisc } from '@/components/campaign/OptionIcon';
import type { ChoiceOptionView, ChoicePrereq, ChoiceView } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import { PickerDialog, SpellPicker, type PickerToggles } from './LibraryPicker';

/** From this many options the search field is drawn (rules §4: a search from about 8). */
const SEARCH_FROM = 8;

/** The prerequisite as the server words an unmet one (ChoiceOptionView.unmet): "level 12", an option or a spell by name. */
const prereqWords = (p: ChoicePrereq | undefined): string[] => (p ? [p.level !== undefined ? `level ${p.level}` : '', p.option ?? '', p.spell ?? ''].filter(Boolean) : []);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** An option's second line: its prerequisites, the unmet ones in the danger colour with their reason ("Needs level 12"), and a group's "Taken already". */
export function optionParts(o: ChoiceOptionView): React.ReactNode[] {
  const parts: React.ReactNode[] = prereqWords(o.prereq).map((word) => (
    o.unmet.includes(word) ? <span key={word} className="text-danger-ink">Needs {word}</span> : capital(word)
  ));
  if (o.unmet.includes('taken already')) parts.push(<span key="taken" className="text-danger-ink">Taken already</span>);
  return parts;
}

/** What stands beside a picker's list: the count, what there is to say beyond it, the server's refusal, the Replace one button. */
export interface PickerHint {
  /** For the line that says why a button is off. */
  id: string;
  picked: number;
  count: number;
  /** Beyond the count: how to make room, or the step of a swap. */
  note?: string;
  /** In a swap the note stands alone, without the count. */
  swapping: boolean;
  problem?: string;
  button?: ReactNode;
}
/** Where the hint's parts stand (looks under review, dev pages only: pages/dev/pickerHints.tsx). */
export type HintLook = (hint: PickerHint) => Pick<PickerToggles, 'summary' | 'lead' | 'foot' | 'beside'>;

const FULL = 'Remove one to choose another.';
export const chosenLine = (h: Pick<PickerHint, 'picked' | 'count'>) => `${h.picked} of ${h.count} chosen`;
/** The line as one: "2 of 3 chosen", "3 of 3 chosen. Remove one to choose another.", "Choose one to replace.". */
export const hintLine = (h: PickerHint) => (h.swapping ? h.note! : h.note ? `${chosenLine(h)}. ${h.note}` : chosenLine(h));

/** The app's look: the line under the search field, the button at its right keeping its own width. */
const lineLook: HintLook = (h) => {
  const line = <Hint id={h.id} className="lining-nums">{hintLine(h)}</Hint>;
  return { summary: h.button ? <div className="flex items-center justify-between gap-3">{line}<div className="shrink-0">{h.button}</div></div> : line };
};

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
interface SpellDraft { out: ReadonlySet<string>; in: ReadonlyMap<string, string> }
const NO_SPELLS: SpellDraft = { out: new Set(), in: new Map() };
const low = (s: string) => s.trim().toLowerCase();
const spellChanges = (draft: SpellDraft, saved: readonly string[], of: { feature: string; option: string }): ChoiceChange[] => [
  ...saved.filter((n) => draft.out.has(low(n))).map((spell): ChoiceChange => ({ action: 'forget', ...of, spell })),
  ...[...draft.in].filter(([name]) => !saved.some((n) => low(n) === name)).map(([, spellId]): ChoiceChange => ({ action: 'learn', ...of, spellId })),
];

/** The shared spell picker over the campaign's library, up to the level the server gives (0: cantrips only) and on the list it names (any where none), over a draft. */
function SpellStep({ choice, option, name, learn, saved, draft, onDraft, campaignId, busy, problem, onClose, onDone, look = lineLook }: {
  choice: ChoiceView; option: string; name: string;
  learn: NonNullable<ChoiceOptionView['learn']>;
  /** The spells the sheet has from this option. */
  saved: readonly string[];
  draft: SpellDraft; onDraft: (draft: SpellDraft) => void;
  campaignId: string | null; busy: boolean; problem?: string; onClose: () => void; onDone: () => void; look?: HintLook;
}) {
  const countId = useId();
  const chosen = new Set([...saved.map(low).filter((n) => !draft.out.has(n)), ...draft.in.keys()]);
  const full = chosen.size >= learn.count;
  return (
    <SpellPicker
      campaignId={campaignId}
      title={name}
      action="Choose"
      maxLevel={learn.level}
      classLists={learn.list ? [learn.list] : undefined}
      // Any class's list (no list asked): the cantrips stand under their classes; one list: by level as ever.
      byClass={!learn.list}
      // The dialog is about one option: its own symbol.
      icon={<ChoiceGlyph className={choice.className} feature={choice.feature} option={option} />}
      onPick={(spell) => {
        const id = low(spell.name);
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
        ...look({ id: countId, picked: chosen.size, count: learn.count, swapping: false, problem, ...(full && { note: FULL }) }),
      }}
    />
  );
}

/** The spells of an option picked before (its row on the sheet). */
export function LearnPicker({ choice, option, campaignId, change, onClose, look }: {
  choice: ChoiceView;
  /** The picked option (its id) whose spells these are. */
  option: string;
  campaignId: string | null;
  change: Change;
  onClose: () => void;
  look?: HintLook;
}) {
  const [draft, setDraft] = useState(NO_SPELLS);
  const { busy, problem, save, clear } = useSave(change, onClose);
  const pick = choice.picked.find((p) => p.option === option);
  const learn = pick?.learn;
  if (!pick || !learn) return null;
  return (
    <SpellStep choice={choice} option={option} name={pick.name} learn={learn} saved={learn.spells} draft={draft} onDraft={(d) => { clear(); setDraft(d); }}
      campaignId={campaignId} busy={busy} problem={problem} onClose={onClose} look={look}
      onDone={() => void save(spellChanges(draft, learn.spells, { feature: choice.feature, option: pick.name }))} />
  );
}

// ── The options of a choice ──

/** Options going out and coming in (ids), and the swap being made (null: none; `out` first, then `in`). An option both out and in is a picked one whose text is written anew. */
interface Draft { out: ReadonlySet<string>; in: ReadonlySet<string>; swap: { out?: string; in?: string } | null }

export function ChoicePicker({ choice, change, campaignId, onClose, replacing = false, look = lineLook }: {
  choice: ChoiceView;
  change: Change;
  /** Whose library the spells of an option come from (null: the instance's). */
  campaignId: string | null;
  onClose: () => void;
  /** Opens with Replace one on, where the choice offers a swap (the dev page's picture of it). */
  replacing?: boolean;
  look?: HintLook;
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
  const complete = (full || ![...picked.keys(), ...offered.keys()].some((id) => !chosen.has(id) && !offered.get(id)?.unmet.length)) && !untold && (!swap || !!swap.in)
    // Past the count with new ones (another device filled it): the server would refuse again.
    && (chosen.size <= choice.count || !coming.length);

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

  // The options coming in that ask for spells, one step each. Past the count (another device filled it) the list comes first: something has to go out.
  const lessons = chosen.size > choice.count ? [] : coming.flatMap((id) => { const learn = offered.get(id)?.learn; return learn ? [{ id, learn }] : []; });
  const lesson = step > 0 ? lessons[step - 1] : undefined;
  const done = () => {
    const at = lesson ? step : 0;
    if (lessons[at]) { clear(); setStep(at + 1); } else void save(changes());
  };
  if (lesson) {
    return (
      <SpellStep key={lesson.id} choice={choice} option={lesson.id} name={nameOf(lesson.id)} learn={lesson.learn} saved={[]} draft={spells[lesson.id] ?? NO_SPELLS}
        onDraft={(d) => { clear(); setSpells((all) => ({ ...all, [lesson.id]: d })); }} campaignId={campaignId} busy={busy} problem={problem} onClose={onClose} onDone={done} look={look} />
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

  const known = swap ? choice.picked.filter((p) => !draft.out.has(p.option)).map((p) => p.option) : [];
  const rows = [...new Set([...picked.keys(), ...offered.keys()])].map((id) => {
    const o = offered.get(id);
    const detail = picked.get(id)?.detail;
    const row = { id, name: nameOf(id), symbol: choiceDisc(choice.className, choice.feature, id), parts: o ? optionParts(o) : detail ? [detail] : [] };
    if (swap && known.includes(id)) {
      const out = swap.out === id;
      return { ...row, group: 'Chosen', struck: out, action: out ? 'Keep' : 'Replace', disabled: busy };
    }
    const unmet = !!o?.unmet.length;
    const wait = swap && !swap.out;
    const off = wait || (full && !(swap && !swap.in));
    return { ...row, ...(swap && { group: 'Others' }), chosen: chosen.has(id), disabled: busy || (!chosen.has(id) && (unmet || off)), ...(!chosen.has(id) && off && !unmet && { describedBy: countId }) };
  }).sort((a, b) => Number(known.includes(b.id)) - Number(known.includes(a.id)) || a.name.localeCompare(b.name));

  // A swap ready to go names both options: their rows may be a screen apart.
  const note = swap
    ? swap.in ? `Replacing ${nameOf(swap.out!)} with ${nameOf(swap.in)}.` : swap.out ? 'Choose its replacement.' : 'Choose one to replace.'
    // A text still missing is what keeps Done off: the line says so before it says how to make room.
    : untold ? `Name the ${nameOf(asking.find((id) => !textOf(id).trim())!).toLowerCase()} to finish.`
    : full && rows.some((r) => !chosen.has(r.id)) ? FULL : undefined;
  const { summary, ...look2 } = look({
    id: countId, picked: chosen.size, count: choice.count, note, swapping: !!swap, problem,
    // Pressed again it leaves the swap; the rest of the draft stays.
    button: (choice.swapOpen || swap) && <Button type="button" variant="soft" aria-pressed={!!swap} className={swap ? 'bg-fill-on!' : undefined} disabled={busy} onClick={() => edit({ swap: swap ? null : {} })}>Replace one</Button>,
  });
  return (
    <PickerDialog
      title={choice.name}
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
        countId: untold ? textId : countId,
        noSearch: rows.length < SEARCH_FROM,
        ...look2,
        summary: (
          <>
            {summary}
            {asking.length > 0 && (
              <div id={textId} className="mt-3 flex flex-col gap-6">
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
