/**
 * What each session panel is: on every layout a tab panel named by its tab,
 * in the column, the dock or the top bar.
 */

import { it, expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';

const nothing = vi.hoisted(() => () => ({ default: () => null }));
let role = 'GM';
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: role }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('../log/LogPanel', nothing);
vi.mock('../InitiativeTracker', nothing);
vi.mock('../SessionControls', nothing);
vi.mock('../PersonalNotes', nothing);
vi.mock('../HandoutsPanel', nothing);

import SessionPanels from '../SessionPanels';
import { useGameStore } from '@/stores/gameStore';
import { LayoutProvider } from '@/contexts/LayoutContext';

const PANELS = ['log', 'initiative', 'notes', 'handouts', 'session'];

it('names each panel by its tab on the desktop', () => {
  const { container } = render(<SessionPanels />);
  const panels = Array.from(container.querySelectorAll('[role="tabpanel"]'));
  expect(panels.map((p) => p.getAttribute('aria-labelledby'))).toEqual(PANELS.map((tab) => `session-tab-${tab}`));
  expect(panels.every((p) => !p.hasAttribute('aria-label'))).toBe(true);
});

it('hides the panels not shown from a screen reader, and the shown one not', () => {
  const { container } = render(<SessionPanels />);
  const heard = () => Array.from(container.querySelectorAll('[role="tabpanel"]:not([aria-hidden])')).map((p) => p.id);
  for (const tab of ['notes', 'log'] as const) {
    act(() => useGameStore.getState().setSessionTab(tab));
    expect(heard()).toEqual([`session-tabpanel-${tab}`]);
  }
});

it.each(['PLAYER', 'SPECTATOR'])('draws a %s no Session panel', (who) => {
  role = who;
  const { container } = render(<SessionPanels />);
  expect(container.querySelectorAll('[role="tabpanel"]')).toHaveLength(PANELS.length - 1);
  expect(document.getElementById('session-tabpanel-session')).toBeNull();
  role = 'GM';
});

it('names each panel by its tab on the compact layout too, whose dock has the same tabs', () => {
  const { container } = render(<LayoutProvider compact><SessionPanels /></LayoutProvider>);
  const panels = Array.from(container.querySelectorAll('[role="tabpanel"]'));
  expect(panels.map((p) => p.getAttribute('aria-labelledby'))).toEqual(PANELS.map((tab) => `session-tab-${tab}`));
});

it('clips each panel to its box, so a panel taller than the compact sheet, shown or not, never makes the sheet scroll', () => {
  render(<LayoutProvider compact><SessionPanels /></LayoutProvider>);
  const panels = PANELS.map((tab) => document.getElementById(`session-tabpanel-${tab}`) as HTMLElement);
  for (const panel of panels) {
    const classes = panel.className.split(/\s+/);
    expect(classes, panel.id).toContain('absolute');
    // Exactly one: clipped (Log, Notes scroll inside) or scrolling as a whole (Initiative, Session).
    expect(classes.filter((c) => c === 'overflow-hidden' || c === 'overflow-y-auto'), panel.id).toHaveLength(1);
  }
});
