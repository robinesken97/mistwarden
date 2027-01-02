// Added for Mistwarden on 2026-12-14.
// ============================================
// The Spell area card beside the map's rail (night briefs p04, mock
// aura-zone 4 to 11 and 13): From spell, the template's shape and size, where
// it snaps, and, placed for everyone, its label and audience, its look, and
// what it keeps on the map: how long it lasts on the round clock, the token
// it follows, what it does to the tokens inside, and for a DM's line whether
// it blocks sight or movement. For the DM the areas of the scene follow, each
// with End.
//
// Its choices for a placed area are kept by useAreaChoices in MapCanvas, so
// a placement started here still has them once the card is put away.
// Blocks 24 px apart, a block's parts 12 (ui/Block.tsx); a field's label is
// muted 14 under the 16/600 group headers (round 7b).
// Terrain mock (14.12.): the groups (Label and who sees it, Stays on the map,
// Tokens inside, Walls) are group heads; Duration, Follows, Difficult terrain and the
// wall switches are settings rows (BlockRow), a hairline above each but the
// first under its sub-header. Difficult terrain is a switch of its own, apart
// from Nothing, Slowed and Damage (Spike Growth is both).
// ============================================

import { useEffect, useState } from 'react';
import { Droplet, EyeOff, Users } from 'lucide-react';
import { AREA_ELEMENTS, AREA_LIMITS, CONDITION_AREA_SAVES, type AreaDamageWhen, type AreaElement, type AreaKind, type TriggerFiresOn } from '@/constants/areaLimits';
import type { MapArea, NewArea } from '@/types/areas';
import type { Token } from '@/types';
import { ABILITY_KEYS, ABILITY_LABELS, fifthEditionSpellSaveDC, type AbilityKey } from '@/utils/rules/fifthEdition';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { castingClasses, sheetSpellsNamed, withNamedSpellAbility } from '@/utils/rules/spellAbility';
import { useLinkedSpells } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { api } from '@/services/api';
import { GameSystem } from '@/types/gameSystem';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { DiscContent } from '@/components/campaign/TokenSymbol';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import { Select } from '@/components/ui/Input';
import { Block, BlockHeader, BlockRow, BlockRows, BlockStack, Hint } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import EffectRow from '@/components/ui/EffectRow';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { spellSymbol } from '@/utils/libraryRowContent';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import type { SpellAoE } from '@/utils/spells';
import { SIGHT_EFFECTS, type BurningSide, type PresetEffect, type TokenLight } from '@/utils/spellAreaPresets';
import type { AoEConfig, AoEShape } from './layers/drawOverlays';
import { AREA_ELEMENT_STYLES } from './layers/drawAreas';
import type { MapAreas } from './useMapAreas';
import SpellAreaPicker, { type ChosenSpell } from './SpellAreaPicker';
import { areaParts } from './areaWords';
import type { CreatureCasting, CreatureView } from './creatureParts';
import { CardButton, Seg, GHOST_IN_ROW } from './cardParts';
import { NO_TRAP_RULES, trapRuleFields, trapRulesProblem, type TrapRules } from './trapRules';
import TriggerFields from './TriggerFields';
import { nameOption } from '@/components/ui/nameSymbol';
import { playsToken } from '@/utils/standIns';

const GRID_OR_OFF = [{ value: true, label: 'Grid' }, { value: false, label: 'Off' }];
/** The four shapes the card offers; a cylinder (a spell's) is drawn as a circle and shows as Circle. */
const SHAPES: Array<{ value: AoEShape; label: string }> = [
  { value: 'sphere', label: 'Circle' }, { value: 'cone', label: 'Cone' }, { value: 'line', label: 'Line' }, { value: 'cube', label: 'Square' },
];
const COMMON_FT = [10, 15, 20, 30];
const UNITS = { rounds: 1, minutes: 10, hours: 600 } as const;
type DurationUnit = keyof typeof UNITS | 'none';
/** The server's dice (validators/areas.ts). */
const DICE = /^[1-9]\d?d(4|6|8|10|12|20)([+-]\d{1,2})?$/;

/** An element's symbol in the Look menu: its damage type's, in that type's colour; water a drop; a plain template none. */
const elementIcon = (element: string, closed?: boolean) => (element === 'water'
  ? <Droplet className={cn('text-info-ink', closed ? 'size-3.5' : 'size-4')} aria-hidden="true" />
  : (DAMAGE_TYPES as readonly string[]).includes(element) ? <DamageTypeIcon type={element as DamageType} size={closed ? 14 : 16} /> : null);

/**
 * A closed ghost select in a block: 44 px, its words on the text edge, and the 16 px of air over and under its
 * capitals given back, so label, value and hint keep the 12 px ink rhythm (mock base.css r7 `.field>.sel`).
 */
