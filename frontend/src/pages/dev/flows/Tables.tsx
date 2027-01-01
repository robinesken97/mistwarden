// Dev only. Flow 2: roll tables in Library, Tables (components/campaign/RollTables.tsx) and the treasure they give (RollTableResult.tsx),
// the API answered here. The page opens the category, the row and the roll itself, as a DM would.
//   /dev/flows?f=tables&s=   open, closed, own, result, text, and beside the drawing: shared (a text the table heard), several (rolls on further tables),
//                            empty, delete, harm (what happens to creatures), harmed (after it was applied)
import { useEffect } from 'react';
import { LibraryBig } from 'lucide-react';
import LibraryTabs from '@/components/campaign/LibraryTabs';
import TablesLibrary from '@/components/campaign/TablesLibrary';
import { wideTabSubtitle } from '@/components/campaign/sessionTabs';
import { InPanelContext, PanelTabsContext } from '@/components/ui/SlideOver';
import { CampaignContext } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { openLibrary } from '@/stores/tableChromeStore';
import type { CampaignTable, LibraryTable, TableRoll, TableRow } from '@/types/rollTables';
import { nothing } from './kit';

const STATE = new URLSearchParams(window.location.search).get('s') ?? 'open';
const SOURCE = 'custom:ash';
const CAMPAIGN = { campaign: { id: 'dev-tables', name: 'Practice', gameSystem: 'FIFTH_EDITION', rules: {}, automation: {} }, viewedMap: null, userRole: 'GM', refreshCampaign: async () => {} } as never;

const ROWS: TableRow[] = [
  { from: 1, to: 40, text: 'A torn pouch.', gives: { coins: [{ dice: '2d6', times: 10, coin: 'sp' }] } },
  { from: 41, to: 70, text: 'A healer’s satchel.', gives: { items: [{ name: 'Potion of Healing' }], coins: [{ dice: '2d6', times: 10, coin: 'gp' }] } },
  { from: 71, to: 90, text: 'Tools of a trade.', gives: { items: [{ name: 'Thieves’ tools' }, { name: 'Rope' }] } },
  { from: 91, to: 100, text: 'A sealed strongbox.', gives: { rolls: [{ count: 2, libraryTable: { source: SOURCE, key: 'lair-hoard' } }] } },
];
const plain = (n: number): TableRow[] => Array.from({ length: n }, (_, i) => ({ from: i + 1, to: i + 1, text: `Sample line ${i + 1}.` }));
const table = (key: string, name: string, die: string, max: number, rows: TableRow[]): LibraryTable => ({ source: SOURCE, key, name, die, min: 1, max, rows });
const LIBRARY = [table('roadside-finds', 'Roadside finds', 'd100', 100, ROWS), table('bandit-pockets', 'Bandit pockets', 'd20', 20, plain(20)), table('weather', 'Weather on the pass', 'd12', 12, plain(12)), table('lair-hoard', 'Lair hoard', 'd100', 100, plain(100))];
const mine = STATE === 'own' || STATE === 'delete';
const OWN: CampaignTable[] = mine ? [{ id: 't1', name: 'Roadside finds', die: 'd100', min: 1, max: 100, rows: ROWS }] : [];

