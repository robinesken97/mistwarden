/**
 * The two answers of the choice server the sheet reads since P7 learn/swap: the spells a picked option lets the character
 * pick (Pact of the Tome's three cantrips, on the shared spell picker) and the Replace one mode of a choice that offers a swap
 * (Eldritch Invocations on a warlock level). The server's part is played from memory by the one rules file both projects share.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChoicePicker, LearnPicker } from '../components/ChoicePicker';
import { FeaturesSection } from '../components/FeatureGroups';
import { groupFeatures } from '@/utils/featureGroups';
import { collectSheetFeatures } from '@/utils/featureEntries';
import type { ChoiceView } from '@/utils/rules/effects';
import type { ChoiceChange } from '@/services/api';
import type { SheetChoices } from '@/hooks/useCharacterChoices';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { CHOICE_SAMPLES, SAMPLE_SPELLS, choiceServer } from '@/pages/dev/choicesSample';
import { appliedSpell } from '@/utils/libraryRows';
import { setPrepared } from '@/utils/sheetMechanics';
import type { FifthEditionSpell } from '@/types/game-systems/fifthEdition';

const api = vi.hoisted(() => ({ listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignSpells.mockResolvedValue(SAMPLE_SPELLS);
});

const sample = (id: string) => CHOICE_SAMPLES.find((s) => s.id === id)!.data;
const PACT = 'class:warlock:pact boon';
const INVOCATIONS = 'class:warlock:eldritch invocations';
const TOME = 'pact of the tome';
const withClient = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;

/** A picker over the in-memory server: what Done saves comes back as the choice, as the hook hands it on. */
const done = () => fireEvent.click(screen.getByRole('button', { name: 'Done' }));
function Harness({ feature, learn, server = choiceServer(sample('tome')), spy }: { feature: string; learn?: boolean; server?: ReturnType<typeof choiceServer>; spy?: (c: readonly ChoiceChange[]) => void }) {
  const [choice, setChoice] = useState<ChoiceView>(() => server.list().find((c) => c.feature === feature)!);
  const change = async (c: readonly ChoiceChange[]) => { spy?.(c); const r = server.change(c); setChoice(r.choice); return r.choice; };
  return withClient(learn
    ? <LearnPicker choice={choice} option={TOME} campaignId={null} change={change} onClose={() => {}} />
    : <ChoicePicker choice={choice} campaignId={null} change={change} onClose={() => {}} />);
}
/** A spell on several class lists stands under each of them: its first button (chosen in one is chosen in all, see the test below). */
const first = (name: string) => screen.getAllByRole('button', { name: new RegExp(`^${name}`) })[0];
/** The sheet's cantrips: typed by name, and spell rows of level 0 (where the Tome writes its own). */
const cantrips = (server: ReturnType<typeof choiceServer>) => {
  const casting = server.sheet().spellcasting as { cantrips: string[]; spells: Array<{ name: string; level: number }> };
  return [...casting.cantrips, ...casting.spells.filter((s) => s.level === 0).map((s) => s.name)];
};