export const GHOST_IN_BLOCK = '-my-4 -ml-3 min-h-11! w-auto self-start text-base';
/** A number box: 56 px, the size of three digits; a text field: the card's width. Both 44 px on the input fill. */
export const NUMBER_BOX = 'input-field input-field-number h-11 w-14 shrink-0 rounded-xl border-transparent px-0 py-0 text-center text-base lining-nums proportional-nums';
const TEXT_BOX = 'input-field h-11 w-full rounded-xl border-transparent text-base';
/** A dice box: the number box a little wider, five or six characters ("10d10", "4d6+10"), never the card's width. */
export const DICE_BOX = NUMBER_BOX.replace('w-14', 'w-18');
/** A save DC's box: two digits (DCs run to 30). */
export const DC_BOX = NUMBER_BOX.replace('w-14', 'w-12');
/** The card's choices for an area placed for everyone: look, label, audience, the spell it came from, and what it keeps on the map. */
export function useAreaChoices() {
  const [element, setElement] = useState<AreaElement>('fire');
  const [label, setLabel] = useState('');
  const [gmOnly, setGmOnly] = useState(false);
  // The Spell Library spell the template was filled from, which a placed area keeps a reference to, and what From spell shows of it.
  const [spellId, setSpellId] = useState<string | null>(null);
  const [spell, setSpell] = useState<ChosenSpell>(null);
  const [unit, setUnit] = useState<DurationUnit>('none');
  const [count, setCount] = useState(1);
  const [followTokenId, setFollowTokenId] = useState<string | null>(null);
  const [effect, setEffect] = useState<'none' | 'slowed' | 'damage'>('none');
  const [dice, setDice] = useState('');
  const [damageType, setDamageType] = useState<DamageType>('fire');
  const [saveAbility, setSaveAbility] = useState<AbilityKey | null>(null);
  const [saveDc, setSaveDc] = useState<number | null>(null);
  const [blocksSight, setBlocksSight] = useState(false);
  const [blocksMovement, setBlocksMovement] = useState(false);
  // Its squares difficult terrain (terrain mock 11): on for the spells that make it (utils/spells.ts DIFFICULT_TERRAIN_SPELLS).
  const [difficult, setDifficult] = useState(false);
  // What the area does to sight, from its spell (utils/spellAreaPresets.ts): Fog Cloud heavily obscured, Darkness magical
  // darkness, Light a light. Kept beside Tokens inside, which says what it does to the creatures; until the shape changes.
  // shortcut: no row of the card shows it (no mock yet); the area's look and label name the spell.
  const [sight, setSight] = useState<PresetEffect | null>(null);
  // Wall of Fire's burning side (utils/spellAreaPresets.ts), placed as a trigger beside the DM's wall (map/spellWalls.ts).
  const [burningSide, setBurningSide] = useState<BurningSide | null>(null);
  // D2: a foot inside costs this many feet (Plant Growth, Wall of Thorns: 4), with Difficult terrain; null: double.
  const [movementCost, setMovementCost] = useState<number | null>(null);
  // D2: when its dice are dealt (Spike Growth per 5 ft moved, Flaming Sphere at a turn's end), from its spell.
  const [damageWhen, setDamageWhen] = useState<AreaDamageWhen>('enter');
  // D2: the spell needs concentration, and whose holds the area (a character id, or a creature's token id): it ends with that concentration.
  const [concentration, setConcentration] = useState(false);
  const [concentrationOf, setConcentrationOf] = useState<string | null>(null);
  // Filled in by a cast (the sheet's Place area), not picked here: it holds for that one area only.
  const [casterFilled, setCasterFilled] = useState(false);
  // The sheet the area was cast from, for that one area too.
  const [castBy, setCastBy] = useState<string | null>(null);
  const dropFilledCaster = () => { setCastBy(null); if (casterFilled) { setConcentrationOf(null); setCasterFilled(false); } };
  // Faerie Fire's outline (utils/spellAreaPresets.ts): a light on each token in the area, which the DM's placement adds (map/spellLights.ts).
  const [tokenLight, setTokenLight] = useState<TokenLight | null>(null);
  // The inventory item the area was placed from (terrain mock 15), until the shape changes or a spell is picked.
  const [fromItem, setFromItem] = useState<SpellAoE['fromItem'] | null>(null);
  // Place: Area, or the DM's Trigger (p10), a square that waits for a creature; hidden and once only by default (trig-item 9, Q1 a).
  const [kind, setKind] = useState<AreaKind>('area');
  const [firesOn, setFiresOn] = useState<TriggerFiresOn>('any');
  const [creatureType, setCreatureType] = useState<string>('undead');
  const [hiddenFromPlayers, setHiddenFromPlayers] = useState(true);
  const [onceOnly, setOnceOnly] = useState(true);
  // A trap's own (TriggerFields' fold): the DCs to notice, disarm and dispel it, whether it is magical (null: not said), the feet it drops a creature.
  const [detectDc, setDetectDc] = useState<number | null>(null);
  const [disableDc, setDisableDc] = useState<number | null>(null);
  const [dispelDc, setDispelDc] = useState<number | null>(null);
  const [magical, setMagical] = useState<boolean | null>(null);
  const [fallFt, setFallFt] = useState<number | null>(null);
  // The rest of a trap's rules (TrapRulesWindow).
  const [trapRules, setTrapRules] = useState<TrapRules>(NO_TRAP_RULES);
  const saveOfSpell = (name: string) => CONDITION_AREA_SAVES[name.trim().toLowerCase()] ?? null;
  // The save of a spell whose area gives a condition (Web): its DC counts though the area deals no dice.
  const conditionSave = spellId && spell?.spellId === spellId ? saveOfSpell(spell.label) : null;
  /** A spell's look, name and reference, and its clock, dice and save where the library has them. */
  const applySpell = (aoe: SpellAoE) => {
    setElement(aoe.element);
    setLabel(aoe.label.slice(0, AREA_LIMITS.maxLabelLength));
    setSpellId(aoe.spellId);
    setSpell({ spellId: aoe.spellId, label: aoe.label, about: aoe.about });
    setDifficult(!!aoe.difficult);
    setMovementCost(aoe.movementCost ?? null);
    setConcentration(!!aoe.concentration);
    if (!aoe.concentration) setConcentrationOf(null);
    else if (aoe.casterId) setConcentrationOf(aoe.casterId);
    else dropFilledCaster();
    setCasterFilled(!!(aoe.concentration && aoe.casterId));
    setCastBy(aoe.sheetId ?? null);
    setDamageWhen(aoe.zone?.damageWhen ?? 'enter');
    setFromItem(aoe.fromItem ?? null);
    // A wall spell's wall: the DM's switches start as the spell's wall blocks (zone() sends them for the DM's line only).
    setBlocksSight(!!aoe.wall?.blocksSight);
    setBlocksMovement(!!aoe.wall?.blocksMovement);
    setBurningSide(aoe.wall?.burningSide ?? null);
    setTokenLight(aoe.tokenLight ?? null);
    const preset = aoe.zone?.effect;
    setSight(preset && SIGHT_EFFECTS.has(preset) ? preset : null);
    if (!aoe.zone) return;
    const { rounds, damage } = aoe.zone;
    const fits = rounds !== null && rounds <= AREA_LIMITS.maxRounds;
    const unitFor: DurationUnit = !fits ? 'none' : rounds % 600 === 0 ? 'hours' : rounds % 10 === 0 ? 'minutes' : 'rounds';
    setUnit(unitFor);
    if (fits) setCount(rounds / (unitFor === 'none' ? 1 : UNITS[unitFor]));
    // Slowed where the spell says (Spirit Guardians), Nothing where it deals nothing to the tokens inside, else Damage with its dice.
    setEffect(preset === 'slowed' ? 'slowed' : preset === 'none' || !damage ? 'none' : 'damage');
    setDice(damage ?? '');
    if (aoe.zone.damageType) setDamageType(aoe.zone.damageType);
    // A condition spell's save is its own, whatever the library row says (the server fills it so).
    setSaveAbility(saveOfSpell(aoe.label) ?? aoe.zone.saveAbility);
    // A wand casts with its own DC (utils/itemAreas.ts).
    setSaveDc(aoe.zone.saveDc ?? null);
  };
  /**
   * What a placed area keeps on the map, as area:add takes it, or the reason it
   * cannot be placed yet (Damage with no dice). A wall's flags are the DM's, on a line.
   */
  const zone = (shape: AoEShape, isGM: boolean): Partial<NewArea> | string => {
    const typed = dice.trim().toLowerCase();
    if (kind === 'trigger' && isGM) return triggerFields(typed);
    if (effect === 'damage' && !DICE.test(typed)) return 'Type the damage dice first, as 3d8';
    const deals = effect !== 'none' && DICE.test(typed);
    // No dice, but a condition to save against: the typed DC goes with its save.
    // "None" drops it.
    const conditionDc = !deals && conditionSave !== null && saveAbility !== null && saveDc !== null;
    return {
      followTokenId,
      remainingRounds: unit === 'none' ? null : Math.min(AREA_LIMITS.maxRounds, Math.max(1, count) * UNITS[unit]),
      // The sight effect is the stored one where there is one; a sight area's dice are dealt as well (Cloudkill).
      effect: sight ?? effect,
      damage: deals ? typed : null,
      damageType: deals ? damageType : null,
      saveAbility: deals ? saveAbility : conditionDc ? conditionSave : null,
      saveDc: (deals && saveAbility) || conditionDc ? saveDc : null,
      difficultTerrain: difficult,
      movementCost: difficult ? movementCost : null,
      damageWhen: deals ? damageWhen : 'enter',
      concentrationOf,
      ...(castBy && { casterCharacterId: castBy }),
      ...(isGM && shape === 'line' && { blocksSight, blocksMovement }),
    };
  };
  /**
   * A trigger as area:add takes it (backend validators/areas.ts): no follow, wall or zone effect, a neutral look (the
   * layer draws it in the accent), sent to everyone but hidden from the players while `hiddenFromPlayers` (the server's areaSentTo).
   */
  const triggerFields = (typed: string): Partial<NewArea> | string => {
    if (typed && !DICE.test(typed)) return 'Type the damage dice as 3d8, or leave them empty';
    const deals = DICE.test(typed);
    // Nothing works a trigger's DC out (it follows nobody): a save with dice needs one typed.
    if (deals && saveAbility && saveDc === null) return 'Type the save DC first.';
    const problem = trapRulesProblem(trapRules, { saveAbility, saveDc, fallFt });
    if (problem) return problem;
    const more = trapRuleFields(trapRules, { deals, saveAbility });
    // A save counts with something to save against: the dice, the extra ones, a condition.
    const saves = (deals || !!more.extraDamage || !!more.condition) && saveAbility !== null;
    if (saves && saveDc === null) return 'Type the save DC first.';
    return {
      kind: 'trigger', audience: 'ALL', element: 'none', followTokenId: null, effect: 'none',
      remainingRounds: unit === 'none' ? null : Math.min(AREA_LIMITS.maxRounds, Math.max(1, count) * UNITS[unit]),
      damage: deals ? typed : null,
      damageType: deals ? damageType : null,
      saveAbility: saves ? saveAbility : null,
      saveDc: saves ? saveDc : null,
      triggerFiresOn: firesOn,
      triggerCreatureType: firesOn === 'kind' ? creatureType : null,
      onceOnly,
      hiddenFromPlayers,
      // Only what was set, so the usual trigger is sent as ever; a DC to dispel goes with magic alone (the server's rule).
      ...(detectDc !== null && { detectDc }),
      ...(disableDc !== null && { disableDc }),
      ...(magical !== null && { magical }),
      ...(magical && dispelDc !== null && { dispelDc }),
      ...(fallFt !== null && { fallFt }),
      ...more,
    };
  };
  return {
    kind, setKind, firesOn, setFiresOn, creatureType, setCreatureType, hiddenFromPlayers, setHiddenFromPlayers, onceOnly, setOnceOnly,
    detectDc, setDetectDc, disableDc, setDisableDc, dispelDc, setDispelDc, magical, setMagical, fallFt, setFallFt, trapRules, setTrapRules,
    element, setElement, label, setLabel, gmOnly, setGmOnly, spellId, applySpell, zone,
    /** A changed shape lets go of the spell, and of the item, the area was filled from, and of what its spell does to sight and its burning side. */
    setSpellId: (id: string | null) => {
      setSpellId(id);
      if (id === null) { dropFilledCaster(); setFromItem(null); setSight(null); setBurningSide(null); setMovementCost(null); setDamageWhen('enter'); setConcentration(false); setTokenLight(null); }
    },
    /** Feet a foot inside costs, with Difficult terrain (Plant Growth: 4); null: double. */
    movementCost,
    /** When the dice are dealt (constants/areaLimits.ts AREA_DAMAGE_WHEN), from the spell. */
    damageWhen,
    /** Whether the spell needs concentration, and whose holds the area. */
    concentration, concentrationOf,
    setConcentrationOf: (id: string | null) => { setConcentrationOf(id); setCasterFilled(false); },
    /** An area was placed with these choices. */
    placed: dropFilledCaster,
    /** What the area does to sight (heavily obscured, magical darkness, a light), from its spell; null for nothing. */
    sight,
    /** A wall spell's burning side, which the DM's placement adds as a trigger (map/spellWalls.ts). */
    burningSide,
    /** A light the spell puts on each token in its area (Faerie Fire), which the DM's placement adds (map/spellLights.ts). */
    tokenLight,
    difficult, setDifficult,
    /** The item From item names (terrain mock 15). */
    fromItem,
    /** The spell From spell names: the one the template was filled from, until the shape changes. */
    spell: spellId && spell?.spellId === spellId ? spell : null,
    unit, setUnit, count, setCount, followTokenId, setFollowTokenId, effect, setEffect, dice, setDice,
    conditionSave,
    damageType, setDamageType, saveAbility, setSaveAbility, saveDc, setSaveDc, blocksSight, setBlocksSight, blocksMovement, setBlocksMovement,
  };
}
export type AreaChoices = ReturnType<typeof useAreaChoices>;

