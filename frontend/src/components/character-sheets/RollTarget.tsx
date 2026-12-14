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
import { Skull, User, UserRound } from 'lucide-react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useCurrentTurnTokenId, useGameStore, useSelectedTokenId, useTokenList } from '@/stores/gameStore';
import type { Token } from '@/types';
import { Select } from '@/components/ui/Select';
import StatusPill from '@/components/ui/StatusPill';
import StateIcon from '@/components/ui/StateIcon';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import { STATE_ICON_GLYPHS, type StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { classPicture } from '@/utils/libraryRowContent';
import { tokenDistanceFt, type ContextEffect, type ContextMap, type FeatureOnTarget, type TargetDisposition } from '@/utils/rules/targetContext';

/** What the popup needs of the table: the roller's token, the map it stands on with its tokens, the table's effects. */
export interface RollTable {
  attacker: Token;
  map: Omit<ContextMap, 'tokens'> & { tokens: readonly Token[] };
  effects: readonly ContextEffect[];
}

/** The table, for the character's token on the map on screen; null without a campaign, a map or that token. */
export function useRollTable(characterId: string | undefined): RollTable | null {
  const viewedMap = useOptionalCampaign()?.viewedMap ?? null;
  const tokens = useTokenList();
  const effects = useGameStore((s) => s.effects);
  if (!characterId || !viewedMap) return null;
  const attacker = tokens.find((t) => t.characterId === characterId && (t.layer ?? 'token') === 'token');
  if (!attacker) return null;
  return { attacker, map: { ...viewedMap, tokens }, effects };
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

const DISPOSITION: Record<TargetDisposition, { word: string; tone: 'danger' | 'ok' | 'muted' }> = {
  hostile: { word: 'Hostile', tone: 'danger' },
  friendly: { word: 'Friendly', tone: 'ok' },
  neutral: { word: 'Neutral', tone: 'muted' },
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A token's symbol in the target menu, in its side's colour: hostile a skull, a player a person, anyone else a head. */
function TargetSymbol({ token }: { token: Token }) {
  const Icon = token.disposition === 'hostile' ? Skull : token.type === 'player' ? User : UserRound;
  const tone = token.disposition === 'hostile' ? 'text-danger-ink' : token.disposition === 'friendly' || token.type === 'player' ? 'text-info-ink' : 'text-ink-muted';
  return <Icon aria-hidden="true" className={`size-4 shrink-0 ${tone}`} />;
}

const NO_TARGET = '';

export interface RollTargetBlockProps {
  options: readonly TargetOption[];
  targetId: string | null;
  onTarget: (id: string | null) => void;
  /** What the app read from the chosen target. */
  read?: { disposition: TargetDisposition | null; distanceFt: number; conditions: readonly string[] } | null;
}

/** Target (mock ctx 3 and 9): the ghost select over the tokens, nearest first, then what the app read from the chosen one. */
export function RollTargetBlock({ options, targetId, onTarget, read }: RollTargetBlockProps) {
  const chosen = options.find((o) => o.token.id === targetId) ?? null;
  const byId = new Map(options.map((o) => [o.token.id, o.token]));
  return (
    <Block>
      <BlockHeader as="label" htmlFor="roll-target">Target</BlockHeader>
      <Select
        id="roll-target"
        aria-label="Target"
        value={chosen ? chosen.token.id : NO_TARGET}
        onChange={(e) => onTarget(e.target.value || null)}
        optionIcon={(value) => { const token = byId.get(value); return token ? <TargetSymbol token={token} /> : null; }}
        className="self-start"
      >
        <option value={NO_TARGET}>{chosen ? 'No target' : 'Choose target'}</option>
        {options.map((o) => <option key={o.token.id} value={o.token.id} data-hint={`${o.distanceFt} ft`}>{o.name}</option>)}
      </Select>
      {chosen && read ? (
        <>
          <div className="flex flex-wrap gap-1.5" aria-label="Read from the token">
            {read.disposition && <StatusPill size="md" tone={DISPOSITION[read.disposition].tone}>{DISPOSITION[read.disposition].word}</StatusPill>}
            <StatusPill size="md">{`${read.distanceFt} ft`}</StatusPill>
            {read.conditions.map((c) => (
              <StatusPill key={c} size="md" tone="warn" icon={c in STATE_ICON_GLYPHS ? <StateIcon name={c as StateIconName} size={14} /> : undefined}>{capital(c)}</StatusPill>
            ))}
          </div>
          <Hint>Read from the token: disposition, distance and conditions</Hint>
        </>
      ) : (
        <Hint>Optional. Or select a token on the map before you open this. With a target the app reads its conditions</Hint>
      )}
    </Block>
  );
}

/** A class's symbol inside a chip, in the chip's ink (the white symbol as a mask). */
function ClassMark({ name }: { name: string }) {
  const src = classPicture({ name });
  if (!src) return null;
  return <span aria-hidden="true" className="size-3.5 shrink-0 bg-current [mask-position:center] [mask-repeat:no-repeat] [mask-size:contain]" style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")` }} />;
}

const FEATURE_CLASS: Record<FeatureOnTarget['feature'], string> = { 'Sneak Attack': 'Rogue' };

/** Applies (mock ctx 11): the class features this target triggers, each with its class symbol, and why. None that apply: nothing. */
export function RollAppliesBlock({ features }: { features: readonly FeatureOnTarget[] }) {
  const applying = features.filter((f) => f.applies);
  if (applying.length === 0) return null;
  return (
    <Block>
      <BlockHeader as="div">Applies</BlockHeader>
      <div className="flex flex-wrap gap-1.5">
        {applying.map((f) => (
          <span key={f.feature} className="contents">
            <StatusPill size="md" tone="brand" icon={<ClassMark name={FEATURE_CLASS[f.feature]} />}>{f.feature}</StatusPill>
            <StatusPill size="md" tone="brand">{f.reason}</StatusPill>
          </span>
        ))}
      </div>
      <Hint>Class features this target triggers. Add their dice to the damage roll</Hint>
    </Block>
  );
}
