// Added for Mistwarden on 2026-12-23.
// /dev/sheet: the new sheet (components/sheet) with sample characters. ?only=aldric,fighter,level1,down,long
// &press=Use Healer's Kit on someone presses what has that name once the row is open, several one after another (&press=More for Club&press=Change curse).
// &w=384&h=772&tab=spells&open=Fireball&theme=<id>. &compact draws the menus as the phone's sheets. Each 5d slice adds its samples in ./sheet (part.ts), not here.
// &wide is the play page's form from 1000 px. &dm looks as the DM of a campaign. Without a sheet (&only=none): &window shows the Lasting change window, &offer=greaterRestoration|removeCurse the card after that spell.

import type { ComponentProps } from 'react';
import { recordRiderUses, type RiderSpend } from '@/utils/sheetMechanics';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useEffect, useState } from 'react';
import Sheet from '@/components/sheet/Sheet';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import LastingOffers, { type LastingSocket } from '@/components/campaign/LastingOffers';
import LastingChangeDialog from '@/components/campaign/LastingChangeDialog';
import type { LastingOffer } from '@/types/effects';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { applyThemeColors, getThemeById } from '@/themes';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import { EFFECTS, fromParts, paladin, PARTS, sheet } from './sheet/aldric';
import { DEV_LIVE } from './sheet/live';
import type { DevCase } from './sheet/part';

const LIVE = { ...DEV_LIVE, ...fromParts('live') };

const Q = new URLSearchParams(window.location.search);

/** The uses a switch saves are written back, as the server would: with real dice a smite shows its slot as spent. */
function Case({ character, ...props }: Omit<ComponentProps<typeof Sheet>, 'onRoll'>) {
  const [now, setNow] = useState(character);
  const recordRiders = async (uses: readonly RiderSpend[]) => { setNow((c) => ({ ...c, data: recordRiderUses(c.data as FifthEditionCharacterData, [...uses]) })); return true; };
  return <Sheet character={now} onRoll={() => {}} rollWithDie={() => {}} live={{ ...LIVE, recordRiders }} wide={Q.has('wide')} {...props} />;
}

const WIDTH = Number(Q.get('w')) || 384;
const HEIGHT = Number(Q.get('h')) || 772;
const ONLY = Q.get('only')?.split(',');
const DM = Q.has('dm');
const OFFER = Q.get('offer') as LastingOffer['by'] | null;
const theme = getThemeById(Q.get('theme') ?? '');
if (theme) applyThemeColors(theme.colors);

// A socket that takes every turn mark, so the turn line stands as a player's in a fight, and every use of a feature. A heal
// without a target (Stillness of Mind) is asked back, so that the question can be seen.
const OFFERS: LastingSocket = {
  onLastingOffer: (show) => show({ characterId: 'aldric', eventId: 'cast', name: 'Aldric', by: OFFER!, changes: [
    { id: 'a', ids: ['a'], name: 'Strength reduced by 4', source: 'Shadow', kind: 'scoreLower', ability: 'str', amount: 4 },
    { id: 'b', ids: ['b'], name: 'Curse of the Mummy', source: 'Mummy lord', kind: 'curse' },
  ] }),
  onLastingClosed: () => {}, off: () => {}, emitLastingEnd: async () => ({ ok: true, ended: [] }),
};
const FAKE_SOCKET = { socket: {
  on: () => {}, off: () => {}, isConnected: () => true, setEconomy: async () => ({ ok: true }),
  takeStandardAction: async () => ({ ok: true, spent: true, economy: { action: true, bonus: false, reaction: false, movementFt: 0 } }), rollStealth: async ({ tokenId }: { tokenId: string }) => ({ ok: true, tokenId, total: 17, rollId: 'r' }), clearStealth: async () => ({ ok: true }),
  askThrow: async () => ({ ok: true, expression: '1d20+3' }), emitEffectDispel: async () => ({ ok: true, ended: true }),
  turnUndead: async () => ({ ok: true }),
  healByFeature: async ({ targets, anyway }: { targets?: unknown; anyway?: true }) => (targets || anyway ? { ok: true, total: 5, healed: [] } : { ok: false, ask: 'cures', error: 'Nothing to be seen makes the character charmed or frightened' }),
}, status: 'connected' } as unknown as React.ContextType<typeof WebSocketContext>;

