// Added for Mistwarden on 2027-01-02.
// ============================================
// Dev only (/dev/chase): pictures of the chase before it is built, from the app's own parts and an invented chase in the server's shape
// (types/chase.ts). Nothing is sent. Names are SRD 5.1 or invented.
//   ?v=start        the DM's window "Start a chase"
//   ?v=turn         a turn with the track (the default), &track=b the list with distances in its place
//   ?v=way          something is in the way: the DM's card
//   ?player         the player's side; &v=way their check
//   ?many           eight hunters and three runners, the track's limit
// ============================================

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChevronDown, Ellipsis, EyeOff, Footprints, Flag, LogOut, Play, Rabbit, Search, Settings2, SkipForward, Swords, TriangleAlert, Undo2, type LucideIcon } from 'lucide-react';
import { TokenDisposition, TokenType, type Token } from '@/types';
import { isGmChase, type ChaseDistance, type ChaseForGm, type ChaseForPlayer, type ChaseParticipantForGm, type ChaseParticipantForPlayer } from '@/types/chase';
import type { MenuItem } from '@/components/ui/menu';
import type { TokenIcon } from '@/utils/tokenIcons';
import { Button, Modal } from '@/components/ui';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { Row, RowGroup } from '@/components/ui/Row';
import { PartsLine } from '@/components/ui/TermParts';
import TitleTile from '@/components/ui/TitleTile';
import UnitNumber from '@/components/ui/UnitNumber';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DcPart from '@/components/ui/DcPart';
import PromptCard from '@/components/ui/PromptCard';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import { Who } from '@/components/ui/FeedLine';
import { CAP, OnOff, SCENE_SEG, SettingsRow, SettingsSegRow } from '@/components/ui/SettingsBlocks';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import CombatantPicture, { tokenPictureEntry } from '@/components/campaign/CombatantPicture';
import { CheckPromptCard } from '@/components/campaign/combat/TableCards';
import { TableNotice, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import InitiativeTracker, { ACTIVE_ROW } from '@/components/campaign/InitiativeTracker';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import TurnLine from '@/components/campaign/TurnLine';
import { MORE_DOTS } from '@/components/campaign/npcEditor/shared';
import { WIDE_TAB_LOOKS, wideTabSubtitle } from '@/components/campaign/sessionTabs';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { cn } from '@/utils/cn';
import { PLAYER, Table, noop, token, useWide } from './panelHarness';
import { linePlaces, nearest, spread } from './chaseTrack';

const params = new URLSearchParams(window.location.search);
const VIEW = params.get('v') ?? 'turn';
const LIST = params.get('track') === 'b';
const MANY = params.has('many');

type Chase = ChaseForGm | ChaseForPlayer;
type Someone = Chase['participants'][number];

// ── The invented chase ──

/** Name, symbol, side, feet from the rearmost, Constitution modifier's sprints, sprints used. */
const CAST: Array<[string, TokenIcon, 'flees' | 'follows', number, number, number]> = [
  ['Maren', 'ranger', 'follows', 40, 4, 1],
  ['Bandit Captain', 'humanoid', 'flees', 85, 5, 2],
  ['Ilse', 'wizard', 'follows', 25, 3, 3],
  ['Bandit', 'person', 'flees', 60, 4, 1],
  ['Sir Cedric', 'paladin', 'follows', 0, 5, 1],
  ...(MANY ? [
    ['Corvin', 'rogue', 'follows', 40, 3, 0], ['Pell', 'bard', 'follows', 25, 3, 0], ['Tamsin', 'cleric', 'follows', 30, 3, 0],
    ['Aldric', 'fighter', 'follows', 40, 3, 0], ['Brown Bear', 'beast', 'follows', 35, 3, 0], ['Cultist', 'humanoid', 'flees', 65, 3, 0],
  ] as Array<[string, TokenIcon, 'flees' | 'follows', number, number, number]> : []),
];
const idOf = (name: string) => name.toLowerCase().replace(/ /g, '-');
const TOKENS: Token[] = CAST.map(([name, icon, side]) => token(idOf(name), name, side === 'flees' ? TokenType.NPC : TokenType.PLAYER, side === 'flees' ? TokenDisposition.HOSTILE : TokenDisposition.FRIENDLY, { icon } as Partial<Token>));
/** The player has lost sight of the bandit: it stays in the list, without a distance. */
const LOST = PLAYER ? 'bandit' : null;
const DISTANCES: ChaseDistance[] = CAST.filter((c) => c[2] === 'follows').flatMap((h) => CAST.filter((c) => c[2] === 'flees' && idOf(c[0]) !== LOST)
  .map((r) => ({ flees: idOf(r[0]), follows: idOf(h[0]), feet: r[3] - h[3] })));
const gmParticipants: ChaseParticipantForGm[] = CAST.map(([name, , side, , freeSprints, sprints], i) => ({
  id: idOf(name), tokenId: idOf(name), characterId: null, name, side, state: 'in', speed: { kind: 'walk', feet: 30 }, speeds: { walk: 30 },
  turn: { moved: 0, sprints: 0, lost: 0 }, freeSprints, sprints, exhaustion: 0, initiative: 20 - i,
}));
const seen: ChaseParticipantForPlayer[] = gmParticipants.map((p) => (p.id === 'maren' ? { ...p, tokenId: p.id, mine: true, feetLeft: 30, searched: undefined } : { id: p.id, side: p.side, name: p.name, state: p.state, tokenId: p.id }));
const CHASE: Chase = PLAYER
  ? { id: 'c', round: 2, currentId: 'maren', turnId: 't', distances: DISTANCES, participants: seen }
  : { id: 'c', round: 2, currentId: 'maren', turnId: 't', distances: DISTANCES, participants: gmParticipants, steps: [], tableId: 'town', over: false, owed: 0, stepsLeft: 5, undo: { what: 'Ilse: sprint', stepsLeft: 4 } };

// ── The card in the Initiative tab ──

const Ring = ({ id, active }: { id: string; active?: boolean }) => {
  const t = TOKENS.find((x) => x.id === id)!;
  return <CombatantPicture entry={tokenPictureEntry(t)} token={t} active={active} down={false} slot decorative />;
};
const sprintsLeft = (p: Someone) => (p.freeSprints === undefined ? null : Math.max(0, p.freeSprints - (p.sprints ?? 0)));
const sprintWords = (left: number) => (left === 0 ? 'No sprint left' : `${left} ${left === 1 ? 'sprint' : 'sprints'} left`);

/** A ring's 40 px and its neighbour's 4 px of air, as a share of the shortest lane (360 px wide). */
const GAP = 44 / 220;

/** The chase on one line: who flees above it, who follows under it with the feet to the nearest runner, the front at the right. */
function Track({ chase }: { chase: Chase }) {
  const places = linePlaces(chase.distances);
  const span = Math.max(...places.values()) || 1;
  const nameOf = (id: string) => chase.participants.find((p) => p.id === id)?.name ?? '';
  const quarry = chase.currentId ? nearest(chase.distances, chase.currentId) : undefined;
  const lane = (side: Someone['side']) => {
    const on = chase.participants.filter((p) => p.side === side && p.state === 'in' && places.has(p.id));
    const shares = spread(on.map((p) => places.get(p.id)! / span), GAP);
    return on.map((p, i) => ({ p, left: shares[i]! }));
  };
  const flees = lane('flees'), follows = lane('follows');
  const at = (id: string) => [...flees, ...follows].find((x) => x.p.id === id)!.left;
  return (
    <div data-chase-track="" className="[--turn-gap:var(--color-surface)]">
      <ul className="sr-only">{follows.map(({ p }) => { const n = nearest(chase.distances, p.id)!; return <li key={p.id}>{`${p.name}: ${n.feet} ft behind ${nameOf(n.flees)}.`}</li>; })}</ul>
      <div aria-hidden="true" className="grid grid-cols-[3.75rem_minmax(0,1fr)] items-center">
        <span className={cn('text-sm text-ink-muted', CAP)}>Flees</span>
        <div className="relative w-[calc(100%-2.5rem)] h-10">{flees.map(({ p, left }) => <span key={p.id} className="absolute top-0" style={{ left: `${left * 100}%` }}><Ring id={p.id} active={p.id === chase.currentId} /></span>)}</div>
        {/* The line: the stretch between the one whose turn it is and its nearest quarry in the turn's gold. */}
        <div className="relative col-start-2 my-3 w-[calc(100%-2.5rem)] h-0.5">
          <span className="absolute inset-y-0 left-0 -right-10 rounded-full bg-fill-on" />
          {quarry && <span className="absolute inset-y-0 translate-x-5 rounded-full bg-token-neutral" style={{ left: `${at(quarry.follows) * 100}%`, width: `${Math.max(0, at(quarry.flees) - at(quarry.follows)) * 100}%` }} />}
        </div>
        <span className={cn('col-start-1 h-10 content-center text-sm text-ink-muted')}><span className={cn('block', CAP)}>Follows</span></span>
        <div className="relative w-[calc(100%-2.5rem)] h-10">{follows.map(({ p, left }) => <span key={p.id} className="absolute top-0" style={{ left: `${left * 100}%` }}><Ring id={p.id} active={p.id === chase.currentId} /></span>)}</div>
        <div className="relative col-start-2 mt-3 w-[calc(100%-2.5rem)] h-2.5">
          {follows.map(({ p, left }) => (
            <span key={p.id} className="absolute top-0 flex w-10 justify-center" style={{ left: `${left * 100}%` }}>
              <span className={cn('whitespace-nowrap text-sm', p.id === chase.currentId ? 'font-semibold text-ink' : 'text-ink-secondary', CAP)}>{nearest(chase.distances, p.id)!.feet} ft</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Person({ p, chase }: { p: Someone; chase: Chase }) {
  const left = sprintsLeft(p);
  const near = nearest(chase.distances, p.id);
  const active = p.id === chase.currentId;
  const unseen = p.id === LOST;
  const parts = [...(unseen ? ['Out of sight'] : []), ...(p.speed?.feet ? [`Speed ${p.speed.feet} ft`] : []), ...(left === null ? [] : [sprintWords(left)])];
  const flees = p.side === 'flees';
  return (
    <div data-row-item="" className={cn(active && ACTIVE_ROW)}>
      <Row
        lead={<span className="block rounded-full"><Ring id={p.id} active={active} /></span>}
        title={p.name}
        line={parts.length > 0 ? <PartsLine spoken parts={parts} /> : undefined}
        trailing={LIST && near ? <span data-chase-distance="" title={`${near.feet} ft ${flees ? 'ahead of' : 'behind'} ${chase.participants.find((o) => o.id === (flees ? near.follows : near.flees))?.name}`} className={cn('w-14 text-center text-base font-semibold text-ink', CAP)}>{near.feet} ft</span> : undefined}
      />
    </div>
  );
}

const command = (id: string, icon: LucideIcon, label: string, extra: object = {}): MenuItem => ({ kind: 'command', id, icon, label, run: noop, ...extra } as MenuItem);
/** What is needed now and then, all behind the three dots. */
const MORE: MenuItem[] = [
  command('undo', Undo2, 'Undo', { note: 'Ilse: sprint.' }),
  command('feet', Footprints, 'Move fewer feet'),
  command('sight', EyeOff, 'Out of sight'),
  command('left', LogOut, 'Caught, escaped or gave up'),
  command('edit', Settings2, 'Edit the chase', { note: 'Distances, speeds and who takes part.' }),
  { kind: 'separator', id: 's' },
  command('fight', Swords, 'Back into the fight'),
  command('end', Flag, 'End the chase', { tone: 'danger' }),
];

function ChasePanel({ chase }: { chase: Chase }) {
  const gm = isGmChase(chase);
  const [moved, setMoved] = useState(false);
  const [sprinted, setSprinted] = useState(false);
  const now = chase.participants.find((p) => p.id === chase.currentId)!;
  const left = sprintsLeft(now) ?? 0;
  const feet = (now.speed?.feet ?? 0) * (sprinted ? 2 : 1) - (moved ? 30 : 0);
  const waits = VIEW === 'way';
  const main = feet > 0
    // What is in the way comes first: its card has the one main button then.
    ? <Button variant={waits ? 'soft' : 'soft-accent'} icon={Footprints} className="min-w-0" disabled={waits} onClick={() => setMoved(true)}>{`Move ${feet} ft`}</Button>
    : <Button variant="soft-accent" icon={SkipForward} className="min-w-0">End turn</Button>;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto scroll-py-u8 px-4 pt-6 pb-4">
        <div className="[&>.row-group:first-child>.group-head]:[--sub-above:1.5rem] [&_.group-note]:text-center">
          {!LIST && <RowGroup as="div" title="Chase" count={`Round ${chase.round}`}><Track chase={chase} /></RowGroup>}
          <RowGroup as="div" title={LIST ? 'Chase' : 'Turns'} count={LIST ? `Round ${chase.round}` : undefined} note="A sprint is a second move. With none left, each one asks for a Constitution check.">
            <div className="row-list row-list-note">
              {chase.participants.map((p) => <Person key={p.id} p={p} chase={chase} />)}
              {gm && <div data-row-item=""><button type="button" className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"><AddLine>Add someone</AddLine></button></div>}
            </div>
          </RowGroup>
        </div>
      </div>
      <div data-initiative-foot="" className="shrink-0 border-t border-hairline p-4">
        <TurnLine ring={<Ring id={now.id} active />}>{gm ? `${now.name}’s turn` : 'Your turn'}</TurnLine>
        <div className="flex flex-col gap-2">
          <div className={cn('grid gap-2', gm && 'grid-cols-[minmax(0,1fr)_2.75rem]')}>
            {main}
            {gm && (
              <ScenesMenu label="More" title="More" sheetLead={<TitleTile icon={Footprints} className="bg-fill-on" />} buttonClassName={cn(MORE_DOTS, 'bg-fill [&]:text-ink')} asPanel items={MORE}>
                <Ellipsis className="size-[1.125rem]" aria-hidden="true" />
              </ScenesMenu>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="soft" icon={Rabbit} className="min-w-0" disabled={sprinted || waits} title={left ? `${sprintWords(left)}.` : 'Asks for a DC 10 Constitution check.'} onClick={() => setSprinted(true)}>Sprint</Button>
            <Button variant="soft" icon={Search} className="min-w-0" disabled={sprinted || waits} title="Looks for who is out of sight.">Search</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── The window that starts it ──

function StartWindow() {
  const [flees, setFlees] = useState(() => new Set(['bandit-captain', 'bandit']));
  const [feet, setFeet] = useState<number | null>(40);
  const [table, setTable] = useState<'town' | 'wild' | 'none'>('town');
  return (
    <Modal open onClose={noop} title="Start a chase" icon={Footprints} size="sm" footer={<><Button variant="soft">Cancel</Button><Button variant="soft-accent" icon={Play} disabled={flees.size === 0 || flees.size === TOKENS.length}>Start</Button></>}>
      <div className="[&_.group-note]:text-center">
      <RowGroup as="div" title="Who flees" count={`${flees.size} of ${TOKENS.length}`} note="The others follow.">
        <div className="row-list row-list-note">
          {TOKENS.map((t) => (
            <Row key={t.id} lead={<Ring id={t.id} />} title={t.name}
              trailing={<OnOff label={`${t.name} flees`} checked={flees.has(t.id)} onChange={(on) => setFlees((was) => { const next = new Set(was); if (on) next.add(t.id); else next.delete(t.id); return next; })} />} />
          ))}
        </div>
      </RowGroup>
      <RowGroup as="div" title="The start">
        <div className="row-list">
          <SettingsRow label="Head start" hint="Measured on the map."><UnitNumber label="Head start in feet" unit="ft" value={feet} onChange={setFeet} /></SettingsRow>
          <SettingsSegRow label="What may get in the way">
            <ChoiceSegments label="What may get in the way" hideLabel className={SCENE_SEG} value={table} options={[['town', 'Town'], ['wild', 'Wild'], ['none', 'Nothing']]} onChange={setTable} />
          </SettingsSegRow>
        </div>
      </RowGroup>
      </div>
    </Modal>
  );
}

// ── Something in the way ──

const Athletics = SKILL_ICONS.athletics!;
const SKILL = cn('mr-1.5 inline-block size-4.5', ICON_ON_CAPS_18);

const ok = async () => ({ ok: true as const });
const SOCKET = { requestCheck: ok, answerCheck: ok, closeCheck: ok, on: noop, off: noop } as never;

function InTheWay() {
  return (
    <TableNotice>
      {PLAYER
        ? <CheckPromptCard atTable={false} socket={SOCKET} prompt={{ requestId: 'q', creatureId: 'maren', characterId: 'char-maren', tokenId: 'maren', name: 'Maren', check: { kind: 'skill', ability: 'str', skill: 'athletics' }, label: 'Strength (Athletics) Check', dc: 12 }} />
        : (
          <PromptCard
            title="In the way"
            icon={TriangleAlert}
            lead={<><Who>Maren</Who>: the alley ends at a garden wall.</>}
            note={<PartsLine spoken parts={[<DcPart key="dc" dc={12} symbols={18} />, <span key="s" className="whitespace-nowrap"><Athletics aria-hidden="true" className={SKILL} />Athletics</span>, <span key="f" className="whitespace-nowrap">Fail: 15 ft lost</span>]} />}
            secondary={{ label: 'Skip', onClick: noop }}
            primary={{ label: 'Ask Maren', onClick: noop }}
          />
        )}
    </TableNotice>
  );
}

// ── The panel's frame ──

/** The Initiative tab as the table draws it: 384 px beside the map, on a phone the whole width over the tab row (classes as in dev/Combat.tsx, Sheet). */
function Frame({ children }: { children: ReactNode }) {
  const wide = useWide();
  const look = WIDE_TAB_LOOKS.initiative;
  return (
    <LayoutProvider compact={!wide} layout={wide ? 'wide' : 'phone'}>
      <main className="h-dvh bg-canvas text-ink">
        <section data-chase-panel="" aria-label={look.label} className={wide ? 'flex h-full w-96 flex-col border-r border-hairline bg-surface' : 'fixed inset-x-0 top-0 bottom-[57px] mx-auto flex w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border-t border-float-edge bg-surface'}>
          <PanelHeader className="border-b border-hairline" icon={look.icon} title={look.label} subtitle={wideTabSubtitle('initiative', !PLAYER)}
            actions={<button type="button" aria-label="Fold panel" title="Fold panel" className="touch-hit inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-ink/18 text-ink-secondary hover:bg-ink/5 hover:text-ink"><ChevronDown className="size-4" aria-hidden="true" /></button>} />
          <div className={cn('relative min-h-0 flex-1', !wide && 'finger-controls')}>{children}</div>
        </section>
        {!wide && <div aria-hidden="true" className="fixed inset-x-0 bottom-0 h-[57px] border-t border-hairline bg-surface" />}
      </main>
    </LayoutProvider>
  );
}

const client = new QueryClient();

export default function ChaseDev() {
  return (
    <QueryClientProvider client={client}><Table tokens={TOKENS}>
      <Frame>{VIEW === 'start' ? <InitiativeTracker /> : <ChasePanel chase={CHASE} />}</Frame>
      {VIEW === 'start' && <StartWindow />}
      {VIEW === 'way' && <><TableNoticeHost /><InTheWay /></>}
    </Table></QueryClientProvider>
  );
}
