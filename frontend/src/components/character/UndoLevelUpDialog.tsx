// Added for Mistwarden on 2026-12-25.
/**
 * The question before the last level-up is taken back: the figures that go back, what is removed, and what stays because
 * it was changed by hand since. Read from the sheet and from undoLastLevelUp, the same call the undo makes.
 */
import type { ReactNode } from 'react';
import { CircleArrowUp, CircleCheckBig, Crosshair, Feather, Heart, PenLine, ShieldCheck, Sparkles } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Change, ListGroup, type ListRow } from '@/components/common/ChangeList';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { DieIcon } from '@/components/ui/DieButton';
import { DiscContent } from '@/components/campaign/TokenSymbol';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { ORDINAL } from '@/utils/featureUses';
import { undoLastLevelUp } from '@/utils/levelUp';
import { spellSymbol } from '@/utils/libraryRowContent';
import { FIFTH_EDITION_ABILITY_NAMES } from '@/utils/rules/fifthEdition';
import type { DieFace } from '@/utils/rollFormula';

/** Every figure a level-up may move that the list names, by the sheet as given. */
function figures(sheet: FifthEditionCharacterData): { id: string; label: string; value: number | undefined; symbol: ReactNode }[] {
  const casting = sheet.spellcasting;
  const pools = sheet.hitDice ?? [];
  return [
    { id: 'level', label: 'Level', value: sheet.level, symbol: <CircleArrowUp aria-hidden="true" /> },
    { id: 'hp', label: 'Hit point maximum', value: sheet.hp?.maximum, symbol: <Heart aria-hidden="true" /> },
    { id: 'proficiency', label: 'Proficiency bonus', value: sheet.proficiencyBonus, symbol: <CircleCheckBig aria-hidden="true" /> },
    ...FIFTH_EDITION_ABILITY_NAMES.map((ability) => ({
      id: ability, label: ability.slice(0, 3).toUpperCase(), value: sheet.stats?.[ability]?.score, symbol: <AbilityIcon ability={ability} />,
    })),
    ...ORDINAL.map((ordinal, i) => ({
      id: `slots-${i + 1}`, label: `${ordinal}-level slots`, value: casting?.slots?.[String(i + 1) as '1']?.total, symbol: <Sparkles aria-hidden="true" />,
    })),
    { id: 'pact', label: 'Pact slots', value: casting?.pactSlots?.total, symbol: <Sparkles aria-hidden="true" /> },
    {
      id: 'dice', label: 'Hit Dice', value: pools.length ? pools.reduce((sum, pool) => sum + (pool.maximum ?? 0), 0) : undefined,
      symbol: <DieIcon face={Number(/d(\d+)/.exec(pools[0]?.die ?? '')?.[1] ?? 8) as DieFace} className="text-inherit!" />,
    },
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
  if (head === 'hitDice') return 'Hit Dice';
  if (head === 'featuresAndTraits') return 'Features';
  if (head === 'spellcasting') {
    if (second === 'slots') return `${ORDINAL[Number(third) - 1] ?? ''}-level slots`;
    if (second === 'pactSlots') return 'Pact slots';
    if (second === 'cantrips') return 'Cantrips';
    if (second === 'spells') return 'Spells';
    if (second === 'spellSaveDC') return 'Spell save DC';
    if (second === 'spellAttackBonus') return 'Spell attack';
  }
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
    ...gone(data.featuresAndTraits, undone.sheet.featuresAndTraits).map((name, i) => ({ id: `feature-${i}`, symbol: <Feather aria-hidden="true" />, title: name })),
    ...spells.map((name, i) => ({ id: `spell-${i}`, symbol: <DiscContent {...spellSymbol({ name })} />, title: name })),
  ];
  const kept: ListRow[] = [...new Set(undone.kept.map(fieldName))].map((name) => ({ id: name, symbol: <PenLine aria-hidden="true" />, title: name }));
  return { back, removed, kept };
}

interface UndoLevelUpDialogProps {
  data: FifthEditionCharacterData;
  problem: string | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function UndoLevelUpDialog({ data, problem, busy, onCancel, onConfirm }: UndoLevelUpDialogProps) {
  const last = data.levelUps?.[data.levelUps.length - 1];
  const undone = undoLastLevelUp(data);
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
    >
      {list && (
        <>
          <ListGroup name="Goes back" rows={list.back} />
          <ListGroup name="Removed" rows={list.removed} />
          <ListGroup name="Changed since, stays" rows={list.kept} />
        </>
      )}
      {problem && <p role="alert" className="mt-4 text-sm text-danger-ink">{problem}</p>}
    </ConfirmDialog>
  );
}
