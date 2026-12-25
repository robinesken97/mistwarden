// Added for Mistwarden on 2026-12-16.
// ============================================
// /dev/table-dialogs: the dialogs and cards of the table with sample data, for
// the panel waves and ui-check: a dev-only route (App.tsx, never in a
// production build). Each is the real component; the requests it makes are
// answered here, nothing is saved. Query: ?c=<component>&state=<state>.
//   c=hp        state: (none) | current (has 5) | choice (keep or take) | long (long name, five-figure numbers, choice)
//   c=transfer  state: (none: 6 tokens) | all (every token chosen) | long (60 tokens, long names, four groups) | switching | modal (long, in the "Bring everyone here" dialog of PreparingBanner)
//   c=invite    state: (none) | empty | error | loading | long (12 characters, long names, all chosen) | many (30 characters) | processing
//   c=rows      CheckRows: chosen, not chosen, and both disabled (nothing in the dialogs is disabled yet)
//   c=cards     state: (none: two cards) | one | pinned (both pinned); the phone's sheet below 1024 px
//   c=strip     state: (none: the Mapmaker strip on a phone) | short (a phone on its side is the ?short size, not drawn here)
//   c=remove | leave | asset | paint | zip | rules | reset | handover | uvtt | campaign-import and the admin's: ListDialogs.tsx
// Names are invented or SRD 5.1.
// ============================================

import { useEffect, useState } from 'react';
import { api } from '@/services/api';
import { Modal } from '@/components/ui';
import { useGameStore } from '@/stores/gameStore';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { TokenDisposition, TokenLayer, TokenType, type CampaignMap, type CharacterSummary, type CampaignInvitation, type Token } from '@/types';
import TemporaryHpDialog from '@/components/campaign/TemporaryHpDialog';
import TokenTransferConfirmation from '@/components/campaign/TokenTransferConfirmation';
import InvitationModal from '@/components/campaign/InvitationModal';
import AskCheckDialog from '@/components/campaign/AskCheckDialog';
import StatBlockCards from '@/components/campaign/map/StatBlockCards';
import { useStatBlockCards } from '@/components/campaign/map/statCardSlots';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import PaintControls from '@/components/campaign/PaintControls';
import { DEFAULT_PAINT_SETTINGS } from '@/components/campaign/map/paint/usePaintSurface';
import { Page, Rail, Table, noop, token, useWide } from './panelHarness';
import { MapPin } from 'lucide-react';
import ListDialog, { LIST_DIALOGS } from './ListDialogs';

const QUERY = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const WHICH = QUERY.get('c') ?? 'hp';
const STATE = QUERY.get('state') ?? '';

/** Fills a text field the way typing does, then presses a button by its name, once the dialog has drawn. */
function useDrive(steps: Array<{ fill?: string; press?: string }>) {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const step of steps) {
        await new Promise((r) => setTimeout(r, 300));
        if (cancelled) return;
        if (step.fill !== undefined) {
          const input = document.querySelector<HTMLInputElement>('[role=dialog] input');
          if (!input) return;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, step.fill);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (step.press) {
          const all = [...document.querySelectorAll<HTMLElement>('button')];
          all.find((b) => b.textContent?.trim() === step.press || b.getAttribute('aria-label') === step.press)?.click();
        }
      }
    })();
    return () => { cancelled = true; };
  // The steps are fixed for the page's life.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function Hp() {
  const long = STATE === 'long';
  const has = STATE === 'current' || STATE === 'choice' || long;
  useDrive(STATE === 'choice' || long ? [{ fill: long ? '99999' : '8' }, { press: 'Grant' }] : []);
  return (
    <TemporaryHpDialog
      name={long ? 'Cael Ashwick-Thornbury of the Seven Lanterns' : 'Aria'}
      current={long ? 12345 : has ? 5 : 0}
      system="FIFTH_EDITION"
      onTake={noop}
      onClose={noop}
    />
  );
}

const names = ['Wolf', 'Giant Spider', 'Skeleton', 'Zombie', 'Ghoul', 'Dire Wolf', 'Owlbear', 'Gnoll', 'Harpy', 'Wight'];
const tokensOf = (long: boolean): Token[] => long
  // Four kinds in the long list too, so every group shows (the players are the first four).
  ? Array.from({ length: 60 }, (_, i) => token(`t${i}`, i % 5 === 0 ? `Cultist Archer of the Frozen Lantern Order ${i}` : `${names[i % names.length]} ${i}`, i < 4 ? TokenType.PLAYER : TokenType.NPC, i < 4 ? TokenDisposition.FRIENDLY : i % 4 === 0 ? TokenDisposition.NEUTRAL : i % 9 === 0 ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE, i % 7 === 0 ? { layer: TokenLayer.SPIRIT } : {}))
  : [
    token('aria', 'Aria', TokenType.PLAYER, TokenDisposition.FRIENDLY),
    token('borin', 'Borin', TokenType.PLAYER, TokenDisposition.FRIENDLY),
    token('ogre', 'Ogre', TokenType.NPC, TokenDisposition.HOSTILE),
    token('goblin', 'Goblin Boss', TokenType.NPC, TokenDisposition.HOSTILE),
    token('wisp', 'Wisp', TokenType.NPC, TokenDisposition.NEUTRAL, { layer: TokenLayer.SPIRIT }),
    token('crate', 'Supply crate', TokenType.OBJECT, TokenDisposition.NEUTRAL),
  ];
