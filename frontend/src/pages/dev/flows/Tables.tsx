// Flow 2: roll tables in Library > Options > Tables, and the loot they give (routes/campaignTables.ts, campaignLibraryTables.ts, loot/give).
import { useState } from 'react';
import { Coins, Dices, LibraryBig, MoreHorizontal, Package } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { Row, RowGroup } from '@/components/ui/Row';
import SheetRow from '@/components/sheet/SheetRow';
import { ListBody, ListGroup, RingSymbol, Value } from '@/components/common/ChangeList';
import SlideOver, { InPanelContext, PanelTabsContext, SlideOverHeader } from '@/components/ui/SlideOver';
import LibraryTabs from '@/components/campaign/LibraryTabs';
import { LibraryFilterRow, LibrarySearch } from '@/components/campaign/LibraryControls';
import { FilterSelect, SourceFilter } from '@/components/campaign/LibraryRow';
import { LibraryScroll } from '@/components/campaign/LibraryScroll';
import { LIST_SCROLL } from '@/components/campaign/panelList';
import { wideTabSubtitle } from '@/components/campaign/sessionTabs';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { CampaignContext } from '@/contexts/CampaignContext';
import { openLibrary } from '@/stores/tableChromeStore';
import { Footer, nothing, ring } from './kit';

const CATEGORIES = ['Species', 'Classes', 'Backgrounds', 'Feats', 'Conditions', 'Tables'];
const PARTY = ['Maren', 'Tovi', 'Ilsa', 'Bram'];
const CAMPAIGN = { campaign: { id: 'c1', name: 'Practice', gameSystem: 'FIFTH_EDITION', rules: {}, automation: {} }, viewedMap: null, userRole: 'GM', refreshCampaign: async () => {} } as never;
const TOTAL = 70;
const symbol = <Dices className="size-5" aria-hidden="true" />;

// A table's rows: the range in one column, the text, and what the row gives.
const ENTRIES = [
  ['01–40', 'A torn pouch.', '2d6 × 10 sp'],
  ['41–70', 'A healer’s satchel.', 'Potion of Healing, 2d6 × 10 gp'],
  ['71–90', 'Tools of a trade.', 'Thieves’ tools, rope'],
  ['91–00', 'A sealed strongbox.', '2 rolls on Lair hoard'],
] as const;
const OTHERS = [['Bandit pockets', 'd20', 8], ['Weather on the pass', 'd12', 12], ['Lair hoard', 'd100', 24]] as const;

