/**
 * CharacterRollPicker
 * A small floating modal that lets a player pick a roll from their character sheet
 * via the right-click context menu on the Campaign Roster or a token on the map.
 *
 * Shows: Abilities (Characteristics for Horror d100) | Skills | Saving Throws | Combat
 * For d20 systems also shows a roll-mode selector: Normal / Advantage / Disadvantage
 * (labelled Fortune / Misfortune for Fantasy d20).
 *
 * On a 5E character whose conditions count on rolls, what only the table
 * knows is a switch above the list (RollSituationRows, as the sheet's roll
 * popup has them): the source of a Frightened roller's fear in sight, and a
 * prone target within 5 feet or farther (no target is picked on the map, so
 * it is offered for every attack). A save a condition fails
 * outright is logged as an automatic failure in auto (rollModes.ts); in
 * suggest its row offers Fail beside the roll.
 *
 * Drawn on the body (components/ui/FloatingLayer.tsx), where the panel
 * dividers cannot take the presses on it. On the compact layout it is a
 * full-height sheet (compact/BottomSheet.tsx) with rows a finger can press,
 * which closes itself: the popover's placing and closers are off there.
 */

import { typedMark, useAskRoll } from '@/components/sheet/useAskRoll';
import { useSheetView } from '@/components/sheet/useSheetView';
import type { TypedRoll } from '@/types';
import type { HitDieRoll } from '@/utils/hitDice';
import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Dices, X, ChevronDown, Zap } from 'lucide-react';
import RollRowSymbol from '@/components/campaign/RollRowSymbol';
import { api } from '@/services/api';
import type { Character } from '@/types';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { conditionsOnRollsMode, type RollSituation } from '@/utils/rules/fifthEdition';
import { BlockHeader } from '@/components/ui/Block';
import RollSituationRows from '@/components/character-sheets/RollSituationRows';
import { useEffectsOfCharacter, useTokenConditions } from '@/stores/gameStore';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import {
  getCharacterRolls,
  rollConditionsOf,
  type RollOption,
  type CharacterRolls,
} from '@/utils/characterRolls';
import { resolveCharacterInitiative } from '@/utils/rules/initiative';
import { sheetAttackModifiers, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { DamageRollPart, DerivedAttack } from '@/utils/rules/effects';
import { waitsOnContext } from '@/utils/rules/effects/evaluate';
import { LinkedDerivedAttacks, useAttackTarget } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { useLibraryReadable } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { applyRollMode, autoFailRoll, getModeLabels, ROLL_MODES, systemSupportsAdvantage, type RolledInMode, type RollMode } from '@/utils/rollModes';
import CustomRollFooter, { PICKER_SCROLL } from './CustomRollFooter';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { cn } from '@/utils/cn';
import { flipOntoScreen } from '@/components/ui/menu';
import { menuOpened, menuShown, whenMenuOpens } from '@/components/ui/openMenus';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { BottomSheet } from '@/components/campaign/compact/BottomSheet';
import { CLOSE_BUTTON_IN_ROW, DIALOG_HEAD_LINE, DialogHeading } from '@/components/ui/Modal';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CharacterRollPickerProps {
  /** The character whose rolls to display. Pass the full Character object OR just a characterId string. */
  character?: Character;
  /** If character is not supplied, fetch by ID */
  characterId?: string;
  /**
   * Called with the final dice expression, purpose, and the name of the
   * character the roll is for, when the player clicks a roll button.
   *
   * The name comes from here rather than from each caller because this is the
   * component that already holds the character; three call sites looking it up
   * for themselves is how the roll menu got its ownership check wrong.
   *
   * Resolves whether the roll was made, when the host can tell, so a hit die
   * is spent only for a roll that was. A weapon's damage comes with its typed
   * parts, for the host to send with the roll.
   */
  onRoll: (expression: string, purpose: string, characterName?: string, damageParts?: DamageRollPart[]) => void | Promise<boolean>;
  /**
   * The name to file rolls under in place of the character's. The dice log
   * goes to the whole table, so a picker opened from an obscured token passes
   * the name everyone may see; opened for the character, leave it out.
   */
  publicName?: string;
  /**
   * Called when the chosen roll spends a hit die, with the position of the
   * pool and the roll as the picker would have made it, filed under the name
   * it shows. The spend makes the roll (the server rolls it and heals), so
   * it does not also go through `onRoll`.
   */
  onSpendHitDie?: (index: number, roll: HitDieRoll) => void;
  /**
   * Roll initiative for the token this picker was opened from, sending the
   * result to the initiative tracker rather than only to the dice log.
   *
   * Omitted when initiative is not on offer — the token is not in the
   * initiative order, or this viewer is not allowed to roll for it — in which
   * case the section is not rendered at all. Whether a roll is permitted is
   * decided by the server; this only controls what is shown.
   */
  onRollInitiative?: (typed?: TypedRoll) => void;
  onClose: () => void;
  /** Position (from mouse event) — picker will flip if it would overflow viewport */
  anchorX: number;
  anchorY: number;
}

// ---------------------------------------------------------------------------
// Category section
// ---------------------------------------------------------------------------

interface SectionProps {
  title: string;
  rolls: RollOption[];
  /** For an attack's symbol: what the character carries. */
  inventory?: FifthEditionCharacterData['inventory'];
  mode: RollMode | 'rules';
  onRoll: (option: RollOption) => void;
  /** Rows a finger can press, in the compact layout's sheet. */
  compact?: boolean;
  /** What a row's roll fails outright for: in auto the row says it, in suggest it offers Fail beside the roll. */
  failsFor?: (option: RollOption) => { reason: string; fail?: () => void } | null;
}

/** A roll's row; in the compact layout's sheet, 44 px tall or more. */
const ROLL_ROW = 'w-full flex items-center gap-2 px-3 py-1.5 text-sm text-stone-gray hover:bg-moss-green/10 transition-colors text-left';
const rollRow = (compact: boolean) => `${ROLL_ROW}${compact ? ' min-h-11' : ''}`;

/** The choice that rolls in the mode the character's conditions give. */
const RULES_LABEL = 'As the rules say';

const Section: React.FC<SectionProps> = ({ title, rolls, inventory, mode: _mode, onRoll, compact = false, failsFor }) => {
  if (rolls.length === 0) return null;

  return (
    // The last row's own air counts to the 28 px over the next head.
    <div className={compact ? 'not-last:-mb-4' : 'not-last:-mb-2.5'}>
      <BlockHeader tone="sub" as="h4" className={cn('px-3', compact ? '[--sub-has:1rem]' : '[--sub-has:.625rem]')}>{title}</BlockHeader>
      {rolls.map((opt, i) => {
        const fails = failsFor?.(opt);
        const row = (
          <button
            key={i}
            onClick={() => onRoll(opt)}
            className={rollRow(compact)}
            title={fails && !fails.fail ? `Automatic failure: ${fails.reason}` : undefined}
          >
            <RollRowSymbol option={opt} inventory={inventory} />
            <span className="flex-1">{opt.label}</span>
            {fails && !fails.fail && <span data-autofail-note className="shrink-0 text-xs font-semibold text-danger-ink">fails: {fails.reason}</span>}
          </button>
        );
        if (!fails?.fail) return row;
        // Suggest: the roll, or Fail as the rules say; the player chooses.
        return (
          <div key={i} className="flex items-center">
            {row}
            <button type="button" data-autofail-button onClick={fails.fail} title={`Log an automatic failure: ${fails.reason}`}
              className={`mr-3 inline-flex shrink-0 items-center rounded-full border border-danger/50 px-2.5 text-xs font-semibold text-danger-ink hover:bg-danger/10 ${compact ? 'min-h-11' : 'min-h-7'} pointer-coarse:min-h-11 pointer-coarse:text-base`}>
              <span className="[text-box:trim-both_cap_alphabetic]">Fail</span>
            </button>
          </div>
        );
      })}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function CharacterRollPicker({
  character: initialCharacter,
  characterId,
  onRoll,
  publicName,
  onSpendHitDie,
  onRollInitiative,
  onClose,
  anchorX,
  anchorY,
}: CharacterRollPickerProps) {
  const compact = useCompactLayout();
  const pickerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const [character, setCharacter] = useState<Character | null>(initialCharacter ?? null);
  // With the character's switch for real dice nothing here is rolled by the app: the number window asks, the total is logged as typed.
  const { realDice } = useSheetView((initialCharacter ?? character)?.id ?? '');
  const asked = useAskRoll();
  const asking = !!asked.dialog;
  // The worked-out attacks join the stored ones in the list, as the sheet's Actions list has them; a weapon linked to the library is read through it.
  const [libraryAttacks, setLibraryAttacks] = useState<DerivedAttack[] | null>(null);
  const [loading, setLoading] = useState(!initialCharacter);
  const [error, setError] = useState<string | null>(null);
  // 'rules': the mode the character's conditions give (conditionsOnRolls on auto); a mode picked is rolled as picked.
  const [mode, setMode] = useState<RollMode | 'rules'>('rules');
  const [modeOpen, setModeOpen] = useState(false);
  // What the table told with one tap: the fear source in sight, a prone target's distance.
  const [situation, setSituation] = useState<RollSituation>({});
  const shown = initialCharacter ?? character;
  const fifth = shown?.gameSystem === 'FIFTH_EDITION' ? (shown.data as FifthEditionCharacterData) : null;
  const campaignId = shown?.campaignId ?? null;
  const libraryLinked = useLibraryReadable(campaignId) && !!fifth?.inventory?.some((row) => row.libraryItemId || row.libraryAppliedId);
  // The table's effects on the character, as the sheet counts them. GM-only ones stay out of every roll here: most are public, and the picker is not told which.
  const onCharacter = useEffectsOfCharacter(shown?.id);
  const applied = useMemo(() => onCharacter.filter((e) => !e.hidden), [onCharacter]);
  const target = useAttackTarget(shown?.id);
  // Keyed by its content, so a list read again in the same state does not rebuild the rolls.
  const derivedKey = JSON.stringify(fifth ? (libraryLinked && libraryAttacks) || sheetDerivedAttacks(fifth, [], { applied, target }) : []);
  const rolls: CharacterRolls | null = useMemo(
    () => (shown ? getCharacterRolls(shown.gameSystem, shown.data, JSON.parse(derivedKey) as DerivedAttack[], applied) : null),
    [shown, derivedKey, applied],
  );

  // Fetch character if not provided
  useEffect(() => {
    if (initialCharacter) {
      setLoading(false);
      return;
    }
    if (!characterId) { setError('No character provided'); setLoading(false); return; }

    api.getCharacter(characterId)
      .then(({ character: c }) => {
        setCharacter(c);
      })
      .catch(() => setError('Failed to load character data.'))
      .finally(() => setLoading(false));
  }, [initialCharacter, characterId]);  

  // Position picker, flipping if needed
  useEffect(() => {
    if (compact || !pickerRef.current) return;
    const rect = pickerRef.current.getBoundingClientRect();
    setPos(flipOntoScreen({ x: anchorX, y: anchorY }, rect, { width: window.innerWidth, height: window.innerHeight }));
  }, [rolls, anchorX, anchorY, compact]);

  // A menu on the screen while it is open, so the tap on the map that
  // closes it is not the first of a double tap to ping. Its opening closes
  // any other menu, and another's opening closes it, from after its own: a
  // long-press that opens one brings no mousedown here (openMenus.ts).
  useEffect(() => {
    menuOpened();
    return menuShown();
  }, []);
  const closeOnOtherMenu = useEffectEvent(() => onClose());
  useEffect(() => whenMenuOpens(() => closeOnOtherMenu()), []);

  // Close on click outside
  useEffect(() => {
    if (compact) return;
    const handler = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose, compact]);

  // Close on Escape, which is used up: the map hears keys after this and
  // would otherwise also put its tool away on the same press.
  useEffect(() => {
    if (compact) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || asking) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose, compact, asking]);

  // The character's conditions, its tokens' too, and the campaign's rules on them (rollModes.ts).
  const campaign = useOptionalCampaign()?.campaign;
  const tokenConditions = useTokenConditions(character?.id);
  const rulesMode = character?.gameSystem === 'FIFTH_EDITION' ? conditionsOnRollsMode(campaign?.automation) : 'manual';
  const rulesChoice = rulesMode === 'auto';
  const chosen = mode === 'rules' && !rulesChoice ? 'normal' : mode;
  const sheet = character?.data as FifthEditionCharacterData | undefined;
  const conditions = sheet && { ...sheet, conditions: [...(sheet.conditions ?? []), ...tokenConditions] };
  // The rules count where the campaign says (auto: only "As the rules say"; suggest: a note); manual reads none.
  const rulesCount = rulesMode !== 'manual' && (chosen === 'rules' || !rulesChoice);
  const rolledFor = (opt: RollOption): RolledInMode => {
    const ruled = rollConditionsOf(opt, conditions, campaign, applied);
    return opt.supportsAdvantage
      ? applyRollMode(opt.expression, opt.purpose, chosen === 'rules' ? 'normal' : chosen, character?.gameSystem ?? null, chosen === 'rules' || !rulesChoice ? ruled && { ...ruled, situation } : undefined)
      : opt;
  };
  const frightened = (conditions?.conditions ?? []).some((c) => typeof c === 'string' && c.toLowerCase() === 'frightened');
  // A feature that waits on direct sunlight (Sunlight Sensitivity-style) offers its switch.
  const sunlight = !!sheet && waitsOnContext(sheetAttackModifiers(sheet, applied), 'inSunlight');
  const attacks = !!rolls?.combat.some((opt) => opt.kind === 'attack');
  const failsFor = (opt: RollOption) => {
    if (!rulesCount || opt.kind !== 'save') return null;
    const rolled = rolledFor(opt);
    if (!rolled.autoFail) return null;
    const reason = (rolled.reasons ?? []).filter((r) => r.effect === 'fail' && !r.conditional).map((r) => r.label).join(', ');
    if (rulesMode === 'auto') return { reason };
    const failed = autoFailRoll(opt.purpose, rolled.reasons ?? []);
    return { reason, fail: () => { onRoll(failed.expression, failed.purpose, publicName ?? character?.name); onClose(); } };
  };
  const look = { icon: <Dices aria-hidden="true" className="size-5" /> };
  const handleRollOption = async (opt: RollOption) => {
    const { expression, purpose } = rolledFor(opt);
    if (realDice) {
      const typed = await asked.typedRoll(expression, purpose, look);
      if (!typed) return;
      // One total has one type: where the parts have several, how much is of which is not known.
      const types = [...new Set(opt.damageParts?.map((p) => p.type))];
      onRoll(String(typed.total), `${purpose}${typedMark(typed)}`, publicName ?? character?.name, ...(types.length === 1 ? [[{ expression: String(typed.total), type: types[0]! }]] : []));
      return onClose();
    }

    // A hit die is rolled by its spend, once (character.hitdice.spend with heal).
    const hitDiceIndex = opt.hitDiceIndex;
    if (hitDiceIndex !== undefined) onSpendHitDie?.(hitDiceIndex, { expression, purpose, characterName: publicName ?? character?.name });
    else onRoll(expression, purpose, publicName ?? character?.name, ...(opt.damageParts ? [opt.damageParts] : []));
    onClose();
  };

  const gameSystem = character?.gameSystem ?? null;
  const hasAdvantage = systemSupportsAdvantage(gameSystem);
  const modeLabels = getModeLabels(gameSystem);

  // What initiative means for this character, purely so the entry can describe
  // itself ("1d20+3", or "DEX 65" for a system that does not roll). The server
  // works the same thing out from the same shared rules when the roll is
  // actually made — this never decides the outcome.
  const initiative = resolveCharacterInitiative(gameSystem, character?.data);

  const rollInitiative = async () => {
    if (realDice && initiative?.kind !== 'fixed') {
      const sheet = character?.data as { hp?: { form?: unknown } } | undefined;
      // In another form, or not readable: the whole total is typed.
      const known = sheet && !sheet.hp?.form ? resolveCharacterInitiative(gameSystem, character?.data, campaign ? { automation: campaign.automation, rules: campaign.rules, tokenConditions, trackEncumbrance: campaign.trackEncumbrance } : undefined) : null;
      const typed = await asked.typedRoll(known && 'expression' in known ? known.expression : null, 'Initiative', { icon: <Zap aria-hidden="true" className="size-5" /> });
      if (!typed) return;
      onRollInitiative?.(typed);
    } else onRollInitiative?.();
    onClose();
  };

  const characterName = character?.name ?? 'Character';
  const hasAnyRolls = rolls && (
    rolls.abilities.length > 0 ||
    rolls.skills.length > 0 ||
    rolls.savingThrows.length > 0 ||
    rolls.combat.length > 0
  );

  // Everything below the popover's header: the sheet on the compact layout
  // draws the same under its own.
  const body = (
    <>
      {/* Roll Mode Selector (d20 systems only) */}
      {hasAdvantage && !loading && hasAnyRolls && (
        <div className="shrink-0 px-3 py-2 border-b border-hairline bg-parchment/30">
          <div className="text-xs text-warm-gray mb-1">Roll mode</div>
          <div className="relative">
            <button
              onClick={() => setModeOpen((o) => !o)}
              className={`w-full flex items-center justify-between px-2 py-1.5 rounded-sm border border-moss-green/30 bg-paper/60 text-sm text-ink-secondary hover:bg-paper/80 transition-colors${compact ? ' min-h-11' : ''}`}
            >
              <span className={chosen !== 'normal' && chosen !== 'rules' ? 'text-warning-ink font-medium' : ''}>
                {chosen === 'rules' ? RULES_LABEL : modeLabels[chosen]}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-warm-gray" />
            </button>
            {modeOpen && (
              <div className="absolute left-0 right-0 mt-1 bg-paper border border-float-edge rounded-lg shadow-lg z-10">
                {(rulesChoice ? (['rules', ...ROLL_MODES] as const) : ROLL_MODES).map((m) => (
                  <button
                    key={m}
                    onClick={() => { setMode(m); setModeOpen(false); }}
                    className={`w-full text-left px-3 py-2 text-sm hover:bg-moss-green/10 transition-colors first:rounded-t-lg last:rounded-b-lg${compact ? ' min-h-11' : ''} ${
                      chosen === m ? 'font-semibold text-brand-ink' : 'text-stone-gray'
                    }`}
                  >
                    {m === 'rules' ? RULES_LABEL : modeLabels[m]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Content */}
      <div className={cn(PICKER_SCROLL, compact && 'overscroll-contain')}>
        {/* What only the table knows, a switch each: the fear source in sight, a prone target's distance (the sheet's roll popup
            draws the same rows). In the scrolling list, so the rolls keep their room in a 520 px popover. */}
        {rulesCount && !loading && (frightened || attacks || sunlight) && (
          <div data-roll-situation className="px-3 not-last:-mb-(--row-air)">
            <BlockHeader tone="sub" as="h4" className="[--sub-has:var(--row-air)]">Situation</BlockHeader>
            <RollSituationRows value={situation} onChange={setSituation} frightened={frightened} attack={attacks} sunlight={sunlight} />
          </div>
        )}
        {loading && (
          <div className="flex items-center justify-center py-8 text-warm-gray text-sm">
            Loading rolls
          </div>
        )}

        {error && (
          <div className="px-3 py-4 text-sm text-danger-ink text-center">{error}</div>
        )}

        {/* Initiative — offered only while this token is in the initiative
            order, and only to someone allowed to roll for it. Kept outside the
            block below so it still shows for a character whose sheet has
            nothing else rollable on it: being in a fight does not depend on
            having filled the sheet in. */}
        {!loading && !error && onRollInitiative && (
          <div className={compact ? 'not-last:-mb-4' : 'not-last:-mb-2.5'}>
            <BlockHeader tone="sub" as="h4" icon={Zap} className={cn('px-3', compact ? '[--sub-has:1rem]' : '[--sub-has:.625rem]')}>Initiative</BlockHeader>
            <button
              onClick={() => void rollInitiative()}
              className={rollRow(compact)}
            >
              <span aria-hidden="true" className="grid size-4.5 shrink-0 place-items-center text-brand-ink"><Zap className="size-4.5" strokeWidth={1.6} /></span>
              {/* The wording follows the system. Horror d100 ranks
                  combatants by Dexterity with no die involved, so offering to
                  "roll" would promise something that does not happen. */}
              <span className="flex-1">
                {initiative?.kind === 'fixed' ? 'Set Initiative' : 'Roll Initiative'}
              </span>
              {initiative && (
                <span className="text-xs text-warm-gray shrink-0">{initiative.label}</span>
              )}
            </button>
          </div>
        )}

        {!loading && !error && !hasAnyRolls && (
          <div className="px-3 py-6 text-sm text-warm-gray text-center">
            No rollable stats found for this character.
            <br />
            <span className="text-xs">Make sure the character sheet is filled in.</span>
          </div>
        )}

        {!loading && !error && rolls && (
          <div>
            {/* Headed as the sheet names them: a Horror d100 sheet has characteristics. */}
            <Section title={gameSystem === 'HORROR_D100' ? 'Characteristics' : 'Abilities'} rolls={rolls.abilities} mode={mode} onRoll={handleRollOption} compact={compact} />
            <Section title="Skills" rolls={rolls.skills} mode={mode} onRoll={handleRollOption} compact={compact} />
            {rolls.savingThrows.length > 0 && (
              <Section title="Saving throws" rolls={rolls.savingThrows} mode={mode} onRoll={handleRollOption} compact={compact} failsFor={failsFor} />
            )}
            <Section title="Combat" rolls={rolls.combat} inventory={fifth?.inventory} mode={mode} onRoll={handleRollOption} compact={compact} />
            {/* A hit die is rolled by its spend on the server: with real dice it is spent on the sheet, where the number window saves it. */}
            {!realDice && <Section title="Hit dice" rolls={rolls.hitDice} mode={mode} onRoll={handleRollOption} compact={compact} />}
          </div>
        )}
      </div>

      {libraryLinked && fifth && <LinkedDerivedAttacks data={fifth} campaignId={campaignId} applied={applied} target={target} onChange={setLibraryAttacks} />}
      {/* Not everything a character rolls comes off the sheet. Pinned below the
          list rather than inside it, so it is reachable without scrolling past
          a long skill list — the same place the creature picker keeps it.

          Only shown once the character has loaded: the roll is filed under
          their name, and there is nothing to file it under until then. */}
      {!loading && !error && character && (
        <CustomRollFooter
          onRoll={(expression, purpose) => { onRoll(expression, purpose, publicName ?? character.name); onClose(); }}
        />
      )}
    </>
  );

  // The number window stands alone, so no list lies over it.
  if (asked.dialog) return <>{asked.dialog}</>;

  if (compact) {
    return (
      <BottomSheet open title={`Roll for ${characterName}`} height="full" onClose={onClose}>
        <div className="flex h-full min-h-0 flex-col">{body}</div>
      </BottomSheet>
    );
  }

  return (
    <FloatingLayer>
      <div
        ref={pickerRef}
        className="fixed z-60 bg-soft-cream border-2 border-float-edge rounded-lg shadow-2xl overflow-hidden flex flex-col"
        style={{
          left:       pos ? pos.x : anchorX,
          top:        pos ? pos.y : anchorY,
          visibility: pos ? 'visible' : 'hidden',
          minWidth:   240,
          maxWidth:   300,
          maxHeight:  'min(580px, calc(100dvh - 2rem))',
        }}
      >
        <div className="shrink-0 px-4 pt-4">
          <div data-modal-head-box="" className={cn(DIALOG_HEAD_LINE, 'flex items-center justify-between gap-u8')}>
            <DialogHeading icon={Dices} title={`Roll for ${characterName}`} />
            <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_IN_ROW}><X aria-hidden="true" /></button>
          </div>
        </div>

        {body}
      </div>
    </FloatingLayer>
  );
}
