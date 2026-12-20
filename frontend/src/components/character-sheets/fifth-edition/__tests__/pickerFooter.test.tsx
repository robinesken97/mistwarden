// Added for Mistwarden on 2026-12-19.
/**
 * The pickers' two buttons (Robin 19.12.): Done keeps, Cancel (and the X and Escape) takes back everything since the dialog opened.
 * A choice with a target number has Done off until it is complete, then primary; off, its description is the count line. A press
 * changes a draft; Done sends it as one request. What another device, a lost answer or a second press does to the draft.
 * A picker that closes on its first press has Cancel alone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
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
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
/** The closing button: "Done", or off it reads how far the count is ("2 of 3 chosen"). */
const done = () => screen.getByRole('button', { name: /^(Done|\d+ of \d+ chosen)$/ });
const withClient = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;

type Server = ReturnType<typeof choiceServer>;
type Send = (c: readonly ChoiceChange[], server: Server) => Promise<unknown>;
/** The sheet's part: a button that opens the picker, the list read again after a save and after a refusal (useCharacterChoices). */
function Harness({ id = 'warlock', feature = INVOCATIONS, server: given, send = async (c, s) => s.change(c), learn }: { id?: string; feature?: string; server?: Server; send?: Send; learn?: string }) {
  const [server] = useState(() => given ?? choiceServer(sample(id)));
  const read = () => server.list().find((c) => c.feature === feature)!;
  const [choice, setChoice] = useState<ChoiceView>(read);
  const [open, setOpen] = useState(false);
  const change = (c: readonly ChoiceChange[]) => send(c, server).finally(() => setChoice(read()));
  const close = () => setOpen(false);
  return withClient(
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      <button type="button" onClick={() => setChoice(read())}>Read again</button>
      {open && (learn ? <LearnPicker choice={choice} option={learn} campaignId={null} change={change} onClose={close} /> : <ChoicePicker choice={choice} campaignId={null} change={change} onClose={close} />)}
    </>,
  );
}
const picks = (server: Server, feature = INVOCATIONS) => server.list().find((c) => c.feature === feature)!.picked.map((p) => p.name);
const refused = (message?: string) => Object.assign(new Error('x'), message ? { response: { status: 400, data: { message } } } : {});

