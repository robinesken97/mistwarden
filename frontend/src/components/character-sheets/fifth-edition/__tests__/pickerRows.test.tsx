// Added for Mistwarden on 2026-12-19.
/**
 * The shared picker's rows and its status lines (the last round of #459): the level part of a spell's facts only where the list
 * offers more than one level, a refusal as an alert in the danger colour (never the success green), an open row kept by its
 * group's name and the spell, the class where a spell stands twice, the class menu with the groups that exist, and the chosen
 * row's check in its column.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { chooseOption, optionLabels } from '@/test/select';
import { PickerDialog, SpellPicker } from '../components/LibraryPicker';
import { SAMPLE_SPELLS } from '@/pages/dev/choicesSample';
import type { SpellSummary } from '@/types/spells';

const api = vi.hoisted(() => ({ listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));
beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignSpells.mockResolvedValue(SAMPLE_SPELLS);
  api.getCampaignSpell.mockImplementation(async (_c: string | null, id: string) => ({ ...SAMPLE_SPELLS.find((s) => s.id === id), description: 'A sample spell.' }));
});

const DONE = { isLoading: false, isError: false, error: null };
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const spells = (props: Partial<React.ComponentProps<typeof SpellPicker>> = {}) => render(
  <QueryClientProvider client={client()}><SpellPicker campaignId="c1" onClose={() => {}} onPick={() => ''} {...props} /></QueryClientProvider>,
);
const factsOf = (name: string) => (screen.getAllByRole('button', { name: new RegExp(`^(Add|Choose) ${name}`) })[0].closest('li') as HTMLElement).querySelector('.library-row-parts')?.textContent ?? '';

describe('a spell row\'s facts by class list', () => {
  it('leave the level out where the level filter already says it', async () => {
    spells({ classLists: ['druid', 'wizard'], maxLevel: 1, initialLevel: 0 });
    await screen.findAllByRole('button', { name: /^Add Druidcraft/ });
    expect(factsOf('Druidcraft')).not.toContain('Cantrip');
    expect(factsOf('Druidcraft')).toContain('Transmutation');
  });

  it('keep it where the list shows several levels', async () => {
    spells({ classLists: ['druid', 'wizard'], maxLevel: 1 });
    await screen.findAllByRole('button', { name: /^Add Druidcraft/ });
    expect(factsOf('Druidcraft')).toContain('Cantrip');
    expect(factsOf('Magic Missile')).toContain('Level 1');
  });

  it('leave it out where the list has only one level to offer', async () => {
    api.listCampaignSpells.mockResolvedValue(SAMPLE_SPELLS.filter((s) => s.level === 0));
    spells({ classLists: ['druid', 'wizard'], maxLevel: 1 });
    await screen.findAllByRole('button', { name: /^Add Druidcraft/ });
    expect(factsOf('Druidcraft')).not.toContain('Cantrip');
  });
});

describe('a refusal', () => {
  const rows = [{ id: 'a', name: 'Alpha' }];
  const open = (onPick: () => string | { refused: string }, toggles?: React.ComponentProps<typeof PickerDialog>['toggles']) => render(
    <PickerDialog title="Choose a spell" icon={Sparkles} what="spells" search="" onSearch={() => {}} filters={null} query={DONE} total={1} rows={rows} onPick={onPick} onClose={() => {}} toggles={toggles} />,
  );

  it('is an alert in the danger colour, the status line stays empty; what was done is a status in success green', () => {
    let said: string | { refused: string } = { refused: 'Alpha is chosen already.' };
    open(() => said);
    fireEvent.click(screen.getByRole('button', { name: 'Add Alpha' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Alpha is chosen already.');
    expect(screen.getByRole('alert')).toHaveClass('text-danger-ink!');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    said = 'Added Alpha.';
    fireEvent.click(screen.getByRole('button', { name: 'Add Alpha' }));
    expect(screen.getByRole('status')).toHaveTextContent('Added Alpha.');
    expect(screen.getByRole('status')).toHaveClass('text-success-ink!');
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
  });

  it('is the same alert where the server refused (toggles.problem)', () => {
    open(() => '', { onUnpick: () => {}, problem: 'The choice could not be saved.' });
    expect(screen.getByRole('alert')).toHaveTextContent('The choice could not be saved.');
    expect(screen.getByRole('alert')).toHaveClass('text-danger-ink!');
  });
});

describe('the picker by class', () => {
  const tome = () => spells({ maxLevel: 0, byClass: true, action: 'Choose', toggles: { onUnpick: () => {} }, rowState: () => ({}) });

  it('keeps an open row open when a filter removes a group above it, and never opens the spell in the other group', async () => {
    tome();
    // Light stands under Bard and Cleric (and more): open the Bard's.
    const toggles = await screen.findAllByRole('button', { name: /^Light \(/ });
    fireEvent.click(toggles[0]);
    expect(await screen.findByText('A sample spell.')).toBeInTheDocument();
    chooseOption(screen.getByRole('combobox', { name: 'Class' }), 'Cleric');
    const now = screen.getAllByRole('button', { name: 'Light' });
    expect(now).toHaveLength(1);
    expect(now[0]).toHaveAttribute('aria-expanded', 'false');
  });

  it('names the class on every button of a spell that stands twice, and only there', async () => {
    tome();
    await screen.findAllByRole('button', { name: /^Choose Guidance/ });
    expect(screen.getAllByRole('button', { name: /^Choose Guidance/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Choose Guidance (Cleric)', 'Choose Guidance (Druid)']);
    // The row's own title opens it, under its group's region.
    expect(screen.getAllByRole('button', { name: /^Guidance \(/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Guidance (Cleric)', 'Guidance (Druid)']);
    expect(screen.getByRole('button', { name: 'Choose Sacred Flame' })).toBeInTheDocument();
  });

  it('offers "Other spells" in the class menu only where a spell is on no list, and gives that head no symbol', async () => {
    const { unmount } = tome();
    await screen.findAllByRole('button', { name: /^Choose Guidance/ });
    expect(optionLabels(screen.getByRole('combobox', { name: 'Class' }))).toEqual(['All classes', 'Bard', 'Cleric', 'Druid', 'Sorcerer', 'Warlock', 'Wizard']);
    unmount();
    const odd: SpellSummary = { ...SAMPLE_SPELLS[0], id: 'odd', name: 'Odd Charm', classes: [] };
    api.listCampaignSpells.mockResolvedValue([...SAMPLE_SPELLS.filter((s) => s.level === 0), odd]);
    tome();
    await screen.findByRole('button', { name: 'Choose Odd Charm' });
    expect(optionLabels(screen.getByRole('combobox', { name: 'Class' })).slice(-1)).toEqual(['Other spells']);
    const head = screen.getByRole('region', { name: 'Other spells' }).querySelector('h3') as HTMLElement;
    expect(head.querySelector('[style*="mask"]')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Bard' })).getByRole('heading', { level: 3 }).querySelector('[style*="mask"]')).not.toBeNull();
  });
});

describe('the chosen row of a single pick', () => {
  it('has its check centred in the action column, not at the column\'s right', () => {
    render(<PickerDialog title="Choose a spell" icon={Sparkles} what="spells" search="" onSearch={() => {}} filters={null} query={DONE} total={2} rows={[{ id: 'a', name: 'Alpha', group: 'Level 1' }, { id: 'b', name: 'Beta', group: 'Level 1' }]} onPick={() => ''} onClose={() => {}} action="Use" chosenId="a" />);
    const check = screen.getByText('Chosen').parentElement as HTMLElement;
    expect(check).toHaveClass('justify-center');
    expect(check).not.toHaveClass('justify-end');
  });
});

describe('a list without a single symbol', () => {
  // `.row > .row-ring { display: grid }` is unlayered: an ordinary utility loses to it, and the empty ring takes the name's column.
  it('hides the empty ring column over the stylesheet', () => {
    render(<PickerDialog title="Add targets" icon={Sparkles} what="creatures" search="" onSearch={() => {}} filters={null} query={DONE} total={1} rows={[{ id: 'a', name: 'Alpha' }]} onPick={() => ''} onClose={() => {}} />);
    expect(screen.getByText('Alpha').closest('li')!.className).toContain('[&_.row-ring]:hidden!');
  });
});
