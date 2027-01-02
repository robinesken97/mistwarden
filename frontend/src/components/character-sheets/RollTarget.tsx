// Added for Mistwarden on 2026-12-14.
// ============================================
// The Target and Applies parts of the sheet's roll popup (approved mock
// ctx 3, 5, 9 and 11): an attack's target picked from the tokens on the map,
// nearest first, and what the app reads from it (rules/targetContext.ts).
//
// `useRollTable` reads the table (the map on screen, its tokens and the
// table's effects) from the campaign and the game store; it is mounted only
// while the popup is open, so the sheet does not draw again on every token
// move. The blocks below are drawn from what they are given, so the dev page
// (/dev/roll) and the tests draw them with no table behind them.
// ============================================

import { useState } from 'react';
import { Ruler } from 'lucide-react';
import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useCombatState, useCurrentTurnTokenId, useGameStore, useSelectedTokenId, useTokenList } from '@/stores/gameStore';
import type { Token } from '@/types';
import { Select } from '@/components/ui/Select';
import { PartsLine } from '@/components/ui/TermParts';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { cn } from '@/utils/cn';
import StateIcon from '@/components/ui/StateIcon';
import { nameSymbol } from '@/components/ui/nameSymbol';
import GlyphIcon from '@/components/ui/GlyphIcon';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { STATE_ICON_GLYPHS, type StateIcon as StateIconName, type StateIconGlyph } from '@/components/campaign/map/stateIconData';
import { pageSides } from '@/utils/tokenSides';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { DISPOSITION_WORDS } from '@/utils/tokenColours';
import { tokenDistanceFt, type ContextEffect, type ContextMap, type FeatureOnTarget, type TargetDisposition } from '@/utils/rules/targetContext';
import { optionalRulesOf, type OptionalRules } from '@/utils/rules/optionalRules';

/** What the popup needs of the table: the roller's token, the map it stands on with its tokens, the table's effects. */
export interface RollTable {
  attacker: Token;
  map: Omit<ContextMap, 'tokens'> & { tokens: readonly Token[] };
  effects: readonly ContextEffect[];
  /** The campaign's optional rules (Campaign.optionalRules); absent, their defaults. */
  optionalRules?: OptionalRules;
}

/** The table, for the character's token (or `tokenId`, a creature's) on the map on screen; null without a campaign, a map or that token. */
export function useRollTable(characterId: string | undefined, tokenId?: string): RollTable | null {
  const campaignContext = useOptionalCampaign();
  const viewedMap = campaignContext?.viewedMap ?? null;
  const tokens = useTokenList();
  const effects = useGameStore((s) => s.effects);
  const fight = useCombatState();
  if (!(characterId || tokenId) || !viewedMap) return null;
  const attacker = tokens.find((t) => (tokenId ? t.id === tokenId : t.characterId === characterId && (t.layer ?? 'token') === 'token'));
  if (!attacker) return null;
  // shortcut: the walls are the map's as it was loaded; a wall drawn since counts once the map is read again.
  return { attacker, map: { ...viewedMap, tokens, fight, sides: pageSides(tokens, campaignContext?.campaign, campaignContext?.userRole === 'GM') }, effects, optionalRules: optionalRulesOf(campaignContext?.campaign?.optionalRules) };
}

/** A token the attack can be aimed at, with its distance from the attacker. */
export interface TargetOption {
  token: Token;
  name: string;
  distanceFt: number;
}

/** The tokens the client is sent on the attacker's layer, objects and the attacker left out, nearest first (then by name). */
export function targetOptions(table: RollTable): TargetOption[] {
  return table.map.tokens
    .filter((t) => t.id !== table.attacker.id && t.type !== 'object' && (t.layer ?? 'token') === 'token')
    .map((token) => ({ token, name: tokenDisplayName(token), distanceFt: tokenDistanceFt(table.attacker, token, table.map) }))
    .sort((a, b) => a.distanceFt - b.distanceFt || a.name.localeCompare(b.name));
}

// Q2 (mock ctx): the target holds until the turn changes. Kept per attacking token, for this page.
// shortcut: held in this module, so a reload forgets it; move it to the game store if another screen needs it.
const held = new Map<string, { targetId: string; turn: string | null }>();

/**
 * The attack's target and its setter. It starts as the one picked for this attacker this turn, else the token
 * selected on the map (tap a token, then open the menu), and holds until the turn changes.
 */
export function useHeldTarget(table: RollTable | null): [string | null, (id: string | null) => void] {
  const turn = useCurrentTurnTokenId();
  const selected = useSelectedTokenId();
  const attackerId = table?.attacker.id ?? null;
  const [picked, setPicked] = useState<string | null>(() => {
    if (!table || !attackerId) return null;
    const before = held.get(attackerId);
    if (before && before.turn === turn && table.map.tokens.some((t) => t.id === before.targetId)) return before.targetId;
    return selected && selected !== attackerId && targetOptions(table).some((o) => o.token.id === selected) ? selected : null;
  });
  const set = (id: string | null) => {
    setPicked(id);
    if (!attackerId) return;
    if (id) held.set(attackerId, { targetId: id, turn });
    else held.delete(attackerId);
  };
  return [picked, set];
}

/** For tests: forget every held target. */
export const forgetHeldTargets = () => held.clear();

const DISPOSITION: Record<TargetDisposition, { word: string; tone: string }> = {
  hostile: { word: 'Hostile', tone: 'text-danger-ink' },
  friendly: { word: 'Friendly', tone: 'text-success-ink' },
  neutral: { word: DISPOSITION_WORDS.neutral, tone: 'text-ink-muted' },
};

