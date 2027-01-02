// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings' Rules tab: the ruleset and its confirmation, the ability
 * score methods, the automation and the campaign's books, each saved at once.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Campaign } from '@/types';
import type { CampaignLibrarySource, RuleParams } from '@/types/librarySources';

let current: Campaign;
const api = vi.hoisted(() => ({ getCampaignSources: vi.fn(), setCampaignSource: vi.fn(), getEventPrompts: vi.fn(async () => []) }));
vi.mock('@/services/api', () => ({ default: api, api }));
const updateCampaign = vi.hoisted(() => vi.fn());
vi.mock('@/services/campaign.service', () => ({ default: { updateCampaign } }));
const refreshCampaign = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: current, refreshCampaign, userRole: 'GM' }) }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

import RulesSettings from '../RulesSettings';
import { AUTOMATION_DEFAULTS, AUTOMATION_PRESETS } from '@/constants/automation';
import { OPTIONAL_TABLE_RULES } from '@/utils/rules/tableRules';

const source = (tag: string, name: string | null, more: Partial<CampaignLibrarySource> = {}): CampaignLibrarySource => ({
  tag, name, edition: '2014', builtIn: false, importedAt: '2026-12-01T00:00:00.000Z', allowed: true, isDefault: true,
  counts: { creatures: 0, spells: 0, items: 0, classes: 0, subclasses: 0, species: 0, backgrounds: 0, feats: 0 },
  ...more,
});
const SRD = source('srd', 'SRD 5.1', { builtIn: true });

const campaign = (more: Partial<Campaign> = {}) => ({ id: 'c1', name: 'The Keep', memberships: [], gameSystem: 'FIFTH_EDITION', ...more }) as unknown as Campaign;

/** Every group and row that folds stands open, unless a test is about the folding. */
function show(sources: CampaignLibrarySource[], more: Partial<Campaign> = {}, { folded = false, rule }: { folded?: boolean; rule?: string } = {}) {
  current = campaign(more);
  api.getCampaignSources.mockResolvedValue({ edition: current.edition ?? '2014', sources });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><RulesSettings rule={rule} /></QueryClientProvider>);
  if (!folded) for (const button of screen.getAllByRole('button', { expanded: false })) fireEvent.click(button);
  return view;
}

beforeEach(() => {
  updateCampaign.mockReset().mockResolvedValue({});
  refreshCampaign.mockReset().mockResolvedValue(undefined);
  api.setCampaignSource.mockReset().mockResolvedValue({});
  showToast.mockReset();
});

