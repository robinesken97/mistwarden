// Added for Mistwarden on 2026-12-16.
// ============================================
// The GM's dialogs with sample data, for the five widths: a dev-only route
// (/dev/gm-dialogs, App.tsx, never in a production build). Each dialog is the
// real component, open; the requests it makes are answered here, nothing is
// sent. Query: ?c=<dialog> and ?state=<state>. The page sets data-ready on
// <body> once the state is drawn.
//   c=vibe      state: (none: the four default periods) | twelve (12 periods) | long (20 periods, long names) | error (the save is refused)
//   c=import    state: (none: drop area) | reading | preview | long | importing | done | report | error | refused
//   c=end       state: (none) | hour (exactly one hour) | long (a long number and a long session) | busy (ending)
//   c=invite    state: (none) | results | chosen | many (twelve short names) | long | more | none | short | error | email | sending | link (one just made) | linklive (one made before) | linkfull (one used up) | linkwait (one account waits for approval)
//   c=overview  state: (none: four characters) | approval (level-ups need approval) | points (inspiration as points) | loading | error | empty
//   c=editmap   state: (none) | lit (dynamic lighting on)
//   c=createmap state: (none: from a picture) | draw (a drawn map)
//   c=creatures state: (none: SRD creatures, favorites) | long | many (thirty creatures) | empty | admin (SRD not imported, may import) | user (not imported, may not) | error
// Names are invented.
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import api from '@/services/api';
import { queryKeys } from '@/hooks/queries';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import type { CampaignImportPreview, CampaignImportResult, CreatureTemplate, InvitableUser, VibePeriod } from '@/types';
import ConfigureVibeModal from '@/components/campaign/ConfigureVibeModal';
import CampaignImportDialog from '@/components/campaign/CampaignImportDialog';
import EndSessionModal from '@/components/campaign/EndSessionModal';
import InvitePlayerModal from '@/components/campaign/InvitePlayerModal';
import EditMapModal from '@/components/campaign/EditMapModal';
import CreateMapModal from '@/components/campaign/CreateMapModal';
import CreatureLibrary from '@/components/campaign/CreatureLibrary';
import GmCharacterOverviewModal from '@/components/campaign/GmCharacterOverviewModal';
import { WebSocketContext } from '@/contexts/WebSocketContext';

const QUERY = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const WHICH = QUERY.get('c') ?? 'vibe';
const STATE = QUERY.get('state') ?? '';
const noop = () => {};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ready = () => { document.body.dataset.ready = '1'; };