const SYMBOL = cn('mr-1.5 inline-block', ICON_ON_CAPS_14);

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The mock's `skull` and `user` (icons.svg), ink-centred as the approved set is (GlyphIcon). */
const SKULL: StateIconGlyph = { x: 0, y: -0.5, parts: [{ d: 'M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14Z' }, { d: 'M7.5 11A1.5 1.5 0 1 0 10.5 11A1.5 1.5 0 1 0 7.5 11Z' }, { d: 'M13.5 11A1.5 1.5 0 1 0 16.5 11A1.5 1.5 0 1 0 13.5 11Z' }] };
const PERSON: StateIconGlyph = { x: 0, y: 0.5, parts: [{ d: 'M8 8A4 4 0 1 0 16 8A4 4 0 1 0 8 8Z' }, { d: 'M4 21c0-4 4-6 8-6s8 2 8 6' }] };

/** A token's symbol in the target menu, in its side's colour (mock ctx 5): hostile a skull in red, anyone else a person, a friend's in blue. */
function TargetSymbol({ token, size, className }: { token: Token; size: number; className?: string }) {
  const hostile = token.disposition === 'hostile';
  const tone = hostile ? 'text-danger-ink' : token.disposition === 'friendly' || token.type === 'player' ? 'text-info-ink' : 'text-ink-muted';
  return <GlyphIcon glyph={hostile ? SKULL : PERSON} size={size} className={cn(tone, className)} />;
}

const NO_TARGET = '';

export interface RollTargetBlockProps {
  options: readonly TargetOption[];
  targetId: string | null;
  onTarget: (id: string | null) => void;
  /** What the app read from the chosen target. */
  read?: { disposition: TargetDisposition | null; distanceFt: number; conditions: readonly string[] } | null;
  /** What the map gives this attack, a part each: "Long range", "Flanking: advantage", "Half cover +2 AC". */
  notes?: readonly string[];
}

/**
 * Target (mock ctx 3 and 9): the select over the tokens, nearest first, then what the app read from the chosen one. A field's
 * box as in every window: the chosen name in the middle, its symbol at the left.
 */
export function RollTargetBlock({ options, targetId, onTarget, read, notes = [] }: RollTargetBlockProps) {
  const chosen = options.find((o) => o.token.id === targetId) ?? null;
  const byId = new Map(options.map((o) => [o.token.id, o.token]));
  return (
    <Block>
      <FieldLabel htmlFor="roll-target">Target</FieldLabel>
      <Select
        id="roll-target"
        aria-label="Target"
        value={chosen ? chosen.token.id : NO_TARGET}
        onChange={(e) => onTarget(e.target.value || null)}
        optionIcon={(value, closed) => { const token = byId.get(value); return token ? <TargetSymbol token={token} size={closed ? 14 : 16} /> : null; }}
        className={SELECT_BOX}
      >
        <option value={NO_TARGET}>{chosen ? 'No target' : 'Choose target'}</option>
        {options.map((o) => <option key={o.token.id} value={o.token.id} data-hint={`${o.distanceFt} ft`}>{o.name}</option>)}
      </Select>
      {chosen && read ? (
        <>
          {/* pb-0.5: the 14 px symbols reach 2 px under the words, 12 px of ink to the note. */}
          <div aria-label="Read from the token" className="pb-0.5">
            <PartsLine spoken plain center parts={[
              ...(read.disposition ? [<span key="side" className={DISPOSITION[read.disposition].tone}><TargetSymbol token={chosen.token} size={14} className={SYMBOL} />{DISPOSITION[read.disposition].word}</span>] : []),
              <span key="far"><Ruler aria-hidden="true" strokeWidth={1.6} className={cn('size-3.5', SYMBOL)} />{`${read.distanceFt} ft`}</span>,
              ...read.conditions.map((c) => <span key={c}>{c in STATE_ICON_GLYPHS && <StateIcon name={c as StateIconName} size={14} className={SYMBOL} />}{capital(c)}</span>),
              ...notes,
            ]} />
          </div>
          <Hint>Read from the token: disposition, distance and conditions.</Hint>
        </>
      ) : (
        <Hint>Optional. Or select a token on the map before you open this. With a target the app reads its conditions.</Hint>
      )}
    </Block>
  );
}

/** The class symbol of a feature that hangs on the target, as the mock draws it in its chip (icons.svg `cl-rogue`: a dagger). */
const FEATURE_GLYPH: Record<FeatureOnTarget['feature'], StateIconGlyph> = {
  'Sneak Attack': { x: 0, y: 0, parts: [{ d: 'M20 4l-2.2 6.2-7.3 7.3-4-4 7.3-7.3Z' }, { d: 'M5 12.5l6.5 6.5M7.3 16.7 4 20' }] },
};

/** Applies (mock ctx 11): the class features this target triggers, each with its class symbol, and why. None that apply: nothing. */
export function RollAppliesBlock({ features }: { features: readonly FeatureOnTarget[] }) {
  const applying = features.filter((f) => f.applies);
  if (applying.length === 0) return null;
  return (
    <Block>
      <BlockHeader tone="sub" as="div">Applies</BlockHeader>
      {applying.map((f) => (
        <PartsLine key={f.feature} spoken plain center className="pb-0.5" parts={[
          <span key="feature"><GlyphIcon glyph={FEATURE_GLYPH[f.feature]} size={14} className={SYMBOL} />{f.feature}</span>,
          <span key="why">{nameSymbol(f.reason) && <span className={cn('[&>*]:size-3.5', SYMBOL)}>{nameSymbol(f.reason)}</span>}{f.reason}</span>,
        ]} />
      ))}
      <Hint>Class features this target triggers. Add their dice to the damage roll.</Hint>
    </Block>
  );
}