describe("Pact of the Tome's cantrips", () => {
  it('lists the cantrips of every class, none above, the chosen one checked, with the count', async () => {
    render(<Harness feature={PACT} learn />);
    await screen.findAllByRole('button', { name: /^Choose Fire Bolt/ });
    expect(first('Choose Fire Bolt')).toBeEnabled();
    // Wizard, Cleric, Bard, Druid: any class's list.
    for (const name of ['Sacred Flame', 'Vicious Mockery', 'Shillelagh']) expect(screen.getByRole('button', { name: `Choose ${name}` })).toBeInTheDocument();
    expect(screen.queryByText('Magic Missile')).toBeNull();
    expect(screen.queryByText('Hex')).toBeNull();
    // Guidance is on the Cleric's and the Druid's list: it stands under both, chosen in both.
    expect(screen.getAllByRole('button', { name: /^Take back Guidance/ })).toHaveLength(2);
    for (const check of screen.getAllByRole('button', { name: /^Take back Guidance/ })) expect(check).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Warlock', 'Wizard']);
    // The Tome offers cantrips only: one level, so the class is the filter and the level filter is not drawn.
    expect(screen.queryByRole('combobox', { name: 'Level' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Class' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 of 3 chosen' })).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'Pact of the Tome' })).toBeInTheDocument();
  });

  it('a press counts in the draft alone; Done sends the picks by their library ids, as one', async () => {
    const server = choiceServer(sample('tome'));
    const spy = vi.fn();
    render(<Harness feature={PACT} learn server={server} spy={spy} />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Choose Fire Bolt/ }))[0]);
    expect(screen.getByRole('button', { name: '2 of 3 chosen' })).toBeDisabled();
    // On the Sorcerer's and the Wizard's list: chosen under both.
    expect(screen.getAllByRole('button', { name: /^Take back Fire Bolt/ })).toHaveLength(2);
    fireEvent.click(first('Choose Light'));
    expect(spy).not.toHaveBeenCalled();
    expect(cantrips(server)).toEqual(['Eldritch Blast', 'Guidance']);
    done();
    await waitFor(() => expect(cantrips(server)).toEqual(['Eldritch Blast', 'Guidance', 'Fire Bolt', 'Light']));
    const of = { feature: PACT, option: 'Pact of the Tome' };
    expect(spy.mock.calls).toEqual([[[{ action: 'learn', ...of, spellId: 'spell-fire-bolt' }, { action: 'learn', ...of, spellId: 'spell-light' }]]]);
  });

  it('shows the server\'s refusal of a cantrip known already, and nothing changes', async () => {
    const server = choiceServer(sample('tome'));
    render(<Harness feature={PACT} learn server={server} />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Choose Light/ }))[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Eldritch Blast' }));
    done();
    expect(await screen.findByText('Eldritch Blast is known already.')).toBeInTheDocument();
    // All or nothing: Light is not written either, and the draft stays to be changed.
    expect(cantrips(server)).toEqual(['Eldritch Blast', 'Guidance']);
    expect(screen.getByText('Remove one to choose another.')).toHaveClass('sr-only');
    fireEvent.click(screen.getByRole('button', { name: 'Take back Eldritch Blast' }));
    expect(screen.queryByText('Eldritch Blast is known already.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose Sacred Flame' }));
    done();
    await waitFor(() => expect(cantrips(server)).toEqual(['Eldritch Blast', 'Guidance', 'Light', 'Sacred Flame']));
  });

  it('turns the others off at three, and a take-back opens one again', async () => {
    const server = choiceServer(sample('tome'));
    const spy = vi.fn();
    render(<Harness feature={PACT} learn server={server} spy={spy} />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Choose Light/ }))[0]);
    await screen.findByRole('button', { name: '2 of 3 chosen' });
    fireEvent.click(screen.getAllByRole('button', { name: /^Choose Mage Hand/ })[0]);
    await screen.findByText('Remove one to choose another.');
    expect(screen.getAllByRole('button', { name: /^Choose Fire Bolt/ })[0]).toBeDisabled();
    expect(within(screen.getAllByRole('button', { name: /^Choose Fire Bolt/ })[0].closest('li') as HTMLElement).queryByText('No picks left.')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Choose Fire Bolt/ })[0]).toHaveAccessibleDescription('Remove one to choose another.');
    fireEvent.click(screen.getAllByRole('button', { name: /^Take back Guidance/ })[0]);
    expect(screen.getByRole('button', { name: '2 of 3 chosen' })).toBeDisabled();
    expect(screen.getAllByRole('button', { name: /^Choose Fire Bolt/ })[0]).toBeEnabled();
    fireEvent.click(first('Choose Fire Bolt'));
    done();
    await waitFor(() => expect(cantrips(server)).toEqual(['Eldritch Blast', 'Light', 'Mage Hand', 'Fire Bolt']));
    expect(spy.mock.calls[0][0][0]).toEqual({ action: 'forget', feature: PACT, option: 'Pact of the Tome', spell: 'Guidance' });
  });
});

/** The sheet's Features & Traits over the in-memory server, as the view draws it. */
function Section({ id }: { id: string }) {
  const [server] = useState(() => choiceServer(sample(id)));
  const [sheet, setSheet] = useState(server.sheet());
  const [list, setList] = useState(server.list());
  const choices: SheetChoices = { list, change: async (c) => { const r = server.change(c); setSheet(r.sheet); setList(server.list()); return r.choice; }, imbue: async () => { throw new Error('nothing goes into an item here'); } };
  const data = sheet as unknown as FifthEditionCharacterData;
  return withClient(<FeaturesSection groups={groupFeatures(data, collectSheetFeatures(data), undefined)} campaignId={null} foretoldValues={[]} choices={choices} />);
}