const score = (value: number) => ({ score: value, modifier: Math.floor((value - 10) / 2) });
// A Brown Bear's own numbers, as the server would work them out of the sheet's `hp.form`.
const BEAR_ABILITIES = { str: score(19), dex: score(10), con: score(16), int: score(9), wis: score(12), cha: score(16) };
const BEAR = {
  abilities: BEAR_ABILITIES,
  ac: 11, speeds: { walk: 40 },
  attacks: [{ name: 'Bite', attackBonus: 6, damageRoll: '1d8+4', damageType: 'piercing', range: 5 }, { name: 'Claws', attackBonus: 6, damageRoll: '2d6+4', damageType: 'slashing', range: 5 }], keepsProficiencies: true, printed: {},
  skills: Object.fromEntries(FIFTH_EDITION_SKILLS.map((skill) => [skill.key, { bonus: BEAR_ABILITIES[skill.ability].modifier, proficient: false }])),
  // The paladin keeps his Wisdom and Charisma saves in the bear.
  saves: Object.fromEntries(Object.entries(BEAR_ABILITIES).map(([a, s]) => [a, a === 'wis' || a === 'cha' ? { bonus: s.modifier + 3, proficient: true } : { bonus: s.modifier, proficient: false }])),
} as unknown as NonNullable<DevCase['props']>['form'];

