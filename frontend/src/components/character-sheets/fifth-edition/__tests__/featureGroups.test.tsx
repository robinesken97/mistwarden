/**
 * Features & Traits on the 5E sheet, grouped by origin: one header per origin
 * with its library chip, a library row per feature with its uses pill where it
 * has one, and the row tapped open to its text, recharge and foretold d20s.
 * SRD names only.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/services/api', () => ({
  default: {
    listCampaignClasses: vi.fn().mockResolvedValue({ classes: [{ id: 'w', name: 'Wizard', source: 'srd' }], subclasses: [] }),
    getCampaignClass: vi.fn().mockResolvedValue({ description: 'A scholar of magic.', featureTexts: { 'Arcane Recovery': 'You regain slots.' }, subclasses: [] }),
    listCampaignCharacterOptions: vi.fn().mockResolvedValue({ species: [{ name: 'Elf', source: 'srd', description: 'Graceful.', featureTexts: {} }], backgrounds: [], feats: [] }),
  },
}));

const see = (owner: string, library = 'class library') => `See ${owner} in the ${library}.`;
const FEATURES = [
  { name: 'Keen Senses', description: see('Elf', 'character options') },
  { name: 'Spellcasting', description: see('Wizard'), origin: { kind: 'class', owner: 'Wizard', level: 1 } },
  { name: 'Arcane Recovery', description: see('Wizard'), uses: { max: 1, used: 0, recharge: 'long' } },
  { name: 'Foreseer', description: see('School of Evocation'), foretold: { count: 2 } },
  { name: 'Keen Eye', description: 'Spots hidden doors.' },
  { name: 'Alert', description: see('Alert', 'character options') },
];
const show = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
  const character = { ...fifthEditionCharacter({ race: 'Elf', class: 'Wizard', level: 7, classes: [{ name: 'Wizard', level: 7, subclass: 'School of Evocation' }], featuresAndTraits: FEATURES, foretoldRolls: [], ...over }), campaignId: 'c1' };
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FifthEditionCharacterView character={character} {...props} /></QueryClientProvider>);
};
const section = () => screen.getByRole('heading', { name: 'Features & traits' }).closest('section')!;

describe('the groups', () => {
  it('has one header per origin with its kind, the class with its level, and the hand-entered in Other', () => {
    show();
    expect(within(section()).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Class: Wizard', 'Subclass: School of Evocation', 'Species: Elf', 'Feats', 'Other features']);
    const wizard = within(section()).getByRole('group', { name: 'Class: Wizard' });
    expect(wizard).toHaveTextContent(/Wizard\s*7/);
    // The link is a chip naming the kind, once per group.
    expect(within(wizard).getByRole('button', { name: /^Wizard: description/ })).toHaveTextContent('Class');
    expect(section()).not.toHaveTextContent('in the class library');
    // Groups with no library entry say what they are in plain words.
    expect(within(section()).getByRole('group', { name: 'Feats' })).toHaveTextContent('Feat');
    expect(within(section()).getByRole('group', { name: 'Other features' })).toHaveTextContent('Typed by hand');
  });

  it('gives a row the level its feature was gained at, and nothing for one without', () => {
    show();
    expect(within(section()).getByRole('group', { name: 'Class: Wizard' })).toHaveTextContent('SpellcastingLevel 1');
    expect(within(section()).getByRole('group', { name: 'Other features' })).not.toHaveTextContent('Level');
  });

  it('opens the origin\'s description under its header', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: /^Wizard: description/ }));
    expect(await screen.findByText('A scholar of magic.')).toBeInTheDocument();
  });

  it('puts the Edit button in the section header', async () => {
    const onEdit = vi.fn();
    show({}, { onEdit });
    await userEvent.click(within(screen.getByRole('heading', { name: /^Features & traits/ }).parentElement!).getByRole('button', { name: 'Edit features and traits' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe('the uses pill', () => {
  it('says the uses left of the most, and the foretold d20s held of the most', () => {
    show({ foretoldRolls: [12] }, { onSetFeatureUses: vi.fn() });
    expect(screen.getByRole('button', { name: 'Spend a use of Arcane Recovery, 1 of 1 left' })).toHaveTextContent('1/1');
    // Foretold d20s are counted, not spent, here: the open row uses them.
    expect(screen.getByRole('img', { name: 'Foreseer: 1 of 2 foretold d20s held' })).toHaveTextContent('1/2');
    // A feature with neither has none.
    expect(within(section()).getByText('Spellcasting').closest('li')).not.toHaveTextContent('/');
  });
});

describe('opening a row', () => {
  it('shows the feature\'s library text, its uses and its foretold d20s only once its row is tapped', async () => {
    show({ foretoldRolls: [17, 4] }, { onSetFeatureUses: vi.fn() });
    expect(screen.queryByText('You regain slots.')).toBeNull();
    expect(screen.queryByText('Long rest')).toBeNull();
    const row = screen.getByRole('button', { name: 'Arcane Recovery' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('You regain slots.')).toBeInTheDocument();
    // The pips are gone: the pill counts the uses, the open row says when they come back.
    expect(screen.queryByRole('button', { name: /Arcane Recovery: use/ })).toBeNull();
    expect(screen.getByText('Long rest').closest('[data-recharge-tag]')).not.toBeNull();
    expect(screen.queryByRole('group', { name: 'Foreseer foretold rolls' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Foreseer' }));
    expect(screen.getByRole('group', { name: 'Foreseer foretold rolls' })).toHaveTextContent('17');
    await userEvent.click(row);
    expect(screen.queryByText('You regain slots.')).toBeNull();
  });

  it('shows a hand-entered text as written', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Keen Eye' }));
    expect(screen.getByText('Spots hidden doors.')).toBeInTheDocument();
  });
});
