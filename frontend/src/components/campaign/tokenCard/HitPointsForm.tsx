// Added for Mistwarden on 2026-12-14 (page p05b).
// ============================================
// Hit points by hand, for the GM (approved ride mock, cards 8 to 12): Damage,
// Heal or Temp HP; for damage the amount with its type, the weapon from the
// Item Library and the switches Spell, Magical, Silvered and Adamantine, then what
// the target's defenses make of it, and Apply with the amount it will take.
//
// A creature without a sheet is hit through `token.damage` (its stat block's
// defenses and the table's effects on it act on the server); a character's
// token through `character.hp.update` with the type (its sheet's defenses
// act there). The preview here is the client's copy of the same rules
// (effects/evaluate.ts defendedNpcHit), for a creature only: the GM's screen
// holds no character's sheet. The server's answer is what the result line
// says. Healing and temporary hit points of a creature are the token's own
// (as the token editor's stepper writes them); a character's go to its sheet.
//
// A fall (Damage with Fall on): the amount is the feet fallen; Apply rolls
// 1d6 per 10 feet on the server (at most 20d6, utils/movementCost.ts
// fallingDamage), or takes the total of real dice, and the server lands the
// creature: damage, Prone, and the reactions before it (`token.fall`).
//
// Used on the token card (HpDamageSlot), in the token editor (NpcQuickEditor)
// and under a combatant's hit points in the initiative list.
// ============================================

