// Added for Mistwarden on 2026-12-19.
/**
 * The closing button of a choice with a target number (Robin 19.12.): off until the choice is complete, then the primary
 * (lilac) one; the word stays Done (every Choose saves at once). Off, its description is the count line, as the Choose
 * buttons' is; the X works either way. A picker without a number ("Add", "Use") keeps its soft Done.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { ChoicePicker, LearnPicker } from '../components/ChoicePicker';
import { PickerDialog } from '../components/LibraryPicker';
import type { ChoiceView } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import { CHOICE_SAMPLES, SAMPLE_SPELLS, choiceServer } from '@/pages/dev/choicesSample';

const api = vi.hoisted(() => ({ listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));
beforeEach(() => { vi.clearAllMocks(); api.listCampaignSpells.mockResolvedValue(SAMPLE_SPELLS); });

const sample = (id: string) => CHOICE_SAMPLES.find((s) => s.id === id)!.data;
const INVOCATIONS = 'class:warlock:eldritch invocations';
const PACT = 'class:warlock:pact boon';
const done = () => screen.getByRole('button', { name: 'Done' });
const withClient = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;

function Harness({ id, feature, onClose = () => {} }: { id: string; feature: string; onClose?: () => void }) {
  const [server] = useState(() => choiceServer(sample(id)));
  const [choice, setChoice] = useState<ChoiceView>(() => server.list().find((c) => c.feature === feature)!);
  return <ChoicePicker choice={choice} onClose={onClose} change={async (c: ChoiceChange) => { const r = server.change(c); setChoice(r.choice); return r.choice; }} />;
}

describe('the closing button of a choice', () => {
  it('is off while a pick is open, described by the count line, and the X still closes', () => {
    const onClose = vi.fn();
    render(<Harness id="warlock" feature={INVOCATIONS} onClose={onClose} />);
    expect(done()).toBeDisabled();
    expect(done()).toHaveAccessibleDescription('2 of 3 chosen');
    expect(done()).toHaveClass('bg-fill');
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('turns primary the moment the count is full, and off again when a pick is taken back', async () => {
    render(<Harness id="warlock" feature={INVOCATIONS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Beast Speech' }));
    await screen.findByText('3 of 3 chosen. Remove one to choose another.');
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-accent');
    expect(done()).toHaveTextContent('Done');
    fireEvent.click(screen.getByRole('button', { name: 'Take back Beast Speech' }));
    await screen.findByText('2 of 3 chosen');
    expect(done()).toBeDisabled();
  });

  it('is primary at once where the choice opens complete', () => {
    render(<Harness id="sorcerer" feature="class:sorcerer:metamagic" />);
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-accent');
  });

  it('is on where picks are open but nothing is left to choose (unmet prerequisites would keep it off for ever)', () => {
    const choice: ChoiceView = {
      feature: 'f', name: 'Fighting Style', classLevel: 10, count: 2, open: 1, over: 0, picked: [{ option: 'dueling', name: 'Dueling' }],
      options: [{ option: 'archery', name: 'Archery', available: false, unmet: ['taken already'] }],
    };
    render(<ChoicePicker choice={choice} change={async () => choice} onClose={() => {}} />);
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-accent');
  });

  it('judges the whole choice, not the rows drawn: a search that hides every option does not turn it on', () => {
    render(<Harness id="warlock" feature={INVOCATIONS} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search options' }), { target: { value: 'zzz' } });
    expect(done()).toBeDisabled();
  });

  it('keeps the count\'s rule in the Replace one mode: a swap is no pick toward the count', () => {
    render(<Harness id="tome" feature={INVOCATIONS} />);
    expect(done()).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Replace one' }));
    expect(screen.getByText('Choose one to replace.')).toBeInTheDocument();
    expect(done()).toBeEnabled();
  });
});

describe("the closing button of Pact of the Tome's cantrips", () => {
  function Learn({ id = 'tome' }: { id?: string }) {
    const [server] = useState(() => choiceServer(sample(id)));
    const [choice, setChoice] = useState<ChoiceView>(() => server.list().find((c) => c.feature === PACT)!);
    return withClient(<LearnPicker choice={choice} option="pact of the tome" campaignId={null} onClose={() => {}} change={async (c: ChoiceChange) => { const r = server.change(c); setChoice(r.choice); return r.choice; }} />);
  }

  it('is off at 1 of 3 and on at 3 of 3, once the list has loaded', async () => {
    render(<Learn />);
    expect(done()).toBeDisabled();
    await screen.findAllByRole('button', { name: /^Choose Light/ });
    expect(done()).toBeDisabled();
    expect(done()).toHaveAccessibleDescription('1 of 3 chosen');
    fireEvent.click(screen.getAllByRole('button', { name: /^Choose Light/ })[0]);
    await screen.findByText('2 of 3 chosen');
    fireEvent.click(screen.getAllByRole('button', { name: /^Choose Mage Hand/ })[0]);
    await screen.findByText('3 of 3 chosen. Remove one to choose another.');
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-accent');
  });

  it('is on at once where the library has no cantrip left to choose', async () => {
    api.listCampaignSpells.mockResolvedValue(SAMPLE_SPELLS.filter((s) => s.name === 'Guidance'));
    render(<Learn />);
    await screen.findAllByRole('button', { name: /^Take back Guidance/ });
    expect(done()).toBeEnabled();
  });
});

describe('a picker without a target number', () => {
  it('keeps its soft Done, enabled', () => {
    render(<PickerDialog title="Choose a spell" icon={Sparkles} what="spells" search="" onSearch={() => {}} filters={null} query={{ isLoading: false, isError: false, error: null }} total={1} rows={[{ id: 'a', name: 'Alpha' }]} onPick={() => ''} onClose={() => {}} />);
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-fill');
    expect(done()).not.toHaveClass('bg-accent');
  });
});
