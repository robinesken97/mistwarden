// Added for Mistwarden on 2026-12-25.
/**
 * The question before the last level-up is taken back: the figures that go back, what is removed, and what stays because
 * it was changed by hand since. Read from the sheet and from undoLastLevelUp, the same call the undo makes.
 */
import type { ReactNode } from 'react';
import { CheckCheck, CircleArrowUp, CircleCheckBig, Crosshair, Feather, Heart, HeartPulse, PenLine, ShieldCheck, Sparkles } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Change, ListGroup, type ListRow } from '@/components/common/ChangeList';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { DieIcon } from '@/components/ui/DieButton';
import { DiscContent, SymbolGlyph } from '@/components/campaign/TokenSymbol';
import type { FifthEditionCharacterData, FifthEditionSkills } from '@/types/game-systems/fifthEdition';
import { ORDINAL } from '@/utils/featureUses';
import { undoLastLevelUp } from '@/utils/levelUp';
import type { MappingRow } from '@/utils/rules/effects';
import { classSymbol, spellSymbol } from '@/utils/libraryRowContent';
import { FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import { hitDiceMaximum, hitDicePoolName, hitDieSize } from '@/utils/hitDice';
import type { DieFace } from '@/utils/rollFormula';

/** Every figure a level-up may move that the list names, by the sheet as given. */
function figures(sheet: FifthEditionCharacterData): { id: string; label: string; value: number | undefined; symbol: ReactNode }[] {
  const casting = sheet.spellcasting;
  const pools = sheet.hitDice ?? [];
  return [
    { id: 'level', label: 'Level', value: sheet.level, symbol: <CircleArrowUp aria-hidden="true" /> },
    { id: 'hp', label: 'Hit point maximum', value: sheet.hp?.maximum, symbol: <Heart aria-hidden="true" /> },
    { id: 'current', label: 'Hit points', value: sheet.hp?.current, symbol: <HeartPulse aria-hidden="true" /> },
    { id: 'proficiency', label: 'Proficiency bonus', value: sheet.proficiencyBonus, symbol: <CircleCheckBig aria-hidden="true" /> },
    ...FIFTH_EDITION_ABILITY_NAMES.map((ability) => ({
      id: ability, label: ability.slice(0, 3).toUpperCase(), value: sheet.stats?.[ability]?.score, symbol: <AbilityIcon ability={ability} />,
    })),
    ...ORDINAL.map((ordinal, i) => ({
      id: `slots-${i + 1}`, label: `${ordinal}-level slots`, value: casting?.slots?.[String(i + 1) as '1']?.total, symbol: <Sparkles aria-hidden="true" />,
    })),
    { id: 'pact', label: 'Spell slots (Pact Magic)', value: casting?.pactSlots?.total, symbol: <Sparkles aria-hidden="true" /> },
    // A pool each, by its class: another class's dice are not the ones that change.
    ...pools.map((pool, i) => ({
      id: `dice-${i}-${pool.class}`, label: hitDicePoolName(pools, i, 'Hit Dice'), value: hitDiceMaximum(pool) ?? undefined,
      symbol: <DieIcon face={(hitDieSize(pool.die ?? pool.total ?? '') ?? 8) as DieFace} className="text-inherit!" />,
    })),
    { id: 'dc', label: 'Spell save DC', value: casting?.spellSaveDC, symbol: <ShieldCheck aria-hidden="true" /> },
    { id: 'attack', label: 'Spell attack', value: casting?.spellAttackBonus, symbol: <Crosshair aria-hidden="true" /> },
  ];
}

/** What a changed-since path is called in the list; an unknown field keeps its path. */
function fieldName(path: string): string {
  const [head, second, third] = path.split('.');
  if (head === 'level') return 'Level';
  if (head === 'classes') return 'Class level';
  if (path === 'hp.current') return 'Hit points';
  if (path === 'hp.maximum') return 'Hit point maximum';
  if (head === 'proficiencyBonus') return 'Proficiency bonus';
  if (head === 'stats') return second.slice(0, 3).toUpperCase();
  if (head === 'scoreParts') return second ? `${second.slice(0, 3).toUpperCase()} bonuses` : 'Ability score bonuses';
  if (head === 'hitDice') return 'Hit Dice';
  if (head === 'featuresAndTraits') return 'Features';
  if (head === 'spellcasting') {
    if (second === 'slots') return third ? `${ORDINAL[Number(third) - 1] ?? ''}-level slots` : 'Spell slots';
    if (second === 'pactSlots') return 'Spell slots (Pact Magic)';
    if (second === 'cantrips') return 'Cantrips';
    if (second === 'spells') return 'Spells';
    if (second === 'spellSaveDC') return 'Spell save DC';
    if (second === 'spellAttackBonus') return 'Spell attack';
  }
  if (head === 'skills') return `${FIFTH_EDITION_SKILLS.find((s) => s.key === second)?.label ?? 'Skill'} proficiency`;
  if (head === 'savingThrows') return 'Saving throws';
  if (head === 'proficiencies' || head === 'proficienciesAndLanguages') return 'Proficiencies';
  return path;
}

const nameOf = (entry: string | { name: string }) => (typeof entry === 'string' ? entry : entry.name);

/** The names `before` holds that `after` no longer does, each as often as it is gone. */
function gone(before: readonly (string | { name: string })[] = [], after: readonly (string | { name: string })[] = []): string[] {
  const left = after.map(nameOf);
  return before.map(nameOf).filter((name) => {
    const at = left.indexOf(name);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/** Skill and saving throw proficiencies, expertise, other proficiencies and a subclass `now` holds that `then` no longer does. */
function lostGrants(now: FifthEditionCharacterData, then: FifthEditionCharacterData): ListRow[] {
  const skills = FIFTH_EDITION_SKILLS.flatMap(({ key, label }): ListRow[] => {
    const had = now.skills?.[key as keyof FifthEditionSkills], has = then.skills?.[key as keyof FifthEditionSkills];
    if (had?.expertise && !has?.expertise) return [{ id: `expertise-${key}`, symbol: <CheckCheck aria-hidden="true" />, title: label, parts: ['Expertise'] }];
    if (had?.proficient && !has?.proficient) return [{ id: `skill-${key}`, symbol: <CircleCheckBig aria-hidden="true" />, title: label, parts: ['Skill proficiency'] }];
    return [];
  });
  const saves = Object.entries(now.savingThrows ?? {}).flatMap(([ability, save]): ListRow[] =>
    save.proficient && !then.savingThrows?.[ability as keyof typeof then.savingThrows]?.proficient
      ? [{ id: `save-${ability}`, symbol: <ShieldCheck aria-hidden="true" />, title: `${ability.slice(0, 3).toUpperCase()} saving throw`, parts: ['Proficiency'] }]
      : []);
  const boxes = gone(now.proficienciesAndLanguages, then.proficienciesAndLanguages)
    .map((name, i): ListRow => ({ id: `proficiency-${i}`, symbol: <CircleCheckBig aria-hidden="true" />, title: name, parts: ['Proficiency'] }));
  const subclasses = (now.classes ?? []).flatMap((c): ListRow[] => (
    c.subclass && !then.classes?.find((t) => t.name === c.name)?.subclass
      ? [{ id: `subclass-${c.name}`, symbol: <SymbolGlyph src={classSymbol({ name: c.name }).src} />, title: c.subclass, parts: ['Subclass'] }]
      : []));
  return [...subclasses, ...skills, ...saves, ...boxes];
}

function groups(data: FifthEditionCharacterData, undone: { sheet: FifthEditionCharacterData; kept: string[] }) {
  const then = new Map(figures(undone.sheet).map((figure) => [figure.id, figure.value]));
  const back: ListRow[] = figures(data).flatMap(({ id, label, value, symbol }) => {
    const to = then.get(id);
    if (value === to) return [];
    return [{ id, symbol, title: label, trailing: <Change from={value ?? 0} to={to ?? 0} /> }];
  });
  const spells = [
    ...gone(data.spellcasting?.cantrips, undone.sheet.spellcasting?.cantrips),
    ...gone(data.spellcasting?.spells, undone.sheet.spellcasting?.spells),
  ];
  const removed: ListRow[] = [
    ...lostGrants(data, undone.sheet),
    ...gone(data.featuresAndTraits, undone.sheet.featuresAndTraits).map((name, i) => ({ id: `feature-${i}`, symbol: <Feather aria-hidden="true" />, title: name })),
    ...spells.map((name, i) => ({ id: `spell-${i}`, symbol: <DiscContent {...spellSymbol({ name })} />, title: name })),
  ];
  // Which pick came from where is no field the sheet shows.
  const kept: ListRow[] = [...new Set(undone.kept.filter((path) => !path.startsWith('originPicks')).map(fieldName))].map((name) => ({ id: name, symbol: <PenLine aria-hidden="true" />, title: name }));
  return { back, removed, kept };
}

interface UndoLevelUpDialogProps {
  data: FifthEditionCharacterData;
  /** The instance's feature mappings, as the undo itself reads them. */
  mappings?: readonly MappingRow[];
  problem: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function UndoLevelUpDialog({ data, mappings, problem, busy, onCancel, onConfirm }: UndoLevelUpDialogProps) {
  const last = data.levelUps?.[data.levelUps.length - 1];
  const undone = undoLastLevelUp(data, mappings);
  const list = undone && groups(data, undone);
  return (
    <ConfirmDialog
      isOpen
      list
      title="Undo level-up?"
      message={last && undone
        ? `This takes back level ${last.level} (${last.className} ${last.classLevel}): every field it wrote goes back to what it held before.`
        : 'This character has no level-up to undo.'}
      confirmLabel="Undo level-up"
      variant="warning"
      isLoading={busy}
      onCancel={onCancel}
      onConfirm={onConfirm}
      problem={problem}
    >
      {list && (
        <>
          <ListGroup name="Goes back" rows={list.back} />
          <ListGroup name="Removed" rows={list.removed} />
          <ListGroup name="Changed since, stays" rows={list.kept} />
        </>
      )}
    </ConfirmDialog>
  );
}
