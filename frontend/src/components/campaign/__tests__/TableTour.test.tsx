// Added for Mistwarden on 2026-11-28.
/**
 * The guided tour's card: it starts only from its button, keeps its place
 * on this device, lets presses through to the page, and ends on End tour
 * or Escape. A step whose target is not on the page shows the card in the
 * middle (tour/tourSteps.ts finds targets; its own tests cover that).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useStatBlockCards } from '../map/statCardSlots';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useGameStore } from '@/stores/gameStore';
import { useTargets, type TargetChoice, type TargetResult } from '@/stores/targetStore';
import TableTour from '../TableTour';

const toast = vi.hoisted(() => ({ showToast: vi.fn(), dismissToast: vi.fn() }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => toast }));
import { BUILD_TOUR, MAP_TOUR, pageDom, PLAYER_TOUR, saveTour, SIDE_TOUR, startTour, TOUR_KEY } from '../tour/tourSteps';

const SIDE_LOG = SIDE_TOUR.find(({ id }) => id === 'log')!;
const tour = (practice = false) => <TableTour campaignId="c1" kind="map" practice={practice} live={false} userId="u1" role="GM" />;

beforeEach(() => { toast.showToast.mockClear(); toast.dismissToast.mockClear(); });
afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'elementsFromPoint');
});

/** The card's own size, which jsdom gives none of: open and folded to its head line. */
const sized = (open: [number, number] = [352, 260], folded: [number, number] = [220, 52]) => {
  const side = (of: 0 | 1) => function (this: HTMLElement) { return (this.querySelector('[aria-label="Show the step"]') ? folded : open)[of]; };
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(side(0));
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(side(1));
};

