// Added for Mistwarden on 2026-12-19.
/**
 * A feature's choice as the shared picker (LibraryPicker's PickerDialog): Fighting Style, Eldritch Invocations, Pact Boon,
 * Metamagic, Favored Enemy, Natural Explorer, Draconic Ancestry. The rows are the server's view of the choice (ChoiceView):
 * the picked options, checked, and the ones still on offer, each with its prerequisites on the second line and a
 * Choose button that is off where the server says an option cannot be taken. Nothing is worked out here: a press is one
 * request, and what comes back is what is drawn. The count ("2 of 3 chosen") stands under the search field, which a short list leaves out.
 *
 * Where the server offers a swap (`swapOpen`: Eldritch Invocations on a warlock level) the count has a Replace one button:
 * the picked options are listed to choose the one to drop, then the others for its replacement, their prerequisites as ever;
 * the server makes it one request (`swap`) and allows one per class level.
 *
 * LearnPicker: the spells a picked option lets the character pick (Pact of the Tome: three cantrips from any class's list),
 * as the shared spell picker over the library, the chosen ones checked, with the count the server gives (`learn`).
 */

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import { Hint } from '@/components/ui/Block';
import { Input } from '@/components/ui/Input';
import { apiErrorMessage } from '@/utils/errors';
import { choiceSymbol } from '@/utils/optionIcons';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import type { ChoiceLearnView, ChoiceOptionView, ChoicePrereq, ChoiceView } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import { PickerDialog, SpellPicker } from './LibraryPicker';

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

/** "2 of 3 chosen", and when no pick is left to make but there is more to choose from, how to make room. */
const countLine = (picked: number, count: number, more: boolean): string => {
  const line = `${picked} of ${count} chosen`;
  return picked >= count && more ? `${line}. Remove one to choose another.` : line;
};
export const choiceSummary = (choice: ChoiceView): string => countLine(choice.picked.length, choice.count, choice.open === 0 && choice.options.length > 0);
export const learnSummary = (learn: ChoiceLearnView): string => countLine(learn.spells.length, learn.count, learn.open === 0);

/** The count line, with a button at its right (Replace one, Cancel): the button keeps its own width, the line wraps beside it. */
function CountLine({ text, button, id }: { text: string; button?: React.ReactNode; id?: string }) {
  const line = <Hint id={id} className="lining-nums">{text}</Hint>;
  return button ? <div className="flex items-center justify-between gap-3">{line}<div className="shrink-0">{button}</div></div> : line;
}

/** The server's refusal, or the generic line where it gives none. */
const refusal = (error: unknown) => apiErrorMessage(error) ?? 'The choice could not be saved.';

