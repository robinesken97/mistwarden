// Added for Mistwarden on 2027-01-01.
/**
 * The practice campaign's Tour for its DM: the list of three, the fight's way
 * to play (each switch saves the preset, sets the Scout's real dice and puts
 * the fight back), and the way taken to a campaign of the DM's own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { AUTOMATION_PRESETS, deriveAutomationPreset, withAutomationDefaults } from '@/constants/automation';
import { readSheetView, useSheetView } from '@/components/sheet/useSheetView';
import { useSharedClose } from '@/hooks/useSharedClose';
import { useOpenSheet } from '@/stores/openSheetStore';
import type { Campaign } from '@/types';
import { optionalStorage } from '@/utils/optionalStorage';
import PracticeTour, { wayChanges } from '../PracticeTour';
import { BUILD_TOUR, FIGHT_TOUR, loadTour, MAP_TOUR, pageDom, saveDone, saveTour, SIDE_TOUR, startTour, TOUR_OWN_VIEW_EVENT } from '../tour/tourSteps';

const { save, fight, campaigns, update, toast } = vi.hoisted(() => ({ save: vi.fn(), fight: vi.fn(), campaigns: vi.fn(), update: vi.fn(), toast: { showToast: vi.fn(), dismissToast: vi.fn() } }));
vi.mock('../useCampaignSave', () => ({ useCampaignSave: () => ({ shown: {}, save }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => toast }));
vi.mock('@/services/api', () => ({ api: { restartPracticeFight: fight }, default: { restartPracticeFight: fight } }));
vi.mock('@/services/campaign.service', () => ({ default: { getCampaigns: campaigns, updateCampaign: update } }));

const practice = (automation: unknown = AUTOMATION_PRESETS.digital) => ({
  id: 'p1', name: 'Practice campaign', isPractice: true, userRole: 'GM', status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', automation,
  characters: [{ id: 'hero', name: 'Practice Hero' }, { id: 'scout', name: 'Practice Scout' }],
}) as unknown as Campaign;
const campaign = (over: object) => ({ id: 'own', name: 'Mist Vale', userRole: 'GM', gameSystem: 'FIFTH_EDITION', memberships: [{}, {}], automation: AUTOMATION_PRESETS.digital, ...over }) as unknown as Campaign;

const tour = (automation?: unknown) => render(<PracticeTour campaign={practice(automation)} userId="u1" />);
const chapter = async (name: string) => {
  act(() => startTour());
  fireEvent.click(await screen.findByRole('button', { name }));
};
const way = (name: string) => screen.getByRole('radio', { name });

beforeEach(() => {
  vi.clearAllMocks();
  // No page to wait for.
  vi.spyOn(pageDom, 'wait').mockResolvedValue();
  save.mockResolvedValue(true);
  fight.mockResolvedValue(undefined);
  campaigns.mockResolvedValue([practice(), campaign({}), campaign({ id: 'theirs', name: 'Not mine', userRole: 'PLAYER' })]);
  update.mockResolvedValue({});
});
afterEach(() => window.localStorage.clear());

describe('the list', () => {
  it('has the table’s one offer on a first visit, which opens it', async () => {
    tour();
    expect(toast.showToast).toHaveBeenCalledTimes(1);
    act(() => toast.showToast.mock.lastCall![3].onClick());
    await screen.findByRole('list', { name: 'Chapters' });
    expect(toast.dismissToast).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'On the map' }));
    await screen.findByRole('dialog', { name: MAP_TOUR[0].title });
    expect(toast.showToast).toHaveBeenCalledTimes(1);
  });

  it('names the chapters with the steps they have, and ticks a finished one', async () => {
    saveDone('p1', 'side');
    tour();
    act(() => startTour());
    const rows = within(await screen.findByRole('list', { name: 'Chapters' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining(`On the map${MAP_TOUR.length} steps`),
      expect.stringContaining(`Build a scene${BUILD_TOUR.length} steps`),
      expect.stringContaining(`One fight, three ways${FIGHT_TOUR.length} steps`),
      expect.stringContaining(`The player’s side${SIDE_TOUR.length} steps`),
    ]);
    expect(rows.map((r) => within(r).queryByText('Done') !== null)).toEqual([false, false, false, true]);
  });

  it('has the two chapters that only explain in any other campaign, and changes nothing there', async () => {
    const own = vi.fn();
    window.addEventListener(TOUR_OWN_VIEW_EVENT, own);
    render(<PracticeTour campaign={campaign({ automation: AUTOMATION_PRESETS.table })} userId="u1" />);
    act(() => startTour());
    expect(within(await screen.findByRole('list', { name: 'Chapters' })).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Build a scene' }));
    await screen.findByRole('dialog', { name: BUILD_TOUR[0].title });
    expect(fight).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(own).not.toHaveBeenCalled();
    window.removeEventListener(TOUR_OWN_VIEW_EVENT, own);
  });

  it('comes back to the chapter a reload was in, and starts nothing by itself', async () => {
    saveTour('p1', 'fight', 3);
    tour();
    expect(await screen.findByRole('dialog', { name: FIGHT_TOUR[3].title })).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    await waitFor(() => expect(fight.mock.calls).toEqual([['p1', 'turn']]));
  });

  it.each([['map', 1, undefined], ['fight', 1, 'scout'], ['fight', 2, 'scout'], ['side', 3, 'scout']] as const)('puts the Scout’s sheet in the Sheet panel where a step uses it: %s %i', async (kind, step, sheet) => {
    useOpenSheet.setState({ asked: null });
    saveTour('p1', kind, step);
    tour();
    await screen.findByRole('dialog');
    expect(useOpenSheet.getState().asked?.characterId).toBe(sheet);
  });

  it('shows the chosen chapter, and goes on in it, where the browser refuses storage', async () => {
    const get = vi.spyOn(optionalStorage, 'getItem').mockReturnValue(null);
    const set = vi.spyOn(optionalStorage, 'setItem').mockImplementation(() => undefined);
    tour();
    await chapter('One fight, three ways');
    await screen.findByRole('dialog', { name: FIGHT_TOUR[0].title });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByRole('dialog', { name: FIGHT_TOUR[1].title });
    fireEvent.click(way('Hybrid'));
    expect(await screen.findByRole('dialog', { name: FIGHT_TOUR[0].title })).toBeInTheDocument();
    get.mockRestore();
    set.mockRestore();
  });

  it('ticks a chapter at its last step', async () => {
    saveTour('p1', 'side', SIDE_TOUR.length - 1);
    tour();
    await screen.findByRole('dialog', { name: SIDE_TOUR[SIDE_TOUR.length - 1].title });
    fireEvent.click(screen.getByRole('button', { name: /^(Done|Finish)$/ }));
    act(() => startTour());
    expect(within((await screen.findAllByRole('listitem'))[3]).getByText('Done')).toBeInTheDocument();
  });

  it.each(['On the map', 'Build a scene', 'The player’s side'])('plays %s with the app’s dice, and leaves a mix of the DM’s own alone', async (name) => {
    const { unmount } = tour(AUTOMATION_PRESETS.table);
    await chapter(name);
    await waitFor(() => expect(save).toHaveBeenCalledWith({ automation: expect.objectContaining(AUTOMATION_PRESETS.digital) }, expect.any(String)));
    unmount();
    save.mockClear();
    const { container } = tour({ ...AUTOMATION_PRESETS.digital, concentration: 'suggest' });
    await chapter(name);
    expect(container).toBeDefined();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('the way to play', () => {
  it.each([['Hybrid', 'hybrid', true], ['At the table', 'table', true], ['Digital', 'digital', false]] as const)('%s saves its preset, the Scout’s real dice, and puts the fight back', async (name, preset, realDice) => {
    tour({ ...AUTOMATION_PRESETS.digital, reactionTimeout: 30 });
    await chapter('One fight, three ways');
    await waitFor(() => expect(fight).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('radio', { name }));
    await waitFor(() => expect(fight).toHaveBeenCalledTimes(2));
    const sent = save.mock.lastCall![0].automation;
    expect(deriveAutomationPreset(sent)).toBe(preset);
    expect(sent.reactionTimeout).toBe(30);
    expect(readSheetView('scout').realDice).toBe(realDice);
    expect(fight.mock.calls).toEqual([['p1', 'start'], ['p1']]);
  });

  it('takes real dice off the Scout’s sheet for a chapter that presses its rolls, when another device switched the way back', async () => {
    const other = renderHook(() => useSheetView('scout'));
    act(() => other.result.current.set({ realDice: true }));
    tour();
    await chapter('The player’s side');
    expect(readSheetView('scout').realDice).toBe(false);
  });

  it('goes back to the first step from a middle one, and stays on the last', async () => {
    saveTour('p1', 'fight', 2);
    const { unmount } = tour();
    await screen.findByRole('dialog', { name: FIGHT_TOUR[2].title });
    fireEvent.click(way('Hybrid'));
    expect(await screen.findByRole('dialog', { name: FIGHT_TOUR[0].title })).toBeInTheDocument();
    unmount();
    saveTour('p1', 'fight', FIGHT_TOUR.length - 1);
    tour();
    await screen.findByRole('dialog', { name: FIGHT_TOUR[FIGHT_TOUR.length - 1].title });
    fireEvent.click(way('Hybrid'));
    await waitFor(() => expect(fight.mock.calls).toEqual([['p1', 'save'], ['p1', 'start'], ['p1', 'start'], ['p1']]));
    expect(loadTour('p1', 'fight')).toBe(FIGHT_TOUR.length - 1);
  });

  it('takes a press while the fight is still put back: the last one wins', async () => {
    let done = () => {};
    fight.mockReturnValueOnce(new Promise<void>((resolve) => { done = resolve; }));
    tour();
    await chapter('One fight, three ways');
    await screen.findByRole('radio', { name: 'Hybrid' });
    await waitFor(() => expect(fight).toHaveBeenCalledTimes(1));
    fireEvent.click(way('Hybrid'));
    fireEvent.click(way('At the table'));
    expect(way('At the table')).toBeChecked();
    done();
    await waitFor(() => expect(fight).toHaveBeenCalledTimes(2));
    expect(save.mock.calls.map(([patch]) => deriveAutomationPreset(patch.automation))).toEqual(['digital', 'table']);
  });

  it('leaves the fight alone when the settings were not saved', async () => {
    save.mockResolvedValue(false);
    saveTour('p1', 'fight', FIGHT_TOUR.length - 1);
    tour();
    await screen.findByRole('radio', { name: 'Hybrid' });
    // The step's own moment, before the press.
    await waitFor(() => expect(fight).toHaveBeenCalledTimes(1));
    fireEvent.click(way('Hybrid'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    await waitFor(() => expect(way('Digital')).toBeChecked());
    expect(fight).toHaveBeenCalledTimes(1);
  });
});

describe('a step finds the table ready, whatever was skipped', () => {
  it('asks for the moment each step of the fight is about', async () => {
    tour();
    await chapter('One fight, three ways');
    for (const step of FIGHT_TOUR.slice(1)) {
      fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
      await screen.findByRole('dialog', { name: step.title });
      if (step.moment) await waitFor(() => expect(fight).toHaveBeenLastCalledWith('p1', step.moment), { timeout: 3000 });
    }
    expect(fight.mock.calls.map(([, moment]) => moment)).toEqual(['start', 'damage', 'save', 'turn', 'reaction', 'start']);
  });

  it('closes the result of the save once the step about it is over', async () => {
    const closed = vi.fn();
    const Note = () => { useSharedClose('concentration:scout', closed); return null; };
    render(<Note />);
    tour();
    await chapter('One fight, three ways');
    for (const step of FIGHT_TOUR.slice(1, 4)) {
      closed.mockClear();
      fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
      await screen.findByRole('dialog', { name: step.title });
      expect(closed).toHaveBeenCalledTimes(step.moment === 'turn' ? 1 : 0);
    }
  });

  it.each(['On the map', 'Build a scene', 'The player’s side', 'One fight, three ways'])('starts %s with the fight at its start', async (name) => {
    tour();
    await chapter(name);
    await waitFor(() => expect(fight.mock.calls).toEqual([['p1', 'start']]));
  });

  it('asks for no save while the one of the hit before still waits', async () => {
    saveTour('p1', 'fight', 2);
    const note = document.createElement('div');
    note.dataset.tour = 'con-save';
    note.getBoundingClientRect = () => ({ left: 0, top: 0, right: 9, bottom: 9, width: 9, height: 9 }) as DOMRect;
    document.body.append(note);
    tour();
    await screen.findByRole('dialog', { name: FIGHT_TOUR[2].title });
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(fight).toHaveBeenCalledTimes(1));
    expect(fight).toHaveBeenLastCalledWith('p1', 'turn');
    note.remove();
  });

  it('leaves a player’s view where a step is not about it', async () => {
    const own = vi.fn();
    window.addEventListener(TOUR_OWN_VIEW_EVENT, own);
    for (const [index, step] of SIDE_TOUR.entries()) {
      saveTour('p1', 'side', index);
      own.mockClear();
      const { unmount } = tour();
      await screen.findByRole('dialog', { name: step.title });
      expect(own.mock.calls.length, step.id).toBe(step.keeps === 'view' ? 0 : 1);
      unmount();
    }
    expect(SIDE_TOUR.filter((s) => s.keeps).map((s) => s.id)).toEqual(['view', 'token', 'sheet', 'log', 'turn', 'back']);
    window.removeEventListener(TOUR_OWN_VIEW_EVENT, own);
  });
});

describe('what the DM had before', () => {
  /** The table, whose campaign takes what is saved. */
  function Table({ had }: { had: unknown }) {
    const [automation, setAutomation] = useState(had);
    save.mockImplementation(async (patch: { automation: unknown }) => { setAutomation(patch.automation); return true; });
    return <PracticeTour campaign={practice(automation)} userId="u1" />;
  }
  const mix = withAutomationDefaults({ ...AUTOMATION_PRESETS.digital, concentration: 'suggest', reactionTimeout: '60s' });
  const saved = () => save.mock.calls.map(([patch]) => patch.automation);
  const lastSaved = () => save.mock.lastCall?.[0].automation;
  const endTour = () => fireEvent.click(screen.getByRole('button', { name: 'End tour' }));

  it('comes back as the fight ends, with real dice on the Scout’s sheet', async () => {
    renderHook(() => useSheetView('scout')).result.current.set({ realDice: true });
    render(<Table had={mix} />);
    await chapter('One fight, three ways');
    await waitFor(() => expect(saved()).toHaveLength(1));
    await screen.findByRole('radio', { name: 'Hybrid' });
    fireEvent.click(way('Hybrid'));
    await waitFor(() => expect(deriveAutomationPreset(lastSaved())).toBe('hybrid'));
    endTour();
    await waitFor(() => expect(lastSaved()).toEqual(mix));
    expect(readSheetView('scout').realDice).toBe(true);
    expect(window.localStorage.getItem('mistwarden.tour-own:p1')).toBeNull();
  });

  it('comes back from a chapter played with the app’s dice, also when the list is closed on the way to the next', async () => {
    render(<Table had={withAutomationDefaults(AUTOMATION_PRESETS.table)} />);
    await chapter('The player’s side');
    await waitFor(() => expect(deriveAutomationPreset(lastSaved())).toBe('digital'));
    act(() => startTour());
    await screen.findByRole('list', { name: 'Chapters' });
    expect(saved()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(deriveAutomationPreset(lastSaved())).toBe('table'));
  });

  it('stays away when the DM set something else meanwhile, and comes back after a reload that ended the tour', async () => {
    const own = { rules: AUTOMATION_PRESETS.table, realDice: false, set: 'digital' };
    window.localStorage.setItem('mistwarden.tour-own:p1', JSON.stringify(own));
    const { unmount } = render(<Table had={mix} />);
    await waitFor(() => expect(window.localStorage.getItem('mistwarden.tour-own:p1')).toBeNull());
    expect(save).not.toHaveBeenCalled();
    unmount();
    window.localStorage.setItem('mistwarden.tour-own:p1', JSON.stringify(own));
    render(<Table had={withAutomationDefaults(AUTOMATION_PRESETS.digital)} />);
    await waitFor(() => expect(deriveAutomationPreset(lastSaved())).toBe('table'));
  });
});