const CASES: DevCase[] = [
  { id: 'aldric', title: 'Aldric, a paladin in a fight', character: paladin(38), fight: true, content: fromParts('content') },
  { id: 'fighter', title: 'No spells', character: sheet('Maren', 'Fighter', 5, [16, 13, 14, 10, 12, 8], [0, 2], { hp: { current: 44, maximum: 44, temporary: 0 }, armorClass: 18 }) },
  { id: 'level1', title: 'Level 1 without spells', character: sheet('Tobin', 'Rogue', 1, [10, 16, 12, 13, 11, 14], [1, 3], { hp: { current: 9, maximum: 9, temporary: 0 }, armorClass: 14 }) },
  { id: 'down', title: 'Down at 0', character: paladin(0) },
  {
    id: 'rogue', title: 'A rogue in a fight', fight: true, character: sheet('Vex', 'Rogue', 3, [10, 16, 12, 13, 11, 14], [1, 3], {
      hp: { current: 21, maximum: 24, temporary: 0 }, armorClass: 15, featuresAndTraits: [{ name: 'Cunning Action', description: '' }],
      inventory: [{ name: 'Shortsword', quantity: 1, equipped: true }, { name: 'Dagger', quantity: 2, equipped: true }],
      attacks: [{ name: 'Shortsword of the Northern Watch and the Long Road Home', attackBonus: 6, damageRoll: '1d6+3', damageType: 'piercing', range: 5 }],
    }),
  },
  {
    id: 'form', title: 'As a Brown Bear', props: { form: BEAR },
    character: { ...paladin(38, { hp: { current: 38, maximum: 44, temporary: 0, form: { name: 'Brown Bear', current: 34, maximum: 34, effectId: 'e1', creatureId: 'm1', mind: 'own', ability: 'wis' } } }), campaignId: 'k1' },
  },
  { id: 'view', title: 'As another player sees it', character: paladin(38, {
    alignment: 'Lawful good', background: 'Soldier', playerName: 'Ines', appearance: { age: '29', height: '6\' 1"', eyes: 'Grey' },
    personality: { traits: 'I count the exits of every room.', ideals: 'Nobody is left behind.' }, backstory: 'Raised by a small order on the coast, sworn at twenty.',
  }), props: { onRoll: undefined, live: undefined } },
  {
    // bogen-zustaende/auswahl no. 5: the long name beside the rings, three classes, a wizard's spells.
    id: 'long', title: 'A long sheet', character: sheet('Seraphina Quillon Vanderbergen', 'Fighter', 5, [10, 16, 14, 16, 12, 8], [0, 2], {
      race: 'Half-Elf', level: 10, proficiencyBonus: 4, hp: { current: 76, maximum: 76, temporary: 0 }, armorClass: 15, inspiration: true, concentration: { spell: 'Haste' },
      classes: [{ name: 'Fighter', level: 5 }, { name: 'Wizard', level: 3 }, { name: 'Rogue', level: 2 }],
      inventory: [{ name: 'Longsword', quantity: 1, equipped: true }, { name: 'Longbow', quantity: 1, equipped: true }],
      spellcasting: {
        ability: 'intelligence', slots: { '1': { total: 4, expended: 1 }, '2': { total: 2, expended: 0 } },
        spells: [{ name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Mage Hand', level: 0, prepared: true }, { name: 'Shield', level: 1, prepared: true }, { name: 'Misty Step', level: 2, prepared: true }],
      },
    }),
  },
  ...PARTS.flatMap((part) => part.cases ?? []),
];

// The turn's moves read the sheet again as they mount: this page has no server, so its samples answer (a DEV route only).
api.getCharacter = async (id) => ({ character: CASES.find((c) => c.character.id === id)!.character });

useGameStore.setState((s) => ({ effects: EFFECTS, tokens: { ...s.tokens,
  // Carries the torch that burns in ?only=items-owner.
  aldric: { id: 'aldric', name: 'Aldric', characterId: 'c-items-owner', light: { enabled: true, brightRadius: 4 }, metadata: { gearLight: 'Torch' } } } as never }));

// One fight with every case that stands in it, so that each has its turn line.
const fighting = CASES.filter((c) => c.fight);
useGameStore.getState().setCombatState({
  active: true, round: 1, currentTokenId: 'Aldric',
  combatants: fighting.map((c) => ({ tokenId: c.character.id, mapId: 'map', name: c.character.name, imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId: c.character.id, economy: { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: c.props?.form?.speeds.walk ?? 30 } })),
});

export default function SheetDev() {
  const [ready, setReady] = useState(false);
  // A tab and an open row from the address, pressed as a hand would.
  useEffect(() => {
    const tab = Q.get('tab');
    if (tab) document.querySelectorAll<HTMLElement>(`[id$="-tab-${tab}"]`).forEach((el) => el.click());
    const open = Q.get('open'); // After a while: the tab pressed above draws its rows later.
    if (open) setTimeout(() => document.querySelectorAll<HTMLElement>('[data-row-item] button[aria-expanded="false"]').forEach((el) => { if (el.textContent === open) el.click(); }), 1000);
    // Scrolled to first: a menu closes as the list under it moves.
    const presses = Q.getAll('press').map((name, i) => setTimeout(() => {
      const el = [...document.querySelectorAll<HTMLElement>('button, [role=menuitem]')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
      if (el?.getAttribute('role') !== 'menuitem') el?.scrollIntoView({ block: 'center' });
      setTimeout(() => el?.click(), 300);
    }, 800 * (i + 1)));
    // The cast menu, open with a Metamagic option picked (?cast=Fireball&pick=Quickened), after the time a new window takes no press.
    const cast = Q.get('cast'), pick = Q.get('pick');
    if (cast) setTimeout(() => document.querySelector<HTMLElement>(`[aria-label="Cast ${cast}"]`)?.click());
    if (pick) setTimeout(() => document.querySelectorAll<HTMLElement>('[role="radio"]').forEach((el) => { if (el.textContent?.startsWith(pick)) el.click(); }), 500);
    setReady(true);
    // Mounted twice in development: each is pressed once, or a menu would close again.
    return () => presses.forEach(clearTimeout);
  }, []);
  return (
    <WebSocketContext.Provider value={FAKE_SOCKET}>
    <LayoutProvider compact={Q.has('compact')}>
    <div className="flex min-h-page flex-wrap items-start gap-6 bg-canvas sm:p-4" data-ready={ready}>
      {OFFER && <><TableNoticeHost /><LastingOffers socket={OFFERS} /></>}
      {Q.has('window') && <LastingChangeDialog characterId="aldric" name="Aldric" onClose={() => {}} />}
      {CASES.filter((c) => !ONLY || ONLY.includes(c.id)).map(({ id, title, character, content, props }) => (
        <section key={id} data-case={id} className="flex max-w-full flex-col gap-2" style={{ width: `${WIDTH / 16}rem` }}>
          <p className="font-mono text-xs text-accent-ink">{title}</p>
          <div className="overflow-hidden rounded-2xl shadow-[0_0_0_1px_var(--color-float-edge)]" style={{ height: `${HEIGHT / 16}rem` }}>
            <Case character={DM ? { ...character, campaignId: 'k1' } : character} content={content} {...props} {...(DM && { onAdjustInspiration: () => {} })} />
          </div>
        </section>
      ))}
    </div>
    </LayoutProvider>
    </WebSocketContext.Provider>
  );
}
