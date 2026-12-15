// Added for Mistwarden on 2026-12-15.
// ============================================
// The 5E sheet's Equipment block and inventory with sample data, for ui-check at the five widths: a dev-only route
// (/dev/equipment, App.tsx, never in a production build). The real parts over the real useSheetActions, the API answered
// here from memory, so every pick runs the sheet's own save. States by query:
//   /dev/equipment                 every sample, the Equipment slots rule at Suggest (the app's default)
//   /dev/equipment?mode=auto       the rule at Auto (also manual)
//   /dev/equipment?state=knight    one sample alone (the ids below)
//   /dev/equipment?sheet           the whole 5E sheet of one sample (?state=, the knight by default), in the viewer's padding
//   /dev/equipment?fight           the knight in a fight on its own turn with a free weapon change left (the menu foot, the toasts);
//                                  ?fight=used none left, ?fight=off off its turn. A table's server is played here by equipCost.
// Item names are SRD 5.1 or invented.
// ============================================

import { useMemo, useState } from 'react';
import api from '@/services/api';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import type { ItemSummary, ItemTemplate } from '@/types/items';
import type { socketClient } from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import { equipCost, equipRulesOf } from '@/utils/rules/equipCosts';
import { useSheetActions } from '@/components/character/useSheetActions';
import { EquipmentPlaces } from '@/components/character-sheets/fifth-edition/components/EquipmentPlaces';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { libraryRowData } from '@/utils/libraryRows';
import { armorOf } from '@/utils/rules/fifthEdition';

const CAMPAIGN = 'dev-campaign';
const STATE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const MODE = STATE.get('mode') ?? 'suggest';
/** `?fight`: free (own turn, a free weapon change left), used (own turn, none left) or off (not its turn). */
const FIGHT = STATE.has('fight') ? (STATE.get('fight') === 'used' || STATE.get('fight') === 'off' ? STATE.get('fight')! : 'free') : null;

const item = (id: string, name: string, over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id, name, source: 'srd', gameSystem: null, campaignId: null, kind: 'gear', subtype: null, rarity: null, requiresAttunement: false,
  attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null,
  stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-14T00:00:00.000Z', ...over,
});
const weapon = (id: string, name: string, damage: string, costCp: number, properties: string[] = [], over: Partial<ItemSummary> = {}) =>
  item(id, name, { kind: 'weapon', subtype: 'Martial melee weapons', damage, properties, costCp, ...over });

const ITEMS: ItemSummary[] = [
  weapon('long', 'Longsword', '1d8 slashing', 1500, ['Versatile (1d10)']),
  weapon('great', 'Greatsword', '2d6 slashing', 5000, ['Heavy', 'Two-handed']),
  weapon('flame', 'Flame Tongue', '1d6 piercing', 450_000, ['Finesse', 'Light'], { requiresAttunement: true }),
  weapon('dagger', 'Dagger', '1d4 piercing', 200, ['Finesse', 'Light', 'Thrown (range 20/60)'], { subtype: 'Simple melee weapons' }),
  item('plate', 'Plate Armor', { kind: 'armor', subtype: 'Heavy armor', armorClass: '18', costCp: 150_000 }),
  item('chain', 'Chain Mail', { kind: 'armor', subtype: 'Heavy armor', armorClass: '16', costCp: 7500 }),
  item('half', 'Adamantine Half Plate of Necrotic Resistance', { kind: 'armor', subtype: 'Medium armor', armorClass: '15 + Dex modifier (max 2)', rarity: 'rare', requiresAttunement: true, costCp: 1_250_000 }),
  item('shield', 'Shield', { kind: 'shield', armorClass: '+2', costCp: 1000 }),
  item('ring', 'Ring of Protection', { kind: 'ring', requiresAttunement: true, costCp: 350_000 }),
  item('cloak', 'Cloak of Protection', { kind: 'wondrous', requiresAttunement: true, costCp: 40_000 }),
  item('boots', 'Boots of Elvenkind', { kind: 'wondrous', costCp: 25_000 }),
  item('wand', 'Wand of Magic Missiles', { kind: 'wand', rarity: 'uncommon', costCp: 500_000 }),
  item('arrows', 'Arrows', { kind: 'gear', costCp: 5 }),
  item('torch', 'Torch', { kind: 'gear', costCp: 1 }),
];

/** A row as the library gives it: its own copy of the kind, the dice and the armor, and the link. */
const row = (id: string, over: Partial<FifthEditionInventoryItem> = {}): FifthEditionInventoryItem => {
  const lib = ITEMS.find((i) => i.id === id)!;
  const armor = armorOf(lib);
  return {
    name: lib.name, quantity: 1, ...libraryRowData(lib), ...(armor && { armor }), value: (lib.costCp ?? 0) / 100, requiresAttunement: lib.requiresAttunement,
    rarity: (lib.rarity ?? undefined) as FifthEditionInventoryItem['rarity'], libraryItemId: id, libraryAppliedId: id, librarySyncedAt: lib.updatedAt, ...over,
  };
};
const on = { equipped: true };
const both = { equipped: true, attuned: true };
const PACK = [{ name: 'Old signet ring', quantity: 1, value: 5 }, row('arrows', { quantity: 120 }), row('torch', { quantity: 10 })];

