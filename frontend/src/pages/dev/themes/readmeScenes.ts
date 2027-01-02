// Dev only: the cast and the scenes of the README's pictures (scripts/readme-pictures.mjs), on a map of our own
// (inn.webp, drawn by inn.draw.mjs). Table, initiative, log, sheet, print and devices show the same people.
// Names are SRD 5.1 or invented.

import { TokenDisposition, TokenType, type Character, type Token } from '@/types';
import type { MapArea } from '@/types/areas';
import type { LightSource, WallSegment, WallType } from '@/types/walls';
import type { TokenIcon } from '@/utils/tokenIcons';
import { mappedEntry } from '@/utils/rules/effects/resync';
import type { FeatureOrigin } from '@/utils/rules/effects/srdFeatures';
import inn from './inn.webp';
import { token } from '../panelHarness';
import { sheet } from '../sheet/aldric';
import { sheltersFromWalls } from '@/utils/shelterFromWalls';
import { MAX_SHELTERED_AREAS } from '@/utils/weather';

const CELL = 70;
export const INN = { width: 24, height: 16, imageUrl: inn };
/** All four are Human and of this level: proficiency +4. */
const LEVEL = 9;

const attack = (name: string, attackBonus: number, damageRoll: string, damageType: string, range = 5) => ({ name, attackBonus, damageRoll, damageType, range });
const worn = (name: string, kind: string, weight: number) => ({ name, kind, weight, quantity: 1, equippable: true, equipped: true });
const carried = (name: string, kind: string, weight: number, quantity = 1) => ({ name, kind, weight, quantity });
const potion = { ...carried('Potion of Healing', 'potion', 0.5, 2), useRoll: '2d4+2', consumable: true, heals: true };

interface Member {
  class: string;
  /** STR, DEX, CON, INT, WIS, CHA. */
  scores: number[];
  /** The class's two saving throws, by their place in `scores`. */
  saves: number[];
  /** Hit points now and at most: the hit die in full at level 1, its average after, plus CON each level. */
  hp: [number, number];
  die: number;
  /** One armor at most; a shield and the fighting style counted. */
  ac: number;
  icon: TokenIcon;
  /** Feature, whether class or subclass, its owner, the level it came with. */
  features: Array<[string, FeatureOrigin['kind'], string, number]>;
  attacks: ReturnType<typeof attack>[];
  inventory: object[];
  skills: Record<string, { proficient: boolean; expertise?: boolean }>;
  /** Spell slots by level, then the spells with their level. */
  casts?: { ability: string; slots: number[]; spells: Array<[string, number]> };
  effects?: string[];
}

export const PARTY = {
  Corvin: {
    class: 'Paladin', scores: [18, 10, 14, 10, 12, 16], saves: [4, 5], hp: [62, 76], die: 10, ac: 18, icon: 'paladin', effects: ['Bless'],
    features: [['Divine Sense', 'class', 'Paladin', 1], ['Lay on Hands', 'class', 'Paladin', 1], ['Fighting Style: Dueling', 'class', 'Paladin', 2], ['Divine Smite', 'class', 'Paladin', 2],
      ['Channel Divinity: Sacred Weapon', 'subclass', 'Oath of Devotion', 3], ['Extra Attack', 'class', 'Paladin', 5], ['Aura of Protection', 'class', 'Paladin', 6], ['Aura of Devotion', 'subclass', 'Oath of Devotion', 7]],
    // A stored attack is shown as written: STR and Dueling's +2 are in the longsword's number, as in the log.
    attacks: [attack('Longsword', 8, '1d8+6', 'slashing'), attack('Javelin', 8, '1d6+4', 'piercing', 30)],
    inventory: [worn('Longsword', 'weapon', 3), worn('Shield', 'shield', 6), worn('Chain Mail', 'armor', 55), worn('Holy symbol', 'amulet', 1), carried('Javelin', 'weapon', 2, 5), potion],
    skills: { athletics: { proficient: true }, insight: { proficient: true }, persuasion: { proficient: true }, religion: { proficient: true } },
    casts: { ability: 'charisma', slots: [4, 3, 2], spells: [['Bless', 1], ['Cure Wounds', 1], ['Divine Favor', 1], ['Shield of Faith', 1], ['Aid', 2], ['Lesser Restoration', 2], ['Revivify', 3]] },
  },
  Maren: {
    class: 'Fighter', scores: [18, 12, 14, 10, 12, 10], saves: [0, 2], hp: [51, 76], die: 10, ac: 17, icon: 'fighter',
    features: [['Fighting Style: Defense', 'class', 'Fighter', 1], ['Second Wind', 'class', 'Fighter', 1], ['Action Surge', 'class', 'Fighter', 2], ['Improved Critical', 'subclass', 'Champion', 3], ['Extra Attack', 'class', 'Fighter', 5], ['Indomitable', 'class', 'Fighter', 9]],
    attacks: [attack('Greatsword', 8, '2d6+4', 'slashing')],
    inventory: [worn('Greatsword', 'weapon', 6), worn('Chain Mail', 'armor', 55), potion],
    skills: { athletics: { proficient: true }, perception: { proficient: true }, intimidation: { proficient: true } },
  },
  Tamsin: {
    class: 'Wizard', scores: [8, 14, 14, 18, 12, 10], saves: [3, 4], hp: [34, 56], die: 6, ac: 12, icon: 'wizard',
    features: [['Arcane Recovery', 'class', 'Wizard', 1], ['Sculpt Spells', 'subclass', 'School of Evocation', 2]],
    attacks: [attack('Fire Bolt', 8, '2d10', 'fire', 120), attack('Quarterstaff', 3, '1d6-1', 'bludgeoning')],
    inventory: [worn('Quarterstaff', 'weapon', 4), carried('Spellbook', 'gear', 3), potion],
    skills: { arcana: { proficient: true }, history: { proficient: true }, investigation: { proficient: true } },
    casts: { ability: 'intelligence', slots: [4, 3, 3, 3, 1], spells: [['Fire Bolt', 0], ['Magic Missile', 1], ['Shield', 1], ['Misty Step', 2], ['Web', 2], ['Darkness', 2], ['Fireball', 3], ['Cone of Cold', 5]] },
  },
  Pell: {
    class: 'Rogue', scores: [10, 18, 14, 12, 12, 12], saves: [1, 3], hp: [41, 66], die: 8, ac: 16, icon: 'rogue',
    features: [['Sneak Attack', 'class', 'Rogue', 1], ["Thieves' Cant", 'class', 'Rogue', 1], ['Cunning Action', 'class', 'Rogue', 2], ['Fast Hands', 'subclass', 'Thief', 3], ['Uncanny Dodge', 'class', 'Rogue', 5], ['Evasion', 'class', 'Rogue', 7]],
    attacks: [attack('Rapier', 8, '1d8+4', 'piercing'), attack('Shortbow', 8, '1d6+4', 'piercing', 80)],
    inventory: [worn('Rapier', 'weapon', 2), worn('Studded Leather', 'armor', 13), carried('Shortbow', 'weapon', 2), carried("Thieves' Tools", 'tool', 1)],
    skills: { stealth: { proficient: true, expertise: true }, perception: { proficient: true, expertise: true }, sleightOfHand: { proficient: true }, acrobatics: { proficient: true } },
  },
} satisfies Record<string, Member>;
export type PartyName = keyof typeof PARTY;

