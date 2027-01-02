/**
 * The Scenes panel's copies: Duplicate… (always all three choices sent),
 * Save as template…, Use template, the search row's Create scene and the map file import, and the
 * Templates section. A copy of a scene and a scene from a template open to
 * prepare; a template's copy stays a template, never opened or made active.
 * The templates are a tab of their own beside the scenes.
 */

import { it, expect, vi, beforeEach, afterEach, describe } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AxiosAdapter, AxiosInstance, AxiosResponse } from 'axios';
import MapManager from '../MapManager';
import { api } from '@/services/api';

const h = vi.hoisted(() => ({
  preparing: null as string | null,
  mayChange: true,
  openToPrepare: vi.fn(),
  backToTable: vi.fn(),
  removeCampaignMap: vi.fn(),
  asked: vi.fn(),
  compact: false,
}));

vi.mock('framer-motion', () => {
  const MotionDiv = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useDragControls: () => ({ start: () => {} }),
    useReducedMotionConfig: () => false,
    useIsPresent: () => true,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', name: 'The Hollow Crown', currentMapId: 'village' },
    currentMap: { id: 'village', name: 'Village', tokens: [] },
    viewedMap: h.preparing ? { id: h.preparing, name: h.preparing, tokens: [] } : { id: 'village', name: 'Village', tokens: [] },
    isPreparing: h.preparing !== null,
    setCurrentMap: () => {},
    updateMap: () => {},
    showTableMap: () => {},
    openToPrepare: h.openToPrepare,
    backToTable: h.backToTable,
    mayChangeViewedMap: (change: unknown) => { h.asked(change); return Promise.resolve(h.mayChange); },
    upsertCampaignMap: () => {},
    removeCampaignMap: h.removeCampaignMap,
  }),
}));
vi.mock('@/contexts/LayoutContext', () => ({ useCompactLayout: () => h.compact, useTableLayout: () => (h.compact ? 'phone' : 'wide') }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/components/assets/AssetPicker', () => ({ default: () => null }));

const client = (api as unknown as { client: AxiosInstance }).client;
const map = (id: string, name: string) => ({ id, campaignId: 'campaign-1', name, imageUrl: '', width: 10, height: 10, gridSize: 50, tokens: [] });
const requests: string[] = [];
const bodies: { url: string; body: unknown }[] = [];
/** The copies made, which the list then holds as the server's would. */
const made: unknown[] = [];
const network: AxiosAdapter = (config) => {
  requests.push(`${config.method} ${config.url}`);
  const answer = (data: unknown) => Promise.resolve({ data, status: 200, statusText: '', headers: {}, config } as AxiosResponse);
  if (config.method === 'get' && config.url === '/api/campaigns/campaign-1/maps') {
    return answer({ maps: [map('village', 'Village'), map('crypt', 'Crypt'), { ...map('ambush', 'Ambush'), isTemplate: true }, ...made], folders: [] });
  }
  if (config.method === 'post') {
    bodies.push({ url: config.url ?? '', body: JSON.parse(String(config.data ?? '{}')) });
    const template = config.url?.endsWith('/save-as-template') || config.url?.includes('/ambush/duplicate');
    const copy = { ...map(`copy-${bodies.length}`, `Copy ${bodies.length}`), isTemplate: template };
    made.push(copy);
    return answer({ map: copy });
  }
  if (config.method === 'get') return answer({ map: map('village', 'Village') });
  return answer({ message: 'ok' });
};

let browserAdapter: typeof client.defaults.adapter;
beforeEach(() => {
  h.preparing = null;
  h.openToPrepare.mockReset().mockResolvedValue(true);
  h.compact = false;
  requests.length = 0;
  bodies.length = 0;
  made.length = 0;
  window.localStorage.clear();
  browserAdapter = client.defaults.adapter;
  client.defaults.adapter = network;
});
afterEach(() => {
  client.defaults.adapter = browserAdapter;
});

const card = async (name: string) => (await screen.findAllByText(name, { selector: '.row *' })).slice(-1)[0].closest('.row') as HTMLElement;
const menuRow = async (name: string, row: string) => {
  fireEvent.click(within(await card(name)).getByRole('button', { name: `More for ${name}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: row }));
};

describe('Duplicate scene', () => {
  it('starts as a full copy named "(copy)" and sends all three choices, then opens the copy to prepare', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    await menuRow('Crypt', 'Duplicate');
    const dialog = screen.getByRole('dialog', { name: 'Duplicate scene' });
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Crypt (copy)');
    for (const group of ['Tokens', 'Fog', 'Drawings']) {
      expect(within(within(dialog).getByRole('radiogroup', { name: group })).getByRole('radio', { name: 'Copy' })).toBeChecked();
    }
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Duplicate' })); });
    expect(bodies).toEqual([{ url: '/api/campaigns/campaign-1/maps/crypt/duplicate', body: { name: 'Crypt (copy)', tokens: true, fog: true, drawings: true } }]);
    expect(h.openToPrepare).toHaveBeenCalledWith('copy-1');
    expect(screen.queryByRole('dialog', { name: 'Duplicate scene' })).toBeNull();
  });

  it('sends false for each part left out, and the name as typed', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    await menuRow('Crypt', 'Duplicate');
    const dialog = screen.getByRole('dialog', { name: 'Duplicate scene' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' Crypt, flooded ' } });
    fireEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Tokens' })).getByRole('radio', { name: 'Leave out' }));
    fireEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Fog' })).getByRole('radio', { name: 'Reset' }));
    fireEvent.click(within(within(dialog).getByRole('radiogroup', { name: 'Drawings' })).getByRole('radio', { name: 'Leave out' }));
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Duplicate' })); });
    expect(bodies[0].body).toEqual({ name: 'Crypt, flooded', tokens: false, fog: false, drawings: false });
  });

  it('keeps a template\'s copy a template, in its list, and opens nothing', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Templates/ }));
    await menuRow('Ambush', 'Duplicate');
    const dialog = screen.getByRole('dialog', { name: 'Duplicate template' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Duplicate' })); });
    expect(bodies[0]).toEqual({ url: '/api/campaigns/campaign-1/maps/ambush/duplicate', body: { name: 'Ambush (copy)', tokens: true, fog: true, drawings: true } });
    expect(h.openToPrepare).not.toHaveBeenCalled();
    expect(within(screen.getByRole('tabpanel', { name: /^Templates/ })).getByText('Copy 1', { selector: '.row *' })).toBeInTheDocument();
  });
});

/** The Templates tab, its count in its pill. */
const templatesTab = () => screen.getByRole('tab', { name: /^Templates/ });

describe('Templates', () => {
  it('Save as template… keeps the scene\'s name, sends all three choices and shows the template on its tab', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    await waitFor(() => expect(templatesTab()).toHaveTextContent('Templates1'));
    expect(templatesTab()).toHaveAttribute('aria-selected', 'false');
    await menuRow('Crypt', 'Save as template');
    const dialog = screen.getByRole('dialog', { name: 'Save as template' });
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Crypt');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save as template' })); });
    expect(bodies[0]).toEqual({ url: '/api/campaigns/campaign-1/maps/crypt/save-as-template', body: { name: 'Crypt', tokens: true, fog: true, drawings: true } });
    expect(h.openToPrepare).not.toHaveBeenCalled();
    expect(templatesTab()).toHaveAttribute('aria-selected', 'true');
    const templates = screen.getByRole('tabpanel', { name: /^Templates/ });
    expect(within(templates).getByText('Copy 1', { selector: '.row *' })).toBeInTheDocument();
    expect(templatesTab()).toHaveTextContent('Templates2');
  });

  it('shows a template with Use template alone and no Show to players, and says it never reaches players', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Templates/ }));
    const ambush = await card('Ambush');
    expect(within(ambush).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Use template Ambush', 'More for Ambush']);
    expect(screen.getByText('Templates are never active and never reach players.')).toBeInTheDocument();
    // The scenes list holds no template.
    expect(screen.getByText('2 scenes')).toBeInTheDocument();
    expect(screen.queryByText('Village', { selector: '.row *' })).toBeNull();
  });

  it('Use template makes a fresh scene from it, sending no name, and opens it to prepare', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Templates/ }));
    const ambush = await card('Ambush');
    await act(async () => { fireEvent.click(within(ambush).getByRole('button', { name: 'Use template Ambush' })); });
    expect(bodies).toEqual([{ url: '/api/campaigns/campaign-1/maps/ambush/create-from-template', body: {} }]);
    expect(h.openToPrepare).toHaveBeenCalledWith('copy-1');
    expect(requests.filter((r) => r.startsWith('put'))).toEqual([]);
  });

  it('are one tap away, and the arrow keys move between the tabs', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    await card('Crypt');
    expect(screen.queryByText('Ambush', { selector: '.row *' })).toBeNull();
    const scenesTab = screen.getByRole('tab', { name: 'Scenes' });
    fireEvent.keyDown(scenesTab, { key: 'ArrowLeft' });
    expect(templatesTab()).toHaveAttribute('aria-selected', 'true');
    expect(templatesTab()).toHaveFocus();
    expect(await card('Ambush')).toBeInTheDocument();
    expect(screen.queryByText('Crypt', { selector: '.row *' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Scenes' }));
    expect(await card('Crypt')).toBeInTheDocument();
  });
});

describe('the search row', () => {
  it('has the folder toggle where Sort sits elsewhere, then New and Import', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    await card('Crypt');
    const field = screen.getByRole('searchbox', { name: 'Search scenes' });
    expect(field).toHaveClass('h-11');
    const row = field.closest('.flex')!;
    expect([...row.querySelectorAll('button:not([hidden])')].map((b) => b.getAttribute('aria-label'))).toEqual(['All scenes in one list', 'New scene']);
  });

  it('opens New scene at once with +, asking how to make the map, and starts the map file import at once', async () => {
    render(<MapManager isOpen onClose={() => {}} />);
    await card('Crypt');
    fireEvent.click(screen.getByRole('button', { name: 'New scene' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New scene' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create scene' });
    expect(within(dialog).getByRole('radiogroup', { name: 'How to make the map' })).toBeInTheDocument();

    const input = document.querySelector<HTMLInputElement>('input[type="file"][accept=".uvtt,.dd2vtt,.df2vtt"]')!;
    const picked = vi.spyOn(input, 'click').mockImplementation(() => {});
    // Create scene still stands open over the panel.
    fireEvent.click(within(dialog).getByRole('button', { name: /^Close/ }));
    fireEvent.click(screen.getByRole('button', { name: 'New scene', hidden: true }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Import map file \(\.uvtt\)/, hidden: true }));
    expect(picked).toHaveBeenCalledTimes(1);
  });
});