/** Presses what a state needs once the dialog has drawn: types into the first field, clicks a button by its text or label. */
async function type(selector: string, text: string) {
  for (let i = 0; i < 60 && !document.querySelector(selector); i++) await wait(50);
  const input = document.querySelector<HTMLInputElement>(selector);
  if (!input) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
async function press(name: string) {
  for (let i = 0; i < 60; i++) {
    const b = [...document.querySelectorAll<HTMLElement>('button,[role=radio],label')].find((e) => e.textContent?.trim() === name || e.getAttribute('aria-label') === name);
    if (b) { b.click(); return; }
    await wait(50);
  }
}

// ── Sample data ──────────────────────────────────────────

const CAMPAIGN_ID = 'dev';
const LONG_NAME = 'The Long Winter Campaign of the Seven Lantern Houses and Their Many Unreasonably Named Allies';

const hue = (n: number) => `#${((n * 2654435) & 0xffffff).toString(16).padStart(6, '0')}`;
const periods = (): VibePeriod[] => STATE === 'long' || STATE === 'twelve'
  ? Array.from({ length: STATE === 'twelve' ? 12 : 20 }, (_, i) => ({ name: i === 0 ? 'Twilight hour of the long and unreasonably named lantern watch' : `Period ${i + 1}`, hue: hue(i + 3), filter: `brightness(${(0.6 + (i % 8) * 0.1).toFixed(2)}) saturate(1.1) contrast(1.1) hue-rotate(${(i % 7) * 10 - 30}deg)`, audio: null, picture: i % 3 === 0 ? 'night' as const : 'day' as const, lightsDecide: i % 4 === 0 }))
  : [
    { name: 'dawn', hue: '#E8B4C8', filter: 'brightness(0.92) saturate(0.95) hue-rotate(-5deg)', audio: null, picture: 'day' },
    { name: 'day', hue: '#FFFFFF', filter: 'brightness(1.0) saturate(1.0)', audio: null, picture: 'day' },
    { name: 'dusk', hue: '#FF9966', filter: 'brightness(0.85) saturate(1.1)', audio: null, picture: 'day', lightsDecide: true },
    { name: 'night', hue: '#1A1A2E', filter: 'brightness(0.6) saturate(0.7) contrast(1.1)', audio: null, picture: 'night' },
  ];

const CAMPAIGN = {
  id: CAMPAIGN_ID, name: 'The Lantern Road', gameSystem: 'FIFTH_EDITION', ownerId: 'dm', userRole: 'GM', rules: {}, automation: {}, memberships: [],
  vibeSettings: { enabled: true, periods: periods() },
};
const CONTEXT = { campaign: CAMPAIGN, viewedMap: null, userRole: 'GM', refreshCampaign: async () => {}, trackEncumbrance: false, updateVibeSettings: noop } as never;

const preview = (): CampaignImportPreview => ({
  formatVersion: 1, exportedAt: '2026-12-01T18:30:00.000Z', exportedFrom: STATE === 'long' ? 'Mistwarden 1.2.0 on the Lantern Order Gaming Server' : 'Mistwarden 1.2.0',
  campaignName: STATE === 'long' ? LONG_NAME : 'The Lantern Road', gameSystem: 'FIFTH_EDITION',
  mapCount: STATE === 'long' ? 12480 : 14, tokenCount: STATE === 'long' ? 31250 : 96, creatureCount: STATE === 'long' ? 10250 : 38, tokenTemplateCount: STATE === 'long' ? 11200 : 7,
  assetCount: STATE === 'long' ? 54321 : 120, includesAudio: true, totalSizeBytes: STATE === 'long' ? 498 * 1024 * 1024 : 48 * 1024 * 1024,
});
const result = (): CampaignImportResult => ({
  campaignId: 'new', campaignName: STATE === 'report' ? LONG_NAME : 'The Lantern Road', mapCount: STATE === 'report' ? 12480 : 14, tokenCount: STATE === 'report' ? 31250 : 96,
  creatureCount: STATE === 'report' ? 10250 : 38, tokenTemplateCount: 7,
  skipped: STATE === 'report' ? [
    { kind: 'map', name: 'The abandoned watchtower above the three rivers, lower level', reason: 'The picture is missing from the archive.' },
    { kind: 'token', name: 'Wolf 3', reason: 'Its creature was not imported.' },
    { kind: 'asset', name: 'harbour-theme-long-name-of-a-file-that-keeps-going.ogg', reason: 'Audio is not part of this import.' },
  ] : [],
  warnings: STATE === 'report' ? ['Two tokens stood outside their map and were moved inside it.', 'A period name was shortened to fit the 50 character limit.'] : [],
});

const USERS: InvitableUser[] = [
  { id: 'u1', displayName: 'Ilse', avatarUrl: null }, { id: 'u2', displayName: 'Ilya', avatarUrl: null }, { id: 'u3', displayName: 'Ina', avatarUrl: null },
] as never;
const LONG_USERS: InvitableUser[] = [
  { id: 'l1', displayName: 'Isolde Ashwick-Thornbury of the Seven Lanterns and Other Places', avatarUrl: null },
  { id: 'l2', displayName: 'Ilsemarie_von_Lichtenstein_der_Dritte_aus_dem_Hause_der_Laternen', avatarUrl: null },
  ...Array.from({ length: 8 }, (_, i) => ({ id: `l${i + 3}`, displayName: `Ina the ${['Bold', 'Quiet', 'Late', 'Careful', 'Tall', 'Red', 'Grey', 'Kind'][i]}`, avatarUrl: null })),
] as never;

const creature = (id: string, name: string, cr: string, kind: string, source: string): CreatureTemplate => ({
  id, name, gameSystem: 'FIFTH_EDITION', source, challengeRating: cr, creatureType: kind, alignment: 'unaligned', imageUrl: null,
  statBlock: { name, armorClass: 13, hitPoints: 11, speed: '30 ft.', abilityScores: { str: 12, dex: 14, con: 11, int: 3, wis: 12, cha: 6 } },
  size: { width: 1, height: 1 }, disposition: 'HOSTILE', displayMode: 'FULL', createdById: null, campaignId: source === 'srd' ? null : CAMPAIGN_ID, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
}) as unknown as CreatureTemplate;
const NAMES = ['Wolf', 'Giant Spider', 'Skeleton', 'Zombie', 'Ghoul', 'Owlbear'];
const CREATURES = Array.from({ length: STATE === 'many' ? 30 : 6 }, (_, i) => creature(`c${i}`, STATE === 'long' && i === 0 ? 'Ashwick-Thornbury Lantern Warden of the Seven Houses (Elite)' : i < 6 ? NAMES[i] : `${NAMES[i % 6]} ${Math.floor(i / 6) + 1}`, ['1/4', '1', '1/4', '1/4', '1', '3'][i % 6], ['beast', 'beast', 'undead', 'undead', 'undead', 'monstrosity'][i % 6], 'srd'));

// ── The server: every request answered from the sample data (a dev page has no server) ──

const stub = api as unknown as Record<string, unknown>;
stub.updateVibeSettings = async (_id: string, settings: unknown) => {
  if (STATE === 'error') throw new Error('The server refused the times of day.');
  return { vibeSettings: settings, currentVibe: null };
};
stub.previewCampaignImport = async () => {
  // 'reading' never answers: the drop area's own reading state, after a file is chosen
  if (STATE === 'reading') return new Promise(() => {});
  if (STATE === 'refused') throw new Error('This file is not a Mistwarden campaign archive.');
  return preview();
};
stub.importCampaign = async () => {
  if (STATE === 'importing') return new Promise(() => {});
  if (STATE === 'error') throw new Error('The server ran out of room while importing the archive.');
  return result();
};
/** The invitation link of c=invite: none but in the three link states. */
const LINK = { createdAt: '2027-01-01T10:00:00.000Z', expiresAt: '2027-01-08T10:00:00.000Z', maxUses: 6, uses: STATE === 'linkfull' ? 6 : 2 };
const QR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h3v3H0zM5 0h3v3H5zM0 5h3v3H0zM4 4h1v1H4zM6 5h1v2H6z"/></svg>')}`;
stub.getInviteLink = async () => ({ link: STATE.startsWith('link') ? LINK : null, waiting: STATE === 'linkwait' ? 1 : 0 });
stub.createInviteLink = async () => ({ link: LINK, url: 'https://table.example/join#sample-token-of-the-dev-page-0123456789abcdefg', qrCode: QR });
stub.endInviteLink = async () => undefined;
stub.listInvitableUsers = async (_id: string, term: string) => {
  if (STATE === 'error') throw new Error('Failed to search for people to invite');
  if (STATE === 'none' || STATE === 'short') return { users: [], hasMore: false };
  if (STATE === 'many') return { users: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, displayName: ['Ilse', 'Ilya', 'Ina', 'Iris', 'Ivo', 'Ida', 'Ines', 'Ilka', 'Ivar', 'Ismael', 'Ilona', 'Isra'][i], avatarUrl: null })), hasMore: false };
  return { users: STATE === 'long' || STATE === 'more' ? LONG_USERS : USERS.filter((u) => u.displayName.toLowerCase().includes(term.toLowerCase())), hasMore: STATE === 'more' || STATE === 'long' };
};
stub.inviteUserToCampaign = async () => new Promise(() => {});
stub.listCreatures = async () => {
  if (STATE === 'error') throw new Error('x');
  const none = STATE === 'empty' || STATE === 'admin' || STATE === 'user';
  return { creatures: none ? [] : CREATURES, total: none ? 0 : CREATURES.length, importedSources: [], creatureKinds: ['beast', 'monstrosity', 'undead'] };
};
stub.getSeedStatus = async () => ({ srdCount: STATE === 'admin' || STATE === 'user' ? 0 : 300, customCount: 0, seedInProgress: false, canSeed: STATE === 'admin' });
stub.listCreatureFavorites = async () => ({ favoriteIds: STATE === 'empty' || STATE === 'admin' || STATE === 'user' ? [] : ['c0'], creatures: STATE === 'empty' || STATE === 'admin' || STATE === 'user' ? [] : [CREATURES[0]] });