/** The sheet of one of the party: the same for the table, the sheet, the print and the log. */
export function castSheet(name: PartyName): Character {
  const who: Member = PARTY[name];
  const base = sheet(name, who.class, LEVEL, who.scores, who.saves, {
    background: 'Acolyte', armorClass: who.ac, hp: { current: who.hp[0], maximum: who.hp[1], temporary: 0 },
    hitDice: [{ die: `d${who.die}`, maximum: LEVEL, remaining: LEVEL, class: who.class }],
    attacks: who.attacks, inventory: who.inventory, skills: who.skills,
    currency: { pp: 0, gp: 87, ep: 0, sp: 14, cp: 9 },
    ...(who.effects && { concentration: { spell: who.effects[0] } }),
    ...(who.casts && {
      spellcasting: {
        class: who.class, ability: who.casts.ability,
        // What a concentrating caster holds (Bless) has taken a 1st level slot.
        slots: Object.fromEntries(who.casts.slots.map((total, i) => [String(i + 1), { total, expended: who.effects && i === 0 ? 1 : 0 }])),
        spells: who.casts.spells.map(([spell, level]) => ({ name: spell, level, prepared: level > 0 })),
      },
    }),
  });
  const entries: unknown[] = [];
  for (const [title, kind, owner, level] of who.features) {
    const entry = { name: title, source: owner, level, description: '' };
    entries.push(mappedEntry(entry, { kind, owner, level }, [], base.data, entries));
  }
  return { ...base, data: { ...(base.data as object), featuresAndTraits: entries } } as Character;
}

/** The enemies, with the SRD's hit points and a symbol for their kind. */
const FOES = {
  Ogre: { hp: 59, icon: 'giant', size: 2 }, 'Bandit Captain': { hp: 65, icon: 'humanoid', size: 1 }, Bandit: { hp: 11, icon: 'person', size: 1 },
  Skeleton: { hp: 13, icon: 'undead', size: 1 }, Wight: { hp: 45, icon: 'undead', size: 1 }, 'Dire Wolf': { hp: 37, icon: 'beast', size: 1 },
  Drow: { hp: 13, icon: 'humanoid', size: 1 }, Worg: { hp: 26, icon: 'monstrosity', size: 1 },
} as const;

/** A token of the cast at `column`, `row` from the map's top left corner; `hp` where it is not what the table above says. */
export function stand(name: PartyName | keyof typeof FOES, column: number, row: number, hp?: number, conditions: string[] = []): Token {
  const who = name in PARTY ? PARTY[name as PartyName] : null;
  const foe = who ? null : FOES[name as keyof typeof FOES];
  const size = foe?.size ?? 1, max = who?.hp[1] ?? foe!.hp;
  return token(name.toLowerCase().replace(/ /g, '-'), name, who ? TokenType.PLAYER : TokenType.NPC, who ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE, {
    icon: (who?.icon ?? foe!.icon) as TokenIcon, position: { x: column, y: INN.height - row - size }, size: { width: size, height: size },
    showHpBar: true, hp: { current: hp ?? who?.hp[0] ?? max, max, temp: 0 }, conditions, controlledBy: who ? 'p1' : null,
  } as Partial<Token>);
}

