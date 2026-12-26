// Added for Mistwarden on 2026-12-22 (3a, items).
// ============================================
// What a Spell Scroll read or a spell cast from an item came to, as a cast's head (ui rules §6) and not as sentences: the spell
// and its level, what the target rolls or the attack adds, the scroll's ability check, the spell's dice as the sheet's Cast at
// block rolls them, and what became of the scroll or the charges. A refusal stands under the same head.
// ============================================

import { Dices } from 'lucide-react';
import { useLinkedSpells } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { DamageTypeName, rollHeadline, typedPart } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import { sheetRoll, type SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import AbilityWord from '@/components/ui/AbilityWord';
import DcPart, { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import RollEntry from '@/components/ui/RollEntry';
import SpellAndLevel from '@/components/ui/SpellAndLevel';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import { levelLabel } from '@/utils/combatEventRows';
import { damagePurpose, healPurpose } from '@/utils/rollPurposes';
import { readDamageType } from '@/utils/rules/effects';
import { levelName } from '@/utils/sheetMechanics';
import { spellDamage, spellHealing } from '@/utils/spellDice';

export interface CastView {
  /** The spell's name, from the answer, else the one asked for. */
  spell: string;
  /** The level it went at (0 a cantrip); null where it was not cast and only the library knows it. */
  level: number | null;
  /** The spell was cast: its numbers and dice show. */
  cast: boolean;
  saveDc?: number;
  attackBonus?: number;
  abilityModifier?: number;
  /** The scroll's ability check; `ability` null for a sheet without a spellcasting ability. */
  check?: { total: number; dc: number; passed: boolean; ability: Ability | null };
  /** The spell is not on the reader's class list: the outcome word where the check's stands. */
  unreadable?: boolean;
}

interface Props {
  view: CastView;
  /** The sentences under it: why it was refused, what became of the scroll or the charges. */
  lines: string[];
  campaignId: string | null;
  characterLevel: number;
  /** The sheet's own roll (the die press of its Cast at block); absent where this viewer may not roll. */
  onRoll?: SheetRollHandler;
}

const TRIM = '[text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]';
const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`);

export default function ItemCastResult({ view, lines, campaignId, characterLevel, onRoll }: Props) {
  const { linked: [linked], loading } = useLinkedSpells(campaignId, [{ byName: view.spell }]);
  const level = view.level ?? linked?.level ?? null;
  // Only what the spell uses; a spell the library does not hold shows what the item gave.
  const dc = view.cast && !loading && (!linked || linked.saveAbility) ? view.saveDc : undefined;
  const attack = view.cast && !loading && (!linked || linked.attackType) ? view.attackBonus : undefined;
  const at = level ? [levelName(level)] : [];
  const healed = view.cast && linked?.healing ? spellHealing({ healing: linked.healing, higherLevel: linked.higherLevel, spellLevel: linked.level, slotLevel: level }) : null;
  const mod = healed?.addsAbilityMod ? view.abilityModifier ?? 0 : 0;
  const healRoll = healed && `${healed.expression}${mod ? signed(mod) : ''}`;
  const damage = view.cast && linked?.damage ? spellDamage({ damage: linked.damage, higherLevel: linked.higherLevel, scaledDamage: linked.scaledDamage, spellLevel: linked.level, slotLevel: level, characterLevel }) : [];

  // The sections are a ruled list of rows (index.css [data-row]): 12 px of ink on both sides of each hairline.
  return (
    <div role="status" className="text-base text-ink [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
      <div data-row="" data-cast-head="">
        {/* A 16 px symbol reaches 2 px past the capitals: those lines get them back, so the hairline has 12 px from the ink. */}
        <div className="pb-0.5">
          <p className={TRIM}><SpellAndLevel bare glueVerb name={view.spell} level={level === null ? '' : levelLabel(level)} /></p>
          {(dc !== undefined || attack !== undefined) && (
            <div className="parts-line mt-3 text-sm">
              <div className="library-row-parts">
                {dc !== undefined && <span><DcPart save dc={dc} ability={linked?.saveAbility ?? undefined} className="text-ink" /></span>}
                {attack !== undefined && <span className="text-ink">{signed(attack)} to hit</span>}
              </div>
            </div>
          )}
        </div>
      </div>
      {view.check && (
        <p data-row="" data-cast-check="">
          <span className={cn('block py-0.5', TRIM)}>
            {view.check.ability ? <AbilityWord ability={view.check.ability} /> : 'Ability'} check{' '}
            <span className="whitespace-nowrap"><Dices aria-hidden="true" className={cn('mr-1 inline-block size-4 text-accent-ink', ICON_ON_CAPS_16)} />{view.check.total}</span>{' '}
            vs <DcPart dc={view.check.dc} />
            <span className={cn('ml-3 font-semibold', view.check.passed ? 'text-success-ink' : 'text-danger-ink')}>{view.check.passed ? 'Success' : 'Fail'}</span>
          </span>
        </p>
      )}
      {view.unreadable && (
        <p data-row="" data-cast-check="">
          <span className={cn('block font-semibold text-danger-ink', TRIM)}>Cannot read</span>
        </p>
      )}
      {healRoll && (
        <div data-row="">
          <RollEntry expression={healRoll} headline={rollHeadline(healRoll)} label={`Roll healing ${healRoll} for ${view.spell}`} dieAttrs={sheetRoll}
            onRoll={onRoll && (() => void onRoll(healRoll, healPurpose(view.spell, [...at, ...(mod ? [`modifier ${signed(mod)}`] : [])].join(', ') || undefined)))}>Healing</RollEntry>
        </div>
      )}
      {damage.map((part) => (
        <div data-row="" key={part.expression + part.type}>
          <RollEntry expression={part.expression} headline={rollHeadline(part.expression)} damageType={readDamageType(part.type)} dieAttrs={sheetRoll}
            label={`Roll damage ${part.expression}${part.type ? ` ${part.type}` : ''} for ${view.spell}`}
            onRoll={onRoll && (() => void onRoll(part.expression, damagePurpose(view.spell, at[0]), typedPart(part)))}>
            {/* A known type stands behind the dice above. */}
            {!readDamageType(part.type) && <DamageTypeName type={part.type} />}
          </RollEntry>
        </div>
      ))}
      {lines.length > 0 && <p data-row=""><span className={cn('block whitespace-pre-line', TRIM)}>{lines.join('\n')}</span></p>}
    </div>
  );
}