const KNIGHT = [row('long'), row('great'), row('flame', { ...both, hand: 'main' }), row('dagger', { quantity: 2 }), row('plate', on), row('shield', { ...on, hand: 'off' }), row('ring', both), row('cloak'), row('boots', on), ...PACK];
const SPARE = [row('great'), row('dagger', { quantity: 2 }), row('plate'), row('ring')];

interface Sample { id: string; caption: string; inventory: FifthEditionInventoryItem[]; armor?: string; weapons?: string; reader?: boolean; offline?: boolean; pack?: boolean }
const SAMPLES: Sample[] = [
  { id: 'knight', caption: 'Sword and shield', inventory: KNIGHT, pack: true },
  { id: 'two-handed', caption: 'A longsword in both hands, else empty', inventory: [row('long', { ...on, hands: 2, hand: 'main' }), row('shield'), ...SPARE] },
  { id: 'unproficient', caption: 'Armor without proficiency', inventory: KNIGHT, armor: 'Light armor, shields' },
  { id: 'three-hands', caption: 'Three hands in use', inventory: [row('long', { ...on, hands: 2, hand: 'main' }), row('shield', { ...on, hand: 'off' }), ...SPARE] },
  { id: 'warnings', caption: 'Three hands in use, and a martial weapon without proficiency', weapons: 'Simple weapons', inventory: [row('long', { ...on, hands: 2, hand: 'main' }), row('shield', { ...on, hand: 'off' }), ...SPARE] },
  { id: 'grip', caption: 'A longsword in both hands, and two more held past them', inventory: [row('long', { ...on, hands: 2 }), { name: 'Club', equipped: true }, { name: 'Handaxe', equipped: true }, row('shield')] },
  { id: 'old', caption: 'An older sheet: two armors, three held items, a fourth attunement, a ring attuned and not worn', inventory: [row('plate', on), row('chain', on), row('long', on), row('shield', on), row('dagger', on), row('flame', { attuned: true }), row('ring', { attuned: true }), row('cloak', both), row('wand', { ...both, requiresAttunement: true }), row('boots')] },
  { id: 'limit', caption: 'Four attuned, one past the limit of three (a wand among them)', inventory: [row('ring', both), row('cloak', both), row('wand', { ...both, requiresAttunement: true }), row('flame', { ...both, hand: 'main' })] },
  { id: 'each', caption: 'Two daggers, one in each hand', inventory: [row('dagger', { ...on, quantity: 2, hand: 'each' }), row('long'), row('cloak', on)] },
  { id: 'reader', caption: 'Read-only', inventory: KNIGHT, reader: true, pack: true },
  { id: 'empty', caption: 'An empty sheet', inventory: [] },
  { id: 'long-name', caption: 'A long name', inventory: [row('half', both), row('flame', { ...both, hand: 'main' }), row('shield'), row('plate')] },
  { id: 'typed', caption: 'No campaign, typed by hand', offline: true, pack: true, inventory: [{ name: 'Longsword', equipped: true, value: 15 }, { name: 'Shield', equipped: true }, { name: 'Chain Mail', equipped: true }, { name: 'Amulet of Health', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Old signet ring', equippable: true, equipped: true, value: 5 }, { name: 'Rope', quantity: 1 }] },
];

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const characterOf = (sample: Sample): Character => ({
  id: sample.id, name: 'Brann', userId: 'u1', gameSystem: 'FIFTH_EDITION', campaignId: sample.offline ? null : CAMPAIGN, updatedAt: '1',
  data: {
    characterName: 'Brann', class: 'Fighter', level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'computed', speed: 30, hp: { maximum: 44, current: 44, temporary: 0 },
    stats: { strength: score(16), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(12), charisma: score(10) },
    proficiencies: { armor: sample.armor ?? 'All armor, shields', weapons: sample.weapons ?? 'Simple weapons, martial weapons', tools: '', languages: 'Common' },
    // All eighteen skills, two proficient, one with expertise; two saves proficient; one Hit Die pool (the sheet's tiles and lists at full length).
    skills: Object.fromEntries(['acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival']
      .map((key) => [key, { proficient: ['athletics', 'perception', 'intimidation'].includes(key), expertise: key === 'perception', bonus: 1 }])),
    savingThrows: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((key) => [key, { proficient: key === 'strength' || key === 'constitution', bonus: 0 }])),
    hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 4 }],
    currency: { pp: 0, gp: 35, ep: 0, sp: 12, cp: 4 }, inventory: sample.inventory,
  } as unknown as FifthEditionCharacterData,
}) as unknown as Character;