export interface SpellAreaCardProps {
  campaignId: string | undefined;
  isGM: boolean;
  /** Whether this member may place an area for everyone (utils/drawingRules.ts canDraw). */
  mayDraw: boolean;
  coarsePointer: boolean;
  userId: string | undefined;
  /** The map's tokens, for Follows and the DM's list. */
  tokens: readonly Token[];
  config: AoEConfig;
  setConfig: React.Dispatch<React.SetStateAction<AoEConfig>>;
  anchored: boolean;
  clearAnchor: () => void;
  snap: boolean;
  setSnap: (on: boolean) => void;
  persist: boolean;
  setPersist: (on: boolean) => void;
  choices: AreaChoices;
  areas: MapAreas;
  /** A spell's area: its template, look and name (MapCanvas applySpellAoE). */
  onSpell: (aoe: SpellAoE) => void;
  /** Told before the areas are cleared, so a tapped one is let go. */
  onCleared: () => void;
  /** The map's feet per square: a trigger covers one square. */
  feetPerSquare?: number;
  /** The map's doors, which may set a trap off (trapRules.ts trapDoors). */
  doors?: ReadonlyArray<{ id: string; name: string }>;
}
const NO_DOORS: ReadonlyArray<{ id: string; name: string }> = [];

export default function SpellAreaCard({
  campaignId, isGM, mayDraw, coarsePointer, userId, tokens, config, setConfig, anchored, clearAnchor, snap, setSnap, persist, setPersist, choices, areas, onSpell, onCleared, feetPerSquare = 5, doors = NO_DOORS,
}: SpellAreaCardProps) {
  const [clearArmed, setClearArmed] = useState(false);
  const sizeLabel = config.shape === 'sphere' || config.shape === 'cylinder' ? 'Radius' : config.shape === 'cube' ? 'Side' : 'Length';
  const aims = config.shape === 'cone' || config.shape === 'line';
  // A player may have an area follow only a token they control (the server's rule); an object is never followed.
  const followable = tokens.filter((t) => t.type !== 'object' && (isGM || playsToken(userId, t)));
  const followed = followable.find((t) => t.id === choices.followTokenId);
  // Whose concentration may hold it: a character's token, a player's own only, or for the DM a creature with a stat block (the server's rule, services/areaConcentration.ts).
  const holderId = (t: Token) => t.characterId ?? t.id;
  const casters = followable.filter((t, i, all) => (!!t.characterId || (isGM && !!t.statBlock)) && all.findIndex((o) => holderId(o) === holderId(t)) === i);
  // Whose DC an empty box stands for: the followed character's, else for a condition its caster's, a creature's too (areaZones areaSaveDc).
  const caster = followed?.characterId ? followed : choices.conditionSave && choices.concentrationOf ? tokens.find((t) => holderId(t) === choices.concentrationOf) : undefined;
  const casterDc = useCasterDc(caster, campaignId, { name: choices.spell?.label ?? choices.label, id: choices.spellId });
  // The DM's list holds the triggers too, so a kept one can be ended (p10).
  const placed = areas.areas;
  const theirs = isGM ? areas.areas.length > 0 : areas.areas.some((a) => a.authorId === userId && areas.mayErase(a));
  // Place: Trigger (p10, mock trig-item 4), the DM's: one square on the grid, kept on the map, its own fields (TriggerFields).
  const trigger = isGM && mayDraw && choices.kind === 'trigger';
  // One square of the map, whose scale may change while the card is open.
  useEffect(() => {
    if (trigger) setConfig((prev) => (prev.sizeFt === feetPerSquare ? prev : { ...prev, sizeFt: feetPerSquare }));
  }, [trigger, feetPerSquare, setConfig]);
  const place = (kind: 'area' | 'trigger') => {
    choices.setKind(kind);
    if (kind !== 'trigger') return;
    setConfig((prev) => ({ ...prev, shape: 'cube', sizeFt: feetPerSquare }));
    setSnap(true);
    setPersist(true);
    clearAnchor();
  };
  return (
    <BlockStack>
      {/* The tool casts nothing and spends nothing: said before the first pick. */}
      {!trigger && !choices.spell && !choices.fromItem && <Hint>It shows an area on the map and spends nothing.</Hint>}
      {isGM && mayDraw && (
        <Block>
          <FieldLabel as="div">Place</FieldLabel>
          <Seg size="field" label="Place" caption={null} options={[{ value: 'area', label: 'Area' }, { value: 'trigger', label: 'Trap' }]} value={choices.kind} onChange={(v) => v !== null && place(v as 'area' | 'trigger')} />
          <Hint>Area draws a shape on the map. Trap is a hidden square that waits for a creature.</Hint>
        </Block>
      )}
      {trigger && <TriggerFields campaignId={campaignId} choices={choices} doors={doors} />}
      {!trigger && (<>
      {campaignId && <SpellAreaPicker campaignId={campaignId} chosen={choices.spell} onPick={onSpell} item={choices.fromItem} />}
      <Block>
        <FieldLabel as="div">Shape</FieldLabel>
        <Seg
          size="field"
          label="Shape"
          caption={null}
          options={SHAPES}
          value={config.shape === 'cylinder' ? 'sphere' : config.shape}
          onChange={(shape) => { if (shape) { setConfig((prev) => ({ ...prev, shape })); choices.setSpellId(null); } }}
        />
      </Block>
      <Block>
        <FieldLabel htmlFor="spell-area-size">{`${sizeLabel} in feet`}</FieldLabel>
        {/* The typed number and the common sizes on one 44 px line (mock legend 7). */}
        <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3">
          <input
            id="spell-area-size"
            type="number"
            min={5}
            max={500}
            step={5}
            value={config.sizeFt}
            onChange={(e) => setConfig((prev) => ({ ...prev, sizeFt: Math.max(5, parseInt(e.target.value) || 5) }))}
            className={NUMBER_BOX}
          />
          <div className="grid">
            <Seg
              size="beside"
              label="Common sizes in feet"
              caption={null}
              options={COMMON_FT.map((ft) => ({ value: ft, label: String(ft) }))}
              value={COMMON_FT.includes(config.sizeFt) ? config.sizeFt : null}
              onChange={(ft) => ft !== null && setConfig((prev) => ({ ...prev, sizeFt: ft }))}
            />
          </div>
        </div>
        <Hint>5 ft is one square. Type any size or tap a common one.</Hint>
      </Block>
      {config.shape === 'line' && (
        <Block>
          <FieldLabel htmlFor="spell-area-width">Width in feet</FieldLabel>
          <input
            id="spell-area-width"
            type="number"
            min={5}
            max={100}
            step={5}
            value={config.widthFt ?? 5}
            onChange={(e) => setConfig((prev) => ({ ...prev, widthFt: Math.max(5, parseInt(e.target.value) || 5) }))}
            className={NUMBER_BOX}
          />
        </Block>
      )}
      {/* Alt's free placement, for a finger or a pen. */}
      <Block>
        <FieldLabel as="div">Snap</FieldLabel>
        <Seg size="field" label="Snap" caption={null} options={GRID_OR_OFF} value={snap} onChange={(v) => v !== null && setSnap(v)} />
      </Block>
      {/* Place for everyone: a stored area the whole table sees, in an element's look. */}
      {mayDraw && (
        <SettingsRow bare label="Place for everyone" hint="Stays on the map for the table. Off, only you see the shape.">
          <OnOff label="Place for everyone" checked={persist} onChange={(on) => { setPersist(on); clearAnchor(); }} />
        </SettingsRow>
      )}
      {mayDraw && persist && (<>
        <Block>
          {/* The DM's label heads two controls (a sub-header), a player's only the field. */}
          {isGM
            ? <BlockHeader as="label" htmlFor="spell-area-label" tone="sub">Label and who sees it</BlockHeader>
            : <FieldLabel htmlFor="spell-area-label">Label</FieldLabel>}
          <input
            id="spell-area-label"
            type="text"
            value={choices.label}
            maxLength={AREA_LIMITS.maxLabelLength}
            onChange={(e) => choices.setLabel(e.target.value)}
            placeholder="Optional"
            className={TEXT_BOX}
          />
          {isGM && (
            <Seg<boolean>
              size="field"
              label="Who sees it"
              caption={null}
              options={[{ value: false, label: 'Everyone', icon: Users }, { value: true, label: 'Only me', icon: EyeOff }]}
              value={choices.gmOnly}
              onChange={(v) => v !== null && choices.setGmOnly(v)}
            />
          )}
        </Block>
        <Block>
          <FieldLabel as="div">Look</FieldLabel>
          <Select aria-label="Element" value={choices.element} onChange={(e) => choices.setElement(e.target.value as AreaElement)} optionIcon={elementIcon} menuColumns={2} className={GHOST_IN_BLOCK}>
            {AREA_ELEMENTS.map((element) => <option key={element} value={element}>{AREA_ELEMENT_STYLES[element].name}</option>)}
          </Select>
        </Block>
        {/* Stays on the map: Duration and Follows as settings rows, the control at the right (terrain mock 17). */}
        <Block className={choices.unit === 'none' ? '[--select-col:8.25rem]' : undefined}>
          <BlockHeader as="h4" tone="sub">Stays on the map</BlockHeader>
          <BlockRows>
            <BlockRow
              label="Duration"
              hint={choices.unit === 'none' ? 'It stays until it is ended.' : followed ? `Counts down from ${tokenDisplayName(followed)}'s turn.` : 'Then it ends by itself.'}
            >
              {/* The row's trailing slots (ui/Row): the number box, then the unit. */}
              <>
                {choices.unit !== 'none' && (
                  <input
                    id="spell-area-rounds"
                    aria-label="Duration"
                    type="number"
                    min={1}
                    max={999}
                    value={choices.count}
                    onChange={(e) => choices.setCount(Math.max(1, parseInt(e.target.value) || 1))}
                    className={NUMBER_BOX.replace('w-14', 'w-11')}
                  />
                )}
                <Select aria-label="Duration unit" value={choices.unit} onChange={(e) => choices.setUnit(e.target.value as DurationUnit)} className={cn(GHOST_IN_ROW, choices.unit !== 'none' && '-ml-3')}>
                  <option value="none">Until ended</option>
                  <option value="rounds">Rounds</option>
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                </Select>
              </>
            </BlockRow>
            <BlockRow label="Follows" hint="Moves with this token">
              <Select aria-label="Follows" value={choices.followTokenId ?? ''} onChange={(e) => choices.setFollowTokenId(e.target.value || null)} className={GHOST_IN_ROW}>
                <option value="" data-hint="Stays where placed">Nobody</option>
                {followable.map((t) => <option key={t.id} value={t.id}>{tokenDisplayName(t)}</option>)}
              </Select>
            </BlockRow>
            {(choices.concentration || choices.concentrationOf) && (
              <BlockRow label="Concentration" hint="Ends when this caster's concentration ends.">
                <Select aria-label="Concentration" value={choices.concentrationOf ?? ''} onChange={(e) => choices.setConcentrationOf(e.target.value || null)} className={GHOST_IN_ROW}>
                  <option value="" data-hint="Ends by hand or its clock">Nobody</option>
                  {casters.map((t) => <option key={holderId(t)} value={holderId(t)}>{tokenDisplayName(t)}</option>)}
                </Select>
              </BlockRow>
            )}
          </BlockRows>
        </Block>
        <Block>
          <BlockHeader as="h4" tone="sub">Tokens inside</BlockHeader>
          <Seg
            size="field"
            label="Tokens inside"
            caption={null}
            options={[{ value: 'none', label: 'Nothing' }, { value: 'slowed', label: 'Slowed' }, { value: 'damage', label: 'Damage' }]}
            value={choices.effect}
            onChange={(v) => v !== null && choices.setEffect(v as 'none' | 'slowed' | 'damage')}
          />
          {choices.effect !== 'none' && (
            // The dice box sized for its longest usual dice ("10d10", "2d4+2"), as the size box above it; the type beside it.
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={choices.dice}
                onChange={(e) => choices.setDice(e.target.value)}
                placeholder="3d8"
                aria-label="Damage dice"
                spellCheck={false}
                autoComplete="off"
                className={DICE_BOX}
              />
              <DamageTypeSelect aria-label="Damage type" value={choices.damageType} onChange={choices.setDamageType} className="-ml-3 w-auto text-base" />
            </div>
          )}
          {/* Spike Growth's damage comes per 5 ft moved, not on a turn: the note no longer says when (terrain mock 10). */}
          <Hint>{choices.effect === 'damage' && choices.damageWhen === 'moved'
            ? 'Damage: rolled for every 5 ft a creature moves inside it.'
            : choices.effect === 'damage' && choices.damageWhen === 'turnEnd'
              ? 'Damage: to a creature that ends its turn within reach, or that its caster rams with it.'
              : 'Slowed: speed halved inside it. Damage: the spell\'s roll is suggested, you confirm.'}</Hint>
          <BlockRows ruleFirst>
            {(choices.effect !== 'none' || choices.conditionSave) && <SaveRow choices={choices} caster={caster} casterDc={casterDc} />}
            <BlockRow label="Difficult terrain" hint={choices.movementCost ? `Every foot through it costs ${choices.movementCost} feet.` : 'Moving through it costs double.'}>
              <OnOff label="Difficult terrain" checked={choices.difficult} onChange={choices.setDifficult} />
            </BlockRow>
          </BlockRows>
        </Block>
        {isGM && config.shape === 'line' && (
          <RowGroup as="div" headAs="h4" title="Walls" note="Walls and lines only. Wall of Fire blocks neither, it burns what crosses it.">
            <BlockRows>
              <BlockRow label="Blocks sight" hint="Tokens cannot see through it.">
                <OnOff label="Blocks sight" checked={choices.blocksSight} onChange={choices.setBlocksSight} />
              </BlockRow>
              <BlockRow label="Blocks movement" hint="Tokens cannot walk through it.">
                <OnOff label="Blocks movement" checked={choices.blocksMovement} onChange={choices.setBlocksMovement} />
              </BlockRow>
            </BlockRows>
          </RowGroup>
        )}
      </>)}
      <Block>
        <Hint>
          {persist
            ? aims
              ? (anchored ? 'Tap where it points to place it for everyone.' : 'Tap its square, then where it points.')
              : 'Tap the map to place it for everyone.'
            : anchored ? 'Tap the map to move it.' : 'Tap the map to place the shape.'}
          {/* Cone and line pivot about the square clicked; a finger has no hover to aim with, nor an Alt key. */}
          {aims && ' ' + (anchored
            ? (coarsePointer ? 'Drag from its square to aim it.' : 'Move the pointer to aim it round that square.')
            : !snap ? 'Placed freely, off the grid.'
              : coarsePointer ? 'Snap Off places it freely, off the grid.' : 'Alt+click places it freely, off the grid.')}
        </Hint>
        {anchored && <CardButton onClick={clearAnchor}>Clear placement</CardButton>}
      </Block>
      </>)}
      {/* The DM's list of the scene's areas (mock 13): each a library row, End in a fixed slot. */}
      {isGM && placed.length > 0 && <AreaList campaignId={campaignId} placed={placed} tokens={tokens} onEnd={areas.erase} />}
      {/* Clear the placed areas: the GM's every one, a player's own. */}
      {theirs && (
        <CardButton
          danger
          onClick={() => {
            if (!clearArmed) { setClearArmed(true); return; }
            setClearArmed(false);
            onCleared();
            areas.clear();
          }}
          onBlur={() => setClearArmed(false)}
        >
          {clearArmed ? 'Press again to clear' : isGM ? 'Clear all areas' : 'Clear my areas'}
        </CardButton>
      )}
    </BlockStack>
  );
}

