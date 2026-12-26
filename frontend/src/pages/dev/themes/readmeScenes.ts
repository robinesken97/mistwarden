// Dev only: the scenes of the README's pictures (/dev/themes-table?scene=fight|night|spells, scripts/readme-pictures.mjs),
// on the practice campaign's own maps. Names are SRD 5.1 or invented.

import { TokenDisposition, TokenType, type Token } from '@/types';
import type { MapArea } from '@/types/areas';
import type { LightSource } from '@/types/walls';
import type { TokenIcon } from '@/utils/tokenIcons';
import courtyard from '../../../../../backend/assets/practice/courtyard.png';
import wilds from '../../../../../backend/assets/practice/wilds.png';
import { token } from '../panelHarness';

const CELL = 70;

export interface ReadmeScene {
  /** In initiative order. */
  tokens: Token[];
  /** Whose turn it is. */
  turn: string;
  areas: MapArea[];
  map: { width: number; height: number; imageUrl: string; lightingEnabled?: boolean; globalIllumination?: boolean; lights?: LightSource[] };
  /** Squares still under the fog of war (column, row from the top). */
  hidden?: (column: number, row: number) => boolean;
}

/** A creature at `column`, `row` from the map's top left corner. */
const at = (rows: number, id: string, name: string, icon: TokenIcon, side: 'party' | 'foe', column: number, row: number, hp: [number, number], extra: Partial<Token> = {}): Token =>
  token(id, name, side === 'party' ? TokenType.PLAYER : TokenType.NPC, side === 'party' ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE, {
    icon, position: { x: column, y: rows - 1 - row - ((extra.size?.height ?? 1) - 1) }, showHpBar: true, hp: { current: hp[0], max: hp[1], temp: 0 }, ...extra,
  } as Partial<Token>);

/** A spell's area; `column` and `row` in squares, halves for a square's middle. */
const spellArea = (label: string, element: string, shape: MapArea['shape'], column: number, row: number, sizeFt: number, extra: Partial<MapArea> = {}): MapArea => ({
  id: label.toLowerCase(), authorId: null, audience: 'ALL', shape, anchorX: column * CELL, anchorY: row * CELL, angle: 0, sizeFt, widthFt: null,
  exact: true, element, animated: false, label, spellId: label.toLowerCase(),
  followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-14T00:00:00.000Z', ...extra,
});

/** The spells the areas came from: an instant one keeps only its outline until the damage is dealt. */
export const SCENE_SPELLS = [['fireball', 'Instantaneous'], ['cone of cold', 'Instantaneous'], ['web', 'Concentration, up to 1 hour'], ['moonbeam', 'Concentration, up to 1 minute'], ['darkness', 'Concentration, up to 10 minutes'], ['fog cloud', 'Concentration, up to 1 hour']]
  .map(([id, duration]) => ({ id, name: id, duration }));

const courtyardMap = { width: 24, height: 18, imageUrl: courtyard };
const wildsMap = { width: 20, height: 15, imageUrl: wilds };
const court = at.bind(null, courtyardMap.height);
const wild = at.bind(null, wildsMap.height);

const light = (id: string, column: number, row: number, brightRadius: number, dimRadius: number, color: string): LightSource =>
  ({ id, x: column * CELL, y: row * CELL, brightRadius, dimRadius, color, enabled: true });

const SCENES: Record<string, ReadmeScene> = {
  // A fight in the courtyard: Maren's turn, a Fireball's edge around three foes.
  fight: {
    map: courtyardMap,
    turn: 'maren',
    tokens: [
      court('maren', 'Maren', 'fighter', 'party', 11, 8, [27, 31]),
      court('ogre', 'Ogre', 'giant', 'foe', 12, 10, [28, 59], { size: { width: 2, height: 2 }, conditions: ['Poisoned'] }),
      court('tamsin', 'Tamsin', 'wizard', 'party', 10, 5, [15, 17]),
      court('captain', 'Bandit Captain', 'humanoid', 'foe', 17, 6, [38, 65]),
      court('odo', 'Odo', 'rogue', 'party', 10, 12, [9, 22], { conditions: ['Prone'] }),
      court('skeleton', 'Skeleton', 'undead', 'foe', 16, 10, [4, 13], { conditions: ['Restrained'] }),
      court('aldric', 'Aldric', 'paladin', 'party', 13, 4, [38, 44]),
    ],
    areas: [spellArea('Fireball', 'fire', 'sphere', 17, 8, 20)],
  },
  // Night in the wilds: a campfire, a lit ring of stones, a Fog Cloud over the ford, the far bank still under the fog of war.
  night: {
    map: {
      ...wildsMap, lightingEnabled: true, globalIllumination: false,
      lights: [light('fire', 5.4, 12.3, 4, 7, '#ff9a3c'), light('stones', 4.7, 3.9, 2, 4, '#7fa8ff'), light('lantern', 10.3, 9.7, 2, 4, '#ffcc66')],
    },
    turn: 'odo',
    // The party is the sample player's ('p1'), so that &player shows the night as they see it.
    tokens: [
      ...[wild('odo', 'Odo', 'rogue', 'party', 11, 8, [19, 22]), wild('maren', 'Maren', 'fighter', 'party', 6, 11, [31, 31]), wild('tamsin', 'Tamsin', 'wizard', 'party', 4, 11, [17, 17])]
        .map((t) => ({ ...t, controlledBy: 'p1' })),
      wild('wolf', 'Dire Wolf', 'beast', 'foe', 13, 5, [22, 37]),
      wild('wight', 'Wight', 'undead', 'foe', 5, 3, [45, 45]),
    ],
    areas: [spellArea('Fog Cloud', 'none', 'sphere', 13, 9, 15)],
    hidden: (column, row) => column * 32 > 15.5 * CELL || (column * 32 > 14 * CELL && row * 32 < 5 * CELL),
  },
  // Four areas at once: Web, Moonbeam, Darkness and a cone.
  spells: {
    map: courtyardMap,
    turn: 'tamsin',
    tokens: [
      court('tamsin', 'Tamsin', 'wizard', 'party', 6, 7, [15, 17]),
      court('bandit', 'Bandit', 'humanoid', 'foe', 10, 5, [11, 11], { conditions: ['Restrained'] }),
      court('ghoul', 'Ghoul', 'undead', 'foe', 14, 4, [14, 22]),
      court('cultist', 'Cultist', 'humanoid', 'foe', 19, 6, [8, 9]),
      court('hobgoblin', 'Hobgoblin', 'humanoid', 'foe', 11, 9, [11, 11]),
      court('skeleton', 'Skeleton', 'undead', 'foe', 17, 11, [9, 13]),
      court('maren', 'Maren', 'fighter', 'party', 7, 12, [21, 28]),
    ],
    areas: [
      spellArea('Web', 'none', 'cube', 11, 5, 20),
      spellArea('Moonbeam', 'radiant', 'cylinder', 14.5, 4.5, 5),
      spellArea('Darkness', 'none', 'sphere', 18.5, 7, 15),
      spellArea('Cone of Cold', 'cold', 'cone', 8, 7.5, 30, { angle: 0.45 }),
    ],
  },
};

export const readmeScene = (name: string | null): ReadmeScene | null => (name ? SCENES[name] ?? null : null);
