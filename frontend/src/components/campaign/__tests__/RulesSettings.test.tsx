// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings' Rules tab: the ruleset and its confirmation, the ability
 * score methods, the automation and the campaign's books, each saved at once.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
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

const source = (tag: string, name: string | null, more: Partial<CampaignLibrarySource> = {}): CampaignLibrarySource => ({
  tag, name, edition: '2014', builtIn: false, importedAt: '2026-12-01T00:00:00.000Z', allowed: true, isDefault: true,
  counts: { creatures: 0, spells: 0, items: 0, classes: 0, subclasses: 0, species: 0, backgrounds: 0, feats: 0 },
  ...more,
});
const SRD = source('srd', 'SRD 5.1', { builtIn: true });

const campaign = (more: Partial<Campaign> = {}) => ({ id: 'c1', name: 'The Keep', memberships: [], gameSystem: 'FIFTH_EDITION', ...more }) as unknown as Campaign;

function show(sources: CampaignLibrarySource[], more: Partial<Campaign> = {}) {
  current = campaign(more);
  api.getCampaignSources.mockResolvedValue({ edition: current.edition ?? '2014', sources });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><RulesSettings /></QueryClientProvider>);
}

beforeEach(() => {
  updateCampaign.mockReset().mockResolvedValue({});
  refreshCampaign.mockReset().mockResolvedValue(undefined);
  api.setCampaignSource.mockReset().mockResolvedValue({});
  showToast.mockReset();
});

const ruleset = (name: '2014 rules' | '2024 rules' | 'Custom') => within(screen.getByRole('radiogroup', { name: 'Ruleset' })).getByRole('radio', { name });

