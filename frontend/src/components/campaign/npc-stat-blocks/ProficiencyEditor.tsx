/**
 * ProficiencyEditor
 * Saves and skills for a 5E creature, derived rather than typed.
 *
 * Replaces a free-text key/number editor in which a GM had to know how to spell
 * "sleightOfHand", nothing tied a bonus to the ability score two fields above
 * it, and any number at all was accepted — a commoner could be given a +30
 * Wisdom save. Here every standard save and skill is listed, pressing its P pill
 * derives the bonus from the ability modifier and the creature's proficiency
 * bonus, and an explicit override stays available for homebrew.
 */

import { AlertTriangle, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import type { NpcStatBlock, ProficiencyLevel } from '@/types';
import { cn } from '@/utils/cn';
import { MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE, formatModifier } from '@/utils/rules/fifthEdition';
import {
  getProficiencyBonus,
  hasProficiencyOverride,
  readSaveRows,
  readSkillRows,
  removeCustomSkill,
  setBonusOverride,
  setProficiencyBonusOverride,
  setProficiencyLevel,
  type ProficiencyKind,
  type ProficiencyRow,
} from './statBlockProficiency';

interface ProficiencyEditorProps {
  statBlock: NpcStatBlock;
  onChange: (updated: NpcStatBlock) => void;
}

interface RowProps {
  row: ProficiencyRow;
  kind: ProficiencyKind;
  onSetLevel: (kind: ProficiencyKind, key: string, level: ProficiencyLevel) => void;
  onSetOverride: (kind: ProficiencyKind, key: string, bonus: number) => void;
  onRemoveCustom?: (key: string) => void;
}

/** A row's square buttons: 40 px with a mouse, 44 on a touch screen. */
const ROW_BUTTON = 'inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-lg text-ink-muted focus-visible:outline-2 focus-visible:outline-brand';
/** Proficient (P) and Expertise (E) as pills, pressed while on. */
const PILL = 'inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-full border text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40';
const pill = (on: boolean) => cn(PILL, on ? 'border-brand bg-brand/20 text-brand-ink' : 'border-ink/15 text-ink-muted hover:bg-ink/5');

function ProficiencyRowItem({ row, kind, onSetLevel, onSetOverride, onRemoveCustom }: RowProps) {
  const isCustom = row.level === 'custom';
  const isProficient = row.level === 'proficient' || row.level === 'expertise';

  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="min-w-0 flex-1 text-xs text-ink [overflow-wrap:anywhere]" title={row.label}>
        {row.label}
        {row.ability && (
          <span className="ml-1 text-xs uppercase text-ink-muted">{row.ability}</span>
        )}
      </span>

      {isCustom ? (
        <>
          <input
            type="number"
            aria-label={`${row.label} bonus`}
            value={row.bonus}
            min={MIN_BONUS_OVERRIDE}
            max={MAX_BONUS_OVERRIDE}
            onChange={(e) => {
              const parsed = parseInt(e.target.value, 10);
              onSetOverride(kind, row.key, Number.isFinite(parsed) ? parsed : 0);
            }}
            title={
              row.implausible
                ? `Far outside what this creature's ability scores and CR support — derived would be ${formatModifier(row.derived)}`
                : undefined
            }
            className={`input-field input-field-number w-14 text-center text-xs ${
              row.implausible ? 'border-warning text-warning-ink' : ''
            }`}
          />
          {row.implausible && (
            <AlertTriangle
              className="h-3 w-3 shrink-0 text-warning-ink"
              aria-label={`${row.label} bonus looks too high for this creature`}
            />
          )}
          {row.isCustomSkill ? (
            <button
              type="button"
              onClick={() => onRemoveCustom?.(row.key)}
              title="Remove this custom skill"
              aria-label={`Remove ${row.label}`}
              className={cn(ROW_BUTTON, 'hover:bg-danger/10 hover:text-danger-ink')}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSetLevel(kind, row.key, 'none')}
              title={`Back to the derived value (${formatModifier(row.derived)} if proficient)`}
              aria-label={`Reset ${row.label} to derived`}
              className={cn(ROW_BUTTON, 'hover:bg-moss-green/10 hover:text-brand-ink')}
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
        </>
      ) : (
        <>
          <button
            type="button"
            aria-pressed={isProficient}
            onClick={() => onSetLevel(kind, row.key, isProficient ? 'none' : 'proficient')}
            aria-label={`Proficient in ${row.label}`}
            title={`Proficient in ${row.label}`}
            className={pill(isProficient)}
          >
            P
          </button>
          <button
            type="button"
            aria-pressed={row.level === 'expertise'}
            disabled={!isProficient}
            onClick={() => onSetLevel(kind, row.key, row.level === 'expertise' ? 'proficient' : 'expertise')}
            aria-label={`Expertise in ${row.label}`}
            title={isProficient ? `Expertise in ${row.label}: doubles the proficiency bonus` : 'Requires proficiency first'}
            className={pill(row.level === 'expertise')}
          >
            E
          </button>

          <span
            className={`w-8 text-right text-xs tabular-nums ${
              isProficient ? 'font-semibold text-brand-ink' : 'text-ink-muted'
            }`}
          >
            {formatModifier(row.bonus)}
          </span>

          <button
            type="button"
            onClick={() => onSetLevel(kind, row.key, 'custom')}
            title="Set this bonus by hand instead of deriving it."
            aria-label={`Override ${row.label}`}
            className={cn(ROW_BUTTON, 'hover:bg-moss-green/10 hover:text-brand-ink')}
          >
            <Pencil className="h-4 w-4" />
          </button>
        </>
      )}
    </div>
  );
}

export default function ProficiencyEditor({ statBlock, onChange }: ProficiencyEditorProps) {
  const proficiencyBonus = getProficiencyBonus(statBlock);
  const isOverridden = hasProficiencyOverride(statBlock);

  const saveRows = readSaveRows(statBlock);
  const skillRows = readSkillRows(statBlock);

  const handleSetLevel = (kind: ProficiencyKind, key: string, level: ProficiencyLevel) =>
    onChange(setProficiencyLevel(statBlock, kind, key, level));

  const handleSetOverride = (kind: ProficiencyKind, key: string, bonus: number) =>
    onChange(setBonusOverride(statBlock, kind, key, bonus));

  const handleRemoveCustom = (key: string) => onChange(removeCustomSkill(statBlock, key));

  return (
    <div className="space-y-3 pl-1">
      {/* Proficiency bonus — shown with its source so the derived numbers below
          are never a mystery. */}
      <div className="rounded-ui border border-moss-green/20 bg-parchment/40 px-2 py-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-ink-muted">Proficiency Bonus</span>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              aria-label="Proficiency bonus"
              value={proficiencyBonus}
              min={0}
              max={9}
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                onChange(
                  setProficiencyBonusOverride(statBlock, Number.isFinite(parsed) ? parsed : 0)
                );
              }}
              className="input-field input-field-number w-12 text-center text-xs"
            />
            {isOverridden && (
              <button
                type="button"
                onClick={() => onChange(setProficiencyBonusOverride(statBlock, null))}
                title="Go back to the value derived from Challenge Rating."
                aria-label="Reset proficiency bonus"
                className={cn(ROW_BUTTON, 'hover:bg-moss-green/10 hover:text-brand-ink')}
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">
          {isOverridden
            ? 'Set by hand — reset to follow Challenge Rating.'
            : `From CR ${statBlock.challengeRating || '0'}.`}
        </p>
      </div>

      <section>
        <div className="mb-1 flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-gray">
            Saving Throws
          </h4>
        </div>
        {saveRows.map((row) => (
          <ProficiencyRowItem
            key={row.key}
            row={row}
            kind="saves"
            onSetLevel={handleSetLevel}
            onSetOverride={handleSetOverride}
          />
        ))}
      </section>

      <section>
        <div className="mb-1 flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-gray">
            Skills
          </h4>
        </div>
        {skillRows.map((row) => (
          <ProficiencyRowItem
            key={row.key}
            row={row}
            kind="skills"
            onSetLevel={handleSetLevel}
            onSetOverride={handleSetOverride}
            onRemoveCustom={handleRemoveCustom}
          />
        ))}
      </section>
    </div>
  );
}
