// Added for Mistwarden on 2026-12-15.
// ============================================
// The Library's tabs with sample data, for ui-check at the five widths: a dev-only route (/dev/library, App.tsx, never in a
// production build). The real tabs, each drawn in place as the campaign page's Library panel draws it (InPanelContext), the API
// answered here; Creatures and Token Templates filter as their routes do. States by query:
//   /dev/library              every tab beside the others
//   /dev/library?tab=items    one tab alone, as tall as the window (spells, items, creatures, options, templates)
//   /dev/library?few          five books instead of seventeen: the Source menu has no search field
//   /dev/library?untitled     the books' titles and editions not loaded
//   /dev/library?sketch       the items of the approved sketch (nacht/skizzen/bibliothek), weights on, for vergleich
//   /dev/library?open=<name>  the row of that name opened and scrolled to
//   /dev/library?dmonly       entries only the DM sees: The Drowned Bell is a DM only book, and one entry of it is shown to the players
//   /dev/library?many=300     that many more spells, items and creatures, and each spell's description answered after 150 ms, for measuring how a row opens and how a search types
//   /dev/library?picker=items the sheet's Add from library over the page (items or spells), for measuring the same with &many
//   /dev/library?tab=spells&phone   on a phone's sheet: the panel's tall header, which slides away over the list
//   /dev/library?tab=items&head    under the panel's own head and tab bar, as at the table (&player: a player's two tabs)
//   /dev/library?menus        no tab: a plain Select with groups, as Chat's "To" (the shared menu without the filter's look), and a menu of
//                             actions with values and an action row, as the dice panel's saved rolls (&rolls=3: too few for the search field)
// Book names are invented, every other name is SRD 5.1's or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { Dices, LibraryBig, Plus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import api from '@/services/api';
import { CampaignContext } from '@/contexts/CampaignContext';
import { InPanelContext, PanelTabsContext } from '@/components/ui/SlideOver';
import { LayoutProvider } from '@/contexts/LayoutContext';
import LibraryTabs from '@/components/campaign/LibraryTabs';
import { openLibrary } from '@/stores/tableChromeStore';
import { Select } from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import { MenuPanel } from '@/components/ui/MenuPanel';
import SpellLibrary from '@/components/campaign/SpellLibrary';
import ItemLibrary from '@/components/campaign/ItemLibrary';
import CreatureLibrary from '@/components/campaign/CreatureLibrary';
import OptionsLibrary from '@/components/campaign/OptionsLibrary';
import TokenTemplateLibrary from '@/components/campaign/TokenTemplateLibrary';
import { ItemPicker, SpellPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { RULE_TEXTS } from './ruleTextSamples';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { creatureKind } from '@/utils/libraryRowContent';
import { CampaignRole, TokenDisposition, TokenType, type Campaign, type CreatureTemplate, type TokenTemplate } from '@/types';
import type { ItemSummary, ItemTemplate } from '@/types/items';
import type { SpellSummary } from '@/types/spells';

const CAMPAIGN = 'dev-library';
const STATE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();

// ── The campaign's books: invented, nine of 2014 and eight of 2024 ──

const BOOKS_2014: Array<[string, string]> = [
  ['lrp', 'Lantern Rules Primer'], ['chv', 'Codex of the Hollow Vale'], ['bam', 'Bestiary of the Ashen Marsh'], ['cfc', 'Cinderfen Codex'], ['gwa', 'Greywater Almanac'],
  ['tol', 'Tome of Lanterns'], ['efg', 'Emberfall Grimoire'], ['hsl', 'Hearthstone Lexicon'], ['mgc', 'Mossgate Chronicle'],
];
const BOOKS_2024: Array<[string, string]> = [
  ['smg', 'Saltmarch Gazetteer'], ['fgt', 'Field Guide to Thornwood'], ['tdb', 'The Drowned Bell'], ['nkf', 'Night at Kettle Ford'], ['tnl', 'The Ninth Lantern'],
  ['wca', 'Wyrmcoil Atlas'], ['stc', 'Sable Tide Compendium'], ['ibt', 'Ironbrook Treatise'],
];
const FEW = STATE.has('few');
const SOURCES = [['2014', FEW ? BOOKS_2014.slice(0, 3) : BOOKS_2014], ['2024', FEW ? BOOKS_2024.slice(0, 2) : BOOKS_2024]].flatMap(([edition, books]) =>
  (books as Array<[string, string]>).map(([tag, name]) => ({ tag: `custom:${tag}`, name, edition, builtIn: false, allowed: true, isDefault: true, importedAt: '2026-12-15T00:00:00.000Z', counts: {} })));
/** The n-th sample row's source: the books in turn, so every book is in every tab's filter. */
const bookAt = (n: number) => SOURCES[n % SOURCES.length].tag;
const AT = '2026-12-15T00:00:00.000Z';

/** ?dmonly: the marks the server tells the DM of, for the rows of one book; `shown` the one the players see. */
const dmOnly = (source: string, shown = false) => (STATE.has('dmonly') && source === 'custom:tdb' ? { dmOnly: true as const, shownToPlayers: shown } : {});

// ── Spells ──

const spell = (id: string, name: string, level: number, school: string, range: string, source: string, campaignId: string | null = null): SpellSummary => ({
  id, name, source, gameSystem: null, campaignId, level, school, castingTime: '1 action', range, components: 'V, S', duration: 'Instantaneous',
  concentration: false, ritual: false, area: null, element: 'none', updatedAt: AT, ...dmOnly(source),
} as unknown as SpellSummary);
const SPELL_NAMES: Array<[string, number, string, string]> = [
  ['Fire Bolt', 0, 'evocation', '120 feet'], ['Mage Hand', 0, 'conjuration', '30 feet'], ['Magic Missile', 1, 'evocation', '120 feet'], ['Cure Wounds', 1, 'evocation', 'Touch'],
  ['Branding Smite', 2, 'evocation', 'Self'], ['Sleep', 1, 'enchantment', '90 feet'], ['Invisibility', 2, 'illusion', 'Touch'], ['Fireball', 3, 'evocation', '150 feet'], ['Polymorph', 4, 'transmutation', '60 feet'],
];
const SPELLS: SpellSummary[] = [
  ...SPELL_NAMES.map(([name, level, school, range], i) => spell(`srd-${i}`, name, level, school, range, 'srd')),
  spell('own', 'Ember Rain', 2, 'evocation', '60 feet', 'custom', CAMPAIGN),
  spell('server', 'Thorn Lattice', 3, 'conjuration', '90 feet', 'custom'),
  ...SOURCES.map((s, i) => spell(`book-${i}`, `Sample Charm ${i + 1}`, i % 6, ['abjuration', 'divination', 'necromancy'][i % 3], i % 2 ? 'Touch' : '60 feet', s.tag)),
];

const MANY = Array.from({ length: Number(STATE.get('many') ?? 0) }, (_, i) => spell(`many-${i}`, `Sample Ward ${String(i + 1).padStart(3, '0')}`, i % 10, 'abjuration', '60 feet', 'srd'));

// ── Items ──

const item = (id: string, name: string, over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id, name, source: 'srd', gameSystem: null, campaignId: null, kind: 'gear', subtype: null, rarity: null, requiresAttunement: false,
  attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null,
  stealthDisadvantage: false, hidden: STATE.has('dmonly') && over.source === 'custom:tdb', baseItemId: null, updatedAt: AT, ...over, ...dmOnly(over.source ?? ''),
});
// ?sketch: the rows of the approved sketch (lib.js IT).
const SKETCH_ITEMS: ItemSummary[] = [
  item('adamant', 'Adamantine Armor', { kind: 'armor', subtype: 'Medium armor', armorClass: '14', costCp: 55000, weightLb: 45 }),
  item('arrows', 'Arrows (20)', { costCp: 100, weightLb: 1 }),
  item('bag', 'Bag of Holding', { kind: 'wondrous', rarity: 'uncommon', costCp: 400_000, weightLb: 15 }),
  item('flame', 'Flame Tongue', { kind: 'weapon', subtype: 'Martial melee weapons', rarity: 'rare', requiresAttunement: true, damage: '1d8 slashing; 2d6 fire', properties: ['Versatile (1d10)'], costCp: 500_000, weightLb: 3 }),
  item('torch', 'Harbour Lantern', { costCp: 500, weightLb: 2, hidden: true, source: 'custom', campaignId: CAMPAIGN }),
  item('plus2', 'Longsword +2', { kind: 'weapon', subtype: 'Martial melee weapons', rarity: 'rare', damage: '1d8 slashing', properties: ['Versatile (1d10)'], costCp: 800_000, weightLb: 3 }),
  item('potion', 'Potion of Healing', { kind: 'potion', rarity: 'common', costCp: 5000, weightLb: 0.5, campaignId: CAMPAIGN, baseItemId: 'potion-base' }),
  item('shield', 'Shield +1', { kind: 'shield', armorClass: '+3', costCp: 150_000, weightLb: 6 }),
  item('wand', 'Wand of Magic Missiles', { kind: 'wand', rarity: 'uncommon', requiresAttunement: true, costCp: 800_000, weightLb: 1 }),
];
const SAMPLE_ITEMS: ItemSummary[] = [
  item('chain', 'Chain Mail', { kind: 'armor', subtype: 'Heavy armor', armorClass: '16', strengthReq: 13, stealthDisadvantage: true, costCp: 7500 }),
  item('long', 'Longsword', { kind: 'weapon', subtype: 'Martial melee weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'], costCp: 1500 }),
  item('holy', 'Holy Avenger', { kind: 'weapon', subtype: 'Martial melee weapons', rarity: 'legendary', damage: '1d8 slashing', costCp: 2_500_000 }),
  item('cloak', 'Cloak of Protection', { kind: 'wondrous', rarity: 'uncommon', requiresAttunement: true, costCp: 350_000 }),
  item('ring', 'Ring of Protection', { kind: 'ring', rarity: 'rare', requiresAttunement: true, costCp: 350_000 }),
  item('potion', 'Potion of Healing', { kind: 'potion', rarity: 'common', costCp: 5000 }),
  item('torch', 'Torch', { costCp: 1, hidden: true }),
  // This campaign's own version of a server item (Changed here), one of them hidden too.
  item('shield', 'Shield', { kind: 'shield', armorClass: '+2', costCp: 1200, campaignId: CAMPAIGN, baseItemId: 'shield-base' }),
  item('wand', 'Wand of Magic Missiles', { kind: 'wand', rarity: 'uncommon', costCp: 500_000, source: bookAt(5), campaignId: CAMPAIGN, baseItemId: 'wand-base', hidden: true }),
  item('whistle', 'Tin Whistle', { costCp: 20, source: 'custom', campaignId: CAMPAIGN }),
  item('bell', 'Table Bell', { costCp: 100, source: 'custom' }),
  // Names over two lines: the first once its row is opened, the second closed too (three lines opened).
  item('wrap', 'Lantern of the Drowned Watch Captain', { kind: 'wondrous', rarity: 'rare' }),
  item('wrap-long', 'Everburning Lantern of the Drowned Watch Captain of the Saltmarsh Coast', { kind: 'wondrous', rarity: 'rare' }),
  ...SOURCES.map((s, i) => item(`book-${i}`, `Sample Trinket ${i + 1}`, { kind: i % 2 ? 'wondrous' : 'gear', rarity: i % 2 ? 'very rare' : null, costCp: 100 * (i + 1), source: s.tag })),
];
const ITEMS = [...(STATE.has('sketch') ? SKETCH_ITEMS : SAMPLE_ITEMS), ...MANY.map((s, i) => item(`item-${s.id}`, s.name.replace('Ward', 'Sword'), { kind: i % 2 ? 'weapon' : 'wondrous', rarity: 'rare', damage: i % 2 ? '1d8 slashing' : null, costCp: 100 * i }))];