import { Fragment, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, EyeOff, Heart } from 'lucide-react';
import { useAskRoll } from '@/components/sheet/useAskRoll';
import DiceTerm from '@/components/ui/DiceTerm';
import RuleText from '@/components/ui/RuleText';
import { InlineGlyph } from '@/components/campaign/OptionIcon';
import socket from '@/services/socket';
import api from '@/services/api';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useCharacterHp, useEffectsOfToken, useGameStore } from '@/stores/gameStore';
import { withAutomationDefaults } from '@/constants/automation';
import { defendedNpcHit } from '@/utils/rules/effects/evaluate';
import { itemHit } from '@/utils/rules/effects/attacks';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import type { PartDefense } from '@/utils/rules/effects/res';
import { itemSymbol } from '@/utils/libraryRowContent';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import type { CharacterHpUpdatedBroadcast, Token, TokenHpChange } from '@/types';
import type { MenuItem } from '@/components/ui/menu';
import HitPointRow from '@/components/campaign/HitPointRow';
import type { TokenDamagedEvent } from '@/types/effects';
import { Block, BlockRows, BlockStack, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import NumberField from '@/components/ui/NumberField';
import DamageTypeSelect from '@/components/ui/DamageTypeSelect';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import LibraryField from '@/components/ui/LibraryField';
import { FeedLine, What, Who } from '@/components/ui/FeedLine';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Row } from '@/components/ui/Row';
import { ActionDisc } from './stateTone';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { ItemPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { hpInPlay, type CharacterHpInfo } from '@/utils/characterHp';
import { characterDamageRequest, fallRoll, turnAttacker, hitResult, previewLines, hitTraits, lastDamageType, rememberDamageType, tokenDamageRequest, traitsGoByType, TRAITS, type HandWeapon, type HitLines, type HitResult, type HpMode, type Piece, type Trait } from './handDamage';

/** The most one change may be: a token's hit points and a character's temporary ones stop at 99999. */
const AMOUNT_MAX = 99_999;
const MODES = [['damage', 'Damage'], ['heal', 'Heal'], ['temp', 'Temp HP']] as const;
const TRAIT_NAME: Record<Trait, string> = { spell: 'Spell', magical: 'Magical', silvered: 'Silvered', adamantine: 'Adamantine' };
const NO_TRAITS: Record<Trait, boolean> = { spell: false, magical: false, silvered: false, adamantine: false };
/** A damage type's symbol inside running text, on the cap band of the line (as the log's, mock `.itx`). */
const INLINE_ICON = 'ink-gap mr-1 inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]';

/** The form's buttons, brought into view as it opens. */
const intoView = (foot: HTMLDivElement | null) => foot?.scrollIntoView?.({ block: 'nearest' });

/** The hit points the GM changes here: a creature's on its token, a character's from the roster (a form's beside its own). Null: none to change. */
export function useTokenHp(token: Token): CharacterHpInfo | null {
  const characterHp = useCharacterHp();
  return token.characterId ? characterHp[token.characterId] ?? null : token.hp ?? null;
}

/** Every hit point a hit can take: temporary ones, a form's (Wild Shape, Polymorph) and the own (utils/characterHp.ts). */
const hpLayers = (hp: CharacterHpInfo): number => hp.temp + (hp.form?.current ?? 0) + hp.current;

/** One result line's words after the target's name: muted words, amounts in full ink, a type with its symbol. */
function Pieces({ pieces }: { pieces: Piece[] }) {
  return (
    <>
      {pieces.map((p, i) => typeof p === 'string'
        ? <Fragment key={i}>{p}</Fragment>
        : 'what' in p
          ? <What key={i}>{p.what}</What>
          : <span key={i} className="whitespace-nowrap"><DamageTypeIcon type={p.type} size={14} className={INLINE_ICON} />{damageTypeName(p.type)}</span>)}
    </>
  );
}

const ROW_WORD = 'text-ink-muted [text-box:trim-both_cap_alphabetic]';
const ROW_VALUE = '[text-box:trim-both_cap_alphabetic]';
const DEFENSE_WORD = { resistance: 'resisted', immunity: 'immune', vulnerability: 'vulnerable', both: 'resisted and vulnerable' } as const;

/**
 * The lines of a hit the defenses met, under the target's name (the lead, accent): a line per damage type with
 * its symbol and word, a changed value as the old one struck and the new in bold, an untouched one as bold alone,
 * then the sum that arrives and the reasons, muted. No rows: "Wight takes 5" with the reasons under it.
 * The struck value is read as "11, resisted, 5".
 */
export function HitLinesView({ name, lines, className }: { name: string; lines: HitLines; className?: string }) {
  const { rows, total, reasons } = lines;
  return (
    <span className={cn('flex flex-col gap-3 text-sm leading-5 text-ink-muted', className)}>
      <span className={cn('block', ROW_VALUE)}><Who>{name}</Who>{rows.length === 0 && <> takes <What>{total}</What></>}</span>
      {rows.length > 0 && (
        <>
          <span className="grid grid-cols-[auto_auto_auto] items-center justify-start gap-3">
            {rows.map((r) => (
              <span key={r.type} className="contents">
                <span className="flex h-[1cap] items-center"><DamageTypeIcon type={r.type} size={14} className="mr-2 shrink-0" /><span className={ROW_WORD}>{damageTypeName(r.type)}</span></span>
                <span className={cn(ROW_VALUE, 'text-right tabular-nums text-ink-muted line-through')}>{r.level ? <>{r.from}<span className="sr-only">, {DEFENSE_WORD[r.level]}, </span></> : null}</span>
                <span className={cn(ROW_VALUE, 'text-right tabular-nums')}>{r.level === 'immunity' ? <span className="text-ink-muted">{r.amount}</span> : <What>{r.level ? r.amount : r.from}</What>}</span>
              </span>
            ))}
          </span>
          {/* One row says the sum itself, unless something else went in (effects kept by hand). */}
          {(rows.length > 1 || rows[0].amount !== total) && <span className={cn('block', ROW_VALUE)}>Takes <What>{total}</What></span>}
        </>
      )}
      {reasons.map((r, i) => <span key={i} className={cn('block', ROW_VALUE)}><Pieces pieces={r} /></span>)}
    </span>
  );
}

/** The result at the target (mock ride 6 and 7): its name in the accent, then what the hit did. */
export function HitResultLine({ name, result }: { name: string; result: HitResult }) {
  return (
    <ul aria-live="polite" className="m-0 p-0">
      <FeedLine className="py-0">{Array.isArray(result) ? <><Who>{name}</Who><Pieces pieces={result} /></> : <HitLinesView name={name} lines={result} />}</FeedLine>
    </ul>
  );
}

/**
 * The last hit on this token while the card is open, as the server tells it
 * (`token.damaged`: the GM with the defenses, a player only where the
 * campaign shows them), and the GM's own healing and temporary hit points.
 */
export function useHitResult(token: Token): [HitResult | null, (result: HitResult) => void] {
  const [result, setResult] = useState<HitResult | null>(null);
  useEffect(() => {
    const onHit = (e: TokenDamagedEvent) => {
      if (e.tokenId === token.id) setResult(hitResult(e.amount, e.defense, e.applied));
    };
    socket.onTokenDamaged(onHit);
    return () => socket.off('token.damaged', onHit);
  }, [token.id]);
  return [result, setResult];
}

interface HitPointsFormProps {
  token: Token;
  /** The map the token is on (the token editor's); the store's map where left out. */
  mapId?: string | null;
  mode: HpMode;
  onMode: (mode: HpMode) => void;
  /** Cancel, and once a change is sent. */
  onClose: () => void;
  /** What the change did, for the result line: healing and temporary hit points at once, a character's damage once the server answers. */
  onResult?: (result: HitResult) => void;
  /** A hit to start from: its amount and weapon (the dev page draws the mock's filled form). */
  start?: { amount?: number; weapon?: HandWeapon; byHand?: Partial<Record<Trait, boolean>> };
}

export default function HitPointsForm({ token, mapId: givenMapId, mode, onMode, onClose, onResult, start }: HitPointsFormProps) {
  const campaign = useOptionalCampaign()?.campaign ?? null;
  const storeMapId = useGameStore((s) => s.tokensMapId);
  const mapId = givenMapId ?? storeMapId;
  const hp = useTokenHp(token);
  const effects = useEffectsOfToken(token);
  const name = tokenDisplayName(token);
  const [amount, setAmount] = useState<number | null>(start?.amount ?? null);
  const [type, setType] = useState<DamageType>(() => start?.weapon?.type ?? lastDamageType());
  const [weapon, setWeapon] = useState<HandWeapon | null>(start?.weapon ?? null);
  const [byHand, setByHand] = useState<Record<Trait, boolean>>({ ...NO_TRAITS, ...start?.byHand });
  const [picking, setPicking] = useState(false);
  // A fall: the amount is the feet fallen, rolled as 1d6 per 10 feet, bludgeoning, then Prone.
  const [fall, setFall] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const waiting = useRef<(() => void) | null>(null);
  const asked = useAskRoll();
  useEffect(() => () => waiting.current?.(), []);

  const typed = amount ?? 0;
  const traits = hitTraits(weapon, byHand);
  const creature = !token.characterId;
  // The campaign keeps effects by hand: the server takes the damage as typed and only says the defenses.
  const byHandEffects = withAutomationDefaults(campaign?.automation).effects === 'manual';
  const falling = mode === 'damage' && fall;
  const preview = mode === 'damage' && !falling && creature && typed > 0
    ? defendedNpcHit(token.statBlock, effects.filter((e) => !e.pending).map((e) => e.effect), [{ amount: typed, type }], traits)
    : null;
  const taken = preview && !byHandEffects ? preview.amount : typed;
  const shownToPlayers = campaign?.playersSeeDefenses === true;
  // In a fight, damage by hand is the hit of the character whose turn it is: a kill is theirs (Dark One's Blessing, a note after a kill).
  const combat = useGameStore((s) => s.combat);
  const attacker = mode === 'damage' && !falling ? turnAttacker(combat, token) : null;
  const fallDice = falling ? fallRoll(typed) : null;

  const pickType = (next: DamageType) => { setType(next); rememberDamageType(next); };

  const apply = async () => {
    if (!hp || typed <= 0) return;
    setBusy(true);
    setRefused(null);
    try {
      if (falling) {
        if (!mapId) throw new Error('The token\'s map is not loaded');
        // Real dice: a player's creature, where the campaign rolls at the table.
        const thrown = campaign?.automation?.dice === 'table' && token.controlledBy && fallDice && 'expression' in fallDice
          ? await asked.total(fallDice.expression, 'Falling damage', { icon: <ArrowDownToLine aria-hidden="true" className="size-5" /> }) : undefined;
        if (thrown === null) return;
        const fell = await socket.fall({ mapId, tokenId: token.id, feet: typed, ...(thrown !== undefined && { typed: { total: thrown } }) });
        if (!fell.ok) { setRefused(fell.error); return; }
        if (fell.waits) onResult?.([' falls: a reaction is asked first']);
        else if (!creature && fell.taken) onResult?.([' falls and takes ', { what: String(fell.taken) }, ' bludgeoning damage']);
      } else if (mode === 'damage' && creature) {
        if (!mapId) throw new Error('The token\'s map is not loaded');
        const ack = await socket.emitTokenDamage(tokenDamageRequest(mapId, token.id, typed, type, weapon, byHand, attacker));
        if (!ack.ok) { setRefused(ack.error); return; }
        // The result line comes as `token.damaged` (useHitResult), as every viewer is told.
      } else if (mode === 'damage') {
        // No answer to character.hp.update: the line comes with the hit points the table is sent.
        const characterId = token.characterId!;
        const told = (e: CharacterHpUpdatedBroadcast) => {
          if (e.characterId !== characterId || !e.hp) return;
          stop();
          const d = e.defense;
          if (d) {
            const parts: PartDefense[] = [{ type: d.type as DamageType, level: d.level, from: d.from, amount: d.to, sources: d.sources, ...(d.nonmagical && { nonmagical: d.nonmagical }) }];
            onResult?.(hitResult(d.applied ? d.to : typed, { parts }, d.applied));
            return;
          }
          // No defense said (none met, or a DM-only effect among its sources): the hit points lost say what it took,
          // every layer counted (temporary, a form's, the own: a form's end carries the rest over).
          const lost = hpLayers(hp) - hpLayers(e.hp);
          onResult?.(lost === Math.min(typed, hpLayers(hp)) ? [' takes ', { what: String(typed) }] : [' takes ', { what: String(lost) }]);
        };
        const timer = window.setTimeout(() => stop(), 10_000);
        const stop = () => { window.clearTimeout(timer); socket.off('character.hp.updated', told); waiting.current = null; };
        waiting.current?.();
        waiting.current = stop;
        socket.on('character.hp.updated', told);
        socket.emitCharacterHpUpdate(characterDamageRequest(characterId, typed, type, weapon, byHand, attacker));
      } else if (token.characterId) {
        if (mode === 'heal') socket.emitCharacterHpUpdate({ characterId: token.characterId, delta: typed });
        else socket.emitCharacterTemporaryHp({ characterId: token.characterId, temporary: typed });
        onResult?.(mode === 'heal' ? [' heals ', { what: String(Math.min(typed, hpInPlay(hp).max - hpInPlay(hp).current)) }] : [' gains ', { what: String(typed) }, ' temporary hit points']);
      } else {
        if (!campaign || !mapId) throw new Error('The token\'s map is not loaded');
        // Sent as the change, made by the server on the hit points stored then (F13). Temporary hit points
        // do not add up: the typed number takes the place of any the creature has.
        const saved = await api.updateToken(campaign.id, mapId, token.id, { hpChange: mode === 'heal' ? { delta: typed } : { temp: typed } });
        if (saved.token) useGameStore.getState().replaceToken(saved.token, mapId);
        onResult?.(mode === 'heal' ? [' heals ', { what: String(Math.min(typed, hp.max - hp.current)) }] : [' gains ', { what: String(typed) }, ' temporary hit points']);
      }
      onClose();
    } catch (err) {
      setRefused(apiErrorMessage(err) || (err instanceof Error ? err.message : 'The change was not saved.'));
    } finally {
      setBusy(false);
    }
  };

  const verb = falling ? `${name} falls ${typed} feet: roll ${fallDice && 'expression' in fallDice ? fallDice.expression : 'no dice'}` : mode === 'damage' ? `Deal ${taken} damage to ${name}` : mode === 'heal' ? `Heal ${name} by ${typed}` : `Give ${name} ${typed} temporary hit points`;
  return (
    // Groups 16 px apart (the segments, amount and type, the weapon, the result, the buttons), their parts 12 (mock ride 8, `--gg`).
    <BlockStack aria-label={`Hit points of ${name}`}>
      {asked.dialog}
      <ChoiceSegments label={`Change the hit points of ${name}`} hideLabel value={mode} options={MODES} onChange={onMode} />
      <Block>
        <FieldLabel htmlFor={`hp-amount-${token.id}`}>{falling ? 'Feet fallen' : mode === 'damage' ? 'Amount and type' : 'Amount'}</FieldLabel>
        {/* The amount box is as wide as the largest amount (100000); the type takes the rest. */}
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3">
          <NumberField
            id={`hp-amount-${token.id}`}
            value={amount}
            onChange={(v) => setAmount(v > 0 ? v : null)}
            min={0}
            max={AMOUNT_MAX}
            fallback={null}
            placeholder="0"
            className="input-field input-field-number h-11 w-full rounded-xl border-transparent px-4! text-base tabular-nums"
          />
          {falling
            ? <span className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{fallDice && 'expression' in fallDice
              ? <DiceTerm size={18} groups={[{ expression: fallDice.expression, type: 'bludgeoning' }]} />
              : <RuleText text={'Under 10\u00a0ft: no damage.'} />}</span>
            : mode === 'damage'
            ? <DamageTypeSelect aria-label="Damage type" value={type} onChange={pickType} className="text-base" />
            // What the amount does, beside it, so the box does not stand alone in an empty row.
            : hp && <span className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{mode === 'heal' ? <InlineGlyph icon={Heart}>{`HP after: ${Math.min(hpInPlay(hp).max, hpInPlay(hp).current + typed)} / ${hpInPlay(hp).max}`}</InlineGlyph> : hp.temp > 0 ? `Replaces the ${hp.temp} it has.` : 'Temporary HP do not add up.'}</span>}
        </div>
        {mode === 'damage' && !falling && <Hint>Starts with the last type you used.</Hint>}
        {mode === 'damage' && (
          <BlockRows>
            <Row lead={<ActionDisc name="fall" />} title="Fall" line={<RuleText text={'1d6 per 10\u00a0ft, at most\u00a020d6. Lands Prone.'} />}
              trailing={<OnOff label="Fall" checked={fall} onChange={setFall} />} />
          </BlockRows>
        )}
      </Block>
      {mode === 'damage' && !falling && (
        <Block>
          <div className="flex h-2.5 items-center justify-between gap-3">
            <FieldLabel as="div">Weapon</FieldLabel>
            {weapon && <Button variant="soft-ghost" className="-my-4 -mr-4" onClick={() => setWeapon(null)} aria-label="No weapon, set the switches by hand">None</Button>}
          </div>
          <LibraryField
            aria-label={weapon ? `Weapon: ${weapon.name}. Choose another` : 'Choose a weapon'}
            placeholder="None"
            name={weapon?.name}
            symbol={weapon && <SymbolDisc {...(weapon.symbol ?? itemSymbol('weapon'))} className="size-10" />}
            parts={weapon?.type ? [<span key="type" className="whitespace-nowrap"><DamageTypeIcon type={weapon.type} size={14} className={INLINE_ICON} />{damageTypeName(weapon.type)}</span>] : []}
            onClick={() => setPicking(true)}
          />
          <Hint>The weapon sets the type and the switches below. None sets them by hand.</Hint>
          <div>
            {TRAITS.map((key) => {
              const fromWeapon = weapon?.traits[key] === true;
              const fromSpell = key === 'magical' && !fromWeapon && byHand.spell;
              return (
                <SettingsRow key={key} label={TRAIT_NAME[key]} hint={key === 'spell' ? 'A spell deals this damage.' : fromSpell ? 'A spell is magical.' : weapon ? (fromWeapon || !byHand[key] ? `From the ${weapon.name}` : 'Set by hand') : undefined}>
                  <OnOff
                    label={TRAIT_NAME[key]}
                    checked={traits[key] === true}
                    disabled={fromWeapon || fromSpell}
                    title={fromWeapon ? `The ${weapon!.name} is ${key}` : undefined}
                    onChange={(on) => setByHand((h) => ({ ...h, [key]: on }))}
                  />
                </SettingsRow>
              );
            })}
          </div>
        </Block>
      )}
      {preview && (
        // The same lines as after the hit; the DM-only mark where players are not shown defenses.
        <div className="flex items-start gap-1.5">
          <HitLinesView className="min-w-0 flex-1" name={name} lines={previewLines(preview.parts, !byHandEffects)} />
          {!shownToPlayers && <span className="flex h-[1cap] shrink-0 items-center text-sm leading-5" title="DM only"><EyeOff className="size-3.5 text-warning-ink" aria-label="DM only" role="img" /></span>}
        </div>
      )}
      {attacker && <Hint>{`On ${attacker.name}'s turn: a kill counts as theirs.${byHand.spell ? ' A resistance their spells ignore is left out when you apply.' : ''}`}</Hint>}
      {refused && <Hint className="text-danger-ink">{refused}</Hint>}
      {/* In view however long the form is: it stands in lists that scroll. */}
      <div ref={intoView} className="grid grid-cols-2 gap-3">
        <Button variant="soft" onClick={onClose}>Cancel</Button>
        <Button variant="soft-accent" onClick={() => void apply()} disabled={!hp || typed <= 0 || (falling && !(fallDice && 'expression' in fallDice))} loading={busy} aria-label={typed > 0 ? verb : undefined}>
          {falling ? (fallDice && 'expression' in fallDice ? `Roll ${fallDice.expression}` : 'Apply') : typed > 0 ? `Apply ${mode === 'damage' ? taken : typed}` : 'Apply'}
        </Button>
      </div>
      {picking && (
        <ItemPicker
          campaignId={campaign?.id ?? null}
          title="Weapon"
          action="Use"
          kind="weapon"
          chosenId={weapon?.id}
          onClose={() => setPicking(false)}
          onPick={(item) => {
            const hit = itemHit(item);
            setWeapon({ id: item.id, name: item.name, type: hit.type, traits: hit.traits, symbol: itemSymbol('weapon', item) });
            // The weapon's type, where it names one; the user may still change it.
            if (hit.type) pickType(hit.type);
            setPicking(false);
            return `Using ${item.name}.`;
          }}
        />
      )}
    </BlockStack>
  );
}

/**
 * A token's hit points for the GM, on its card and in an opened initiative row: the one hit point row,
 * number | Damage | Heal | "...". All of them apply at once. Damage asks first, in the form, only where the type
 * changes what a creature takes, or with no number typed; the form is in "..." too. Under it the last result line.
 */
export function HitPointsControl({ token, mapId: givenMapId, startMode = null, docked = false, more = [] }: {
  token: Token;
  mapId?: string | null;
  /** Open on this choice (the initiative list opens it from the HP). */
  startMode?: HpMode | null;
  /** In the compact layout's dock, which does not bound the card: the open form scrolls within half the map's height (the dock is a size container). */
  docked?: boolean;
  /** Further rows of the "..." menu (the initiative row's). */
  more?: MenuItem[];
}) {
  const campaign = useOptionalCampaign()?.campaign ?? null;
  const storeMapId = useGameStore((s) => s.tokensMapId);
  const mapId = givenMapId ?? storeMapId;
  const hp = useTokenHp(token);
  const [form, setForm] = useState<{ amount?: number } | null>(startMode ? {} : null);
  const [mode, setMode] = useState<HpMode>(startMode ?? 'damage');
  const [result, setResult] = useHitResult(token);
  const [refused, setRefused] = useState<string | null>(null);
  const name = tokenDisplayName(token);
  const open = (next: HpMode, amount: number | null) => { setMode(next); setForm({ amount: amount || undefined }); };

  /** Healing, temporary hit points and a set value apply at once: a character's through the socket, a creature's on its token. */
  const change = async (what: TokenHpChange) => {
    setRefused(null);
    if (token.characterId) {
      if ('temp' in what) socket.emitCharacterTemporaryHp({ characterId: token.characterId, temporary: what.temp });
      else socket.emitCharacterHpUpdate({ characterId: token.characterId, ...what });
    } else {
      try {
        if (!campaign || !mapId) throw new Error('The token\'s map is not loaded');
        const saved = await api.updateToken(campaign.id, mapId, token.id, { hpChange: what });
        if (saved.token) useGameStore.getState().replaceToken(saved.token, mapId);
      } catch (err) {
        setRefused(apiErrorMessage(err) || 'The change was not saved.');
        return;
      }
    }
    if ('delta' in what && hp) setResult([' heals ', { what: String(Math.min(what.delta, hpInPlay(hp).max - hpInPlay(hp).current)) }]);
    if ('temp' in what) setResult([' gains ', { what: String(what.temp) }, ' temporary hit points']);
  };

  const effects = useEffectsOfToken(token);
  const combat = useGameStore((s) => s.combat);
  /** A typed number goes as it is and without a type, unless a defense would change it for some type of damage or a trait goes by the type: then the form asks. A character's defenses are on a sheet this screen does not hold: as in the roster, the number counts. */
  const damage = async (amount: number, clear: () => void) => {
    const asks = !token.characterId && (traitsGoByType(token.statBlock) || DAMAGE_TYPES.some((type) => defendedNpcHit(token.statBlock, effects.filter((e) => !e.pending).map((e) => e.effect), [{ amount, type }], NO_TRAITS).parts.some((part) => part.level)));
    if (amount <= 0 || !hp || asks) { open('damage', amount); return; }
    clear();
    setRefused(null);
    const attacker = turnAttacker(combat, token);
    if (token.characterId) {
      socket.emitCharacterHpUpdate({ characterId: token.characterId, delta: -amount, ...(attacker && { attackerCharacterId: attacker.characterId }) });
      setResult([' takes ', { what: String(amount) }]);
      return;
    }
    if (!mapId) { setRefused('The token\'s map is not loaded'); return; }
    // The result line comes as `token.damaged` (useHitResult).
    const answer = await socket.emitTokenDamage(tokenDamageRequest(mapId, token.id, amount, null, null, NO_TRAITS, attacker));
    if (!answer.ok) setRefused(answer.error);
  };

  return (
    <div className="flex flex-col gap-3" data-combatant-hp="">
      {form ? (
        <div className={docked ? '-mx-1 max-h-[55cqh] overflow-y-auto overscroll-contain px-1' : undefined}>
          <HitPointsForm token={token} mapId={mapId} mode={mode} onMode={setMode} onClose={() => setForm(null)} onResult={setResult} start={form} />
        </div>
      ) : (
        <HitPointRow
          label={`Hit points of ${name}`}
          onDamage={(amount, clear) => void damage(amount, clear)}
          onHeal={(amount) => void change({ delta: amount })}
          items={(value, clear) => {
            const half = Math.floor((value ?? 0) / 2);
            return [
              { kind: 'command', id: 'half', label: `Half damage ${half}`, disabled: half < 1, run: () => void damage(half, clear) },
              { kind: 'command', id: 'typed', label: 'Damage by type or weapon', run: () => open('damage', value) },
              // Temporary hit points do not add up: where it has some, the form says so before they are replaced.
              { kind: 'command', id: 'temp', label: 'Temporary hit points', disabled: value === null, run: () => { if (hp && hpInPlay(hp).temp > 0) open('temp', value); else { void change({ temp: value ?? 0 }); clear(); } } },
              { kind: 'command', id: 'set', label: 'Set hit points', disabled: value === null || !hp, run: () => { if (hp) void change({ current: Math.min(value ?? 0, hpInPlay(hp).max) }); clear(); } },
              ...(more.length ? [{ kind: 'separator' as const, id: 'hp-sep' }, ...more] : []),
            ];
          }}
        />
      )}
      {refused && <Hint className="text-danger-ink">{refused}</Hint>}
      {result && <HitResultLine name={name} result={result} />}
    </div>
  );
}
