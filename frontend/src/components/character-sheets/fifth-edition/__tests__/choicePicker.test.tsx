/**
 * The sheet's choices (Fighting Style, Invocations, Metamagic, Favored Enemy ...): the Choose control on the feature that offers
 * one, the shared picker with its count, prerequisites, disabled reasons and full count, a pick that needs a text, and what a
 * saved pick does for the rules. The server's part is played from memory by the one rules file both projects share.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { ChoicePicker } from '../components/ChoicePicker';
import { FeaturesSection } from '../components/FeatureGroups';
import { groupFeatures } from '@/utils/featureGroups';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { knownMetamagic, pickChoice } from '@/utils/rules/effects';
import type { ChoiceView } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import type { SheetChoices } from '@/hooks/useCharacterChoices';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { CHOICE_SAMPLES, choiceServer } from '@/pages/dev/choicesSample';

const sample = (id: string) => CHOICE_SAMPLES.find((s) => s.id === id)!.data;
const INVOCATIONS = 'class:warlock:eldritch invocations';
const METAMAGIC = 'class:sorcerer:metamagic';

/** A picker over the in-memory server: what a press changes comes back as the choice, as the hook hands it on. */
function Harness({ id, feature, spy }: { id: string; feature: string; spy?: (c: ChoiceChange) => void }) {
  const [server] = useState(() => choiceServer(sample(id)));
  const [choice, setChoice] = useState<ChoiceView>(() => server.list().find((c) => c.feature === feature)!);
  return <ChoicePicker choice={choice} onClose={() => {}} change={async (c) => { spy?.(c); const r = server.change(c); setChoice(r.choice); return r.choice; }} />;
}
const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^(Choose|Take back) ${name}$`) }).closest('li') as HTMLElement;

describe('the picker of a choice', () => {
  it('counts the picks and lists the picked options checked, the others to choose', () => {
    render(<Harness id="warlock" feature={INVOCATIONS} />);
    expect(screen.getByText('2 of 3 chosen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take back Agonizing Blast' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Choose Beast Speech' })).toBeEnabled();
  });

  it('shows a prerequisite on the second line, an unmet one with its reason and its button off', () => {
    render(<Harness id="warlock" feature={INVOCATIONS} />);
    // Level 5: a level 9 option and an option that needs a pact are not to be taken yet; one with a met prerequisite shows it plainly.
    const step = row('Ascendant Step');
    expect(within(step).getByText('Needs level 9')).toBeInTheDocument();
    expect(within(step).getByRole('button', { name: 'Choose Ascendant Step' })).toBeDisabled();
    expect(within(row('Book of Ancient Secrets')).getByText('Needs Pact of the Tome')).toBeInTheDocument();
    expect(within(row('Mire the Mind')).getByText('Level 5')).toBeInTheDocument();
    expect(within(row('Mire the Mind')).getByRole('button', { name: 'Choose Mire the Mind' })).toBeEnabled();
  });

  it('draws a search field from eight options and none for a short list', () => {
    const { unmount } = render(<Harness id="warlock" feature={INVOCATIONS} />);
    expect(screen.getByRole('searchbox', { name: 'Search options' })).toBeInTheDocument();
    unmount();
    render(<Harness id="warlock" feature="class:warlock:pact boon" />);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('sends one pick and shows what comes back: the count, the check, the options that are no longer open', async () => {
    const spy = vi.fn();
    render(<Harness id="warlock" feature={INVOCATIONS} spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Beast Speech' }));
    await screen.findByText('3 of 3 chosen. Remove one to choose another.');
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith({ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' });
    expect(screen.getByRole('button', { name: 'Take back Beast Speech' })).toBeInTheDocument();
    // Full: every other option is off, with the count as the reason.
    expect(screen.getByRole('button', { name: 'Choose Mire the Mind' })).toBeDisabled();
    expect(within(row('Mire the Mind')).queryByText('No picks left.')).toBeNull();
  });

  it('a full count turns the other rows off without a text on each row; the count line says it once and describes their buttons', () => {
    const choice: ChoiceView = {
      feature: 'f', name: 'Fighting Style', classLevel: 10, count: 1, open: 0, over: 0, picked: [{ option: 'dueling', name: 'Dueling' }],
      options: [
        { option: 'archery', name: 'Archery', available: false, unmet: ['taken already'] },
        { option: 'defense', name: 'Defense', available: false, unmet: [] },
      ],
    };
    render(<ChoicePicker choice={choice} change={async () => choice} onClose={() => {}} />);
    expect(screen.queryByText('No picks left.')).toBeNull();
    const defense = screen.getByRole('button', { name: 'Choose Defense' });
    expect(defense).toBeDisabled();
    expect(defense).toHaveAccessibleDescription('1 of 1 chosen. Remove one to choose another.');
    // An option taken by another choice stays off and names its own reason, in red.
    expect(within(row('Archery')).getByText('Taken already')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose Archery' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose Archery' })).not.toHaveAccessibleDescription();
  });

  it('takes a pick back, and shows the server\'s refusal where another pick needs it', async () => {
    render(<Harness id="sorcerer" feature={METAMAGIC} />);
    expect(screen.getByText('2 of 2 chosen. Remove one to choose another.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose Subtle Spell' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Take back Twinned Spell' }));
    await screen.findByText('1 of 2 chosen');
    expect(screen.getByRole('button', { name: 'Choose Twinned Spell' })).toBeEnabled();
  });

  it('shows a refusal in the status line and keeps the dialog', async () => {
    const change = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { response: { status: 400, data: { message: 'Lifedrinker needs level 12, Pact of the Blade.' } } }));
    const choice = choiceServer(sample('warlock')).list().find((c) => c.feature === INVOCATIONS)!;
    render(<ChoicePicker choice={choice} change={change} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Beast Speech' }));
    expect(await screen.findByText('Lifedrinker needs level 12, Pact of the Blade.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose Beast Speech' })).toBeEnabled();
  });

  it('asks for the races of Humanoids before it sends the pick', async () => {
    const spy = vi.fn();
    render(<Harness id="ranger" feature="class:ranger:favored enemy" spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Humanoids' }));
    expect(spy).not.toHaveBeenCalled();
    const text = screen.getByLabelText('Which humanoids?');
    expect(screen.getByRole('button', { name: 'Choose' })).toBeDisabled();
    fireEvent.change(text, { target: { value: 'Gnolls, Orcs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ action: 'pick', feature: 'class:ranger:favored enemy', option: 'Humanoids', detail: 'Gnolls, Orcs' }));
    await screen.findByText('2 of 2 chosen. Remove one to choose another.');
    expect(screen.queryByLabelText('Which humanoids?')).toBeNull();
  });
});

/** The sheet's Features & Traits over the in-memory server, as the view draws it. */
function Section({ id, readOnly }: { id: string; readOnly?: boolean }) {
  const [server] = useState(() => choiceServer(sample(id)));
  const [sheet, setSheet] = useState(server.sheet());
  const [list, setList] = useState(server.list());
  const choices: SheetChoices | undefined = readOnly ? undefined : { list, change: async (c) => { const r = server.change(c); setSheet(r.sheet); setList(server.list()); return r.choice; } };
  const data = sheet as unknown as FifthEditionCharacterData;
  return <FeaturesSection groups={groupFeatures(data, collectSheetFeatures(data), undefined)} campaignId={null} foretoldValues={[]} choices={choices} />;
}

describe('the Features & Traits section with choices', () => {
  it('puts Choose on the feature that offers a choice with picks left, and Change on one that is full', () => {
    const { unmount } = render(<Section id="warlock" />);
    expect(screen.getByRole('button', { name: 'Choose Eldritch Invocations' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose Pact Boon' })).toBeInTheDocument();
    expect(screen.getByText('2 of 3 chosen')).toBeInTheDocument();
    unmount();
    render(<Section id="sorcerer" />);
    expect(screen.getByRole('button', { name: 'Change Metamagic' })).toBeInTheDocument();
  });

  it('gives a choice no feature row carries its own row, which stays as Change once chosen', async () => {
    render(<Section id="fighter" />);
    expect(screen.getByRole('group', { name: 'Choices' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose Fighting Style' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Archery' }));
    await screen.findByRole('button', { name: 'Take back Archery' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    // The pick is a feature of the sheet now; the choice stays reachable, as Change, so a mis-tap can be taken back.
    expect(screen.getByText('Fighting Style: Archery')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change Fighting Style' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Take back Archery' }));
    await screen.findByRole('button', { name: 'Choose Archery' });
  });

  it('opens the picker from the button, and shows the saved pick as a feature after Done', async () => {
    render(<Section id="warlock" />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Pact Boon' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Pact of the Blade' }));
    await screen.findByRole('button', { name: 'Take back Pact of the Blade' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Pact of the Blade')).toBeInTheDocument();
  });

  it('shows no Choose control without the choices (a reader, a print)', () => {
    render(<Section id="warlock" readOnly />);
    expect(screen.queryByRole('button', { name: /^(Choose|Change) / })).toBeNull();
    expect(screen.getByText('Eldritch Invocations')).toBeInTheDocument();
  });
});

describe('what a saved pick does for the rules', () => {
  it('Metamagic picks are the options the cast path offers (client and server read them with the same function)', () => {
    const sheet = { ...(sample('sorcerer') as Record<string, unknown>), choices: undefined, featuresAndTraits: [{ name: 'Metamagic', description: '' }] };
    const result = pickChoice(sheet, [], { feature: METAMAGIC, option: 'Quickened Spell' });
    if (!result.ok) throw new Error(result.error);
    expect(knownMetamagic(result.sheet)).toEqual(['Quickened Spell']);
  });
});