const STORED = new Map(SAMPLES.map((sample) => [sample.id, characterOf(sample)]));
// Dev only: the API answered from the sample data, so the page needs no server or sign-in.
Object.assign(api, {
  listCampaignItems: async () => ITEMS,
  getCampaignItem: async (_campaign: string | null, id: string): Promise<ItemTemplate> => ({ ...ITEMS.find((i) => i.id === id)!, description: null } as ItemTemplate),
  getCharacter: async (id: string) => ({ character: STORED.get(id)! }),
  updateCharacter: async (id: string, { data }: { data: Character['data'] }) => {
    const character = { ...STORED.get(id)!, data, updatedAt: String(Number(STORED.get(id)!.updatedAt) + 1) } as Character;
    STORED.set(id, character);
    return { character };
  },
  listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [], feats: [] }),
  listCampaignClasses: async () => ({ classes: [], subclasses: [] }),
});

const combatOf = (changes: number, onTurn: boolean) => ({
  active: true, round: 2, currentTokenId: onTurn ? 'token-knight' : 'token-goblin',
  combatants: [
    { tokenId: 'token-knight', mapId: 'map', name: 'Brann', imageUrl: '', initiative: 14, hp: null, type: 'player' as const, disposition: null, characterId: 'knight',
      economy: { action: false, bonus: false, reaction: false, movementFt: 0, ...(changes && { weaponChanges: changes }) } },
    { tokenId: 'token-goblin', mapId: 'map', name: 'Goblin', imageUrl: '', initiative: 9, hp: null, type: 'npc' as const, disposition: 'hostile' as const, characterId: null },
  ],
});
if (FIGHT) useGameStore.getState().setCombatState(combatOf(FIGHT === 'used' ? 1 : 0, FIGHT !== 'off'));

/** The table's server for this page: the cost from the campaign's rules (utils/rules/equipCosts), a free change counted on the creature's own turn, nothing marked off it. */
const fightSocket = {
  on: () => {}, off: () => {}, emitDeathSaveProposalsRequest: () => {},
  equipChange: async ({ change }: { tokenId: string; change: 'weapon' | 'shield' | 'worn' | 'armor' }) => {
    const { combat } = useGameStore.getState();
    const mine = combat.combatants[0];
    const ownTurn = combat.currentTokenId === mine.tokenId;
    const { cost, warning } = equipCost(equipRulesOf(undefined), change, ownTurn ? mine.economy?.weaponChanges ?? 0 : 0);
    if (ownTurn && cost === 'free') useGameStore.getState().setCombatState(combatOf((mine.economy?.weaponChanges ?? 0) + 1, true));
    const said = [!ownTurn && cost !== 'none' && "It is not this creature's turn, so nothing is marked", warning].filter(Boolean).join(' ');
    return { ok: true as const, economy: { action: false, bonus: false, reaction: false, movementFt: 0 }, cost, spent: ownTurn && (cost === 'action' || cost === 'bonus'), ...(said && { warning: said }) };
  },
} as unknown as typeof socketClient;

function Sheet({ sample, whole }: { sample: Sample; whole?: boolean }) {
  const [character, setCharacter] = useState(() => STORED.get(sample.id)!);
  const campaign = useMemo(() => (sample.offline ? null : { id: CAMPAIGN, automation: { equipSlots: MODE } }) as never, [sample.offline]);
  const { sheetProps, dialogs } = useSheetActions({ character, setCharacter, campaign, canEdit: !sample.reader, isGm: false, socket: FIGHT && !sample.offline ? fightSocket : null });
  if (whole) return <><FifthEditionCharacterView character={character} {...sheetProps} />{dialogs}</>;
  const data = character.data as FifthEditionCharacterData;
  const props = { inventory: data.inventory, campaignId: character.campaignId ?? null, proficiencies: data.proficiencies as unknown as { armor: string; weapons: string }, live: sheetProps.live };
  return (
    <div data-sheet-root className="flex flex-col gap-4 lining-nums" style={sheetAccentVariables(undefined)}>
      <EquipmentPlaces {...props} />
      {sample.pack && <InventoryList {...props} currency={data.currency} showWeight={false} strengthScore={16} />}
    </div>
  );
}

export default function EquipmentSheet() {
  const chosen = SAMPLES.filter((sample) => (STATE.has('state') ? sample.id === STATE.get('state') : !FIGHT || sample.id === 'knight'));
  if (STATE.has('sheet')) return <main className="min-h-page bg-canvas p-3 text-ink sm:p-6"><Sheet sample={chosen[0]} whole /></main>;
  return (
    <main className="min-h-page bg-canvas p-6 text-ink">
      <div className="mx-auto grid max-w-[60rem] gap-6 md:grid-cols-2 md:items-start">
        {chosen.map((sample) => (
          <section key={sample.id} data-sample={sample.id} className="flex min-w-0 flex-col gap-6">
            <p className="text-sm text-ink-muted">{sample.caption}</p>
            <Sheet sample={sample} />
          </section>
        ))}
      </div>
    </main>
  );
}