export function ChoicePicker({ choice, change, onClose, replacing: startReplacing = false }: {
  choice: ChoiceView;
  /** One change; answers the choice as it now stands or throws the server's refusal. */
  change: (change: ChoiceChange) => Promise<unknown>;
  onClose: () => void;
  /** Opens in the Replace one mode where the choice offers a swap (the dev page's picture of it). */
  replacing?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const countId = useId();
  const [problem, setProblem] = useState<string>();
  // An option that needs a text with it (Favored Enemy's humanoids) waits here for the text.
  const [asking, setAsking] = useState<ChoiceOptionView | null>(null);
  const [detail, setDetail] = useState('');
  const [search, setSearch] = useState('');
  // Replace one: null in the ordinary mode; without `out` the option to drop is being chosen, with it its replacement.
  const [replace, setReplace] = useState<{ out?: string } | null>(startReplacing && choice.swapOpen ? {} : null);
  const run = async (body: ChoiceChange) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await change(body);
      setAsking(null);
      setDetail('');
      setReplace(null);
    } catch (error) {
      setProblem(refusal(error));
    } finally {
      setBusy(false);
    }
  };
  const out = replace?.out ? choice.picked.find((p) => p.option === replace.out) : undefined;
  // One option given, with its text where it needs one: a pick, or the replacement of the option going out.
  const give = (option: ChoiceOptionView, text?: string) => void run(out
    ? { action: 'swap', feature: choice.feature, out: out.name, option: option.name, ...(text && { detail: text }) }
    : { action: 'pick', feature: choice.feature, option: option.name, ...(text && { detail: text }) });
  // Every row carries its class's symbol (an option's own where one is listed, optionIcons choiceSymbol).
  const picked = choice.picked.map((p) => ({ id: p.option, name: p.name, symbol: choiceSymbol(choice.className, choice.feature, p.option), ...(p.detail && { parts: [p.detail] }) }));
  // In the replacement step the count is no reason: one goes out as one comes in. The prerequisites stay.
  const full = !replace && choice.open === 0 && choice.picked.length > 0;
  const offered = choice.options.map((o) => ({ id: o.option, name: o.name, symbol: choiceSymbol(choice.className, choice.feature, o.option), parts: optionParts(o), disabled: busy || (out ? o.unmet.length > 0 : !o.available), ...(full && o.unmet.length === 0 && { describedBy: countId }) }));
  const all = (replace && !out ? picked.map((r) => ({ ...r, disabled: busy }))
    : replace ? offered
      : [...picked.map((r) => ({ ...r, chosen: true, disabled: busy })), ...offered]).sort((a, b) => a.name.localeCompare(b.name));
  const rows = all.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
  const cancel = <Button type="button" variant="soft" disabled={busy} onClick={() => { setReplace(null); setAsking(null); setDetail(''); setProblem(undefined); }}>Cancel</Button>;
  const line = !replace
    ? <CountLine id={countId} text={choiceSummary(choice)} button={choice.swapOpen && <Button type="button" variant="soft" disabled={busy} onClick={() => { setReplace({}); setAsking(null); setProblem(undefined); }}>Replace one</Button>} />
    : <CountLine id={countId} text={out ? `Replacing ${out.name}. Choose its replacement.` : 'Choose one to replace.'} button={!asking && cancel} />;
  // Complete: no pick is open, or none of the options can be taken (an unmet prerequisite would keep the button off for ever). Judged on the whole choice, never on the rows a search leaves.
  const complete = choice.open === 0 || !choice.options.some((o) => o.available);
  return (
    <PickerDialog
      title={choice.name}
      // The class's symbol, as its feature rows on the sheet carry it.
      icon={<SymbolGlyph src={choiceSymbol(choice.className, choice.feature).src} />}
      what="options"
      action={replace && !out ? 'Replace' : 'Choose'}
      search={search}
      onSearch={setSearch}
      filters={null}
      query={{ isLoading: false, isError: false, error: null }}
      // Each step's own list: the hit count and the empty line speak of what is listed.
      total={choice.picked.length + choice.options.length}
      rows={rows}
      onPick={(id) => {
        if (replace && !out) { setReplace({ out: id }); setProblem(undefined); return ''; }
        const option = choice.options.find((o) => o.option === id)!;
        if (option.detail === 'required') { setAsking(option); setProblem(undefined); } else give(option);
        return '';
      }}
      onClose={onClose}
      toggles={{
        onUnpick: (id) => void run({ action: 'unpick', feature: choice.feature, option: choice.picked.find((p) => p.option === id)!.name }),
        problem,
        complete,
        countId,
        noSearch: choice.picked.length + choice.options.length < SEARCH_FROM,
        summary: (
          <>
            {line}
            {asking && (
              <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (detail.trim()) give(asking, detail.trim()); }}>
                <Field label={`Which ${asking.name.toLowerCase()}?`}>
                  {(props) => <Input {...props} value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={100} autoFocus />}
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Button type="button" variant="soft" onClick={() => { setAsking(null); setDetail(''); }}>{out ? 'Back' : 'Cancel'}</Button>
                  <Button type="submit" variant="soft-accent" disabled={busy || !detail.trim()}>Choose</Button>
                </div>
              </form>
            )}
          </>
        ),
      }}
    />
  );
}

/**
 * The spells a picked option lets the character pick (`learn`: Pact of the Tome's three cantrips from any class's list): the
 * shared spell picker over the campaign's library, up to the level the server gives (0: cantrips only) and on the list it names
 * (any where none), the chosen ones checked and taken back by their check. A press is one request (`learn` by the library id,
 * `forget` by name); the count and the refusals are the server's.
 */
export function LearnPicker({ choice, option, campaignId, change, onClose }: {
  choice: ChoiceView;
  /** The picked option (its id) whose spells these are. */
  option: string;
  campaignId: string | null;
  change: (change: ChoiceChange) => Promise<unknown>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const countId = useId();
  const [problem, setProblem] = useState<string>();
  const pick = choice.picked.find((p) => p.option === option);
  const learn = pick?.learn;
  if (!pick || !learn) return null;
  const run = async (body: ChoiceChange) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await change(body);
    } catch (error) {
      setProblem(refusal(error));
    } finally {
      setBusy(false);
    }
  };
  const chosen = new Set(learn.spells.map((n) => n.toLowerCase()));
  return (
    <SpellPicker
      campaignId={campaignId}
      title={pick.name}
      action="Choose"
      maxLevel={learn.level}
      classLists={learn.list ? [learn.list] : undefined}
      // Any class's list (no list asked): the cantrips stand under their classes; one list: by level as ever.
      byClass={!learn.list}
      // The dialog is about one option: its own symbol.
      icon={<SymbolGlyph src={choiceSymbol(choice.className, choice.feature, pick.option).src} />}
      onPick={(spell) => { void run({ action: 'learn', feature: choice.feature, option: pick.name, spellId: spell.id }); return ''; }}
      onClose={onClose}
      rowState={(spell) => {
        const is = chosen.has(spell.name.toLowerCase());
        const off = !is && learn.open === 0;
        return { chosen: is, disabled: busy || off, ...(off && { describedBy: countId }) };
      }}
      toggles={{
        onUnpick: (spell) => void run({ action: 'forget', feature: choice.feature, option: pick.name, spell: spell.name }),
        problem,
        // Off while picks are open; SpellPicker turns it on where the whole library has nothing left to choose.
        complete: learn.open === 0,
        countId,
        summary: <CountLine id={countId} text={learnSummary(learn)} />,
      }}
    />
  );
}