const MAP = (name: string) => ({ id: name, name }) as unknown as CampaignMap;

function Transfer() {
  useDrive(STATE === 'all' ? [{ press: 'Select all' }] : []);
  if (STATE === 'modal') {
    // The host in PreparingBanner: a Modal around the card.
    return (
      <Modal icon={MapPin} open onClose={noop} title="Bring everyone here" size="md">
        <TokenTransferConfirmation tokens={tokensOf(true)} fromMap={MAP('Lantern Road')} targetMap={MAP('Cellar')} onConfirm={noop} onCancel={noop} isSwitching={false} plain />
      </Modal>
    );
  }
  return (
    <Rail label={`Which tokens go along, state ${STATE || 'default'}`} height="h-[44rem]">
      <div className="absolute inset-0 overflow-y-auto p-4">
        <TokenTransferConfirmation tokens={tokensOf(STATE === 'long')} fromMap={MAP('Lantern Road')} targetMap={MAP(STATE === 'long' ? 'The abandoned watchtower above the three rivers' : 'Cellar')} onConfirm={noop} onCancel={noop} isSwitching={STATE === 'switching'} />
      </div>
    </Rail>
  );
}

const character = (id: string, name: string, gameSystem: string, image = false) =>
  ({ id, name, gameSystem, campaignId: null, tokenImageUrl: image ? 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="%23846"/></svg>' : null }) as unknown as CharacterSummary;
const CHARACTERS = [character('c1', 'Aria Moonshadow', 'FIFTH_EDITION', true), character('c2', 'Borin Stonehand', 'FIFTH_EDITION'), character('c3', 'Cael', 'FIFTH_EDITION')];
const MANY_CHARACTERS = Array.from({ length: 30 }, (_, i) => character(`m${i}`, `Wanderer ${i + 1}`, 'FIFTH_EDITION', i % 4 === 1));
const LONG_CHARACTERS = Array.from({ length: 12 }, (_, i) => character(`l${i}`, i % 3 === 0 ? `Cael Ashwick-Thornbury of the Seven Lanterns, Warden of the Salt Road ${i}` : `Wanderer ${i}`, 'FIFTH_EDITION', i % 4 === 1));

const stub = api as unknown as Record<string, unknown>;
stub.listCharacters = async () => {
  if (STATE === 'loading') return new Promise(() => {});
  if (STATE === 'error') throw new Error('The character list could not be loaded.');
  return { characters: STATE === 'empty' ? [] : STATE === 'long' ? LONG_CHARACTERS : STATE === 'many' ? MANY_CHARACTERS : CHARACTERS };
};
stub.acceptInvitation = () => new Promise(() => {});
const INVITATION = {
  id: 'i1', campaignId: 'dev', userId: 'u1', status: 'PENDING', createdAt: '2026-12-12T00:00:00.000Z', expiresAt: null,
  campaign: {
    id: 'dev', name: STATE === 'long' ? 'The Lantern Road and the Long Winter Beyond the Salt Marsh' : 'The Lantern Road',
    description: 'A practice campaign for the shared blocks. The party holds a ruined keep against whatever the road sends.',
    gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', gm: { displayName: STATE === 'long' ? 'Arlo Ashwick-Thornbury, Keeper of the Seven Lanterns' : 'Arlo' },
  },
} as unknown as CampaignInvitation;

function Invite() {
  useDrive(STATE === 'long' ? [{ press: 'Aria Moonshadow' }] : STATE === 'processing' ? [{ press: 'Accept' }] : []);
  // ?state=long: every character chosen.
  useEffect(() => {
    if (STATE !== 'long') return undefined;
    const t = window.setTimeout(() => document.querySelectorAll<HTMLInputElement>('[role=dialog] input[type=checkbox]').forEach((b) => { if (!b.checked) b.click(); }), 600);
    return () => window.clearTimeout(t);
  }, []);
  return <InvitationModal invitation={INVITATION} onClose={noop} onAccept={noop} onDecline={noop} />;
}

function Rows() {
  const [on, setOn] = useState([true, false, true, false]);
  const toggle = (i: number) => setOn((p) => p.map((v, k) => (k === i ? !v : v)));
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <p className="text-sm text-ink-muted">CheckRows: chosen, not chosen, disabled chosen, disabled not chosen</p>
      <div className="rounded-xl bg-surface p-4">
        <CheckList label="Sample rows">
          {['Chosen', 'Not chosen', 'Disabled, chosen', 'Disabled, not chosen'].map((t, i) => (
            <CheckRow key={t} checked={on[i]} onChange={() => toggle(i)} title={t} line={i > 1 ? 'Cannot be changed' : undefined} disabled={i > 1} />
          ))}
        </CheckList>
      </div>
    </section>
  );
}

const BLOCK = (name: string) => ({
  ac: 15, hpMax: 7, speed: '30 ft.', abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, skills: { stealth: 6 }, challengeRating: '1/4', name,
  actions: [{ name: 'Handaxe', description: 'Melee Weapon Attack: +3 to hit, reach 5 ft. Hit: 4 (1d6 + 1) slashing damage.' }],
}) as unknown as NonNullable<Token['statBlock']>;

function Cards() {
  const wide = useWide();
  useState(() => {
    const a = token('goblin', 'Goblin Boss', TokenType.NPC, TokenDisposition.HOSTILE, { statBlock: BLOCK('Goblin Boss') });
    const b = token('cultist', 'Cultist Archer of the Frozen Lantern Order', TokenType.NPC, TokenDisposition.HOSTILE, { statBlock: BLOCK('Cultist') });
    useGameStore.setState({ tokens: { [a.id]: a, [b.id]: b } });
    const pinned = STATE === 'pinned';
    useStatBlockCards.setState({
      slots: STATE === 'one' ? 1 : 2,
      cards: STATE === 'one' ? [{ tokenId: 'goblin', pinned: false, opened: 1 }] : [{ tokenId: 'goblin', pinned, opened: 1 }, { tokenId: 'cultist', pinned, opened: 2 }],
    });
    return null;
  });
  return (
    <section className="flex min-w-0 flex-col gap-2 min-[820px]:col-span-2">
      <p className="text-sm text-ink-muted">Stat block cards, {wide ? 'wide layout' : 'phone sheet'}, state {STATE || 'default'}</p>
      <div className="relative h-[44rem] overflow-hidden rounded-xl bg-[#14161b]">
        <StatBlockCards phone={!wide} place={{ top: 16, right: 16, bottom: 16 }} gameSystem={'FIFTH_EDITION' as never} onRoll={noop} />
      </div>
    </section>
  );
}

function Strip() {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <p className="text-sm text-ink-muted">Mapmaker strip, compact layout</p>
      <LayoutProvider compact layout="phone">
        <div className="relative flex h-[40rem] flex-col justify-end overflow-hidden rounded-xl bg-[#14161b]">
          <PaintControls strip settings={DEFAULT_PAINT_SETTINGS} onSettingsChange={noop} canUndo canRedo={false} onUndo={noop} onRedo={noop} unsaved onSave={noop} saving={false} onDownload={noop} onClose={noop} />
        </div>
      </LayoutProvider>
    </section>
  );
}