// A map picture (an SVG of a flagged floor) for the Grid Preview, and the asset list answered empty.
const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000"><rect width="1400" height="1000" fill="#3a3a36"/>' + Array.from({ length: 20 }, (_, i) => `<path d="M${i * 70} 0V1000M0 ${i * 70}H1400" stroke="#8a8a80" stroke-width="2"/>`).join('') + '</svg>')}`;
stub.getAssetUrl = () => PICTURE;
stub.listAssets = async () => ({ assets: [], total: 0, page: 1, pageSize: 20 });
const MAP = { id: 'm1', campaignId: CAMPAIGN_ID, name: 'The Lantern Cellar', imageUrl: '/api/assets/maps/a1', baseLayerUrl: '/api/assets/maps/a1', spiritLayerUrl: null, width: 20, height: 14, gridSize: 70, gridType: 'square', feetPerSquare: 5, diagonalRule: 'flat', drawnBackground: null, lightingEnabled: STATE === 'lit', fogEnabled: true, globalIllumination: true, explorationEnabled: true } as never;

const hero = (id: string, name: string, owner: string, cls: string, hp: [number, number, number], die: string, over: Record<string, unknown> = {}) => ({
  id, name, campaignId: CAMPAIGN_ID, gameSystem: 'FIFTH_EDITION', tokenImageUrl: null, levelUpApproved: id === 'h2',
  owner: { id: `p-${id}`, displayName: owner, avatarUrl: null },
  data: {
    characterName: name, class: cls, level: 5, proficiencyBonus: 3, armorClass: 18, hp: { current: hp[0], maximum: hp[1], temporary: hp[2] },
    stats: { wisdom: { score: 14, modifier: 2 } }, skills: { perception: { proficient: true } },
    hitDice: [{ class: cls, die, maximum: 5, remaining: 4 }], conditions: [], ...over,
  },
});
const slots = (...pairs: [number, number][]) => ({ slots: Object.fromEntries(pairs.map(([total, expended], i) => [i + 1, { total, expended }])) });
const HEROES = [
  hero('h1', 'Maren', 'Jonas', 'Paladin', [38, 44, 5], 'd10', { conditions: ['Poisoned'], spellcasting: slots([4, 1], [2, 0]) }),
  hero('h2', 'Bram', 'Alex', 'Fighter', [0, 52, 0], 'd10', { inspiration: true }),
  hero('h3', 'Mira', 'Sam', 'Wizard', [9, 26, 0], 'd6', { spellcasting: slots([4, 3], [3, 1], [2, 0]) }),
  hero('h4', STATE === 'long' ? 'Ashwick-Thornbury of the Seven Lanterns' : 'Sil', 'Robin', 'Rogue', [31, 33, 0], 'd8'),
];
stub.getCampaignCharacterOverview = async () => {
  if (STATE === 'loading') return new Promise(() => {});
  if (STATE === 'error') throw new Error('x');
  return { characters: STATE === 'empty' ? [] : HEROES };
};
stub.updateCharacter = async (id: string, patch: { data: unknown }) => ({ character: { ...HEROES.find((h) => h.id === id)!, data: patch.data } });
stub.setCharacterLevelUpApproval = async (id: string, levelUpApproved: boolean) => ({ character: { ...HEROES.find((h) => h.id === id)!, levelUpApproved } });

