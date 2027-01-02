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
//   c=invite    state: (none) | results | chosen | many (twelve short names) | long | more | none | short | error | email | sending | link (one just made) | linklive (one made before) | linkfull (one used up) | linkwait (one account waits for approval) | linkheld (for one person, whose place is held) | linkgone (for one person, who declined) | linkclosed (the link creates no accounts)
//   c=overview  state: (none: four characters) | approval (level-ups need approval) | points (inspiration as points) | loading | error | empty
//   c=editmap   state: (none) | lit (dynamic lighting on) | travel (a hex map in miles)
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
/** The invitation link of c=invite: none but in the link states. */
const ONE = STATE === 'linkheld' || STATE === 'linkgone';
const LINK = { createdAt: '2027-01-01T10:00:00.000Z', expiresAt: '2027-01-08T10:00:00.000Z', maxUses: ONE ? 1 : 6, held: STATE === 'linkheld' ? 1 : 0, gone: STATE === 'linkgone' ? 1 : 0, uses: ONE ? 1 : STATE === 'linkfull' ? 6 : STATE === 'link' ? 0 : 2, joined: STATE === 'linkfull' ? 6 : STATE === 'link' || ONE ? 0 : 1 };
/** What the server draws for the sample address below (qrcode, 480 px, margin 2), so a camera reads it. */
const QR = 'data:image/png;base64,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3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3QkAcF33j/yotnliW55om1+1Ld+ibT61LW9qm7dsy5va5i3b8pa2edO2vKVt3rQtn2qbJ7blTW3zqW15om2e2JZfdAIAXHcCAFx3AgBcdwIAXHcCAFx3AgBcdwIAXHcCAFx3AgBcdwIAXPcn/H+xLW9qm7e0zZu25W/QNr+qbd6yLW9qmye25Rdty5va5olt+VTbvKltPrUt3+IEALjuBAC47gQAuO4EALjuBAC47gQAuO4EALjuBAC47gQAuO4EALjuBAC47k++TNt8alvetC2faptftS1PtM0TbfOrtuUtbfPEtrylbd7SNk9sy7fYlifa5i1t86u25Ym2eWJbftEJAHDdCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBwXfePvKhtntiWt7TNE9vyqbZ5YlueaJtvsS3fom2e2JYn2uYt2/JE23xqW75F27xpW75F2zyxLd+ibd6yLW9qm09ty7c4AQCuOwEArjsBAK47AQCuOwEArjsBAK47AQCuOwEArjsBAK47AQCu6/6RH9U2/N9ty7dom09tyxNt8y225Ym2eWJb/gZt8y225Ym2eWJbPtU2T2zLE23zq7blF50AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADX/Qn/T9vyqbZ5Ylu+Rdu8aVu+xbY80Tbfom0+tS1vapu3bMsTbfPEtvyibflV2/JE2/wNTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA604AgOu6f+SLtM2ntuVbtM2btuWJtvnUtjzRNk9sy7dom7dsy5va5i3b8kTbfItt+Ru0zZu25S1t8y225VucAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA13X/yIva5ltsyxNt85Zt+RZt86Zt+VTbPLEtT7TNE9vyqbZ507Z8qm3etC2fapsntuWJtvlV2/Kr2uZbbMsvOgEArjsBAK47AQCuOwEArjsBAK47AQCuOwEArjsBAK47AQCuOwEArvuTl23Lt2ibJ7blLW3zxLa8ZVve1DbfYlu+xba8ZVueaJtv0TZPbMu3aJu3tM0T2/JE2zyxLW9pm7/BCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3QkAcN2f/LC2eWJbnmibt2zLE23zxLZ8qm3etC2fapsn2uZN2/KpbXmibd6yLU9syxNt86lteVPbPLEtf4O2+Vu0zae25VucAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA1/3Jy9qG/9U2T2zLt9iWv0XbfGpb3rQtn2qbJ7blLW3zxLb8qm15om1+Vdt8alvetC2/6AQAuO4EALjuBAC47gQAuO4EALjuBAC47gQAuO4EALjuBAC47gQAuO5PXrYtv2pbflXbfIu2+dS2fJO2+RZt86ltedO2vKVtvkXbPLEtb9mWb9I2b9mWv8EJAHDdCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3Z+8rG3497blLdvyRNs8sS3fom3e0jZPbMsTbfOWtuF/bcuvapsntuVXtc2ntuVbnAAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANf9yZfZlr9B27xpWz7VNt+ibZ7Yljdty7fYFu5qmye25Vtsy7dom2/RNk9sy1tOAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA6/7kh7XNt9iWb9I2v2hb3rQtT7TNW7blV23Lr2qbT23Lt2gb/ltOAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDr/oT/pG35VNu8qW1+1bZ8i7Z5y7Z8i7Z5Ylue2JZPtc0T2/LEtnyqbb7JtnyqbZ7Ylifa5lPb8i1OAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA6/4EHtqWJ9rmU9vyTdrmU9vyRNv8qrbhv2VbvkXb/A1OAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA604AgOtOAIDrTgCA6/7kh20L/962PNE2b2mbJ7blW7TNr2qbt2zLE23zLbblibZ5Yls+tS3fpG0+tS1PtM3f4AQAuO4EALjuBAC47gQAuO4EALjuBAC47gQAuO4EALjuBAC47gQAuO5Pvkzb8O+1zae25U3b8qm2+Sbb8pa2eWJb3tI2b2mbJ7blibZ5Ylt+Uds8sS1PtM0T2/KL2uaJbXnLCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3QkAcN0JAHDdCQBw3QkAcF33jwAAV50AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANedAADXnQAA150AANf9HygjtOieiafmAAAAAElFTkSuQmCC';
stub.getInviteLink = async () => ({ link: STATE.startsWith('link') ? LINK : null, waiting: STATE === 'linkwait' ? 1 : 0, canCreateAccount: STATE !== 'linkclosed' });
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
const MAP = { id: 'm1', campaignId: CAMPAIGN_ID, name: STATE === 'travel' ? 'The Hollow Valley' : 'The Lantern Cellar', imageUrl: '/api/assets/maps/a1', baseLayerUrl: '/api/assets/maps/a1', spiritLayerUrl: null, width: 20, height: 14, gridSize: 70, gridType: STATE === 'travel' ? 'hexFlat' : 'square', feetPerSquare: STATE === 'travel' ? 1320 : 5, diagonalRule: 'flat', drawnBackground: null, lightingEnabled: STATE === 'lit', fogEnabled: true, globalIllumination: true, explorationEnabled: true } as never;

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
