// Added for Mistwarden on 2026-11-28.
/**
 * The guided tours' logic: how a step finds its target, opens what holds it
 * and falls back to a card in the middle; what a step asks for in and out
 * of the practice campaign; and where the tour's place is kept.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { useTableChrome } from '@/stores/tableChromeStore';
import {
  BUILD_TOUR, clearTour, FIGHT_TOUR, MAP_TOUR, loadDone, loadTour, NO_TARGET_HINT, NO_TOKEN_HINT, NOT_LIVE_HINT, pageDom, PLAYER_TOUR, revealStep, saveDone, saveTour, stepNote,
  TOUR_KEY, TOURS, type TourDom, type TourStep,
} from '../tourSteps';

/**
 * A page of anchors: each shown or not, open or not. Pressing one runs what
 * it does to the page, as a click would; the tours' toggles close what they
 * opened when pressed again.
 */
function fakePage(anchors: Record<string, { shown?: boolean; open?: boolean; onPress?: () => void }>) {
  const elements = new Map(Object.keys(anchors).map((name) => [name, { name, closest: () => null } as unknown as Element]));
  const pressed: string[] = [];
  const nameOf = (el: Element) => (el as unknown as { name: string }).name;
  const dom: TourDom = {
    find: (anchor) => (anchors[anchor] ? [elements.get(anchor)!] : []),
    shown: (el) => anchors[nameOf(el)].shown === true,
    open: (el) => anchors[nameOf(el)].open === true,
    press: (el) => { pressed.push(nameOf(el)); anchors[nameOf(el)].onPress?.(); },
    scrollIn: () => true,
    wait: async () => {},
  };
  return { dom, pressed, element: (name: string) => elements.get(name) };
}

const step = (targets: string[], openers?: string[]): TourStep => ({ id: 'x', title: 'X', body: 'X', targets, openers });