describe('the ruleset', () => {
  const R24: RuleParams = { exhaustion: '2024-stacking', surprise: '2024-disadvantage-initiative', grapple: '2024-save', oneSlotPerTurn: true, heroicInspiration: true, bloodied: true };

  it('reads 2014 for a campaign that never set the parameters, and Custom is only what the rows make', async () => {
    show([SRD]);
    await screen.findByText('SRD 5.1');
    expect(ruleset('2014 rules')).toBeChecked();
    expect(ruleset('Custom')).toBeDisabled();
  });

  it('keeps 2024 rules off while the server has no 2024 book, and says why', async () => {
    show([SRD]);
    await screen.findByText('SRD 5.1');
    expect(ruleset('2024 rules')).toBeDisabled();
    expect(screen.getByText('2024 rules arrive with the 2024 build.')).toBeInTheDocument();
  });

  it('derives the preset from the values: all 2024 values read 2024, any other mix reads Custom', async () => {
    show([SRD], { edition: '2024', rules: R24 });
    await screen.findByText('SRD 5.1');
    expect(ruleset('2024 rules')).toBeChecked();
    cleanup();
    show([SRD], { edition: '2024', rules: { ...R24, bloodied: false } });
    await screen.findByText('SRD 5.1');
    expect(ruleset('Custom')).toBeChecked();
    expect(ruleset('Custom')).toBeEnabled();
  });

  it('asks before switching, and saves the edition, the rule parameters and the content policy once confirmed', async () => {
    show([SRD, source('custom:abc', 'Abc Book', { edition: '2024', allowed: false })]);
    await waitFor(() => expect(ruleset('2024 rules')).toBeEnabled());
    expect(screen.queryByText('2024 rules arrive with the 2024 build.')).toBeNull();

    fireEvent.click(ruleset('2024 rules'));
    const dialog = await screen.findByRole('dialog', { name: 'Switch to 2024 rules?' });
    expect(dialog).toHaveTextContent(/2024 books.*Allowed.*2014 books.*Where no 2024 book has the name.*Fallback/);
    expect(dialog).toHaveTextContent('You can turn single 2014 books off, or list 2024 books only.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(updateCampaign).not.toHaveBeenCalled();

    fireEvent.click(ruleset('2024 rules'));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Switch to 2024 rules?' })).getByRole('button', { name: 'Switch to 2024' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { edition: '2024', rules: R24, contentPolicy: '2024-legacy-fallback' }));
    expect(api.getCampaignSources).toHaveBeenCalledTimes(2);
  });
});

describe('the rule parameters', () => {
  const row = (name: string) => screen.getByRole('radiogroup', { name });

  it('shows the badge on every parameter, the 2014 values, and saves the whole map with one parameter changed', async () => {
    show([SRD]);
    expect(within(screen.getByRole('region', { name: 'Rule parameters' })).getAllByText('With the rules build')).toHaveLength(6);
    expect(within(row('Exhaustion')).getByRole('radio', { name: 'Levels' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Bloodied marker' })).not.toBeChecked();
    fireEvent.click(within(row('Grapple')).getByRole('radio', { name: 'Save' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { rules: {
      exhaustion: '2014-levels', surprise: '2014-skip-turn', grapple: '2024-save', oneSlotPerTurn: false, heroicInspiration: false, bloodied: false,
    } }));
  });

  it('turns a parameter on with a switch', async () => {
    show([SRD], { rules: { bloodied: true } });
    expect(screen.getByRole('switch', { name: 'Bloodied marker' })).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: 'Heroic inspiration' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { rules: expect.objectContaining({ bloodied: true, heroicInspiration: true }) }));
  });
});

describe('the content policy', () => {
  it('follows the edition for a campaign that never set it, and saves a choice', async () => {
    show([SRD], { edition: '2024' });
    await screen.findByText('SRD 5.1');
    expect(within(screen.getByRole('radiogroup', { name: 'Content policy' })).getByRole('radio', { name: '2024 + 2014' })).toBeChecked();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Content policy' })).getByRole('radio', { name: '2024 only' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { contentPolicy: '2024-strict' }));
  });
});

describe('another game system', () => {
  it('shows no ruleset, rule parameters, content policy or books, and no empty card, but keeps the rest', async () => {
    show([SRD], { gameSystem: null });
    await screen.findAllByText('At the table');
    expect(screen.queryByRole('radiogroup', { name: 'Ruleset' })).toBeNull();
    expect(screen.queryByText('Ruleset')).toBeNull();
    expect(screen.queryByText('Rule parameters')).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Content policy' })).toBeNull();
    expect(screen.getAllByText('At the table').length).toBeGreaterThan(0);
    expect(screen.queryByText('Books in this campaign')).toBeNull();
    expect(screen.queryByText('SRD 5.1')).toBeNull();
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

  const preset = (name: string) => within(group('Preset')).getByRole('radio', { name });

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
    expect(screen.getByText(/^Hybrid: dice at the table/)).toBeInTheDocument();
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

  it('offers a player\'s results at once, waiting for the DM unless chosen', async () => {
    show([SRD], { automation: AUTOMATION_PRESETS.digital });
    expect(within(group('Player results')).getByRole('radio', { name: 'Wait for the DM' })).toBeChecked();
    expect(screen.getByText('The DM applies every attack and spell.')).toBeInTheDocument();
    fireEvent.click(within(group('Player results')).getByRole('radio', { name: 'Apply at once' }));
    expect(await screen.findByText('What the app cannot decide waits for the DM.')).toBeInTheDocument();
    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('c1', { automation: { ...AUTOMATION_PRESETS.digital, reactionTimeout: 'none', playerResults: 'apply' } }));
    expect(preset('Digital')).toBeChecked();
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
  const sw = (name: string) => within(screen.getByRole('group', { name: 'Optional rules' })).getByRole('switch', { name });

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
    expect(screen.queryByRole('group', { name: 'Optional rules' })).toBeNull();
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

  it('is left alone by a ruleset pick, and does not make Custom', async () => {
    show([SRD, source('custom:abc', 'Abc Book', { edition: '2024', allowed: false })], { rules: { equipCostWeapon: 'none', freeWeaponChanges: 0, armorInCombat: true } });
    await screen.findByText('SRD 5.1');
    expect(ruleset('2014 rules')).toBeChecked();
    fireEvent.click(ruleset('2024 rules'));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Switch to 2024 rules?' })).getByRole('button', { name: 'Switch to 2024' }));
    await waitFor(() => expect(updateCampaign).toHaveBeenCalled());
    const rules = updateCampaign.mock.calls[0][1].rules as Record<string, unknown>;
    for (const key of ['equipCostWeapon', 'equipCostShield', 'equipCostWorn', 'freeWeaponChanges', 'armorInCombat']) expect(rules).not.toHaveProperty(key);
  });

  it('is not shown for another game system', () => {
    show([], { gameSystem: 'FANTASY_D20' } as Partial<Campaign>);
    expect(screen.queryByRole('region', { name: 'Changing equipment in combat' })).toBeNull();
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

  it('read the SRD rule for a campaign that never set them, each under its own sub-header with a one-line explanation', async () => {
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
    for (const name of ['Resting', 'Level-up', 'Carrying']) expect(screen.getByRole('group', { name })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Resting' })).getByRole('radiogroup', { name: 'Rest length' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Carrying' })).getByRole('radiogroup', { name: 'Encumbrance' })).toBeInTheDocument();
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

  it('are not in what a ruleset pick saves, and do not make Custom', async () => {
    show([SRD], { rules: { restVariant: 'gritty', levelUpHp: 'roll', encumbrance: 'variant' } });
    await screen.findByText('SRD 5.1');
    expect(ruleset('2014 rules')).toBeChecked();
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