describe('taking the way to a campaign of one’s own', () => {
  const last = async (automation?: unknown) => {
    saveTour('p1', 'fight', FIGHT_TOUR.length - 1);
    tour(automation);
    return screen.findByRole('button', { name: 'Use this way in my own campaign' });
  };

  it('offers only campaigns the person runs, names each change, and saves the automation alone', async () => {
    const button = await last(AUTOMATION_PRESETS.hybrid);
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.getByText('Next you choose the campaign. This practice campaign is not changed.')).toBeInTheDocument();
    fireEvent.click(button);
    expect(within(await screen.findByRole('list', { name: 'Your campaigns' })).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([expect.stringContaining('Mist Vale')]);
    fireEvent.click(screen.getByRole('button', { name: /Mist Vale/ }));
    const changes = wayChanges(campaign({}).automation, 'hybrid').flatMap(({ rows }) => rows);
    expect(changes.length).toBeGreaterThan(0);
    for (const { label } of changes) expect(screen.getByText(label)).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('own', { automation: { ...withAutomationDefaults(AUTOMATION_PRESETS.digital), ...AUTOMATION_PRESETS.hybrid } }));
    // The tour is back at its last card.
    expect(await screen.findByRole('dialog', { name: FIGHT_TOUR[FIGHT_TOUR.length - 1].title })).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('is off, with the reason, for someone who runs no other', async () => {
    campaigns.mockResolvedValue([practice(), campaign({ userRole: 'PLAYER' })]);
    const button = await last();
    expect(await screen.findByText(/You run no other campaign yet/)).toBeInTheDocument();
    expect(button).toBeDisabled();
  });

  it('has nothing to apply where the campaign plays this way already', async () => {
    const button = await last();
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: /Mist Vale/ }));
    expect(screen.getByText('This campaign plays this way already.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('keeps the card open and says why when the server refuses', async () => {
    update.mockRejectedValue(new Error('no'));
    const button = await last(AUTOMATION_PRESETS.table);
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: /Mist Vale/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  });

  it('names no row for a rule that is always on', () => {
    expect(wayChanges(AUTOMATION_PRESETS.digital, 'table').flatMap(({ rows }) => rows.map((r) => r.key))).not.toContain('damageDefenses');
  });
});