/** A spell's area; `column` and `row` in squares, halves for a square's middle. */
export const spellArea = (label: string, element: string, shape: MapArea['shape'], column: number, row: number, sizeFt: number, extra: Partial<MapArea> = {}): MapArea => ({
  id: label.toLowerCase(), authorId: null, audience: 'ALL', shape, anchorX: column * CELL, anchorY: row * CELL, angle: 0, sizeFt, widthFt: null,
  exact: true, element, animated: false, label, spellId: label.toLowerCase(),
  followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-14T00:00:00.000Z', ...extra,
});

/** The spells the areas came from: an instant one keeps only its outline until the damage is dealt. */
export const SCENE_SPELLS = [{ id: 'fireball', name: 'fireball', duration: 'Instantaneous' }];

const light = (id: string, column: number, row: number, brightRadius: number, dimRadius: number, color: string): LightSource =>
  ({ id, x: column * CELL, y: row * CELL, brightRadius, dimRadius, color, enabled: true });
/** A stretch of the inn's stone wall, `[x1, y1, x2, y2]` in squares. */
const wall = (type: WallType) => ([x1, y1, x2, y2]: number[], i: number): WallSegment => ({ id: `${type}-${i}`, x1: x1! * CELL, y1: y1! * CELL, x2: x2! * CELL, y2: y2! * CELL, type });
// Windows count as wall here: light and sight reach the yard through the door alone, without shards.
const WALLS: WallSegment[] = [
  ...[[14.5, 1.5, 22.5, 1.5], [22.5, 1.5, 22.5, 9.5], [14.5, 9.5, 22.5, 9.5], [14.5, 1.5, 14.5, 5.5], [14.5, 6.9, 14.5, 9.5], [20, 1.5, 20, 9.5]].map(wall('wall')),
];
/** The tavern's door, shut; the README's film opens it. */
export const INN_DOOR = wall('door-closed')([14.5, 5.5, 14.5, 6.9], 0);
/** The tavern's rooms, as From walls marks them: no weather falls inside. */
export const INN_SHELTERED = sheltersFromWalls({ ...INN, gridSize: CELL }, [...WALLS, INN_DOOR], [], MAX_SHELTERED_AREAS).added.map((box, i) => ({ id: `inn-${i}`, ...box }));

export interface ReadmeScene {
  /** In initiative order. */
  tokens: Token[];
  /** Whose turn it is. */
  turn: string;
  areas: MapArea[];
  map: typeof INN & { lightingEnabled?: boolean; explorationEnabled?: boolean; globalIllumination?: boolean; lights?: LightSource[]; wallSegments?: WallSegment[] };
}

const SCENES: Record<string, ReadmeScene> = {
  // A fight in the yard: Maren's turn, a Fireball's edge around three foes.
  fight: {
    map: INN,
    turn: 'maren',
    tokens: [
      stand('Maren', 13, 8), stand('Ogre', 10, 9, 28, ['Poisoned']), stand('Tamsin', 12, 4), stand('Bandit Captain', 10, 7, 38),
      stand('Pell', 11, 13), stand('Skeleton', 9, 11, 4, ['Restrained']), stand('Corvin', 13, 6),
    ],
    areas: [spellArea('Fireball', 'fire', 'sphere', 9, 9.5, 20)],
  },
  // Night at the inn as the party's player sees it (&player), the README's film: campfire, lantern and hearth; Corvin, the
  // player's own, walks with a torch from the fire to the shut door. The store room lies behind its wall, in the dark.
  night: {
    map: {
      ...INN, lightingEnabled: true, explorationEnabled: true, globalIllumination: false, wallSegments: [...WALLS, INN_DOOR],
      lights: [light('campfire', 6.5, 10.5, 2, 3, '#ff9a3c'), light('lantern', 13.95, 5.15, 1, 2, '#ffcc66'), light('hearth', 19.45, 2.55, 5, 10, '#ff8a3c')],
    },
    turn: 'corvin',
    tokens: [
      // A torch: 20 feet bright, 20 more dim.
      { ...stand('Corvin', 8, 9), light: { enabled: true, brightRadius: 4, dimRadius: 8, color: '#ffaa55' } },
      // The others are other players', so that only Corvin's eyes count.
      ...[stand('Maren', 6, 8), stand('Tamsin', 8, 11)].map((t) => ({ ...t, controlledBy: 'p2' })),
      // The players see no hit points of their foes.
      { ...stand('Skeleton', 17, 4), showHpBar: false },
    ],
    areas: [],
  },
};

export const readmeScene = (name: string | null): ReadmeScene | null => (name ? SCENES[name] ?? null : null);