describe('finding a step’s target', () => {
  it('points at the first target on screen and presses nothing', async () => {
    const page = fakePage({ grid: { shown: false }, 'map-controls': { shown: true }, 'bar-map': { shown: true } });
    await expect(revealStep(step(['grid', 'map-controls'], ['bar-map']), page.dom)).resolves.toBe(page.element('map-controls'));
    expect(page.pressed).toEqual([]);
  });

  it('opens a closed tab first, on the desktop', async () => {
    const anchors: Parameters<typeof fakePage>[0] = {
      'panel-session': { shown: false },
      'show-session': { shown: false },
      'tab-session': { shown: true, onPress: () => { anchors['panel-session'].shown = true; } },
    };
    const page = fakePage(anchors);
    const found = await revealStep(step(['panel-session'], ['show-session', 'tab-session', 'bar-more', 'menu-session']), page.dom);
    expect(found).toBe(page.element('panel-session'));
    expect(page.pressed).toEqual(['tab-session']);
  });

  it('unfolds a folded column, then opens the tab in it', async () => {
    const anchors: Parameters<typeof fakePage>[0] = {
      'panel-dice': { shown: false },
      'tab-dice': { shown: false, onPress: () => { anchors['panel-dice'].shown = true; } },
      'show-session': { shown: true, onPress: () => { anchors['tab-dice'].shown = true; } },
    };
    const page = fakePage(anchors);
    await expect(revealStep(step(['panel-dice'], ['show-session', 'tab-dice', 'bar-dice']), page.dom)).resolves.toBe(page.element('panel-dice'));
    expect(page.pressed).toEqual(['show-session', 'tab-dice']);
  });

  it('scrolls the one thing to press in until the sheet around it stands still', async () => {
    const page = fakePage({ 'attack-shortbow': { shown: true } });
    let looks = 0;
    const dom: TourDom = { ...page.dom, scrollIn: () => (looks += 1) > 6, wait: async (ready) => { while (!ready()); } };
    await expect(revealStep({ targets: ['panel-sheet'], spot: { anchor: 'attack-shortbow' } } as Parameters<typeof revealStep>[0], dom)).resolves.toBe(page.element('attack-shortbow'));
    expect(looks).toBe(7);
  });

  it('goes through More on the compact layout, one row at a time', async () => {
    const anchors: Parameters<typeof fakePage>[0] = {
      'start-session': { shown: false },
      'bar-more': { shown: true, onPress: () => { anchors['menu-session'].shown = true; anchors['bar-more'].open = true; } },
      'menu-session': { shown: false, onPress: () => { anchors['start-session'].shown = true; } },
    };
    const page = fakePage(anchors);
    await expect(revealStep(step(['start-session'], ['show-session', 'tab-session', 'bar-more', 'menu-session']), page.dom)).resolves.toBe(page.element('start-session'));
    expect(page.pressed).toEqual(['bar-more', 'menu-session']);
  });

  it('starts from the deepest opener on screen: with More open, its row, not More again', async () => {
    const anchors: Parameters<typeof fakePage>[0] = {
      'start-session': { shown: false },
      'bar-more': { shown: true, open: true },
      'menu-session': { shown: true, onPress: () => { anchors['start-session'].shown = true; } },
    };
    const page = fakePage(anchors);
    await revealStep(step(['start-session'], ['bar-more', 'menu-session']), page.dom);
    expect(page.pressed).toEqual(['menu-session']);
  });

  it('never presses an opener that is already open, which would close it', async () => {
    const page = fakePage({ 'panel-initiative': { shown: false }, 'bar-initiative': { shown: true, open: true } });
    await expect(revealStep(step(['panel-initiative'], ['bar-initiative']), page.dom)).resolves.toBeNull();
    expect(page.pressed).toEqual([]);
  });

  it('falls back to the card in the middle when nothing can be found', async () => {
    const page = fakePage({ 'bar-map': { shown: false } });
    await expect(revealStep(step(['fog'], ['bar-map', 'map-controls', 'menu-tools']), page.dom)).resolves.toBeNull();
    expect(page.pressed).toEqual([]);
  });

  it('stops when an opener opens nothing, rather than pressing it again', async () => {
    const page = fakePage({ fog: { shown: false }, 'map-controls': { shown: true } });
    await expect(revealStep(step(['fog'], ['map-controls', 'menu-tools']), page.dom)).resolves.toBeNull();
    expect(page.pressed).toEqual(['map-controls']);
  });

  it('answers a step with no targets at once, without waiting', async () => {
    const page = fakePage({});
    let waited = false;
    page.dom.wait = async () => { waited = true; };
    await expect(revealStep(step([]), page.dom)).resolves.toBeNull();
    expect(waited).toBe(false);
  });

  it('folds or closes what lies over the map before a step about it, though its target is on screen', async () => {
    const page = fakePage({ 'fold-panel': { shown: true }, map: { shown: true } });
    await revealStep({ ...step(['map']), folds: true }, page.dom);
    expect(page.pressed).toEqual(['fold-panel']);
  });

  it('fits the map into the room left, after the fold and with nothing to fold', async () => {
    const page = fakePage({ 'fold-panel': { shown: true }, 'fit-map': { shown: true }, map: { shown: true } });
    await revealStep({ ...step(['map']), folds: true }, page.dom);
    expect(page.pressed).toEqual(['fold-panel', 'fit-map']);
    const open = fakePage({ 'fit-map': { shown: true }, map: { shown: true } });
    await revealStep({ ...step(['map']), folds: true }, open.dom);
    expect(open.pressed).toEqual(['fit-map']);
  });

  it('waits for the phone’s map tools, which come back only after the panel is gone', async () => {
    const page = fakePage({ 'fold-panel': { shown: true }, 'fit-map': { shown: true }, map: { shown: true } });
    const { find } = page.dom;
    let back = false;
    page.dom.find = (anchor) => (anchor === 'fit-map' && !back ? [] : find(anchor));
    page.dom.wait = async (ready) => {
      if (back) return;
      useTableChrome.setState({ mapCover: { ...useTableChrome.getState().mapCover } });
      expect(ready()).toBe(false);
      back = true;
      expect(ready()).toBe(true);
    };
    await revealStep({ ...step(['map']), folds: true }, page.dom);
    expect(page.pressed).toEqual(['fold-panel', 'fit-map']);
  });

  it('closes the card of a tool and the grid’s before every other step, not before one of their own', async () => {
    document.body.innerHTML = '<div data-rail-card=""><button data-tour="close-tools"></button><button data-tour="gm-fog"></button></div><button data-tour="grid" aria-expanded="true"></button><div data-tour="panel-log"></div>';
    const pressed: string[] = [];
    const dom: TourDom = { ...pageDom, shown: () => true, press: (el) => { pressed.push(el.getAttribute('data-tour')!); }, scrollIn: () => true, wait: async () => {} };
    await revealStep(step(['gm-fog']), dom);
    expect(pressed).toEqual(['grid']);
    await revealStep(step(['grid']), dom);
    expect(pressed).toEqual(['grid', 'close-tools']);
    pressed.length = 0;
    await revealStep(step(['panel-log']), dom);
    expect(pressed).toEqual(['close-tools', 'grid']);
    // The page itself carries the mark while such a card is open (MapRail): the panel over the map is not the step's own card for that.
    pressed.length = 0;
    document.body.innerHTML = '<div data-rail-card=""><button data-tour="close-tools"></button></div><button data-tour="fold-panel"></button><div data-tour="map"></div>';
    document.body.toggleAttribute('data-rail-card', true);
    await revealStep({ ...step(['map']), folds: true }, dom);
    document.body.removeAttribute('data-rail-card');
    expect(pressed).toEqual(['close-tools', 'fold-panel']);
    document.body.innerHTML = '';
  });

  it('presses a tool away once, also where the step opens a place on the sheet first', async () => {
    const page = fakePage({ 'close-tools': { shown: true }, rest: { shown: true }, 'panel-sheet': { shown: true } });
    await revealStep({ targets: ['rest', 'panel-sheet'], spot: { anchor: 'rest' } } as Parameters<typeof revealStep>[0], page.dom);
    expect(page.pressed).toEqual(['close-tools']);
  });

  it('folds nothing for a step about something else', async () => {
    const page = fakePage({ 'fold-panel': { shown: true }, 'panel-log': { shown: true } });
    await revealStep(step(['panel-log']), page.dom);
    expect(page.pressed).toEqual([]);
  });

  it('opens the sheet’s tab for the row a step asks for, and points at the sheet where it has no such row', async () => {
    const anchors: Parameters<typeof fakePage>[0] = {
      'panel-sheet': { shown: true },
      'sheet-tab-spells': { shown: true, onPress: () => { anchors['spell-burning-hands'].shown = true; } },
      'spell-burning-hands': { shown: false },
    };
    const cast = { ...step(['panel-sheet'], ['tab-sheet']), spot: { anchor: 'spell-burning-hands', openers: ['tab-sheet', 'sheet-tab-spells'] } };
    const page = fakePage(anchors);
    await expect(revealStep(cast, page.dom)).resolves.toBe(page.element('spell-burning-hands'));
    expect(page.pressed).toEqual(['sheet-tab-spells']);
    const without = fakePage({ 'panel-sheet': { shown: true } });
    await expect(revealStep(cast, without.dom)).resolves.toBe(without.element('panel-sheet'));
  });

  it('stops pressing once the tour has moved on', async () => {
    const page = fakePage({ panel: { shown: false }, tab: { shown: true } });
    await expect(revealStep(step(['panel'], ['tab']), page.dom, () => true)).resolves.toBeNull();
    expect(page.pressed).toEqual([]);
  });
});