describe('the Pact of the Tome row', () => {
  it('has the Choose button and the count; it opens the spell picker and the row follows a pick', async () => {
    render(<Section id="tome" />);
    const row = screen.getByRole('button', { name: 'Choose Pact of the Tome' }).closest('li') as HTMLElement;
    expect(within(row).getByText('1 of 3 chosen')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose Pact of the Tome' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Sacred Flame' }));
    fireEvent.click(first('Choose Light'));
    done();
    const change = await screen.findByRole('button', { name: 'Change Pact of the Tome' });
    expect(within(change.closest('li') as HTMLElement).getByText('3 of 3 chosen')).toBeInTheDocument();
  });

  it('has none for a boon that learns nothing', async () => {
    render(<Section id="warlock" />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Pact Boon' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Pact of the Blade' }));
    done();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Pact of the Blade')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pact of the Blade$/ })).toBeNull();
  });
});

describe('Replace one (a swap on a class level)', () => {
  it('is offered where the server opens a swap, not where every pick is of this level', () => {
    const { unmount } = render(<Harness feature={INVOCATIONS} />);
    expect(screen.getByRole('button', { name: 'Replace one' })).toBeInTheDocument();
    unmount();
    render(<Harness feature={INVOCATIONS} server={choiceServer(sample('warlock'))} />);
    expect(screen.queryByRole('button', { name: 'Replace one' })).toBeNull();
  });

  it('chooses the one to drop and its replacement, both in the list; Done is off until both are, then sends one swap', async () => {
    const server = choiceServer(sample('tome'));
    const spy = vi.fn();
    render(<Harness feature={INVOCATIONS} server={server} spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Replace one' }));
    expect(screen.getByRole('button', { name: 'Replace one' })).toHaveAttribute('aria-pressed', 'true');
    // The note stands directly under the sub-header of the group it explains; the off button is "Done" (a count on it would read as done).
    const chosen = screen.getByRole('region', { name: 'Chosen' });
    expect(within(chosen).getByText('Choose one to replace.').previousElementSibling).toBe(within(chosen).getByRole('heading', { name: /Chosen/ }).closest('.group-head'));
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    expect(screen.queryByText(/of 3 chosen/)).toBeNull();
    // One Cancel, the footer's: none beside the hint.
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
    // The known ones first, each to replace; the others wait for that, with the line as their reason.
    expect(within(screen.getByRole('region', { name: 'Chosen' })).getAllByRole('button', { name: /^Replace (?!one)/ }).map((x) => x.getAttribute('aria-label'))).toEqual(['Replace Agonizing Blast', 'Replace Armor of Shadows', 'Replace Beast Speech']);
    expect(screen.getByRole('button', { name: 'Choose Mire the Mind' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose Mire the Mind' })).toHaveAccessibleDescription('Choose one to replace.');
    fireEvent.click(screen.getByRole('button', { name: 'Replace Beast Speech' }));
    expect(within(screen.getByRole('region', { name: 'Others' })).getByText('Choose its replacement.')).toBeInTheDocument();
    expect(screen.getByText('Beast Speech').closest('li')).toHaveClass('[&_.row-title]:line-through');
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    // The count is full, yet a replacement can be chosen; an unmet prerequisite still keeps one off.
    expect(screen.getByRole('button', { name: 'Choose Mire the Mind' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Choose Ascendant Step' })).toBeDisabled();
    expect(within(screen.getByRole('button', { name: 'Choose Ascendant Step' }).closest('li') as HTMLElement).getByText('Needs level 9')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose Mire the Mind' }));
    expect(screen.getByText('Replacing Beast Speech with Mire the Mind.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take back Mire the Mind' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Keep Beast Speech' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Choose Eldritch Sight' })).toBeDisabled();
    expect(spy).not.toHaveBeenCalled();
    // Another one to go out instead: the replacement stays.
    fireEvent.click(screen.getByRole('button', { name: 'Replace Armor of Shadows' }));
    expect(screen.getByText('Replacing Armor of Shadows with Mire the Mind.')).toBeInTheDocument();
    done();
    await waitFor(() => expect(spy.mock.calls).toEqual([[[{ action: 'swap', feature: INVOCATIONS, out: 'Armor of Shadows', option: 'Mire the Mind' }]]]));
    expect(server.list().find((c) => c.feature === INVOCATIONS)).toMatchObject({ open: 0, swapOpen: false });
  });

  it('shows the server\'s refusal of a second swap at the level, and the draft stays', async () => {
    const server = choiceServer(sample('tome'));
    const stale = server.list().find((c) => c.feature === INVOCATIONS)!;
    server.change([{ action: 'swap', feature: INVOCATIONS, out: 'Beast Speech', option: 'Mire the Mind' }]);
    // A picker drawn from the list before that swap (another device's), still offering one.
    render(<ChoicePicker choice={stale} campaignId={null} change={async (c) => server.change(c).choice} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Replace one' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace Armor of Shadows' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose Eldritch Sight' }));
    done();
    expect(await screen.findByText('Eldritch Invocations: one replaced already at level 5.')).toBeInTheDocument();
    expect(screen.getByText('Replacing Armor of Shadows with Eldritch Sight.')).toBeInTheDocument();
  });

  it('a saved pick taken back without a swap leaves "Chosen" and its count', () => {
    render(<Harness feature={INVOCATIONS} />);
    const chosen = () => screen.getByRole('region', { name: 'Chosen' });
    const before = within(chosen()).getAllByRole('button', { name: /^Take back/ }).length;
    fireEvent.click(screen.getByRole('button', { name: 'Take back Beast Speech' }));
    expect(within(chosen()).queryByRole('button', { name: /Beast Speech/ })).toBeNull();
    expect(within(chosen()).getByRole('heading', { name: /Chosen/ }).closest('.group-head')).toHaveTextContent(String(before - 1));
  });

  it('Replace one pressed again leaves the swap, and only the swap', () => {
    render(<Harness feature={INVOCATIONS} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take back Beast Speech' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace one' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace Agonizing Blast' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace one' }));
    expect(screen.getByRole('button', { name: 'Take back Agonizing Blast' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose Beast Speech' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 of 3 chosen' })).toBeDisabled();
  });

  it('a swap beside another change of the draft goes in one list, what goes out first', async () => {
    const server = choiceServer(sample('tome'));
    const spy = vi.fn();
    render(<Harness feature={INVOCATIONS} server={server} spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take back Beast Speech' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose Eldritch Sight' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace one' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace Armor of Shadows' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose Mire the Mind' }));
    done();
    await waitFor(() => expect(spy.mock.calls[0]?.[0].map((c: ChoiceChange) => [c.action, c.option])).toEqual([['unpick', 'Beast Speech'], ['swap', 'Mire the Mind'], ['pick', 'Eldritch Sight']]));
    expect(server.list().find((c) => c.feature === INVOCATIONS)!.picked.map((p) => p.name).sort()).toEqual(['Agonizing Blast', 'Eldritch Sight', 'Mire the Mind']);
  });

  it('asks for a text the replacement needs, and sends it with the swap', async () => {
    // An invented choice that swaps, with an option that takes a text.
    const rows = [{ kind: 'class' as const, owner: 'warlock', name: 'eldritch invocations', mapping: { choice: { name: 'x', count: 1, options: [{ name: 'Testing Oath', detail: 'required' as const }], extend: true as const } } }];
    const server = choiceServer(sample('tome'), rows);
    const spy = vi.fn();
    render(<Harness feature={INVOCATIONS} server={server} spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Replace one' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace Beast Speech' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose Testing Oath' }));
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Which testing oath?'), { target: { value: 'the moon' } });
    done();
    await waitFor(() => expect(spy).toHaveBeenCalledWith([{ action: 'swap', feature: INVOCATIONS, out: 'Beast Speech', option: 'Testing Oath', detail: 'the moon' }]));
  });
});

describe("the Tome's row keeps the pick's mark through the sheet's own spell writers", () => {
  // The editor's save of a stored sheet holding `fromChoice` is held to its saved copy (storedSheetUntouched); these are the writers that rebuild a row.
  const row = () => ((sample('tome').spellcasting as { spells: FifthEditionSpell[] }).spells[0]);
  it('applying the library spell anew, and the prepared toggle', () => {
    expect(appliedSpell(row(), SAMPLE_SPELLS.find((s) => s.name === 'Guidance')!).fromChoice).toEqual({ feature: PACT, option: TOME });
    const sheet = { ...sample('tome'), spellcasting: { cantrips: [], spells: [{ ...row(), level: 1 }] } } as unknown as Parameters<typeof setPrepared>[0];
    const toggled = setPrepared(sheet, 0, 'Guidance', true) as unknown as { spellcasting: { spells: FifthEditionSpell[] } };
    expect(toggled.spellcasting.spells[0]).toMatchObject({ prepared: true, fromChoice: { feature: PACT, option: TOME } });
  });
});