/**
 * The save as a settings row (Robin 14.12.: no lone control in a gap): Save, what it does, and at the row's end the ability
 * (a ghost select) and, with one, its DC. An empty DC is the caster's spell save DC (the server's areaSaveDc): the box shows
 * it as its placeholder and the second line says whose it is, typing overrides it (Robin 14.12.). Following nobody (a trigger, or an
 * area left alone), there is no DC to fall back to: "Type the DC".
 */
export function SaveRow({ choices, caster, casterDc = null }: { choices: AreaChoices; caster?: Token; /** The caster's spell save DC (useCasterDc); none for a trigger. */ casterDc?: number | null }) {
  // An area of a spell that gives a condition saves with that spell's ability: only it, or none.
  const locked = choices.kind === 'area' ? choices.conditionSave : null;
  // Short enough for one line at 360 beside the select and the DC.
  const hint = !choices.saveAbility ? 'Full damage'
    : choices.saveDc !== null ? (choices.effect === 'none' && choices.kind === 'area' ? 'On a failure' : 'Half damage')
    : casterDc !== null && caster ? `${tokenDisplayName(caster)}'s DC`
    : 'Type the DC';
  return (
    <BlockRow label="Save" hint={hint}>
      {/* As Duration's: the DC box, then the ability ("14 WIS", as the meta line's "DC 14 WIS"), its chevron on the row's edge. */}
      <>
        {choices.saveAbility && (
          <input
            type="number"
            min={AREA_LIMITS.minSaveDc}
            max={AREA_LIMITS.maxSaveDc}
            value={choices.saveDc ?? ''}
            placeholder={casterDc !== null ? String(casterDc) : 'DC'}
            aria-label="Save DC"
            onChange={(e) => choices.setSaveDc(e.target.value === '' ? null : Math.min(AREA_LIMITS.maxSaveDc, Math.max(AREA_LIMITS.minSaveDc, parseInt(e.target.value) || AREA_LIMITS.minSaveDc)))}
            className={DC_BOX}
          />
        )}
        <Select aria-label="Saving throw" value={choices.saveAbility ?? ''} onChange={(e) => choices.setSaveAbility((e.target.value || null) as AbilityKey | null)} optionIcon={nameOption('ability')} className={cn(GHOST_IN_ROW, choices.saveAbility && '-ml-3')}>
          {/* A condition spell's save cannot be switched off: the server fills it in. */}
          {(!locked || !choices.saveAbility) && <option value="">None</option>}
          {/* The code, as the meta line writes the save, so Constitution and its DC leave "Half damage" one line at 360; the name in the menu. */}
          {ABILITY_KEYS.filter((k) => !locked || k === locked).map((k) => <option key={k} value={k} data-hint={ABILITY_LABELS[k]}>{k.toUpperCase()}</option>)}
        </Select>
      </>
    </BlockRow>
  );
}

