// Added for Mistwarden on 2026-12-26.
// ============================================
// /dev/stand-in: how a DM names a stand-in, and ends a forgotten session: the real Party roster, StandInDialog, sheet head
// and Session panel with made-up data. No server: nothing is saved.
//   ?view=party (default: the roster; right-click or long-press Cael for the menu) | window | heads | session
// ============================================

import { useState } from 'react';
import { CircleCheckBig, Footprints, MoreHorizontal, Shield, Zap } from 'lucide-react';
import { CampaignRole, CampaignStatus, type RosterMember } from '@/types';
import { api } from '@/services/api';
import { CampaignContext, useCampaign } from '@/contexts/CampaignContext';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useGameStore } from '@/stores/gameStore';
import CampaignRoster from '@/components/campaign/CampaignRoster';
import SessionControls from '@/components/campaign/SessionControls';
import StandInDialog from '@/components/campaign/StandInDialog';
import HeadName from '@/components/sheet-head/HeadName';
import HeadHitPoints from '@/components/sheet-head/HeadHitPoints';
import HeadFacts from '@/components/sheet-head/HeadFacts';
import HeadAbilities, { type HeadAbility, type HeadSave } from '@/components/sheet-head/HeadAbilities';
import IconButton from '@/components/ui/IconButton';
import { Table, noop, useWide } from './panelHarness';

const VIEW = new URLSearchParams(window.location.search).get('view') ?? 'party';

const person = (userId: string, userName: string, role: CampaignRole, characters: RosterMember['characters'] = []): RosterMember => ({
  userId, userName, userAvatar: null, role, joinedAt: '2026-12-01T00:00:00.000Z', characters,
});
const ROSTER: RosterMember[] = [
  person('dm', 'Arlo', CampaignRole.GM),
  person('p1', 'Ilse', CampaignRole.PLAYER, [{ id: 'char-aria', name: 'Aria', userId: 'p1', tokenImageUrl: null, gameSystem: 'FIFTH_EDITION' as never, hp: { current: 27, max: 31, temp: 0 }, icon: 'wizard' }]),
  person('p2', 'Tomas', CampaignRole.PLAYER, [{ id: 'char-borin', name: 'Borin', userId: 'p2', tokenImageUrl: null, gameSystem: 'FIFTH_EDITION' as never, hp: { current: 38, max: 44, temp: 0 }, icon: 'fighter' }]),
  person('p3', 'Mara', CampaignRole.PLAYER, [{ id: 'char-cael', name: 'Cael', userId: 'p3', tokenImageUrl: null, gameSystem: 'FIFTH_EDITION' as never, hp: { current: 19, max: 24, temp: 0 }, icon: 'cleric', standIn: VIEW === 'window' ? undefined : { name: 'Tomas', online: true } }]),
];
const MEMBERS = ROSTER.map((m) => ({ id: `m-${m.userId}`, userId: m.userId, campaignId: 'dev', role: m.role, characterIds: [], joinedAt: m.joinedAt, user: { id: m.userId, displayName: m.userName, avatarUrl: null } }));

(api as unknown as Record<string, unknown>).getCampaignCharacters = () => Promise.resolve({ roster: ROSTER });
useGameStore.getState().setOnlineUserIds(['dm', 'p1', 'p2']);

/** The harness's table with the roster's people as the campaign's members. */
function Seat({ children }: { children: React.ReactNode }) {
  const parent = useCampaign();
  return <CampaignContext.Provider value={{ ...parent, campaign: { ...parent.campaign!, memberships: MEMBERS } } as never}>{children}</CampaignContext.Provider>;
}

function Party() {
  const [choosing, setChoosing] = useState(VIEW === 'window');
  return (
    <>
      <CampaignRoster standIn={{ choose: () => setChoosing(true), takeBack: noop }} />
      {choosing && <StandInDialog characterName="Cael" ownerName="Mara" ownerId="p3" members={MEMBERS} onConfirm={() => setChoosing(false)} onCancel={() => setChoosing(false)} />}
    </>
  );
}

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const abilities: HeadAbility[] = ABILITIES.map((ability, i) => ({ ability, score: [14, 10, 14, 9, 16, 12][i]!, modifier: ['+2', '+0', '+2', '−1', '+3', '+1'][i]! }));
const saves: HeadSave[] = ABILITIES.map((ability, i) => ({ ability, bonus: ['+2', '+0', '+2', '−1', '+6', '+4'][i]!, proficient: i >= 4 }));

function Head({ note }: { note: string }) {
  return (
    <div data-sheet-head="" className="w-full max-w-96 rounded-2xl border border-float-edge bg-surface px-4 pt-3 pb-4">
      <HeadName name="Cael" identity={{ species: 'Human', classes: [{ name: 'Cleric', level: 3 }] } as never} note={note} buttons={<IconButton ghost size="hit" icon={MoreHorizontal} label="Sheet menu" />} />
      <HeadHitPoints current={19} max={24} />
      <HeadFacts facts={[
        { id: 'ac', figure: 16, word: 'AC', icon: <Shield className="size-3.5 shrink-0" aria-hidden="true" /> },
        { id: 'speed', figure: 30, word: 'Speed', icon: <Footprints className="size-3.5 shrink-0" aria-hidden="true" /> },
        { id: 'init', figure: '+0', word: 'Initiative', icon: <Zap className="size-3.5 shrink-0" aria-hidden="true" /> },
        { id: 'prof', figure: '+2', word: 'Prof.', icon: <CircleCheckBig className="size-3.5 shrink-0" aria-hidden="true" /> },
      ]} />
      <HeadAbilities quiet abilities={abilities} saves={saves} />
    </div>
  );
}

function Session() {
  const [hours, setHours] = useState(24);
  return <SessionControls forgotten={{ hours, onChange: setHours }} reopen={{ sessionNumber: 12, onPress: noop }} />;
}

export default function StandInDev() {
  const wide = useWide();
  return (
    <Table gm status={CampaignStatus.INACTIVE}>
      <Seat>
        <LayoutProvider compact={!wide} layout={wide ? undefined : 'phone'}>
          <main className="flex min-h-page flex-col items-start gap-6 bg-canvas p-4 text-ink">
            <h1 className="sr-only">Stand-in</h1>
            {VIEW === 'heads' ? (
              <>
                <Head note="You stand in for Mara, for this session." />
                <Head note="Tomas plays Cael for this session." />
              </>
            ) : (
              <div data-panel="" className="w-full max-w-96 rounded-2xl border border-float-edge bg-surface px-4 pt-2 pb-4">
                {VIEW === 'session' ? <Session /> : <Party />}
              </div>
            )}
          </main>
        </LayoutProvider>
      </Seat>
    </Table>
  );
}