describe('Done of a choice', () => {
  it('is off while a pick is open, described by the count line, and accent the moment the count is full', () => {
    render(<Harness />);
    press('Open');
    expect(done()).toBeDisabled();
    expect(done()).toHaveAccessibleName('2 of 3 chosen');
    expect(done()).toHaveAccessibleDescription('Choose 1 more to finish.');
    expect(done()).toHaveClass('bg-fill');
    press('Choose Beast Speech');
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-accent');
    press('Take back Beast Speech');
    expect(done()).toBeDisabled();
  });

  it('draws no line when the last pick lands (the list would move): the sentence is the off Choose buttons\' description and tooltip, and the count is announced on a change only', async () => {
    render(<Harness />);
    press('Open');
    const said = () => screen.getAllByRole('status').map((n) => n.textContent).join('|');
    // Not on open.
    expect(said()).not.toMatch(/chosen/);
    press('Choose Beast Speech');
    // Only the hidden description carries the sentence: nothing visible, so the dialog and the row under the finger stay where they are.
    const sentences = screen.getAllByText('Remove one to choose another.');
    expect(sentences).toHaveLength(1);
    expect(sentences[0]).toHaveClass('sr-only');
    expect(button('Choose Mire the Mind')).toHaveAccessibleDescription('Remove one to choose another.');
    expect(said()).toMatch(/3 of 3 chosen\. Complete\./);
    // Its tooltip, on hover of the off button.
    fireEvent.mouseEnter(button('Choose Mire the Mind').parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Remove one to choose another.');
    press('Take back Beast Speech');
    expect(screen.queryByText('Remove one to choose another.')).toBeNull();
    expect(said()).toMatch(/2 of 3 chosen(?!\. Complete)/);
  });

  it('the off closing button has the dimmed fill of an off Choose button and muted, undimmed words, in all its off forms', () => {
    render(<Harness />);
    press('Open');
    expect(done()).toHaveClass('disabled:opacity-100', 'disabled:bg-fill/50', 'disabled:text-ink-muted');
  });

  it('is accent at once where the choice opens complete, and closes without a request where nothing changed', () => {
    const send = vi.fn();
    render(<Harness id="sorcerer" feature="class:sorcerer:metamagic" send={send} />);
    press('Open');
    expect(done()).toHaveClass('bg-accent');
    // Taken back and chosen again: no change either.
    press('Take back Twinned Spell');
    press('Choose Twinned Spell');
    press('Done');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('is on where picks are open but nothing is left to choose (unmet prerequisites would keep it off for ever)', () => {
    const choice: ChoiceView = {
      feature: 'f', name: 'Fighting Style', classLevel: 10, count: 2, open: 1, over: 0, picked: [{ option: 'dueling', name: 'Dueling' }],
      options: [{ option: 'archery', name: 'Archery', available: false, unmet: ['taken already'] }],
    };
    render(<ChoicePicker choice={choice} campaignId={null} change={async () => choice} onClose={() => {}} />);
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-accent');
  });

  it('judges the whole choice, not the rows drawn: a search that hides every option does not turn it on', () => {
    render(<Harness />);
    press('Open');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search options' }), { target: { value: 'zzz' } });
    expect(done()).toBeDisabled();
  });
});

describe('Cancel, the X and Escape', () => {
  const ways: Array<[string, () => void]> = [
    ['Cancel', () => press('Cancel')], ['the X', () => press('Close dialog')], ['Escape', () => void fireEvent.keyDown(document, { key: 'Escape' })],
  ];
  it.each(ways)('%s drops the whole draft without a request; opened again the list is as it was, and the focus is back on the opener', (_name, leave) => {
    const send = vi.fn();
    render(<Harness send={send} />);
    button('Open').focus();
    press('Open');
    press('Take back Agonizing Blast');
    press('Choose Beast Speech');
    press('Choose Mire the Mind');
    leave();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('Open')).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
    press('Open');
    expect(button('Take back Agonizing Blast')).toBeInTheDocument();
    expect(button('2 of 3 chosen')).toBeDisabled();
  });
});

describe('saving the draft', () => {
  it('a second press while it is being sent sends nothing more, and there is no way out until the server answers', async () => {
    let answer = () => {};
    const send = vi.fn(() => new Promise<void>((resolve) => { answer = resolve; }));
    render(<Harness send={send} />);
    press('Open');
    press('Choose Beast Speech');
    press('Done');
    press('Done');
    press('Cancel');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(send).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => answer());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a press is where the keyboard stays: the focused button turns into its take-back, not away', () => {
    render(<Harness />);
    press('Open');
    button('Choose Beast Speech').focus();
    press('Choose Beast Speech');
    expect(button('Take back Beast Speech')).toHaveFocus();
  });

  it('another device fills the choice meanwhile: Done answers with the server\'s reason, the draft stays and can be made to fit', async () => {
    const server = choiceServer(sample('warlock'));
    render(<Harness server={server} />);
    press('Open');
    press('Choose Mire the Mind');
    server.change([{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }]);
    press('Done');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Eldritch Invocations has no picks left.'));
    // The list read again: the other device's pick beside the draft's.
    expect(screen.getByText('Remove one to choose another.')).toHaveClass('sr-only');
    expect(button('4 of 3 chosen')).toBeDisabled();
    expect(done()).toHaveAccessibleDescription(/^Remove 1 to finish\./);
    press('Take back Beast Speech');
    press('Done');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(picks(server).sort()).toEqual(['Agonizing Blast', 'Armor of Shadows', 'Mire the Mind']);
  });

  it('another device made the same pick: it is not sent again', async () => {
    const server = choiceServer(sample('warlock'));
    const send = vi.fn(async (c: readonly ChoiceChange[], s: Server) => s.change(c));
    render(<Harness server={server} send={send} />);
    press('Open');
    press('Choose Beast Speech');
    server.change([{ action: 'pick', feature: INVOCATIONS, option: 'Beast Speech' }]);
    fireEvent.click(screen.getByText('Read again'));
    press('Done');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(send).not.toHaveBeenCalled();
    expect(picks(server)).toHaveLength(3);
  });

  it('a lost connection keeps the draft; where the answer alone was lost, Done again doubles nothing and reads the sheet again', async () => {
    const server = choiceServer(sample('warlock'));
    const send = vi.fn<Send>()
      .mockImplementationOnce(async () => { throw refused(); })
      .mockImplementationOnce(async (c, s) => { s.change(c); throw refused(); })
      .mockImplementation(async () => undefined);
    render(<Harness server={server} send={send} />);
    press('Open');
    press('Choose Beast Speech');
    press('Done');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The choice could not be saved.'));
    expect(picks(server)).toHaveLength(2);
    press('Done');
    await waitFor(() => expect(picks(server)).toHaveLength(3));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The choice could not be saved.'));
    press('Done');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(send.mock.calls[2][0]).toEqual([]);
    expect(picks(server)).toHaveLength(3);
  });

  it('the text of a picked option can be written anew; the same text again is no change', async () => {
    const ENEMY = 'class:ranger:favored enemy';
    const server = choiceServer(sample('ranger'));
    server.change([{ action: 'pick', feature: ENEMY, option: 'Humanoids', detail: 'Gnolls, Orcs' }]);
    const send = vi.fn(async (c: readonly ChoiceChange[], s: Server) => s.change(c));
    render(<Harness server={server} feature={ENEMY} send={send} />);
    press('Open');
    press('Take back Humanoids');
    press('Choose Humanoids');
    expect(screen.getByLabelText('Which humanoids?')).toHaveValue('Gnolls, Orcs');
    press('Done');
    expect(send).not.toHaveBeenCalled();
    press('Open');
    press('Take back Humanoids');
    press('Choose Humanoids');
    fireEvent.change(screen.getByLabelText('Which humanoids?'), { target: { value: 'Elves, Orcs' } });
    press('Done');
    await waitFor(() => expect(server.list().find((c) => c.feature === ENEMY)!.picked[1].detail).toBe('Elves, Orcs'));
  });
});

describe('an option that teaches spells (Pact of the Tome), chosen in one draft', () => {
  const toSpells = async () => {
    press('Open');
    press('Choose Pact of the Tome');
    press('Done');
    await screen.findByRole('heading', { name: 'Pact of the Tome' });
    await screen.findAllByRole('button', { name: /^Choose Light/ });
  };
  const choose = (name: string) => fireEvent.click(screen.getAllByRole('button', { name: new RegExp(`^Choose ${name}`) })[0]);

  it('asks for the cantrips after Done and sends boon and cantrips as one request', async () => {
    const server = choiceServer(sample('warlock'));
    const send = vi.fn(async (c: readonly ChoiceChange[], s: Server) => s.change(c));
    render(<Harness server={server} feature={PACT} send={send} />);
    await toSpells();
    expect(send).not.toHaveBeenCalled();
    expect(done()).toBeDisabled();
    expect(done()).toHaveAccessibleName('0 of 3 chosen');
    expect(done()).toHaveAccessibleDescription('Choose 3 more to finish.');
    for (const name of ['Light', 'Mage Hand', 'Sacred Flame']) choose(name);
    press('Done');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(send.mock.calls.map(([c]) => c.map((x) => x.action))).toEqual([['pick', 'learn', 'learn', 'learn']]);
    expect(server.list().find((c) => c.feature === PACT)!.picked[0]).toMatchObject({ name: 'Pact of the Tome', learn: { spells: ['Light', 'Mage Hand', 'Sacred Flame'], open: 0 } });
  });

  it('Cancel there takes the boon back too', async () => {
    const server = choiceServer(sample('warlock'));
    render(<Harness server={server} feature={PACT} />);
    await toSpells();
    choose('Light');
    press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(picks(server, PACT)).toEqual([]);
  });

  it('a cantrip refused writes nothing, the boon neither; another one in its place goes through', async () => {
    const server = choiceServer(sample('warlock'));
    render(<Harness server={server} feature={PACT} />);
    await toSpells();
    for (const name of ['Light', 'Mage Hand', 'Eldritch Blast']) choose(name);
    press('Done');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Eldritch Blast is known already.'));
    expect(picks(server, PACT)).toEqual([]);
    press('Take back Eldritch Blast');
    choose('Sacred Flame');
    press('Done');
    await waitFor(() => expect(picks(server, PACT)).toEqual(['Pact of the Tome']));
  });

  it('a boon taken back and chosen again keeps its cantrips: nothing is sent', async () => {
    const send = vi.fn();
    render(<Harness id="tome" feature={PACT} send={send} />);
    press('Open');
    press('Take back Pact of the Tome');
    press('Choose Pact of the Tome');
    press('Done');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('LearnPicker: off at 1 of 3, on at 3 of 3; Cancel leaves the cantrips as they were', async () => {
    const server = choiceServer(sample('tome'));
    render(<Harness server={server} feature={PACT} learn="pact of the tome" />);
    press('Open');
    await screen.findAllByRole('button', { name: /^Choose Light/ });
    expect(done()).toBeDisabled();
    expect(done()).toHaveAccessibleName('1 of 3 chosen');
    expect(done()).toHaveAccessibleDescription('Choose 2 more to finish.');
    choose('Light');
    choose('Mage Hand');
    expect(done()).toHaveClass('bg-accent');
    press('Cancel');
    expect(server.list().find((c) => c.feature === PACT)!.picked[0].learn!.spells).toEqual(['Guidance']);
  });

  it('is on at once where the library has no cantrip left to choose', async () => {
    api.listCampaignSpells.mockResolvedValue(SAMPLE_SPELLS.filter((s) => s.name === 'Guidance'));
    render(<Harness id="tome" feature={PACT} learn="pact of the tome" />);
    press('Open');
    await screen.findAllByRole('button', { name: /^Take back Guidance/ });
    expect(done()).toBeEnabled();
  });
});

describe('a picker without a target number', () => {
  const dialog = (onDone?: () => void) => <PickerDialog title="Choose a spell" icon={Sparkles} what="spells" search="" onSearch={() => {}} filters={null} query={{ isLoading: false, isError: false, error: null }} total={1} rows={[{ id: 'a', name: 'Alpha' }]} onPick={() => ''} onClose={() => {}} onDone={onDone} />;
  it('that takes several: Cancel, and Done as the primary button', () => {
    render(dialog(() => {}));
    expect(done()).toBeEnabled();
    expect(done()).toHaveClass('bg-accent');
    expect(button('Cancel')).toHaveClass('bg-fill');
  });

  it('that closes on its first press: Cancel alone', () => {
    render(dialog());
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(button('Cancel')).toBeInTheDocument();
  });
});
