// Added for Mistwarden on 2026-12-19.
/**
 * A feature's choice as the shared picker (LibraryPicker's PickerDialog): Fighting Style, Eldritch Invocations, Pact Boon,
 * Metamagic, Favored Enemy, Natural Explorer, Draconic Ancestry. The rows are the server's view of the choice (ChoiceView):
 * the picked options, checked, and the ones still on offer, each with its prerequisites on the second line and a
 * Choose button that is off where the server says an option cannot be taken. Nothing is worked out here: a press is one
 * request, and what comes back is what is drawn. The count ("2 of 3 chosen") stands under the search field, which a short list leaves out.
 */

import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { apiErrorMessage } from '@/utils/errors';
import type { ChoiceOptionView, ChoicePrereq, ChoiceView } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import { PickerDialog } from './LibraryPicker';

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

/** "2 of 3 chosen", and when no pick is left to make, how to make room. */
export function choiceSummary(choice: ChoiceView): string {
  const count = `${choice.picked.length} of ${choice.count} chosen`;
  return choice.open === 0 && choice.options.length > 0 ? `${count}. Take one back to choose another.` : count;
}

export function ChoicePicker({ choice, change, onClose }: {
  choice: ChoiceView;
  /** One change; answers the choice as it now stands or throws the server's refusal. */
  change: (change: ChoiceChange) => Promise<unknown>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  // An option that needs a text with it (Favored Enemy's humanoids) waits here for the text.
  const [asking, setAsking] = useState<ChoiceOptionView | null>(null);
  const [detail, setDetail] = useState('');
  const [search, setSearch] = useState('');
  const run = async (body: ChoiceChange) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await change(body);
      setAsking(null);
      setDetail('');
    } catch (error) {
      setProblem(apiErrorMessage(error) ?? 'The choice could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  const all = [
    ...choice.picked.map((p) => ({ id: p.option, name: p.name, ...(p.detail && { parts: [p.detail] }), chosen: true, disabled: busy })),
    ...choice.options.map((o) => ({ id: o.option, name: o.name, parts: optionParts(o), disabled: busy || !o.available })),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const rows = all.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <PickerDialog
      title={choice.name}
      // [C] The Features tab's own icon (FifthEditionCharacterEditor), for a feature's option.
      icon={BookOpen}
      what="options"
      action="Choose"
      search={search}
      onSearch={setSearch}
      filters={null}
      query={{ isLoading: false, isError: false, error: null }}
      total={all.length}
      rows={rows}
      onPick={(id) => {
        const option = choice.options.find((o) => o.option === id)!;
        if (option.detail === 'required') { setAsking(option); setProblem(undefined); } else void run({ action: 'pick', feature: choice.feature, option: option.name });
        return '';
      }}
      onClose={onClose}
      toggles={{
        onUnpick: (id) => void run({ action: 'unpick', feature: choice.feature, option: choice.picked.find((p) => p.option === id)!.name }),
        problem,
        noSearch: all.length < SEARCH_FROM,
        summary: (
          <>
            <p className="text-sm leading-5 text-ink-muted lining-nums">{choiceSummary(choice)}</p>
            {asking && (
              <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (detail.trim()) void run({ action: 'pick', feature: choice.feature, option: asking.name, detail: detail.trim() }); }}>
                <Field label={`Which ${asking.name.toLowerCase()}?`}>
                  {(props) => <Input {...props} value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={100} autoFocus />}
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Button type="button" variant="soft" onClick={() => { setAsking(null); setDetail(''); }}>Cancel</Button>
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
