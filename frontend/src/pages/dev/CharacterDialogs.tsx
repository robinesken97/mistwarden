// ============================================
// The character list's dialogs with sample data, for the five widths: a
// dev-only route (/dev/character-dialogs, App.tsx, never in a production
// build). Each dialog is the real component, open; the requests it makes are
// answered here, nothing is saved. Query: ?c=<dialog> and ?state=<state>.
//   c=assign   state: (none) | current | empty | error | loading | long | refused (long, and Assign fails) | nodm (Harbour of Glass without a DM)
//   c=delete   state: (none: no campaign) | active | inactive | error
//   c=new      state: (none) | campaign (from a campaign) | error
//   c=import   state: (none: drop area) | preview | conflict | notice | error; ?mode=template
//   c=stale    state: (none: carried changes and two conflicts) | nothing | picture | template
//   c=campaign state: (none: Create Campaign) | error
//   c=give    Bardic Inspiration, with the content of the approved head sketch (koepfe-icons, "Neu 2")
//   c=invitation  state: (none) | long (a long campaign name) | empty (no characters to bring)
// Names are invented.
// ============================================

import { useEffect } from 'react';
import api from '@/services/api';
import { RETIRED_GAME_SYSTEM } from '@/legacy/retiredGameSystem';
import type { Campaign, CharacterSummary } from '@/types';
import AssignCharacterModal from '@/components/character/AssignCharacterModal';
import DeleteCharacterModal from '@/components/character/DeleteCharacterModal';
import ImportCharacterModal from '@/components/character/ImportCharacterModal';
import NewCharacterModal from '@/components/character/NewCharacterModal';
import { StaleSaveDialog } from '@/components/character/StaleSaveDialog';
import CreateCampaignModal from '@/components/CreateCampaignModal';
import InvitationModal from '@/components/campaign/InvitationModal';
import GiveDie from '@/components/character-sheets/fifth-edition/components/GiveDie';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import { classPicture } from '@/utils/libraryRowContent';
import campaignService from '@/services/campaign.service';

const QUERY = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const WHICH = QUERY.get('c') ?? 'assign';
const STATE = QUERY.get('state') ?? '';
const TEMPLATE = QUERY.get('mode') === 'template';

// A campaign as the list returns it: the DM is the member with the GM role (every real campaign has one, the backend keeps the seat filled). Harbour of Glass has a DM and no description; ?state=nodm drops its DM, a case the backend does not produce.
const campaign = (id: string, name: string, gameSystem: string | null, status: string, description?: string, dm?: string) =>
  ({ id, name, gameSystem, status, description, memberships: dm ? [{ id: `m-${id}`, userId: `u-${id}`, campaignId: id, role: 'GM', characterIds: [], joinedAt: '', user: { id: `u-${id}`, displayName: dm } }] : [] }) as unknown as Campaign;
const CAMPAIGNS = [
  campaign('c1', 'The Lantern Road', 'FIFTH_EDITION', 'ACTIVE', 'A practice campaign for the shared blocks, with a long description that wraps onto a second line at the narrow widths.', 'Arlo'),
  campaign('c2', 'Harbour of Glass', 'FIFTH_EDITION', 'PREPARATION', undefined, 'Wren Ashdown'),
  campaign('c3', 'Salt and Ember', 'FANTASY_D20', 'ACTIVE', 'Another system.', 'Mirel Dawn'),
  campaign('c4', 'An Unusually Long Campaign Name That Has To Wrap Somewhere In The Row', 'FIFTH_EDITION', 'PAUSED', 'Short.', 'Thessaly Underbough-Marchbanks'),
];
const CHARACTER = { id: 'ch1', name: 'Aria Moonshadow', gameSystem: 'FIFTH_EDITION', tokenImageUrl: null } as unknown as CharacterSummary;

const FILE = (name: string, system: string | null) => JSON.stringify({ mistwardenVersion: '1.0', character: { name, gameSystem: system, data: { name, level: 3, class: 'Fighter' } } });

// The requests the dialogs make, answered with sample data (a dev page has no server).
const stub = api as unknown as Record<string, unknown>;
stub.listCampaigns = async () => {
  if (STATE === 'loading') return new Promise(() => {});
  if (STATE === 'error') throw new Error('The campaign list could not be loaded.');
  if (STATE === 'nodm') return { campaigns: CAMPAIGNS.map((c) => (c.id === 'c2' ? { ...c, memberships: [] } : c)) };
  return { campaigns: STATE === 'empty' ? [CAMPAIGNS[2]] : STATE === 'long' || STATE === 'refused' ? Array.from({ length: 12 }, (_, i) => ({ ...CAMPAIGNS[i % 2], id: `l${i}`, name: `${CAMPAIGNS[i % 2].name} ${i + 1}` })) : CAMPAIGNS };
};
stub.listCharacters = async () => ({ characters: STATE === 'empty' ? [] : [CHARACTER, { ...CHARACTER, id: 'ch2', name: 'Rowan Vale' }, { ...CHARACTER, id: 'ch3', name: 'Tamsin of the Long Road, Keeper of the Lantern Gate' }] });
(campaignService as unknown as Record<string, unknown>).createCampaign = async () => { throw new Error('The campaign could not be created.'); };
const member = (id: string, name: string) => ({ role: 'PLAYER', characters: [{ id, name, gameSystem: 'FIFTH_EDITION', tokenImageUrl: null }] });
stub.getCampaignCharacters = async () => ({ roster: [member('maren', 'Maren'), member('ysolde', 'Ysolde')] });
stub.getStarterSheet = async () => ({ data: {} });
stub.getCharacter = async () => ({ character: { data: { classes: [{ name: 'Wizard', level: 3 }, { name: 'Rogue', level: 1 }] } } });
stub.createCharacter = async () => { throw new Error('Character name is already taken.'); };

