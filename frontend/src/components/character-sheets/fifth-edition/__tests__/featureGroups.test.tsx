/**
 * Features on the 5E sheet, grouped by origin: one header per origin
 * with its library chip, a row per feature with its uses where it
 * has any, and the row tapped open to its text, recharge and foretold d20s.
 * SRD names only.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', async (actual) => ({
  ...(await actual<object>()),
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));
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
  return render(<WideSheet character={character} {...props} />);
};
/** The Sheet tab: the groups are the only `group`s named by their origin. */
const groups = () => screen.getAllByRole('group', { name: /^(Class|Subclass|Species|Background): |^Feats$|^Other features$/ });

describe('the groups', () => {
  it('has one header per origin with its kind, the class with its level, and the hand-entered in Other', () => {
    show();
    expect(groups().map((g) => g.getAttribute('aria-label'))).toEqual(['Class: Wizard', 'Subclass: School of Evocation', 'Species: Elf', 'Feats', 'Other features']);
    const wizard = screen.getByRole('group', { name: 'Class: Wizard' });
    expect(wizard).toHaveTextContent('WizardLevel 7');
    // The link is a chip naming the kind, once per group.
    expect(within(wizard).getByRole('button', { name: /^Wizard: description/ })).toHaveTextContent('Class');
    expect(document.body).not.toHaveTextContent('in the class library');
    // Groups with no library entry say what they are in plain words.
    expect(screen.getByRole('group', { name: 'Feats' })).toHaveTextContent('Feat');
    expect(screen.getByRole('group', { name: 'Other features' })).toHaveTextContent('Typed by hand');
  });

  it('gives a row the level its feature was gained at, and nothing for one without', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Spellcasting' }));
    expect(screen.getByRole('group', { name: 'Class: Wizard' })).toHaveTextContent(/SpellcastingLevel1/);
    await userEvent.click(screen.getByRole('button', { name: 'Keen Eye' }));
    expect(screen.getByRole('group', { name: 'Other features' })).not.toHaveTextContent('Level');
  });

  it('opens the origin\'s description under its header', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: /^Wizard: description/ }));
    expect(await screen.findByText('A scholar of magic.')).toBeInTheDocument();
  });
});

describe('the uses of a row', () => {
  it('says the uses left of the most, and the foretold d20s held of the most', () => {
    show({ foretoldRolls: [12] }, { onSetFeatureUses: vi.fn() });
    const wizard = screen.getByRole('group', { name: 'Class: Wizard' });
    expect(wizard).toHaveTextContent('Arcane Recovery1 of 1');
    expect(screen.getByRole('button', { name: 'Use Arcane Recovery' })).toBeEnabled();
    expect(screen.getByRole('group', { name: 'Subclass: School of Evocation' })).toHaveTextContent('Foreseer1 of 2 held');
    // A feature with neither counts nothing.
    expect(screen.getByRole('button', { name: 'Spellcasting' }).closest('[data-row-item], li')).not.toHaveTextContent(' of ');
  });
});

describe('opening a row', () => {
  it('shows the feature\'s library text, its uses and its foretold d20s only once its row is tapped', async () => {
    show({ foretoldRolls: [17, 4] }, { onSetFeatureUses: vi.fn() });
    expect(screen.queryByText('You regain slots.')).toBeNull();
    const row = screen.getByRole('button', { name: 'Arcane Recovery' });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('You regain slots.')).toBeInTheDocument();
    // The open row says when the uses come back, under its own word.
    expect(screen.getByText('Recharge')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Foreseer foretold rolls' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Foreseer' }));
    expect(screen.getByRole('group', { name: 'Foreseer foretold rolls' })).toHaveTextContent('17');
    // One row is open at a time.
    expect(row).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows a hand-entered text as written', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Keen Eye' }));
    expect(screen.getByText('Spots hidden doors.')).toBeInTheDocument();
  });
});