/** A creature's save DC for the spell, of the trait that lists it, else of the first with one, as the server takes it (backend utils/creatureSpells.ts spellDcOf): the server reads its stat block for the DM. */
function useCreatureDc(token: Token | undefined, spell: string): number | null {
  const socket = useOptionalWebSocket()?.socket;
  const mapId = useGameStore((s) => s.tokensMapId);
  const id = token && !token.characterId ? token.id : null;
  const [found, setFound] = useState<{ id: string; casting: CreatureCasting[] } | null>(null);
  useEffect(() => {
    if (!id || !mapId || !socket) return;
    let live = true;
    void socket.getCreature(mapId, id).then((ack) => { if (live) setFound({ id, casting: ack.ok ? (ack.creature as CreatureView).spellcasting ?? [] : [] }); });
    return () => { live = false; };
  }, [id, mapId, socket]);
  const casting = id && found?.id === id ? found.casting : [];
  const name = spell.toLowerCase();
  return (casting.find((t) => [t.atWill, ...t.levels.map((l) => l.spells), t.perDay].flat().some((s) => s.name.toLowerCase() === name)) ?? casting.find((t) => t.saveDc !== null))?.saveDc ?? null;
}

/** The caster's save DC for the area's spell, the server's fallback for an area without its own (areaZones areaSaveDc); null without one. */
export function useCasterDc(token: Token | undefined, campaignId?: string, spell?: { name: string; id: string | null }): number | null {
  const id = token?.characterId ?? null;
  const [found, setFound] = useState<{ id: string; sheet: unknown } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    // Read once per character the area follows; a sheet the viewer may not read leaves it null ("Type the DC").
    api.getCharacter(id)
      .then(({ character }) => { if (live) setFound({ id, sheet: character.gameSystem === GameSystem.FIFTH_EDITION ? character.data : null }); })
      .catch(() => { if (live) setFound({ id, sheet: null }); });
    return () => { live = false; };
  }, [id]);
  const sheet = id && found?.id === id ? found.sheet : null;
  const spells = sheet && (spell?.name || spell?.id) ? sheetSpellsNamed(sheet, spell) : [];
  const { linked } = useLinkedSpells(campaignId ?? null, castingClasses(sheet).length > 1 ? spells : []);
  const creature = useCreatureDc(token, spell?.name ?? '');
  return !id ? creature : sheet ? fifthEditionSpellSaveDC(withNamedSpellAbility(sheet, spells, linked.map((s) => s?.classes))) : null;
}