// ── Creatures ──

const creature = (id: string, name: string, challengeRating: string, creatureType: string, source = 'srd', campaignId: string | null = null): CreatureTemplate => ({
  id, name, source, campaignId, challengeRating, creatureType, gameSystem: 'FIFTH_EDITION', alignment: 'unaligned', imageUrl: null, statBlock: { creatureType, ac: 13, hpMax: 11, speed: '30 ft.', abilities: { str: 10, dex: 12, con: 11, int: 8, wis: 10, cha: 8 } },
  size: { width: 1, height: 1 }, disposition: TokenDisposition.HOSTILE, displayMode: 'pog', createdById: null, createdAt: AT, updatedAt: AT, ...dmOnly(source, true),
} as unknown as CreatureTemplate);
const SAMPLE_CREATURES: CreatureTemplate[] = [
  creature('goblin', 'Goblin', '1/4', 'Small humanoid (goblinoid)'), creature('wolf', 'Wolf', '1/4', 'Medium beast'), creature('owlbear', 'Owlbear', '3', 'Large monstrosity'),
  creature('bats', 'Swarm of Bats', '1/4', 'Medium swarm of Tiny beasts'), creature('zombie', 'Zombie', '1/4', 'Medium undead'), creature('dragon', 'Adult Red Dragon', '17', 'Huge dragon'),
  creature('own', 'Marsh Warden', '5', 'Medium fey', 'custom', CAMPAIGN), creature('server', 'Bell Golem', '10', 'Large construct', 'custom'),
  ...SOURCES.map((s, i) => creature(`book-${i}`, `Sample Lurker ${i + 1}`, String(1 + (i % 8)), 'Medium aberration', s.tag)),
];
// The sketch's list (nacht/skizzen/bibliothek, 2-creatures), its two favourites and its count.
const bandit = { ac: 12, hpMax: 11, speed: '30 ft.', abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 }, senses: 'passive Perception 10', languages: 'Common',
  actions: [{ name: 'Scimitar', description: 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) slashing damage.' }, { name: 'Light Crossbow', description: 'Ranged Weapon Attack: +3 to hit, range 80/320 ft., one target. Hit: 5 (1d8 + 1) piercing damage.' }] };
const sketched = (id: string, name: string, rating: string, type: string, disposition = TokenDisposition.HOSTILE, own = false): CreatureTemplate => ({
  ...creature(id, name, rating, type, own ? 'custom' : 'srd', own ? CAMPAIGN : null), disposition, statBlock: { ...bandit, creatureType: type },
});
const SKETCH_CREATURES: CreatureTemplate[] = [
  sketched('dragon', 'Adult Black Dragon', '14', 'Huge dragon'), sketched('bandit', 'Bandit', '1/8', 'Medium humanoid'), sketched('captain', 'Captain of the Drowned Watch', '6', 'Medium undead', TokenDisposition.HOSTILE, true),
  sketched('goblin', 'Goblin', '1/4', 'Small humanoid'), sketched('knight', 'Knight', '3', 'Medium humanoid', TokenDisposition.FRIENDLY), sketched('mage', 'Mage', '6', 'Medium humanoid', TokenDisposition.NEUTRAL),
  sketched('ogre', 'Ogre', '2', 'Large giant'), sketched('owlbear', 'Owlbear', '3', 'Large monstrosity'), sketched('skeleton', 'Skeleton', '1/4', 'Medium undead'), sketched('wolf', 'Wolf', '1/4', 'Medium beast'),
];
const CREATURES = [...(STATE.has('sketch') ? SKETCH_CREATURES : SAMPLE_CREATURES), ...MANY.map((s, i) => creature(`creature-${s.id}`, s.name.replace('Ward', 'Shade'), String(1 + (i % 8)), 'Medium undead'))];
const inSource = (c: { source: string; campaignId: string | null }, s: string) =>
  (s === 'campaign' ? c.campaignId !== null : s === 'instance' ? c.campaignId === null && c.source === 'custom' : s === 'imported' ? c.campaignId === null && c.source.startsWith('custom:') : c.source === s);

// ── Options ──

const option = (id: string, name: string, source: string, data: Record<string, unknown>, featureTexts: Record<string, string> = {}, campaignId: string | null = null) =>
  ({ id, name, source, gameSystem: null, campaignId, description: `${name} in a line of sample text.`, featureTexts, data, ...dmOnly(source) });
const numbers = { abilityBonuses: [], traits: [], skills: [], languages: [], proficiencies: [] };
const OPTIONS = {
  species: [
    option('gnome', 'Gnome', 'srd', { ...numbers, size: 'Small', speed: 25, darkvision: 60, subspecies: [{ ...numbers, name: 'Rock Gnome', abilityBonuses: [{ ability: 'constitution', value: 1 }], traits: ['Tinker'] }] }, { Tinker: 'You build small clockwork devices.' }),
    option('gnome-2', 'Gnome', bookAt(5), { subspecies: [{ ...numbers, name: 'Lantern Gnome', abilityBonuses: [{ ability: 'dexterity', value: 1 }], traits: ['Lamplight'] }] }, { Lamplight: 'You shed dim light at will.' }),
    // Two books that tell one species differently, left to the players: a Version inside the opened row.
    { ...option('reed', 'Reed Folk', bookAt(0), { ...numbers, size: 'Medium', speed: 30, traits: ['Deep Roots', 'Reed Song'], subspecies: [] }, { 'Deep Roots': 'You cannot be moved against your will while you stand in water.', 'Reed Song': 'You can whistle a sound you have heard.' }), playersChoose: true },
    { ...option('reed-2', 'Reed Folk', bookAt(1), { ...numbers, size: 'Small', speed: 25, traits: ['Deep Roots'], subspecies: [] }, { 'Deep Roots': 'You have advantage on saves against being moved.' }), playersChoose: true },
    option('dwarf', 'Dwarf', 'srd', { ...numbers, size: 'Medium', speed: 25, darkvision: 60, subspecies: [] }),
    option('moss', 'Moss Folk', 'custom', { ...numbers, size: 'Small', speed: 30, subspecies: [] }, {}, CAMPAIGN),
    ...SOURCES.map((s, i) => option(`sp-${i}`, `Sample Folk ${i + 1}`, s.tag, { ...numbers, size: 'Medium', speed: 30, subspecies: [] })),
  ],
  backgrounds: [option('acolyte', 'Acolyte', 'srd', { skills: ['Insight', 'Religion'], tools: [], languages: [], equipment: [] })],
  feats: [
    option('grappler', 'Grappler', 'srd', { prerequisite: 'Strength 13 or higher' }),
    option('lore', 'Lantern Lore', bookAt(5), { abilityBonus: { value: 1, from: ['intelligence'] } }),
    ...SOURCES.map((s, i) => option(`ft-${i}`, `Sample Feat ${i + 1}`, s.tag, {})),
  ],
};

// ── Token templates ──

const template = (id: string, name: string, type: TokenType, extra: Partial<TokenTemplate> = {}): TokenTemplate => ({
  id, name, type, imageUrl: null, disposition: type === TokenType.NPC ? TokenDisposition.HOSTILE : null, displayMode: 'pog', size: { width: 1, height: 1 }, notes: null, hp: null,
  showHpBar: false, statBlock: null, sightRadius: null, campaignId: CAMPAIGN, createdById: null, createdAt: AT, updatedAt: AT, ...extra,
});
const TEMPLATES = [
  template('chest', 'Locked Chest', TokenType.OBJECT, { notes: 'DC 15 to open' }),
  template('guard', 'Gate Guard', TokenType.NPC, { hp: { current: 22, max: 22, temp: 0 }, statBlock: { ac: 16, speed: '30 ft.' } as TokenTemplate['statBlock'] }),
  template('cart', 'Trade Cart', TokenType.OBJECT, { size: { width: 2, height: 2 } }),
];

// Dev only: the API answered from the sample data, so the page needs no server or sign-in.
Object.assign(api, {
  getCampaignSources: async () => ({ edition: '2014', sources: STATE.has('untitled') ? [] : SOURCES }),
  listCampaignSpells: async () => [...SPELLS, ...MANY],
  getCampaignSpell: async (_c: string | null, id: string) => {
    if (MANY.length) await new Promise((done) => setTimeout(done, 150));
    const found = [...SPELLS, ...MANY].find((s) => s.id === id)!;
    return { ...found, description: RULE_TEXTS[found.name] ?? 'A mote of light hangs where you point: bright light in a 20-foot radius.' };
  },
  setShownEntry: async () => {},
  getSpellSeedStatus: async () => ({ canSeed: false }),
  getClassSeedStatus: async () => ({ canSeed: false }),
  listCampaignItems: async () => ITEMS,
  getCampaignItem: async (_c: string | null, id: string) => ({ ...ITEMS.find((i) => i.id === id)!, description: 'A sample description of one line.' } as ItemTemplate),
  listCreatures: async (_c: string, p: { search?: string; source?: string; cr?: string; type?: string; sort?: string; limit?: number; offset?: number } = {}) => {
    const wanted = p.source?.split(',');
    const creatures = CREATURES.filter((c) => (!p.search || c.name.toLowerCase().includes(p.search.toLowerCase())) && (!p.cr || c.challengeRating === p.cr)
      && (!p.type || creatureKind(c) === p.type) && (!wanted || wanted.some((s) => inSource(c, s)))).sort((a, b) => a.name.localeCompare(b.name));
    // "1/8" reads as the fraction it is.
    const rating = (c: CreatureTemplate) => String(c.challengeRating).split('/').reduce((n, part, i) => (i ? n / Number(part) : Number(part)), 0);
    if (p.sort) creatures.sort((a, b) => (p.sort === 'cr' ? 1 : -1) * (rating(a) - rating(b)));
    // A page at a time, as the route answers.
    const page = creatures.slice(p.offset ?? 0, (p.offset ?? 0) + (p.limit ?? 50));
    return { creatures: page, total: STATE.has('sketch') && creatures.length === CREATURES.length ? 317 : creatures.length, limit: 30, offset: 0, importedSources: SOURCES.map((s) => s.tag), creatureKinds: [...new Set(CREATURES.map(creatureKind))].sort() };
  },
  listCampaigns: async () => ({ campaigns: ['The Drowned Coast', 'Practice table'].map((name) => ({ id: name, name, userRole: CampaignRole.GM }) as Campaign) }),
  listCreatureFavorites: async () => (STATE.has('sketch') ? { favoriteIds: ['goblin', 'owlbear'], creatures: CREATURES.filter((c) => c.id === 'goblin' || c.id === 'owlbear') } : { favoriteIds: [], creatures: [] }),
  getSeedStatus: async () => ({ srdCount: 6, customCount: 1, seedInProgress: false, canSeed: false }),
  listCampaignCharacterOptions: async () => OPTIONS,
  listCampaignClasses: async () => ({ classes: [{ id: 'fighter', name: 'Fighter', source: 'srd', gameSystem: null, campaignId: null, updatedAt: AT, progression: { hitDie: 10, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: [] } }], subclasses: [] }),
  getCampaignClass: async () => ({ description: 'A master of arms.', featureTexts: {}, subclasses: [] }),
  listTokenTemplates: async (_c: string, p: { type?: string; search?: string } = {}) => { const templates = TEMPLATES.filter((t) => (!p.type || t.type === p.type) && (!p.search || t.name.toLowerCase().includes(p.search.toLowerCase()))); return { templates, total: templates.length }; },
});

const CONTEXT = {
  campaign: { id: CAMPAIGN, name: 'Practice', gameSystem: 'FIFTH_EDITION', trackEncumbrance: false, rules: {}, automation: {} },
  viewedMap: null, trackEncumbrance: STATE.has('sketch'), userRole: 'GM', refreshCampaign: async () => {},
} as never;

const noop = () => {};
const TABS = [['spells', SpellLibrary], ['items', ItemLibrary], ['creatures', CreatureLibrary], ['options', OptionsLibrary], ['templates', TokenTemplateLibrary]] as const;
const ONE = TABS.find(([tab]) => tab === STATE.get('tab'));

const ROLLS = [['Ability score', '4d6kh3'], ['Longsword', '1d20+5'], ['Sneak Attack', '3d6'], ['Fireball', '8d6'], ['Hit Die', '1d10+2'], ['Dagger', '1d20+4'], ['Shortbow', '1d20+4'], ['Healing', '2d4+2']].slice(0, Number(STATE.get('rolls') ?? 8));

function ActionsMenu() {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  return (
    <>
      <Button ref={anchor} variant="soft" aria-expanded={open} onClick={() => setOpen(!open)}>Saved rolls</Button>
      {open && (
        <MenuPanel id="dev-rolls" anchor={anchor} aria-label="Saved rolls" active={active} onActive={setActive} onChoose={() => setOpen(false)}
          items={[
            ...ROLLS.map(([label, value]) => ({ label, value: <span className="text-sm leading-5">{value}</span>, selected: false, icon: <Dices className="size-5 shrink-0 text-accent-ink" aria-hidden="true" /> })),
            { label: 'Add or edit rolls', selected: false, action: true, icon: <Plus className="size-5 shrink-0 text-ink-muted" aria-hidden="true" /> },
          ]}
          look={{ compact: true, search: { label: 'Search saved rolls', air: 12 } }} />
      )}
    </>
  );
}

const PHONE_HEAD = { title: 'Library', subtitle: "Your campaign's collection", icon: LibraryBig, tabs: <LibraryTabs isGM={!STATE.has('player')} /> };

export default function LibraryDev() {
  const client = useQueryClient();
  // Answered as /api/config would be, before a tab reads it.
  useState(() => client.setQueryData(['server-config'], {}));
  useState(() => { if (ONE) openLibrary(ONE[0]); });
  useEffect(() => {
    const name = STATE.get('open');
    if (!name) return;
    const timer = setInterval(() => {
      const button = [...document.querySelectorAll<HTMLButtonElement>('[data-row-item] button[aria-expanded="false"]')].find((b) => b.textContent === name);
      if (!button) return;
      clearInterval(timer);
      button.click();
      button.closest('[data-row-item]')?.scrollIntoView({ block: 'start' });
    }, 100);
    return () => clearInterval(timer);
  }, []);
  if (STATE.has('menus')) {
    return (
      <main className="min-h-page bg-canvas p-6 text-ink">
        <Select aria-label="To" defaultValue="ilse" className="w-40">
          <option value="">Everyone</option>
          <optgroup label="In session"><option value="ilse">Ilse</option><option value="odo">Odo</option></optgroup>
          <optgroup label="Not in session"><option value="mara">Mara</option></optgroup>
        </Select>
        <div className="mt-6"><ActionsMenu /></div>
      </main>
    );
  }
  if (STATE.has('picker')) {
    const Picker = STATE.get('picker') === 'spells' ? SpellPicker : ItemPicker;
    return <CampaignContext.Provider value={CONTEXT}><Picker campaignId={CAMPAIGN} onClose={noop} onDone={noop} onPick={(row) => `Added ${row.name}.`} /></CampaignContext.Provider>;
  }
  return (
    <CampaignContext.Provider value={CONTEXT}>
      <InPanelContext.Provider value>
        <main className="relative z-10 min-h-page bg-canvas text-ink md:p-6">
          <h1 className="sr-only">Library tabs</h1>
          <div className={ONE ? 'grid justify-items-center' : 'mx-auto grid max-w-[60rem] justify-items-center gap-6 lg:grid-cols-2'}>
            {TABS.filter((t) => !ONE || t === ONE).map(([tab, Tab]) => (
              // The Library panel's width and surface; a list longer than the box scrolls inside it, as in the panel.
              <div key={tab} data-tab={tab} className={`w-full max-w-md overflow-hidden bg-paper-white md:rounded-xl ${ONE ? 'h-[calc(100dvh-3rem)]' : 'h-[36rem]'}`}>
                {STATE.has('phone') ? (
                  <LayoutProvider compact>
                    <PanelTabsContext.Provider value={PHONE_HEAD}><Tab isOpen onClose={noop} /></PanelTabsContext.Provider>
                  </LayoutProvider>
                ) : STATE.has('head') ? (
                  <PanelTabsContext.Provider value={PHONE_HEAD}><Tab isOpen onClose={noop} /></PanelTabsContext.Provider>
                ) : <Tab isOpen onClose={noop} />}
              </div>
            ))}
          </div>
        </main>
      </InPanelContext.Provider>
    </CampaignContext.Provider>
  );
}