const INDEX: Array<[string, string]> = [
  ['hp', '?c=hp'], ['hp, has 5', '?c=hp&state=current'], ['hp, choice', '?c=hp&state=choice'], ['hp, long', '?c=hp&state=long'],
  ['transfer', '?c=transfer'], ['transfer, all', '?c=transfer&state=all'], ['transfer, long', '?c=transfer&state=long'], ['transfer, switching', '?c=transfer&state=switching'], ['transfer, in the dialog', '?c=transfer&state=modal'],
  ['invite', '?c=invite'], ['invite, empty', '?c=invite&state=empty'], ['invite, error', '?c=invite&state=error'], ['invite, loading', '?c=invite&state=loading'], ['invite, long', '?c=invite&state=long'], ['invite, processing', '?c=invite&state=processing'],
  ['invite, many', '?c=invite&state=many'], ['rows', '?c=rows'],
  ['ask for a check', '?c=check'],
  ['cards', '?c=cards'], ['cards, one', '?c=cards&state=one'], ['cards, pinned', '?c=cards&state=pinned'], ['strip', '?c=strip'],
];

export default function TableDialogs() {
  return (
    <Table>
      <Page title="Table dialogs (dev)">
        {WHICH === 'hp' && <Hp />}
        {WHICH === 'check' && <AskCheckDialog onClose={noop} />}
        {WHICH === 'transfer' && <Transfer />}
        {WHICH === 'invite' && <Invite />}
        {WHICH === 'rows' && <Rows />}
        {WHICH === 'cards' && <Cards />}
        {WHICH === 'strip' && <Strip />}
        {LIST_DIALOGS.includes(WHICH) && <ListDialog which={WHICH} />}
        {WHICH === 'index' && (
          <nav aria-label="States" className="text-sm text-ink-muted">
            <ul className="flex flex-col gap-1">{INDEX.map(([name, q]) => <li key={q}><a className="underline" href={`/dev/table-dialogs${q}`}>{name}</a></li>)}</ul>
          </nav>
        )}
      </Page>
    </Table>
  );
}