/** The DM's "Areas on this scene": each area's spell symbol in its school's ring, its label, the meta line and End. */
function AreaList({ campaignId, placed, tokens, onEnd }: { campaignId: string | undefined; placed: MapArea[]; tokens: readonly Token[]; onEnd: (area: MapArea) => void }) {
  // The spells of the placed areas, for their school's symbol; asked only where an area came from one.
  const spells = useCampaignSpellsQuery(campaignId ?? null, !!campaignId && placed.some((a) => a.spellId));
  return (
    <Block>
      <BlockHeader tone="sub" as="h4" count={placed.length}>Areas on this scene</BlockHeader>
      <ul aria-label="Areas on this scene" className="row-list">
        {placed.map((area) => {
          const symbol = spellSymbol(area.spellId ? spells.data?.find((s) => s.id === area.spellId) : null);
          return (
            <EffectRow
              key={area.id}
              icon={<DiscContent src={symbol.src} icon={symbol.icon} half />}
              ring={symbol.ring}
              tier={symbol.tier}
              name={area.label ?? (area.kind === 'trigger' ? 'Trap' : 'Area')}
              parts={areaParts(area, tokens)}
              actions={[{ label: 'End', onClick: () => onEnd(area) }]}
            />
          );
        })}
      </ul>
    </Block>
  );
}