describe('TableTour', () => {
  it('shows nothing until its button starts it', async () => {
    render(tour());
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => startTour());
    expect(await screen.findByRole('dialog', { name: 'On the map' })).toBeInTheDocument();
  });

  it('offers itself in one line that starts it, until it was started once', async () => {
    const first = render(tour());
    expect(toast.showToast).toHaveBeenCalledExactlyOnceWith('New here? The tour shows you around.', 'info', 0, expect.objectContaining({ label: 'Take the tour' }));
    act(() => toast.showToast.mock.calls[0][3].onClick());
    expect(await screen.findByRole('dialog', { name: 'On the map' })).toBeInTheDocument();
    first.unmount();
    window.localStorage.removeItem(TOUR_KEY);
    render(tour());
    expect(toast.showToast).toHaveBeenCalledTimes(1);
  });

  it('takes the offer along when the table is left, and makes it again on the next visit until it is closed', () => {
    const first = render(tour());
    expect(toast.dismissToast).not.toHaveBeenCalled();
    first.unmount();
    expect(toast.dismissToast).toHaveBeenCalledWith(toast.showToast.mock.calls[0][3].toastId);
    const second = render(tour());
    expect(toast.showToast).toHaveBeenCalledTimes(2);
    act(() => toast.showToast.mock.calls[1][3].onClose());
    second.unmount();
    render(tour());
    expect(toast.showToast).toHaveBeenCalledTimes(2);
  });

  it('lets presses through everywhere but its card', async () => {
    render(tour());
    act(() => startTour());
    const card = await screen.findByRole('dialog');
    // The first step points at nothing: the card in the middle.
    expect(card.className).toContain('top-1/2');
    expect(card.className).toContain('pointer-events-auto');
    expect(card.parentElement?.className).toContain('pointer-events-none');
  });

  it('only explains outside the practice campaign, and asks for a try in it', async () => {
    const { unmount } = render(tour());
    act(() => startTour());
    await screen.findByRole('dialog');
    expect(screen.queryByText(/Try it/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    unmount();
    render(tour(true));
    act(() => startTour());
    // The first step says what the practice campaign is for, and asks for nothing.
    expect(await screen.findByText(/Skip without trying/)).toBeInTheDocument();
    expect(screen.queryByText(/Try it/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText(/Try it/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeInTheDocument();
  });

  it('folds its step away to one row, and opens it again on the next step', async () => {
    render(tour());
    act(() => startTour());
    fireEvent.click(await screen.findByRole('button', { name: 'Fold the step away' }));
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Show the step' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Show the step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('dialog', { name: 'The map' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('leaves the tour of another campaign where it was', () => {
    saveTour('c2', 'map', 3);
    render(tour());
    expect(JSON.parse(window.localStorage.getItem(TOUR_KEY)!)).toMatchObject({ campaignId: 'c2', step: 3 });
  });

  it('keeps its place as it goes on, and puts the card in a corner when its target is not on screen', async () => {
    render(tour());
    act(() => startTour());
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    expect(JSON.parse(window.localStorage.getItem(TOUR_KEY)!)).toMatchObject({ campaignId: 'c1', kind: 'map', step: 1 });
    // No map on this page: after a moment's looking, the card in the bottom left corner, clear of a dialog.
    const card = await screen.findByRole('dialog', { name: 'The map' });
    expect(card.className).not.toContain('top-1/2');
    expect(card.style.left).toBe('8px');
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });

  it("stays above the dock's tabs at the screen's foot", async () => {
    render(
      <>
        <nav aria-label="Panels"><button data-tour="tab-log">Log</button></nav>
        {tour()}
      </>,
    );
    const bar = screen.getByRole('navigation', { name: 'Panels' });
    bar.getBoundingClientRect = () => ({ top: window.innerHeight - 56, bottom: window.innerHeight, left: 0, right: 390, width: 390, height: 56, x: 0, y: window.innerHeight - 56, toJSON: () => ({}) });
    act(() => startTour());
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    // No map on this page: the card in the bottom left corner of the room above the bar.
    const card = await screen.findByRole('dialog', { name: 'The map' });
    expect(card.style.top).toBe(`${window.innerHeight - 56 - 8}px`);
    expect((card.parentElement as HTMLElement).style.bottom).toBe('56px');
  });

  const at = (el: Element, left: number, top: number, width: number, height: number) => {
    el.getBoundingClientRect = () => ({ top, bottom: top + height, left, right: left + width, width, height, x: left, y: top, toJSON: () => ({}) });
  };

  it('keeps the task on a card it folds by itself, and only a press folds that to its head line', async () => {
    sized();
    saveTour('c1', 'map', MAP_TOUR.findIndex((step) => step.targets.includes('grid')));
    render(<LayoutProvider compact><nav aria-label="Panels"><button data-tour="tab-log">Log</button></nav><div data-tour="grid" />{tour()}</LayoutProvider>);
    at(screen.getByRole('navigation', { name: 'Panels' }), 0, 712, 1024, 56);
    const row = document.querySelector('[data-tour="grid"]')!;
    at(row, 0, 10, 1024, 680);
    document.elementsFromPoint = () => [row];
    const card = await screen.findByRole('dialog', { name: 'The grid' });
    const task = MAP_TOUR.find((step) => step.targets.includes('grid'))!.body;
    await screen.findByRole('button', { name: 'Show the step' });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(card).toHaveTextContent('The grid');
    const shown = () => screen.queryByText(task, { selector: 'p.text-ink-secondary' });
    expect(shown()).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show the step' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Fold the step away' }));
    expect(shown()).toBeNull();
    await waitFor(() => expect(card.style.top).toBe('705px'));
  });

  it('stands clear of an open map tool’s card, not of the page that carries its mark', async () => {
    sized();
    saveTour('c1', 'map', MAP_TOUR.findIndex((step) => step.targets.includes('grid')));
    render(<><div data-tour="grid" /><div data-rail-card="" />{tour()}</>);
    const button = document.querySelector('[data-tour="grid"]')!;
    at(button, 960, 300, 52, 52);
    at(document.querySelector('[data-rail-card]')!, 600, 68, 340, 222);
    at(document.body, 0, 0, 1024, 768);
    document.body.toggleAttribute('data-rail-card', true);
    document.elementsFromPoint = () => [button];
    const card = await screen.findByRole('dialog', { name: 'The grid' });
    await waitFor(() => expect(parseFloat(card.style.top)).toBeGreaterThanOrEqual(68 + 222 + 8));
    expect(screen.getByRole('button', { name: 'Fold the step away' })).toBeInTheDocument();
    document.body.removeAttribute('data-rail-card');
    delete (document.body as Partial<HTMLElement>).getBoundingClientRect;
  });

  it('goes on to what the first press brings: scrolled in once and pointed at', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.getAttribute('data-tour')); };
    saveTour('c1', 'player', PLAYER_TOUR.findIndex((step) => step.id === 'place-area'));
    const page = (open: boolean) => <LayoutProvider compact><div data-tour="spell-burning-hands" />{open && <button data-tour="area-button">Place area</button>}<TableTour campaignId="c1" kind="player" practice live userId="u1" role="PLAYER" /></LayoutProvider>;
    const { rerender } = render(page(false));
    at(document.querySelector('[data-tour="spell-burning-hands"]')!, 0, 300, 390, 60);
    const card = await screen.findByRole('dialog', { name: 'A spell’s area' });
    const ring = () => card.parentElement!.querySelector<HTMLElement>('.outline-brand')?.style.top;
    await waitFor(() => expect(ring()).toBe('296px'));
    rerender(page(true));
    at(screen.getByRole('button', { name: 'Place area' }), 200, 500, 130, 44);
    // A redraw in the same frame is no second look: the row around the button is still growing.
    rerender(page(true));
    expect(scrolled).not.toHaveBeenCalledWith('area-button');
    await waitFor(() => expect(ring()).toBe('496px'));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(scrolled).toHaveBeenCalledWith('area-button');
    expect(scrolled.mock.calls.filter(([anchor]) => anchor === 'area-button').length).toBeLessThanOrEqual(3);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('points at the map while the spell’s area is in hand, also under the tool’s sheet, and passes over a folded panel', async () => {
    sized();
    saveTour('c1', 'player', PLAYER_TOUR.findIndex((step) => step.id === 'place-area'));
    const page = (on: boolean) => <LayoutProvider compact={false}><div data-tour="map" /><div inert><div data-stat-id="away" /></div><button data-tour="area-button">Place area</button><button data-tour="aoe" aria-pressed={on} /><TableTour campaignId="c1" kind="player" practice live userId="u1" role="PLAYER" /></LayoutProvider>;
    const { rerender } = render(page(false));
    const button = screen.getByRole('button', { name: 'Place area' });
    at(document.querySelector('[data-tour="map"]')!, 0, 0, 1024, 768);
    at(document.querySelector('[data-stat-id]')!, 0, 0, 500, 768);
    at(button, 800, 500, 130, 44);
    document.elementsFromPoint = () => [button];
    const card = await screen.findByRole('dialog', { name: 'A spell’s area' });
    const ring = (left: string) => waitFor(() => expect(card.parentElement!.querySelector<HTMLElement>('.outline-brand')?.style.left).toBe(left));
    await ring('796px');
    rerender(page(true));
    await ring('4px');
    await waitFor(() => expect(card.style.left).toBe('8px'));
  });

  it('folds to the map’s corner on a phone while a tool is in hand, its task kept', async () => {
    sized(undefined, [224, 110]);
    saveTour('c1', 'map', MAP_TOUR.findIndex((step) => step.targets.includes('measure')));
    const page = (on: boolean) => <LayoutProvider compact><button data-tour="measure" aria-pressed={on} />{tour()}</LayoutProvider>;
    const { rerender } = render(page(false));
    at(document.querySelector('[data-tour="measure"]')!, 960, 60, 52, 52);
    const card = await screen.findByRole('dialog', { name: 'Measure' });
    await screen.findByRole('button', { name: 'Fold the step away' });
    rerender(page(true));
    await screen.findByRole('button', { name: 'Show the step' });
    expect(card).toHaveClass('w-56');
    expect(card.querySelector('p.text-ink-secondary')).toBeVisible();
    expect(card.style.left).toBe('8px');
  });

  it('scrolls a row that is taller than a phone’s sheet to its top, so that its dice come into sight', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (how) { scrolled((how as ScrollIntoViewOptions).block); };
    render(<div style={{ overflowY: 'auto' }}><div data-tour="attack-shortbow" /></div>);
    const row = document.querySelector('[data-tour="attack-shortbow"]')!;
    at(row, 0, 690, 390, 131);
    const room = (height: number) => Object.defineProperty(row.parentElement!, 'clientHeight', { value: height, configurable: true });
    room(122);
    pageDom.scrollIn(row, true);
    pageDom.scrollIn(row);
    room(560);
    pageDom.scrollIn(row, true);
    expect(scrolled.mock.calls.flat()).toEqual(['start', 'nearest', 'nearest']);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('scrolls in what the first step asks for on a sheet it has opened', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.getAttribute('data-tour')); };
    saveTour('c1', 'fight', 0);
    const page = (practice: boolean) => <LayoutProvider compact><div data-tour="map" /><div data-tour="entry-bite" /><TableTour campaignId="c1" kind="fight" practice={practice} live userId="u1" role="GM" /></LayoutProvider>;
    const { rerender } = render(page(false));
    at(document.querySelector('[data-tour="map"]')!, 0, 60, 390, 700);
    at(document.querySelector('[data-tour="entry-bite"]')!, 0, 900, 390, 60);
    const card = await screen.findByRole('dialog', { name: 'The Wolf’s Bite' });
    await waitFor(() => expect(card.parentElement!.querySelector('.outline-brand')).not.toBeNull());
    expect(scrolled).not.toHaveBeenCalledWith('entry-bite');
    rerender(page(true));
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith('entry-bite'));
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('points at the attack on the creature’s sheet, and at the map again while its target is chosen and the result is up', async () => {
    saveTour('c1', 'fight', 0);
    render(<LayoutProvider compact={false}><div data-tour="map" /><div data-tour="entry-bite" /><TableTour campaignId="c1" kind="fight" practice live userId="u1" role="GM" /></LayoutProvider>);
    at(document.querySelector('[data-tour="map"]')!, 0, 0, 1024, 768);
    at(document.querySelector('[data-tour="entry-bite"]')!, 700, 400, 300, 160);
    const card = await screen.findByRole('dialog', { name: 'The Wolf’s Bite' });
    const ring = (left: string) => waitFor(() => expect(card.parentElement!.querySelector<HTMLElement>('.outline-brand')?.style.left).toBe(left));
    await ring('696px');
    act(() => useTargets.setState({ choice: {} as TargetChoice }));
    await ring('4px');
    act(() => useTargets.setState({ choice: null, result: { eventIds: [] } as unknown as TargetResult }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await ring('4px');
    act(() => useTargets.setState({ result: null }));
    await ring('696px');
  });

  it('follows a target that slides on with every look, without an end to its own redraws', async () => {
    saveTour('c1', 'map', MAP_TOUR.findIndex((step) => step.id === 'initiative'));
    render(<><div data-tour="panel-initiative" />{tour()}</>);
    const panel = document.querySelector('[data-tour="panel-initiative"]')!;
    let top = 100;
    panel.getBoundingClientRect = () => new DOMRect(90, top += 0.1, 380, 300);
    document.elementsFromPoint = () => [panel];
    await screen.findByRole('dialog', { name: 'Initiative' });
    const before = top;
    await waitFor(() => expect(top).toBeGreaterThan(before));
    expect(screen.getByRole('dialog', { name: 'Initiative' })).toBeInTheDocument();
  });

  it('lets go of the picked token as a step opens', async () => {
    useGameStore.setState({ selectedTokenId: 'wolf' });
    saveTour('c1', 'map', 1);
    render(tour());
    await screen.findByRole('dialog', { name: 'The map' });
    expect(useGameStore.getState().selectedTokenId).toBeNull();
  });

  it("stands in the upper left corner of the map's free part, not beside the map", async () => {
    useTableChrome.setState({ mapCover: { top: 60, right: 0, bottom: 80, left: 300 } });
    saveTour('c1', 'map', 1);
    render(<LayoutProvider compact={false}><div data-tour="map" />{tour()}</LayoutProvider>);
    const map = document.querySelector('[data-tour="map"]')!;
    at(map, 0, 0, 1024, 768);
    document.elementsFromPoint = () => [map];
    const card = await screen.findByRole('dialog', { name: 'The map' });
    await waitFor(() => expect(card.style.left).toBe('308px'));
    expect(card.style.top).toBe('68px');
    // A phone's too, and folded it stays in that corner.
    cleanup();
    useTableChrome.setState({ mapCover: { top: 60, right: 0, bottom: 80, left: 0 } });
    render(<LayoutProvider compact><div data-tour="map" /><div data-rail-columns="1" />{tour()}</LayoutProvider>);
    at(document.querySelector('[data-rail-columns]')!, 330, 170, 52, 480);
    const small = document.querySelector('[data-tour="map"]')!;
    at(small, 0, 0, 390, 844);
    document.elementsFromPoint = () => [small];
    const onPhone = await screen.findByRole('dialog', { name: 'The map' });
    // The card is as wide as the phone, so it stands over the rail: a step about the map has nothing to press there.
    sized();
    await waitFor(() => expect(onPhone.style.top).toBe('68px'));
    fireEvent.click(screen.getByRole('button', { name: 'Fold the step away' }));
    await waitFor(() => expect(onPhone.style.top).toBe('68px'));
    expect(onPhone.style.left).toBe('8px');
    useTableChrome.setState({ mapCover: { top: 0, right: 0, bottom: 0, left: 0 } });
  });

  it('stands beside the whole panel its target is in', async () => {
    render(<><div data-tour="panel-view"><button data-tour="as-player">View</button></div><TableTour campaignId="c1" kind="side" practice live userId="u1" role="GM" /></>);
    const view = screen.getByRole('button', { name: 'View' });
    at(view, 900, 20, 40, 40);
    at(view.parentElement!, 700, 0, 300, 700);
    document.elementsFromPoint = () => [view];
    act(() => startTour());
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    const card = await screen.findByRole('dialog', { name: 'Through their eyes' });
    await waitFor(() => expect(card.style.top).toBe('20px'));
    // jsdom gives the card no width: 8 px left of the panel, not of the button.
    expect(card.style.left).toBe('692px');
  });

  it('stands beside the open panel of the rail tab it points at', async () => {
    saveTour('c1', 'build', BUILD_TOUR.findIndex((step) => step.id === 'scenes'));
    render(<><button data-tour="tab-scenes">Scenes</button><div id="wide-panel" data-table-card /><TableTour campaignId="c1" kind="build" practice live userId="u1" role="GM" /></>);
    const tab = screen.getByRole('button', { name: 'Scenes' });
    at(tab, 10, 20, 70, 50);
    at(document.getElementById('wide-panel')!, 90, 0, 380, 700);
    document.elementsFromPoint = () => [tab];
    const card = await screen.findByRole('dialog', { name: 'Scenes' });
    await waitFor(() => expect(card.style.left).toBe('478px'));
  });

  it('leaves the place beside its target to the menu the target opened', async () => {
    const page = (open: boolean) => (
      <>
        <button data-tour="as-player" aria-haspopup="true" aria-expanded={open}>View</button>
        <TableTour campaignId="c1" kind="side" practice live userId="u1" role="GM" />
      </>
    );
    const { rerender } = render(page(false));
    const view = screen.getByRole('button', { name: 'View' });
    view.getBoundingClientRect = () => ({ top: 20, bottom: 60, left: 900, right: 940, width: 40, height: 40, x: 900, y: 20, toJSON: () => ({}) });
    document.elementsFromPoint = () => [view];
    act(() => startTour());
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    const card = await screen.findByRole('dialog', { name: 'Through their eyes' });
    await waitFor(() => expect(card.style.top).toBe('20px'));
    rerender(page(true));
    await waitFor(() => expect(card.style.left).toBe('8px'));
    expect(card.style.top).not.toBe('20px');
  });

  it.each([true, false])('closes what the step before left open: a creature, the choice of a target, the note of a roll (compact: %s)', async (compact) => {
    useStatBlockCards.setState({ cards: [{ tokenId: 'wolf', pinned: false, opened: 1 }] });
    useTargets.setState({ choice: { onCancel: () => {} } as unknown as TargetChoice });
    saveTour('c1', 'side', SIDE_TOUR.indexOf(SIDE_LOG));
    render(<LayoutProvider compact={compact}><TableTour campaignId="c1" kind="side" practice live userId="u1" role="GM" /></LayoutProvider>);
    await screen.findByRole('dialog', { name: SIDE_LOG.title });
    expect(useStatBlockCards.getState().cards).toHaveLength(0);
    expect(useTargets.getState().choice).toBeNull();
  });

  it.each([[true, 'folds itself'], [false, 'stays open']])('while something covers its target (compact: %s) %s, and is open again after', async (compact) => {
    saveTour('c1', 'side', SIDE_TOUR.indexOf(SIDE_LOG));
    const { container } = render(<LayoutProvider compact={compact}><div data-tour="panel-log" /><TableTour campaignId="c1" kind="side" practice live userId="u1" role="GM" /></LayoutProvider>);
    const panel = container.querySelector('[data-tour="panel-log"]')!;
    panel.getBoundingClientRect = () => ({ top: 20, bottom: 60, left: 20, right: 60, width: 40, height: 40, x: 20, y: 20, toJSON: () => ({}) });
    let over: Element = panel;
    document.elementsFromPoint = () => [over];
    await screen.findByRole('dialog', { name: SIDE_LOG.title });
    const open = (is: boolean) => waitFor(() => expect(screen.queryByRole('button', { name: 'Done' }) !== null).toBe(is));
    await open(true);
    await waitFor(() => expect(document.querySelector('.outline-brand')).not.toBeNull());
    over = document.body;
    await waitFor(() => expect(document.querySelector('.outline-brand')).toBeNull());
    await open(!compact);
    over = panel;
    await open(true);
  });

  it('makes room on a small map for the creature’s sheet and the choice of a target, and points at the attack’s card', async () => {
    saveTour('c1', 'map', 1);
    const page = (children?: ReactNode) => <LayoutProvider compact><div data-tour="map" />{children}{tour()}</LayoutProvider>;
    const { rerender } = render(page());
    let over: Element = document.querySelector('[data-tour="map"]')!;
    at(over, 0, 0, 390, 844);
    document.elementsFromPoint = () => [over];
    await screen.findByRole('dialog', { name: 'The map' });
    const open = (is: boolean) => waitFor(() => expect(screen.queryByRole('button', { name: 'Fold the step away' }) !== null).toBe(is));
    await open(true);
    sized();
    rerender(page(<div data-stat-id="wolf" data-holds="block" />));
    at(document.querySelector('[data-stat-id]')!, 8, 250, 1008, 500);
    await open(false);
    rerender(page());
    await open(true);
    act(() => useTargets.setState({ choice: {} as TargetChoice }));
    await open(false);
    act(() => useTargets.setState({ choice: null }));
    await open(true);
    rerender(page(<div data-tour="combat-card attack-result" />));
    over = document.querySelector('[data-tour~="combat-card"]')!;
    at(over, 10, 500, 370, 200);
    await waitFor(() => expect(document.querySelector<HTMLElement>('.outline-brand')?.style.top).toBe('496px'));
    await open(true);
  });

  it('lets go of a target under a dialog, also where its own card stands over both', async () => {
    saveTour('c1', 'map', MAP_TOUR.findIndex((step) => step.id === 'initiative'));
    render(<><div data-tour="panel-initiative" /><div id="dialog" />{tour()}</>);
    const panel = document.querySelector('[data-tour="panel-initiative"]')!;
    at(panel, 90, 140, 380, 660);
    document.elementsFromPoint = () => [panel];
    const card = await screen.findByRole('dialog', { name: 'Initiative' });
    await waitFor(() => expect(document.querySelector('.outline-brand')).not.toBeNull());
    document.elementsFromPoint = () => [card, document.getElementById('dialog')!, panel];
    await waitFor(() => expect(document.querySelector('.outline-brand')).toBeNull());
  });

  it('folds its card on a small screen while the step’s own map tool is on', async () => {
    saveTour('c1', 'map', MAP_TOUR.findIndex((step) => step.id === 'measure'));
    const page = (on: boolean) => <LayoutProvider compact><button type="button" data-tour="measure" aria-pressed={on} />{tour()}</LayoutProvider>;
    const { rerender } = render(page(false));
    const button = document.querySelector('[data-tour="measure"]')!;
    at(button, 340, 200, 44, 44);
    document.elementsFromPoint = () => [button];
    await screen.findByRole('button', { name: 'Fold the step away' });
    rerender(page(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Fold the step away' })).toBeNull());
    rerender(page(false));
    await screen.findByRole('button', { name: 'Fold the step away' });
  });

  it('comes back to the step it was on after a reload', async () => {
    saveTour('c1', 'map', 0);
    render(tour());
    expect(await screen.findByRole('dialog', { name: 'On the map' })).toBeInTheDocument();
  });

  it('ends on Escape and forgets its place', async () => {
    render(tour());
    act(() => startTour());
    await screen.findByRole('dialog');
    // A target that is being chosen takes the key first.
    useTargets.setState({ choice: {} as TargetChoice });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    useTargets.setState({ choice: null });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(TOUR_KEY)).toBeNull();
  });

  it('ends on End tour, a named button, and marks the page only while it runs', async () => {
    render(tour());
    act(() => startTour());
    const end = await screen.findByRole('button', { name: 'End tour' });
    expect(document.body.hasAttribute('data-touring')).toBe(true);
    fireEvent.click(end);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.hasAttribute('data-touring')).toBe(false);
  });
});