const FIND: TableRoll = {
  rollId: 'roll-1', steps: [{ tableName: 'Roadside finds', die: 'd100', roll: 54, result: 'A healer’s satchel.', dice: [], given: { coins: [{ coin: 'gp', amount: 70 }], items: [{ name: 'Potion of Healing', count: 1 }, { name: 'Azurite', count: 2, value: 10 }] } }],
  truncated: false, shared: false, coins: { gp: 70 }, items: [{ name: 'Potion of Healing', count: 1, itemId: 'potion' }, { name: 'Azurite', count: 2, value: 10 }],
};
const HOARD: TableRoll = {
  ...FIND, coins: { gp: 70, sp: 45 }, missing: [{ source: SOURCE, key: 'gone' }],
  rollId: 'roll-2', steps: [{ tableName: 'Roadside finds', die: 'd100', roll: 95, result: 'A sealed strongbox.' }, { ...FIND.steps[0], tableName: 'Lair hoard', roll: 12, result: 'Coins under a loose stone.' }, { tableName: 'Lair hoard', die: 'd100', roll: 71, result: '3 wolves asleep.', dice: [{ expression: '1d4', total: 3 }], given: { coins: [{ coin: 'sp', amount: 45 }] } }],
};
const WEATHER: TableRoll = { rollId: 'roll-3', steps: [{ tableName: 'Weather on the pass', die: 'd12', roll: 7, result: 'Sleet from the north.' }], truncated: false, shared: false };
const HARM: TableRoll = {
  rollId: 'roll-4', steps: [{ tableName: 'Roadside finds', die: 'd100', roll: 33, result: 'Spores burst from the wall.', dice: [], given: { damage: [{ amount: 7, type: 'poison' }], effects: [{ name: 'Spore Lung', conditions: ['poisoned'], rounds: 10 }] } }],
  truncated: false, shared: false, damage: [{ amount: 7, type: 'poison' }], effects: [{ name: 'Spore Lung', conditions: ['poisoned'], rounds: 10 }],
  ...(STATE === 'harmed' && { applied: [{ name: 'Maren', done: ['7 poison damage', 'Spore Lung'], problems: [] }, { name: 'Crate', done: [], problems: ['It keeps no hit points'] }] }),
};
const roll = async (share: boolean) => ({ ...(STATE === 'harm' || STATE === 'harmed' ? HARM : STATE === 'text' || STATE === 'shared' ? WEATHER : STATE === 'several' ? HOARD : FIND), shared: share });

// Dev only: the API answered from the sample data, so the page needs no server or sign-in.
Object.assign(api, {
  getCampaignSources: async () => ({ edition: '2014', sources: [{ tag: SOURCE, name: 'The Ashen Road', edition: '2014', builtIn: false, allowed: true, isDefault: true, importedAt: '', counts: {} }] }),
  getCampaignCharacters: async () => ({ roster: [{ userName: 'Ida', characters: ['Maren', 'Tovi', 'Ilsa', 'Bram'].map((name) => ({ id: name.toLowerCase(), name, gameSystem: 'FIFTH_EDITION' })) }] }),
  listCampaignTables: async () => OWN,
  listLibraryTables: async () => (STATE === 'empty' ? [] : LIBRARY.slice(mine ? 1 : 0).map(({ rows: _rows, ...head }) => head)),
  getLibraryTable: async (_id: string, { key }: { key: string }) => LIBRARY.find((t) => t.key === key)!,
  rollCampaignTable: async (_id: string, _table: string, share = false) => roll(share),
  rollLibraryTable: async (_id: string, _ref: object, share = false) => roll(share),
  copyLibraryTable: async () => LIBRARY[0],
  deleteCampaignTable: async () => undefined,
  applyTableResult: async () => [{ name: 'Maren', done: ['7 poison damage', 'Spore Lung'], problems: [] }],
  giveLoot: async () => ({ characterIds: [] }),
});

const button = (words: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLElement>('button, [role=option], [role=menuitem]')].find((b) => b.textContent?.trim() === words || b.getAttribute('aria-label') === words);
const TITLE = STATE === 'text' || STATE === 'shared' ? 'Weather on the pass' : 'Roadside finds';
/** What is pressed to come to the state, in order. */
const PRESSES = [
  ...(STATE === 'closed' || STATE === 'empty' ? [] : [TITLE]),
  ...(['result', 'text', 'several', 'harm', 'harmed'].includes(STATE) ? ['Roll'] : STATE === 'shared' ? ['Roll and tell'] : STATE === 'delete' ? ['More for Roadside finds', 'Delete'] : []),
];

export default function Tables() {
  useEffect(() => {
    openLibrary('tables');
    const left = [...PRESSES];
    const timer = setInterval(() => {
      const next = left.length ? button(left[0]) : undefined;
      if (next) { next.click(); left.shift(); }
      if (left.length === 0) clearInterval(timer);
    }, 60);
    return () => clearInterval(timer);
  }, []);
  return (
    <CampaignContext.Provider value={CAMPAIGN}>
      <InPanelContext.Provider value>
        <PanelTabsContext.Provider value={{ title: 'Library', subtitle: wideTabSubtitle('library', true), icon: LibraryBig, tabs: <LibraryTabs isGM /> }}>
          <div className="mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden bg-paper-white">
            <TablesLibrary isOpen onClose={nothing} />
          </div>
        </PanelTabsContext.Provider>
      </InPanelContext.Provider>
    </CampaignContext.Provider>
  );
}