describe('what a step asks for', () => {
  const outside = { practice: false, ownsToken: true, live: true, aims: true };

  it('only explains outside the practice campaign, in both tours', () => {
    for (const tour of [MAP_TOUR, BUILD_TOUR, PLAYER_TOUR]) {
      for (const each of tour) expect(stepNote(each, outside)).toBeNull();
    }
  });

  it('asks for the thing to be tried in the practice campaign', () => {
    const fog = BUILD_TOUR.find((s) => s.id === 'fog')!;
    expect(stepNote(fog, { ...outside, practice: true })).toEqual({ kind: 'task', text: fog.task });
  });

  it('says why a player without a token cannot move one, in any campaign', () => {
    const token = PLAYER_TOUR.find((s) => s.id === 'token')!;
    expect(stepNote(token, { ...outside, ownsToken: false })).toEqual({ kind: 'hint', text: NO_TOKEN_HINT });
    expect(stepNote(token, { practice: true, ownsToken: false, live: true, aims: true })).toEqual({ kind: 'hint', text: NO_TOKEN_HINT });
  });

  it('says a token waits for the session in the practice campaign, and asks for the move once it is live', () => {
    const token = PLAYER_TOUR.find((s) => s.id === 'token')!;
    expect(stepNote(token, { practice: true, ownsToken: true, live: false, aims: true })).toEqual({ kind: 'hint', text: NOT_LIVE_HINT });
    expect(stepNote(token, { practice: true, ownsToken: true, live: true, aims: true })?.kind).toBe('task');
  });

  it('says that no target is chosen where attacks stay at the table, in both tours', () => {
    for (const tour of [MAP_TOUR, PLAYER_TOUR]) {
      const target = tour.find((s) => s.id === 'target')!;
      expect(stepNote(target, { ...outside, practice: true, aims: false })).toEqual({ kind: 'hint', text: NO_TARGET_HINT });
      expect(stepNote(target, { ...outside, practice: true })).toEqual({ kind: 'task', text: target.task });
    }
  });

  it('covers what each tour promises', () => {
    expect(MAP_TOUR.map((s) => s.id)).toEqual(['intro', 'map', 'grid', 'measure', 'press', 'target', 'area', 'log', 'initiative', 'rest', 'display', 'end']);
    expect(BUILD_TOUR.map((s) => s.id)).toEqual(['intro', 'fog', 'walls', 'lights', 'tokens', 'assign', 'handouts', 'scenes', 'view', 'session', 'end']);
    expect(PLAYER_TOUR.map((s) => s.id)).toEqual(['intro', 'token', 'press', 'log', 'sheet', 'target', 'place-area', 'rest', 'turn', 'end']);
  });

  it('stays short', () => {
    expect(MAP_TOUR.length).toBeLessThanOrEqual(12);
    expect(BUILD_TOUR.length).toBeLessThanOrEqual(12);
    expect(PLAYER_TOUR.length).toBeLessThanOrEqual(10);
    expect(TOURS.fight.length).toBeLessThanOrEqual(6);
    expect(TOURS.side.length).toBeLessThanOrEqual(9);
  });

  it('writes its texts as the interface does: whole sentences, no dots in threes, semicolon or middle dot', () => {
    for (const step of Object.values(TOURS).flat()) {
      for (const text of [step.body, step.task, step.phone, ...Object.values(step.ways ?? {}).map((w) => w.task), NO_TARGET_HINT, NO_TOKEN_HINT, NOT_LIVE_HINT].filter((t): t is string => !!t)) {
        expect(text, `${step.id}: ${text}`).toMatch(/\.$/);
        expect(text, `${step.id}: ${text}`).not.toMatch(/\.\.\.|\u2026|\u22ef|;|\u00b7/);
      }
      expect(step.title).not.toMatch(/\.\.\.|\u2026|;|\u00b7/);
    }
  });

  it('has something to try in every way to play, at each step of the fight but the last, where one is kept', () => {
    for (const step of FIGHT_TOUR.slice(0, -1)) expect(Object.keys(step.ways!), step.id).toEqual(['digital', 'hybrid', 'table']);
    expect(FIGHT_TOUR[FIGHT_TOUR.length - 1].ways).toBeUndefined();
  });

  it('asks a player to press their token also while no session is live', () => {
    const press = PLAYER_TOUR.find((s) => s.id === 'press')!;
    expect(stepNote(press, { practice: true, ownsToken: true, live: false, aims: true })).toEqual({ kind: 'task', text: press.task });
    expect(stepNote(press, { practice: true, ownsToken: false, live: true, aims: true })).toEqual({ kind: 'hint', text: NO_TOKEN_HINT });
  });
});