function Panel({ state, onRoll }: { state: string; onRoll: () => void }) {
  const [open, setOpen] = useState(state !== 'closed');
  const [picks, setPicks] = useState([] as never);
  const own = state === 'own';
  return (
    <InPanelContext.Provider value>
      <PanelTabsContext.Provider value={{ title: 'Library', subtitle: wideTabSubtitle('library', true), icon: LibraryBig, tabs: <LibraryTabs isGM /> }}>
        <div className="mx-auto h-dvh w-full max-w-md overflow-hidden bg-paper-white">
        <SlideOver open onClose={nothing} side="left" className="flex max-w-md flex-col bg-paper-white">
          <SlideOverHeader icon={Dices} title="Tables" />
          <LibrarySearch
            noun="tables" value="" onChange={nothing}
            filters={(
              <LibraryFilterRow>
                <FilterSelect plain aria-label="Category" widest={['Backgrounds', 'Conditions']} short="Tables" value="Tables" onChange={nothing}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </FilterSelect>
                <SourceFilter scopes={['srd']} sources={['srd']} picks={picks} onPicks={setPicks as never} />
              </LibraryFilterRow>
            )}
          />
          <LibraryScroll className={LIST_SCROLL}>
            <RowGroup as="div" title="All tables" count={OTHERS.length + 1}>
              <SheetRow
                title="Roadside finds" symbol={symbol} parts={['d100', '4 rows']} open={open} onToggle={() => setOpen(!open)}
                details={{
                  source: own ? 'Your campaign' : 'The Ashen Road',
                  actions: (
                    <>
                      <ul aria-label="Rows">
                        {ENTRIES.map(([range, text, gives]) => (
                          <li key={range} data-row-item="">
                            <Row className="grid-cols-[3rem_minmax(0,1fr)_auto]! [&>.row-ring]:w-12" lead={<span className="text-sm font-bold whitespace-nowrap text-ink tabular-nums lining-nums">{range}</span>} title={<span className="font-normal">{text}</span>} line={gives} />
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex gap-2">
                        <Button type="button" variant="soft-accent" className="flex-1" onClick={onRoll}>Roll</Button>
                        <Button type="button" variant="soft" className="flex-1" onClick={onRoll}>Roll and tell</Button>
                        <Button type="button" variant="soft" aria-label={own ? 'Edit or delete' : 'Copy to my tables'}><MoreHorizontal aria-hidden="true" className="size-5" /></Button>
                      </div>
                    </>
                  ),
                }}
              />
              {OTHERS.map(([name, die, rows]) => <SheetRow key={name} title={name} symbol={symbol} parts={[die, `${rows} rows`]} open={false} onToggle={nothing} details={{ actions: null }} />)}
            </RowGroup>
          </LibraryScroll>
        </SlideOver>
        </div>
      </PanelTabsContext.Provider>
    </InPanelContext.Provider>
  );
}

function Result({ state, onClose }: { state: string; onClose: () => void }) {
  const [sharing, setSharing] = useState(PARTY);
  const [who, setWho] = useState<Record<string, string>>({ potion: 'Tovi', azurite: '' });
  const text = state === 'text';
  const each = sharing.length ? Math.floor(TOTAL / sharing.length) : 0;
  const rest = sharing.length ? TOTAL - each * sharing.length : 0;
  const whoSelect = (key: string, name: string) => (
    <Select aria-label={`Who gets ${name}`} value={who[key]} onChange={(e) => setWho({ ...who, [key]: e.target.value })} className={`${SELECT_BOX} w-32!`}>
      <option value="">Nobody</option>
      {PARTY.map((p) => <option key={p} value={p}>{p}</option>)}
    </Select>
  );
  return (
    <Modal open onClose={onClose} title={text ? 'Weather on the pass' : 'Roadside finds'} icon={Dices} size="sm" phoneSheet fitContent
      footer={<Footer cancel="Close" onCancel={onClose} primary={text ? 'Roll again' : 'Give'} off={!text && !sharing.length && !Object.values(who).some(Boolean)} />}>
      <ListBody lead={text ? 'd12 came up 7. Only you see it, “Roll and tell” posts it in the chat.' : 'd100 came up 54. Nothing is on a sheet until you press Give.'}>
        <RowGroup title="Rolled">
          <Row lead={<RingSymbol><Dices aria-hidden="true" /></RingSymbol>} title={text ? 'Sleet from the north.' : 'A healer’s satchel.'} line={text ? 'Weather on the pass' : '2d6 came up 7: 70 gp, a potion, 2 gems'} />
        </RowGroup>
        {!text && (
          <>
            <ListGroup name="Coins" note={rest ? `${TOTAL} gp does not divide, ${rest === 1 ? 'one gets' : `${rest} get`} 1 gp more.` : undefined}
              rows={PARTY.map((p) => {
                const i = sharing.indexOf(p);
                return { id: p, title: p, symbol: ring(p), bare: true, trailing: (
                  <div className="flex items-center gap-4">
                    <Value words>{i < 0 ? '0 gp' : `+${each + (i < rest ? 1 : 0)} gp`}</Value>
                    <OnOff label={`${p} shares the coins`} checked={i >= 0} onChange={() => setSharing(PARTY.filter((x) => (x === p ? i < 0 : sharing.includes(x))))} />
                  </div>
                ) };
              })} />
            <ListGroup name="Items" rows={[
              { id: 'potion', title: 'Potion of Healing', symbol: <Package className="size-5" aria-hidden="true" />, parts: ['× 1'], trailing: whoSelect('potion', 'Potion of Healing') },
              { id: 'azurite', title: 'Azurite', symbol: <Coins className="size-5" aria-hidden="true" />, parts: ['× 2', '10 gp each'], trailing: whoSelect('azurite', 'Azurite') },
            ]} />
          </>
        )}
      </ListBody>
    </Modal>
  );
}

export default function Tables({ state }: { state: string }) {
  const [result, setResult] = useState(state === 'result' || state === 'text');
  useState(() => openLibrary('options'));
  return (
    <CampaignContext.Provider value={CAMPAIGN}>
      <Panel state={state} onRoll={() => setResult(true)} />
      {result && <Result state={state} onClose={() => setResult(false)} />}
    </CampaignContext.Provider>
  );
}