/** Gives the import dialog a file, as a drop would. */
function Import() {
  useEffect(() => {
    const text = STATE === 'error' ? '{}' : FILE(STATE === 'conflict' ? 'Aria Moonshadow' : 'Rowan Vale', STATE === 'notice' ? RETIRED_GAME_SYSTEM : 'FIFTH_EDITION');
    const t = window.setTimeout(() => {
      const input = document.getElementById('character-file-input') as HTMLInputElement | null;
      if (!input || !STATE) return;
      const files = new DataTransfer();
      files.items.add(new File([text], 'export.json', { type: 'application/json' }));
      input.files = files.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, 300);
    return () => window.clearTimeout(t);
  }, []);
  return <ImportCharacterModal onClose={() => {}} onImport={async () => {}} existingCharacterNames={['Aria Moonshadow']} mode={TEMPLATE ? 'template' : 'character'} />;
}

/** Bardic Inspiration's dialog. The focus the trap puts on the X is taken off again, so a picture shows the head as a click leaves it. */
function Give() {
  useEffect(() => {
    const t = window.setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 300);
    return () => window.clearTimeout(t);
  }, []);
  return <GiveDie campaignId="c1" selfId="me" name="Bardic Inspiration" die={6} uses={{ max: 3, used: 1 } as never} icon={<SymbolGlyph src={classPicture({ name: 'Bard' })!} />} onGive={async () => null} onClose={() => {}} />;
}

const SHEET = { identity: { name: 'Aria Moonshadow', level: 3 } } as never;
const STALE = {
  merged: SHEET,
  applied: STATE === 'nothing' || STATE === 'picture' ? [] : [
    { path: ['name'], mine: 'Aria Moonshadow the Bold' },
    { path: ['hitPoints', 'current'], mine: 12 },
    { path: ['notes'], mine: 'Met the ferryman at the lantern gate.' },
  ],
  conflicts: STATE === 'nothing' || STATE === 'picture' ? [] : [
    { path: ['armorClass'], mine: 16, theirs: 17 },
    { path: ['speed'], mine: '30 ft.', theirs: '35 ft.' },
  ],
};

export default function CharacterDialogs() {
  return <Dialog />;
}

function Dialog() {
  const noop = () => {};
  if (WHICH === 'delete') {
    const c = STATE === 'active' ? CAMPAIGNS[0] : STATE === 'inactive' ? CAMPAIGNS[1] : null;
    return <DeleteCharacterModal isOpen character={CHARACTER} campaign={c} onClose={noop} onConfirm={async () => { if (STATE === 'error') throw new Error('The server refused it.'); }} />;
  }
  if (WHICH === 'new') {
    return <NewCharacterModal isOpen onClose={noop} onSuccess={noop} campaign={STATE === 'campaign' ? CAMPAIGNS[0] : undefined} preselectedGameSystem={undefined} />;
  }
  if (WHICH === 'import') return <Import />;
  if (WHICH === 'give') return <Give />;
  if (WHICH === 'campaign') return <CreateCampaignModal isOpen onClose={noop} onSuccess={noop} />;
  if (WHICH === 'invitation') {
    const invitation = { id: 'i1', campaignId: 'c1', userId: 'u1', status: 'PENDING', createdAt: '', expiresAt: null, campaign: { ...CAMPAIGNS[0], name: STATE === 'long' ? CAMPAIGNS[3].name : CAMPAIGNS[0].name, gm: { displayName: 'Arlo' } } };
    return <InvitationModal invitation={invitation as never} onClose={noop} onAccept={noop} onDecline={noop} />;
  }
  if (WHICH === 'stale') {
    return <StaleSaveDialog result={STALE as never} withNewPicture={STATE === 'picture'} subject={STATE === 'template' ? 'template' : 'character'} onSave={noop} onKeepEditing={noop} />;
  }
  return <AssignCharacterModal isOpen character={CHARACTER} currentCampaign={STATE === 'current' ? CAMPAIGNS[1] : null} onClose={noop} onConfirm={async () => { if (STATE === 'refused') throw new Error('The server refused it.'); }} />;
}