describe('where the tour is kept', () => {
  afterEach(() => window.localStorage.clear());

  it('keeps the step on this device, for this campaign and this tour', () => {
    saveTour('c1', 'map', 4);
    expect(JSON.parse(window.localStorage.getItem(TOUR_KEY)!)).toEqual({ campaignId: 'c1', kind: 'map', step: 4 });
    expect(loadTour('c1', 'map')).toBe(4);
    expect(loadTour('c2', 'map')).toBeNull();
    expect(loadTour('c1', 'player')).toBeNull();
  });

  it('forgets it as the tour ends', () => {
    saveTour('c1', 'player', 2);
    clearTour();
    expect(window.localStorage.getItem(TOUR_KEY)).toBeNull();
    expect(loadTour('c1', 'player')).toBeNull();
  });

  it('ignores a place it cannot use: not JSON, past the last step, not a whole number', () => {
    window.localStorage.setItem(TOUR_KEY, '{not json');
    expect(loadTour('c1', 'map')).toBeNull();
    saveTour('c1', 'player', TOURS.player.length);
    expect(loadTour('c1', 'player')).toBeNull();
    window.localStorage.setItem(TOUR_KEY, JSON.stringify({ campaignId: 'c1', kind: 'map', step: 1.5 }));
    expect(loadTour('c1', 'map')).toBeNull();
  });

  it('remembers the finished tours of one campaign, each once, and reads past rubbish', () => {
    expect(loadDone('c1')).toEqual([]);
    saveDone('c1', 'fight');
    saveDone('c1', 'map');
    saveDone('c1', 'fight');
    expect(loadDone('c1')).toEqual(['fight', 'map']);
    expect(loadDone('c2')).toEqual([]);
    window.localStorage.setItem('mistwarden.tour-done:c1', '{');
    expect(loadDone('c1')).toEqual([]);
  });
});
