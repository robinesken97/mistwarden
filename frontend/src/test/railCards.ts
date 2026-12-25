// Reaching the map's rail cards in a test: the GM tools card and its tabs,
// and the segmented radio groups the cards are made of.
import { fireEvent, screen, within } from '@testing-library/react';

export type GmTab = 'Fog' | 'Walls' | 'Lights' | 'Terrain';

/** The GM tools card's tab list, or null while the card is away. */
export const gmTabs = () => screen.queryByRole('tablist', { name: 'DM tools' });

/** The GM tools card (while it is open). */
export const gmCard = () => screen.getByRole('region', { name: 'DM tools' });

/** Open the GM tools card if it is away (the rail's GM tools), then the tab ("Walls" also finds "Walls, 3"). */
export function openGmTab(tab: GmTab) {
  if (!gmTabs()) fireEvent.click(screen.getByRole('button', { name: 'DM tools' }));
  fireEvent.click(within(screen.getByRole('tablist', { name: 'DM tools' })).getByRole('tab', { name: new RegExp(`^${tab}(, \\d+)?$`) }));
}

/** The radio named `name` in the radio group named `group`, within `scope` (a card) where several cards have that group. */
export const radio = (group: string, name: string | RegExp, scope: HTMLElement = document.body) =>
  within(within(scope).getByRole('radiogroup', { name: group })).getByRole('radio', { name });

/** Press the radio named `name` in the group named `group`. */
export const choose = (group: string, name: string | RegExp, scope?: HTMLElement) => fireEvent.click(radio(group, name, scope));

/** Open a GM tab and press its mode: Walls' Tool grid (Draw … Brush), Fog's Reveal | Hide, Lights' Place | Select. */
export function gmMode(tab: GmTab, mode: string) {
  openGmTab(tab);
  choose(tab === 'Walls' ? 'Tool' : 'Mode', mode, gmCard());
}

/** The switch named `name` (a card's yes/no setting), within `scope`. */
export const switchOf = (name: string, scope: HTMLElement = document.body) => within(scope).getByRole('switch', { name });

/** Turn the switch named `name` on or off: it must be the other way first, as pressing a segment changed it. */
export function turn(name: string, on: boolean, scope?: HTMLElement) {
  const sw = switchOf(name, scope);
  if ((sw.getAttribute('aria-checked') === 'true') === on) throw new Error(`${name} is already ${on ? 'on' : 'off'}`);
  fireEvent.click(sw);
}

/** Open a card's "..." and press its row `name`. A row that asks stays open, renamed to its question, for the second press. */
export function pressMore(name: string, scope: HTMLElement = document.body) {
  fireEvent.click(within(scope).getByRole('button', { name: 'More' }));
  pressMenu(name);
}

/** Press the row `name` of the open menu. */
export const pressMenu = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }));