const edition = () => screen.queryByRole('radiogroup', { name: 'Edition' });
const head = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}(,|$)`) });

describe('the order', () => {
  const titles = () => screen.getAllByRole('heading').map((h) => h.textContent);

  it('opens on what matters first and the common choices, with the expert groups folded under them', async () => {
    show([SRD], {}, { folded: true });
    await screen.findByText(/1 of 1 allowed/);
    expect(titles()).toEqual(['Before the first session', 'Common choices', 'For experts', 'Combat', 'Spells', 'Rests and checks', 'Characters', 'Map', 'Automation in detail', 'House rules']);
    const first = screen.getByRole('region', { name: 'Before the first session' });
    expect([...first.querySelectorAll('[data-rule]')].map((r) => r.getAttribute('data-rule'))).toEqual(
      ['preset', 'playerResults', 'books', 'advancement', 'abilityMethods', 'playersSeeTargetNumbers', 'playersSeeDefenses', 'playersReadImportedTexts']);
    expect(screen.queryByRole('combobox', { name: 'Initiative' })).toBeNull();
    expect(head('Combat')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(head('Combat'));
    expect(screen.getByRole('combobox', { name: 'Initiative' })).toBeInTheDocument();
  });

  it('puts what depends on a rule right under it', () => {
    show([SRD]);
    const common = [...screen.getByRole('region', { name: 'Common choices' }).querySelectorAll('[data-rule]')].map((r) => r.getAttribute('data-rule'));
    for (const [parent, ...children] of [['feats', 'freeFeatAtLevel1'], ['multiclassing', 'multiclassMinimums'], ['encumbrance', 'coinWeight', 'containerCapacity']]) {
      expect(common.slice(common.indexOf(parent) + 1).slice(0, children.length)).toEqual(children);
    }
  });

  it('says on a folded group how much of it is not the default', () => {
    show([SRD], { rules: { castInForm: true, lineHit: 'third', equipCostWeapon: 'bonus' } as never, useCreatureSize: false, automation: { dice: 'table' } }, { folded: true });
    expect(head('Spells')).toHaveAccessibleName('Spells, 2 changed');
    expect(head('Combat')).toHaveAccessibleName('Combat, 1 changed');
    expect(head('Map')).toHaveAccessibleName('Map, 1 changed');
    expect(head('Automation in detail')).toHaveAccessibleName('Automation in detail, 1 changed');
    expect(head('Rests and checks')).toHaveAccessibleName('Rests and checks');
  });

  it('opens at the rule an automation hint names, its group unfolded', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.getAttribute('data-rule')); };
    show([SRD], {}, { folded: true, rule: 'opportunityAttacks' });
    expect(screen.getByRole('radiogroup', { name: 'Opportunity attacks' })).toBeInTheDocument();
    expect(scrolled).toHaveBeenCalledWith('opportunityAttacks');
    expect(head('Combat')).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('the search', () => {
  const type = (value: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search rules' }), { target: { value } });

  it('shows the rules with every word, a folded group\'s too, and everything again once cleared', () => {
    show([SRD], {}, { folded: true });
    type('fire WATER');
    expect(screen.getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Fire under water']);
    expect(screen.queryByText('House rules')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(screen.getByText('House rules')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Fire under water' })).toBeNull();
  });

  it('finds a group by its name, a book by its own, and says when nothing matches', async () => {
    show([SRD, source('custom:abc', 'Abc Book')], {}, { folded: true });
    await screen.findByText(/2 of 2 allowed/);
    type('optional actions');
    expect(screen.getAllByRole('switch')).toHaveLength(6);
    type('abc book');
    expect(screen.getByRole('switch', { name: 'Allow Abc Book' })).toBeInTheDocument();
    type('house rules');
    expect(screen.getByText('House rules')).toBeInTheDocument();
    type('zeppelin');
    expect(screen.getByText('No rule is named like that.')).toBeInTheDocument();
  });
});

describe('the edition', () => {
  const R24: RuleParams = { exhaustion: '2024-stacking', surprise: '2024-disadvantage-initiative', grapple: '2024-save', oneSlotPerTurn: true, heroicInspiration: true, bloodied: true };

  it('is not asked for while the server has no 2024 book, nor are the rule parameters, which do nothing yet', async () => {
    show([SRD], { rules: { bloodied: true } });
    await screen.findByText('SRD 5.1');
    expect(edition()).toBeNull();
    expect(screen.queryByText('Rule parameters')).toBeNull();
    for (const name of ['Heroic inspiration', 'Bloodied marker', 'One spell slot per turn']) expect(screen.queryByRole('switch', { name })).toBeNull();
  });

  it('shows for a campaign that is on 2024 already', async () => {
    show([SRD], { edition: '2024' });
    await screen.findByText('SRD 5.1');
    expect(within(edition()!).getByRole('radio', { name: '2024 rules' })).toBeChecked();
  });

  it('asks before switching, and saves the edition, the rule parameters and the content policy once confirmed', async () => {
    show([SRD, source('custom:abc', 'Abc Book', { edition: '2024', allowed: false })]);
    const to2024 = () => fireEvent.click(within(edition()!).getByRole('radio', { name: '2024 rules' }));
    await waitFor(() => expect(edition()).not.toBeNull());

    to2024();
    const dialog = await screen.findByRole('dialog', { name: 'Switch to 2024 rules?' });
    expect(dialog).toHaveTextContent(/2024 books.*Allowed.*2014 books.*Where no 2024 book has the name.*Fallback/);
    expect(dialog).toHaveTextContent('You can turn single 2014 books off, or list 2024 books only.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(updateCampaign).not.toHaveBeenCalled();

    to2024();
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Switch to 2024 rules?' })).getByRole('button', { name: 'Switch to 2024' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { edition: '2024', rules: R24, contentPolicy: '2024-legacy-fallback' }));
    expect(api.getCampaignSources).toHaveBeenCalledTimes(2);
  });
});

describe('the content policy', () => {
  it('follows the edition for a campaign that never set it, and saves a choice', async () => {
    show([SRD], { edition: '2024' });
    await screen.findByText('SRD 5.1');
    expect(within(screen.getByRole('radiogroup', { name: 'Book editions' })).getByRole('radio', { name: '2024 + 2014' })).toBeChecked();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Book editions' })).getByRole('radio', { name: '2024 only' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { contentPolicy: '2024-strict' }));
  });
});

describe('the initiative', () => {
  it('is a menu, so its long words need no room side by side', async () => {
    show([SRD]);
    fireEvent.click(screen.getByRole('combobox', { name: 'Initiative' }));
    fireEvent.click(screen.getByRole('option', { name: 'Weapon speed' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { rules: expect.objectContaining({ initiativeVariant: 'speedFactor' }) }));
  });
});

describe('another game system', () => {
  it('shows no books, edition or 5E rules, and no empty group, but keeps the rest', async () => {
    show([SRD], { gameSystem: null });
    for (const name of ['Edition', 'Book editions', 'Rest length']) expect(screen.queryByRole('radiogroup', { name })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Initiative' })).toBeNull();
    for (const text of ['Books in this campaign', 'SRD 5.1', 'Rests and checks', 'Characters']) expect(screen.queryByText(text)).toBeNull();
    for (const name of ['Players may draw', 'Track encumbrance', 'Players see AC and DC', 'Players may push or pull creatures', 'Spirit layer', 'Point buy']) expect(screen.getByRole('switch', { name })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'How you play' })).toBeInTheDocument();
    expect(api.getCampaignSources).not.toHaveBeenCalled();
    expect(updateCampaign).not.toHaveBeenCalled();
  });
});

describe('the ability score methods', () => {
  const pill = (name: string) => within(screen.getByRole('group', { name: 'Ability scores' })).getByRole('switch', { name });

  it('saves the whole list, in its order', async () => {
    show([SRD], { abilityMethods: ['standard', 'manual'] });
    expect(pill('Standard array')).toBeChecked();
    expect(pill('Roll')).not.toBeChecked();
    fireEvent.click(pill('Roll'));
    expect(pill('Roll')).toBeChecked();
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { abilityMethods: ['standard', 'roll', 'manual'] }));
  });

  it('allows all four when the campaign never chose', () => {
    show([SRD]);
    for (const name of ['Standard array', 'Point buy', 'Roll', 'Manual']) expect(pill(name)).toBeChecked();
  });

  it('refuses to turn off the last one', () => {
    show([SRD], { abilityMethods: ['manual'] });
    fireEvent.click(pill('Manual'));
    expect(pill('Manual')).toBeChecked();
    expect(updateCampaign).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/at least one/), 'warning');
  });
});

describe('the automation', () => {
  const group = (name: string) => screen.getByRole('radiogroup', { name });

  it('shows the defaults and saves the whole map with one rule changed', async () => {
    show([SRD], { automation: { deathSaves: 'manual' } });
    expect(within(group('Attack and damage')).getByRole('radio', { name: 'Suggest' })).toBeChecked();
    expect(within(group('Conditions on rolls')).getByRole('radio', { name: 'Auto' })).toBeChecked();
    expect(within(group('Ammunition and charges')).getByRole('radio', { name: 'Auto' })).toBeChecked();
    expect(within(group('Death saves')).getByRole('radio', { name: 'By hand' })).toBeChecked();

    fireEvent.click(within(group('Attack and damage')).getByRole('radio', { name: 'Auto' }));

    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: {
      // Every rule this campaign had stored was by hand: the Movement rule came in off.
      ...AUTOMATION_DEFAULTS, attackDamage: 'auto', deathSaves: 'manual', movement: 'manual',
    } }));
  });

  const preset = (name: string) => within(group('How you play')).getByRole('radio', { name });

  it('reads Custom for a campaign that never set the new rules, and calls no rule coming', async () => {
    show([SRD]);
    expect(preset('Custom')).toBeChecked();
    expect(within(group('Rolls')).getByRole('radio', { name: 'In app' })).toBeChecked();
    expect(within(group('Reactions')).getByRole('radio', { name: 'Suggest' })).toBeChecked();
    expect(document.body).not.toHaveTextContent('Coming');
  });

  it('saves every setting of a preset at once, and reads the preset back from the values', async () => {
    // The save stays open, so the choice shows as the campaign would after it.
    updateCampaign.mockReturnValueOnce(new Promise(() => {}));
    show([SRD]);
    expect(preset('Digital')).toBeEnabled();
    expect(preset('Custom')).toBeEnabled();
    fireEvent.click(preset('Hybrid'));
    // The time to react and the player results are no preset's: they are kept as they were.
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: { ...AUTOMATION_PRESETS.hybrid, reactionTimeout: 'none', playerResults: 'wait' } }));
    expect(preset('Hybrid')).toBeChecked();
    expect(screen.getByText(/^Hybrid: players roll real dice/)).toBeInTheDocument();
    expect(within(group('Rolls')).getByRole('radio', { name: 'At the table' })).toBeChecked();
    // Custom is only what the tiles make, so a preset locks it.
    expect(preset('Custom')).toBeDisabled();
  });

  it('reads a campaign saved with a preset as that preset, and Custom after one tile changes', async () => {
    updateCampaign.mockReturnValueOnce(new Promise(() => {}));
    show([SRD], { automation: AUTOMATION_PRESETS.table });
    expect(preset('Table')).toBeChecked();
    fireEvent.click(within(group('Reactions')).getByRole('radio', { name: 'Suggest' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: { ...AUTOMATION_PRESETS.table, reactionTimeout: 'none', playerResults: 'wait', reactions: 'suggest' } }));
    await waitFor(() => expect(preset('Custom')).toBeChecked());
  });

  it('saves where dice are rolled with the other settings', async () => {
    show([SRD]);
    fireEvent.click(within(group('Rolls')).getByRole('radio', { name: 'At the table' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: { ...AUTOMATION_DEFAULTS, dice: 'table' } }));
  });

  it('switches the encounters in sight off, in a 5E campaign alone', async () => {
    show([SRD]);
    expect(within(group('Encounters')).getByRole('radio', { name: 'Suggest' })).toBeChecked();
    fireEvent.click(within(group('Encounters')).getByRole('radio', { name: 'By hand' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: { ...AUTOMATION_DEFAULTS, encounters: 'off' } }));
  });

  it('asks about creatures near before a fight, and only while encounters are told at all', async () => {
    const { unmount } = show([SRD]);
    fireEvent.click(within(group('Creatures near')).getByRole('radio', { name: 'By hand' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: { ...AUTOMATION_DEFAULTS, encountersNear: 'off' } }));
    unmount();
    show([SRD], { automation: { ...AUTOMATION_DEFAULTS, encounters: 'off' } });
    expect(within(group('Creatures near')).getByRole('radio', { name: 'By hand' })).toBeChecked();
    expect(within(group('Creatures near')).getByRole('radio', { name: 'Suggest' })).toBeDisabled();
    expect(screen.getByText('Needs Encounters on Suggest.')).toBeInTheDocument();
  });

  it('offers a player\'s results at once, waiting for the DM unless chosen', async () => {
    show([SRD], { automation: AUTOMATION_PRESETS.digital });
    expect(within(group('Player results')).getByRole('radio', { name: 'Wait for the DM' })).toBeChecked();
    expect(screen.getByText('The DM applies every attack and spell.')).toBeInTheDocument();
    fireEvent.click(within(group('Player results')).getByRole('radio', { name: 'Apply at once' }));
    expect(await screen.findByText('What the app cannot decide waits for the DM.')).toBeInTheDocument();
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: { ...AUTOMATION_PRESETS.digital, reactionTimeout: 'none', playerResults: 'apply' } }));
    expect(preset('Digital')).toBeChecked();
  });

  it('calls the start of a new campaign what it is, and only a mix of your own Custom', () => {
    show([SRD]);
    expect(screen.getByText(/^What a new campaign starts with\./)).toBeInTheDocument();
    cleanup();
    show([SRD], { automation: { deathSaves: 'manual' } });
    expect(screen.getByText(/^Custom: your own mix/)).toBeInTheDocument();
  });

  it('offers Undo after a preset, which brings your mix back and leaves what you changed since', async () => {
    // The campaign as the server has it after each save.
    updateCampaign.mockImplementation(async (_id: string, patch: Partial<Campaign>) => { current = { ...current, ...patch }; });
    show([SRD], { automation: { deathSaves: 'manual', reactions: 'auto' } });
    const mine = { ...AUTOMATION_DEFAULTS, deathSaves: 'manual', reactions: 'auto' };
    fireEvent.click(preset('Digital'));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Digital is set.', 'success', 10_000, expect.objectContaining({ label: 'Undo' })));
    const undo = showToast.mock.calls.find(([message]) => message === 'Digital is set.')![3].onClick as () => void;
    fireEvent.click(within(group('Concentration saves')).getByRole('radio', { name: 'By hand' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledTimes(2));
    act(undo);
    await waitFor(() => expect(updateCampaign).toHaveBeenLastCalledWith('c1', { automation: { ...mine, concentration: 'manual' } }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Your settings from before are back.', 'success'));
  });

  it('goes back as it was, saying why, when the save fails', async () => {
    updateCampaign.mockRejectedValueOnce(Object.assign(new Error('nope'), { response: { data: { message: 'The server is busy' } } }));
    show([SRD]);
    fireEvent.click(within(group('Death saves')).getByRole('radio', { name: 'Suggest' }));
    await waitFor(() => expect(within(group('Death saves')).getByRole('radio', { name: 'Auto' })).toBeChecked());
    expect(showToast).toHaveBeenCalledWith('The server is busy', 'error');
  });
});

describe('the books', () => {
  const books = (title: string) => within(screen.getByRole('group', { name: title })).getAllByRole('switch').map((c) => c.getAttribute('aria-label'));

  it('lists the built-in book first, then by name without a leading "The"', async () => {
    show([source('custom:zed', 'Zed Atlas'), source('custom:the', 'The Middle Book'), SRD, source('custom:abc', null)]);
    await screen.findByText('SRD 5.1');
    expect(books('2014 books')).toEqual(['Allow SRD 5.1', 'Allow ABC', 'Allow The Middle Book', 'Allow Zed Atlas']);
    expect(screen.getByText('4 of 4 allowed')).toBeInTheDocument();
    expect(screen.getByText('4 of 4 allowed. Only these stand in the Library and the builder.')).toBeInTheDocument();
  });

  it('turns a book off at once, and back on with a toast when the server refuses', async () => {
    show([SRD, source('custom:abc', 'Abc Book')]);
    const abc = await screen.findByRole('switch', { name: 'Allow Abc Book' });
    // What the server lists once the book is off.
    api.getCampaignSources.mockResolvedValue({ edition: '2014', sources: [SRD, source('custom:abc', 'Abc Book', { allowed: false })] });
    fireEvent.click(abc);
    await waitFor(() => expect(abc).not.toBeChecked());
    await waitFor(() => expect(api.setCampaignSource).toHaveBeenCalledWith('c1', 'custom:abc', false));

    api.setCampaignSource.mockRejectedValueOnce(Object.assign(new Error('nope'), { response: { data: { message: 'No such book' } } }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Allow Abc Book' })).not.toBeChecked());
    fireEvent.click(screen.getByRole('switch', { name: 'Allow Abc Book' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('No such book', 'error'));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Allow Abc Book' })).not.toBeChecked());
  });

  it('shows 2024 books under 2014 only, but not to allow', async () => {
    show([SRD, source('custom:new', 'New Book', { edition: '2024', allowed: false })]);
    expect(await screen.findByRole('switch', { name: 'Allow New Book' })).toBeDisabled();
    expect(screen.getByText('Not with 2014 only')).toBeInTheDocument();
  });
});

// Mistwarden, 2026-12-14: the optional rules, one switch each, saved with the rest of the map.
describe('the optional rules', () => {
  const sw = (name: string) => screen.getByRole('switch', { name });

  it('shows feats and multiclassing on and cover and flanking off for a campaign that never set them', async () => {
    show([SRD]);
    await screen.findByText('SRD 5.1');
    expect(sw('Cover')).not.toBeChecked();
    expect(sw('Flanking')).not.toBeChecked();
    expect(sw('Feats')).toBeChecked();
    expect(sw('Multiclassing')).toBeChecked();
  });

  it('saves a switch with the others as stored', async () => {
    show([SRD], { optionalRules: { cover: false } });
    await screen.findByText('SRD 5.1');
    expect(sw('Cover')).not.toBeChecked();
    fireEvent.click(sw('Flanking'));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { optionalRules: { cover: false, flanking: true, feats: true, multiclassing: true, optionalFeatures: false } }));
    expect(showToast).toHaveBeenCalledWith('Flanking gives advantage now', 'success');
  });

  it('is not shown for another game system', () => {
    show([], { gameSystem: 'FANTASY_D20' } as Partial<Campaign>);
    expect(screen.queryByRole('switch', { name: 'Cover' })).toBeNull();
  });
});

describe('changing equipment in combat', () => {
  const group = (name: string) => screen.getByRole('radiogroup', { name });
  const pick = (name: string, option: string) => fireEvent.click(within(group(name)).getByRole('radio', { name: option }));

  it('reads the defaults for a campaign that never set them', async () => {
    show([SRD]);
    await screen.findByText('SRD 5.1');
    expect(within(group('Weapons')).getByRole('radio', { name: 'Action' })).toBeChecked();
    expect(within(group('Free weapon changes')).getByRole('radio', { name: '1' })).toBeChecked();
    expect(within(group('Shields')).getByRole('radio', { name: 'Action' })).toBeChecked();
    expect(within(group('Rings, cloaks and other worn items')).getByRole('radio', { name: 'Action' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Change armor in combat' })).not.toBeChecked();
  });

  it('reads what is stored', async () => {
    show([SRD], { rules: { equipCostWeapon: 'bonus', freeWeaponChanges: 2, equipCostShield: 'none', equipCostWorn: 'bonus', armorInCombat: true } });
    await screen.findByText('SRD 5.1');
    expect(within(group('Weapons')).getByRole('radio', { name: 'Bonus action' })).toBeChecked();
    expect(within(group('Free weapon changes')).getByRole('radio', { name: '2' })).toBeChecked();
    expect(within(group('Shields')).getByRole('radio', { name: 'None' })).toBeChecked();
    expect(within(group('Rings, cloaks and other worn items')).getByRole('radio', { name: 'Bonus action' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Change armor in combat' })).toBeChecked();
  });

  it('saves each setting as its own key and nothing else', async () => {
    show([SRD], { rules: { bloodied: true, equipCostShield: 'none' } });
    await screen.findByText('SRD 5.1');
    const saved = async (expected: object) => {
      await waitFor(() => expect(updateCampaign).toHaveBeenLastCalledWith('c1', { rules: expected }));
      expect(updateCampaign).toHaveBeenCalledTimes(1);
      updateCampaign.mockClear();
    };
    pick('Weapons', 'None');
    await saved({ equipCostWeapon: 'none' });
    pick('Free weapon changes', '2');
    await saved({ freeWeaponChanges: 2 });
    pick('Shields', 'Bonus action');
    await saved({ equipCostShield: 'bonus' });
    pick('Rings, cloaks and other worn items', 'Bonus action');
    await saved({ equipCostWorn: 'bonus' });
    fireEvent.click(screen.getByRole('switch', { name: 'Change armor in combat' }));
    await saved({ armorInCombat: true });
  });

  it('is left alone by an edition switch', async () => {
    show([SRD, source('custom:abc', 'Abc Book', { edition: '2024', allowed: false })], { rules: { equipCostWeapon: 'none', freeWeaponChanges: 0, armorInCombat: true } });
    await waitFor(() => expect(edition()).not.toBeNull());
    fireEvent.click(within(edition()!).getByRole('radio', { name: '2024 rules' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Switch to 2024 rules?' })).getByRole('button', { name: 'Switch to 2024' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalled());
    const rules = updateCampaign.mock.calls[0][1].rules as Record<string, unknown>;
    for (const key of ['equipCostWeapon', 'equipCostShield', 'equipCostWorn', 'freeWeaponChanges', 'armorInCombat']) expect(rules).not.toHaveProperty(key);
  });

  it('is not shown for another game system', () => {
    show([], { gameSystem: 'FANTASY_D20' } as Partial<Campaign>);
    expect(screen.queryByRole('group', { name: 'Changing equipment' })).toBeNull();
  });
});

describe('the table rules', () => {
  const group = (name: string) => screen.getByRole('radiogroup', { name });
  const pick = (name: string, option: string) => fireEvent.click(within(group(name)).getByRole('radio', { name: option }));
  const saved = async (expected: object) => {
    await waitFor(() => expect(updateCampaign).toHaveBeenLastCalledWith('c1', expected));
    expect(updateCampaign).toHaveBeenCalledTimes(1);
    updateCampaign.mockClear();
  };

  it('read the SRD rule for a campaign that never set them, each with a one-line explanation', async () => {
    show([SRD], { trackEncumbrance: true });
    await screen.findByText('SRD 5.1');
    expect(within(group('Rest length')).getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByText('Short rest 1 hour, long rest 8 hours.')).toBeInTheDocument();
    expect(within(group('Healing on a long rest')).getByRole('radio', { name: 'All hit points' })).toBeChecked();
    expect(screen.getByText('A long rest heals all hit points.')).toBeInTheDocument();
    expect(within(group('Hit points on level-up')).getByRole('radio', { name: 'Choose' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Free feat at level 1' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Multiclass minimums' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Kill features on unseen creatures' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Players see AC and DC' })).not.toBeChecked();
    expect(within(group('Encumbrance')).getByRole('radio', { name: 'Simple' })).toBeChecked();
  });

  it('read what is stored, and say the rest lengths of the chosen variant', async () => {
    show([SRD], { rules: { restVariant: 'gritty', longRestHealing: 'slow', levelUpHp: 'rerollOnes', freeFeatAtLevel1: true, multiclassMinimums: false, encumbrance: 'variant', unseenKillFeatures: false }, trackEncumbrance: true });
    await screen.findByText('SRD 5.1');
    expect(within(group('Rest length')).getByRole('radio', { name: 'Gritty' })).toBeChecked();
    expect(screen.getByText('Short rest 8 hours, long rest 7 days.')).toBeInTheDocument();
    expect(within(group('Healing on a long rest')).getByRole('radio', { name: 'Slow natural healing' })).toBeChecked();
    expect(within(group('Hit points on level-up')).getByRole('radio', { name: 'Reroll 1s' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Free feat at level 1' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Multiclass minimums' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Kill features on unseen creatures' })).not.toBeChecked();
    expect(within(group('Encumbrance')).getByRole('radio', { name: 'Variant' })).toBeChecked();
    cleanup();
    show([SRD], { rules: { restVariant: 'epic' } });
    await screen.findByText('SRD 5.1');
    expect(screen.getByText('Short rest 5 minutes, long rest 1 hour.')).toBeInTheDocument();
  });

  it('read Players see AC and DC from the campaign and save it as its own key', async () => {
    show([SRD], { playersSeeTargetNumbers: true });
    await screen.findByText('SRD 5.1');
    const sw = screen.getByRole('switch', { name: 'Players see AC and DC' });
    expect(sw).toBeChecked();
    fireEvent.click(sw);
    await saved({ playersSeeTargetNumbers: false });
  });

  it('save each as its own key and nothing else', async () => {
    show([SRD], { trackEncumbrance: true });
    await screen.findByText('SRD 5.1');
    pick('Rest length', 'Epic');
    await saved({ rules: { restVariant: 'epic' } });
    pick('Healing on a long rest', 'Slow natural healing');
    await saved({ rules: { longRestHealing: 'slow' } });
    pick('Hit points on level-up', 'Average');
    await saved({ rules: { levelUpHp: 'average' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Free feat at level 1' }));
    await saved({ rules: { freeFeatAtLevel1: true } });
    fireEvent.click(screen.getByRole('switch', { name: 'Multiclass minimums' }));
    await saved({ rules: { multiclassMinimums: false } });
    fireEvent.click(screen.getByRole('switch', { name: 'Kill features on unseen creatures' }));
    await saved({ rules: { unseenKillFeatures: false } });
    fireEvent.click(screen.getByRole('switch', { name: 'Players may push or pull creatures' }));
    await saved({ rules: { playersPushFreely: true } });
    fireEvent.click(screen.getByRole('switch', { name: 'Cast spells in a form' }));
    await saved({ rules: { castInForm: true } });
    // On until the campaign switches it off, as in SRD 5.1.
    expect(screen.getByRole('switch', { name: 'Underwater combat' })).toBeChecked();
    expect(screen.getByText('Suggest disadvantage or a miss for attacks under water.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Underwater combat' }));
    await saved({ rules: { waterCombat: false } });
    expect(screen.getByRole('switch', { name: 'Walls stop spell areas' })).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: 'Walls stop spell areas' }));
    await saved({ rules: { wallsStopAreas: false } });
    // On by default, with a line that says where it counts.
    expect(screen.getByRole('switch', { name: "Walls stop players' tokens" })).toBeChecked();
    expect(screen.getByText(/On scenes with dynamic lighting, a player's move through a wall/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: "Walls stop players' tokens" }));
    await saved({ rules: { wallsStopPlayers: false } });
    // Who is in an area: touched squares unless the campaign chose the centre.
    expect(within(group('Who is in an area')).getByRole('radio', { name: 'Touched squares' })).toBeChecked();
    expect(within(group('Who is in a line')).getByRole('radio', { name: 'Middle' })).toBeChecked();
    pick('Who is in a line', 'Quarter');
    await saved({ rules: { lineHit: 'quarter' } });
    pick('Who is in an area', 'Centre');
    await saved({ rules: { areaHit: 'centre' } });
  });

  it('turn the line row off while areas count a creature\'s centre, and say why', async () => {
    show([SRD], { rules: { areaHit: 'centre', lineHit: 'third' } });
    await screen.findByText('SRD 5.1');
    for (const option of ['Middle', 'Third', 'Quarter', 'Touched']) expect(within(group('Who is in a line')).getByRole('radio', { name: option })).toBeDisabled();
    expect(screen.getByText('Needs Touched squares above: lines count a creature\'s centre.')).toBeInTheDocument();
  });

  it('turn encumbrance off, to the simple rule or to the variant with the one switch it always was, and keep today\'s meaning for today\'s value', async () => {
    show([SRD], { trackEncumbrance: true });
    await screen.findByText('SRD 5.1');
    pick('Encumbrance', 'Variant');
    await saved({ trackEncumbrance: true, rules: { encumbrance: 'variant' } });
    pick('Encumbrance', 'Off');
    await saved({ trackEncumbrance: false });
    cleanup();
    show([SRD], { trackEncumbrance: false, rules: { encumbrance: 'variant' } });
    await screen.findByText('SRD 5.1');
    expect(within(group('Encumbrance')).getByRole('radio', { name: 'Off' })).toBeChecked();
    pick('Encumbrance', 'Simple');
    await saved({ trackEncumbrance: true, rules: { encumbrance: 'simple' } });
  });

  it('leave the free feat to a campaign with feats, and the multiclass minimums to one with multiclassing', async () => {
    show([SRD], { optionalRules: { feats: false, multiclassing: false } });
    await screen.findByText('SRD 5.1');
    expect(screen.getByRole('switch', { name: 'Free feat at level 1' })).toBeDisabled();
    expect(screen.getByText('Needs Feats on.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Multiclass minimums' })).toBeDisabled();
    expect(screen.getByText('Needs Multiclassing on.')).toBeInTheDocument();
    // A switch that cannot apply reads off, whatever is stored.
    expect(screen.getByRole('switch', { name: 'Multiclass minimums' })).not.toBeChecked();
    cleanup();
    show([SRD], { optionalRules: { feats: false }, rules: { freeFeatAtLevel1: true } });
    await screen.findByText('SRD 5.1');
    expect(screen.getByRole('switch', { name: 'Free feat at level 1' })).not.toBeChecked();
  });

  it('are not shown for another game system, which keeps the plain encumbrance switch', () => {
    show([], { gameSystem: 'FANTASY_D20' } as Partial<Campaign>);
    expect(screen.queryByRole('radiogroup', { name: 'Rest length' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Encumbrance' })).toBeNull();
    expect(screen.getByRole('switch', { name: 'Track encumbrance' })).toBeInTheDocument();
  });
});

describe('long rest healing stored as none', () => {
  it('reads as slow natural healing', async () => {
    show([SRD], { rules: { longRestHealing: 'none' } });
    await screen.findByText('SRD 5.1');
    expect(within(screen.getByRole('radiogroup', { name: 'Healing on a long rest' })).getByRole('radio', { name: 'Slow natural healing' })).toBeChecked();
  });
});

describe('the table rules of the server', () => {
  const rule = (name: string) => screen.getByRole('switch', { name });

  it('have the optional ones in a group under Combat, each off and saved as its own key', async () => {
    show([SRD]);
    const group = screen.getByRole('group', { name: 'Optional rules' });
    expect(within(group).getAllByRole('switch')).toHaveLength(OPTIONAL_TABLE_RULES.length);
    for (const one of within(group).getAllByRole('switch')) expect(one).not.toBeChecked();
    fireEvent.click(within(group).getByRole('switch', { name: 'Facing' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { rules: { rearAdvantage: true } }));
  });

  it('are off as the server has them, and each saves its own key', async () => {
    show([SRD], { trackEncumbrance: true });
    await screen.findByText('SRD 5.1');
    for (const [name, patch] of [['Instant death', { instantDeath: true }], ['Coins have weight', { coinWeight: true }]] as const) {
      expect(rule(name)).not.toBeChecked();
      fireEvent.click(rule(name));
      await waitFor(() => expect(updateCampaign).toHaveBeenLastCalledWith('c1', { rules: patch }));
    }
    const materials = within(screen.getByRole('radiogroup', { name: 'Material components' }));
    expect(materials.getByRole('radio', { name: 'Off' })).toBeChecked();
    fireEvent.click(materials.getByRole('radio', { name: 'Costly' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenLastCalledWith('c1', { rules: { materialComponents: 'costly' } }));
  });

  it('keep the coins off while no weight is tracked, and say why', async () => {
    show([SRD], { trackEncumbrance: false, rules: { coinWeight: true } as never });
    await screen.findByText('SRD 5.1');
    expect(rule('Coins have weight')).toBeDisabled();
    expect(rule('Coins have weight')).not.toBeChecked();
    expect(screen.getByText('Needs Encumbrance on.')).toBeInTheDocument();
  });

  it('switch the optional class features with the other optional rules', async () => {
    show([SRD]);
    await screen.findByText('SRD 5.1');
    expect(rule('Optional class features')).not.toBeChecked();
    fireEvent.click(rule('Optional class features'));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { optionalRules: expect.objectContaining({ optionalFeatures: true, feats: true, cover: false }) }));
  });

  it('puts a refused one back and shows the server\'s message', async () => {
    updateCampaign.mockRejectedValue({ response: { data: { message: 'Only the GM may do that.' } } });
    show([SRD]);
    await screen.findByText('SRD 5.1');
    fireEvent.click(rule('Instant death'));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Only the GM may do that.', 'error'));
    expect(rule('Instant death')).not.toBeChecked();
  });

  it('are 5E\'s: another system shows none of them, but its house rules', async () => {
    show([], { gameSystem: 'FANTASY_D20' } as never);
    expect(await screen.findByRole('button', { name: 'Add house rule' })).toBeInTheDocument();
    for (const name of ['Instant death', 'Coins have weight', 'Optional class features']) expect(screen.queryByRole('switch', { name })).toBeNull();
  });
});