function Overview() {
  useEffect(() => { void wait(1500).then(ready); }, []);
  return (
    <WebSocketContext.Provider value={{ socket: null } as never}>
      <GmCharacterOverviewModal open campaignId={CAMPAIGN_ID} requireLevelUpApproval={STATE === 'approval'} inspirationAsPoints={STATE === 'points'} onClose={noop} onOpenCharacter={noop} />
    </WebSocketContext.Provider>
  );
}

// ── The dialogs ──────────────────────────────────────────

function Vibe() {
  useEffect(() => {
    (async () => {
      if (STATE === 'error') { await wait(300); await press('Save Periods'); await wait(500); }
      await wait(300); ready();
    })();
  }, []);
  return <ConfigureVibeModal onClose={noop} />;
}

function Import() {
  useEffect(() => {
    (async () => {
      if (STATE) {
        for (let i = 0; i < 60 && !document.querySelector('input[type=file]'); i++) await wait(50);
        const input = document.querySelector<HTMLInputElement>('input[type=file]');
        if (input) {
          const files = new DataTransfer();
          files.items.add(new File(['not a zip'], 'lantern-road.mistwarden'));
          input.files = files.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await wait(500);
        if (['importing', 'done', 'report', 'error'].includes(STATE)) { await press('Import Campaign'); await wait(500); }
      }
      await wait(300); ready();
    })();
  }, []);
  return <CampaignImportDialog isOpen onClose={noop} />;
}

function End() {
  useEffect(() => { void wait(500).then(ready); }, []);
  const [started] = useState(() => new Date(Date.now() - (STATE === 'long' ? 1000 * 60 * 60 * 26 + 1000 * 60 * 17 : STATE === 'hour' ? 1000 * 60 * 60 : 1000 * 60 * 95)).toISOString());
  return <EndSessionModal session={{ id: 's', sessionNumber: STATE === 'long' ? 12480 : 7, startedAt: started }} onConfirm={async () => {}} onClose={noop} isSubmitting={STATE === 'busy'} />;
}

function Invite() {
  const queryClient = useQueryClient();
  useState(() => queryClient.setQueryData(queryKeys.serverConfig, { smtp: { configured: STATE === 'email' || STATE === 'chosen' || STATE === 'sending' } }));
  useEffect(() => {
    (async () => {
      const term = STATE === 'none' ? 'zz' : STATE === 'short' ? 'q' : 'il';
      if (['results', 'chosen', 'many', 'long', 'more', 'none', 'short', 'error', 'sending'].includes(STATE)) {
        await type('input[type=search]', term);
        await wait(1200);
      }
      if (STATE === 'link') { await wait(300); await press('New link'); await wait(300); }
      if (STATE === 'chosen' || STATE === 'sending') { await press('Ilya'); await wait(300); }
      if (STATE === 'sending') { await press('Invite'); await wait(300); }
      await wait(300); ready();
    })();
  }, []);
  return <InvitePlayerModal campaignId={CAMPAIGN_ID} onClose={noop} onSuccess={noop} />;
}

function Creatures() {
  useEffect(() => { void wait(1500).then(ready); }, []);
  return <CreatureLibrary isOpen onClose={noop} />;
}

function EditMap() {
  useEffect(() => { void wait(1500).then(ready); }, []);
  return <EditMapModal isOpen map={MAP} campaignId={CAMPAIGN_ID} onClose={noop} onUpdated={noop} />;
}

function CreateMap() {
  useEffect(() => { void wait(1500).then(ready); }, []);
  return <CreateMapModal isOpen campaignId={CAMPAIGN_ID} onClose={noop} onCreated={noop} start={STATE === 'draw' ? 'drawing' : 'picture'} />;
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <AuthContext.Provider value={{ user: { id: 'dm', displayName: 'Arlo' } } as never}>
      <CampaignContext.Provider value={CONTEXT}>{children}</CampaignContext.Provider>
    </AuthContext.Provider>
  );
}

export default function GmDialogs() {
  return (
    <Frame>
      {WHICH === 'editmap' ? <EditMap /> : WHICH === 'createmap' ? <CreateMap /> : WHICH === 'import' ? <Import /> : WHICH === 'end' ? <End /> : WHICH === 'invite' ? <Invite /> : WHICH === 'creatures' ? <Creatures /> : WHICH === 'overview' ? <Overview /> : <Vibe />}
    </Frame>
  );
}
