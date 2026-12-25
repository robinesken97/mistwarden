// Added for Mistwarden on 2026-12-26.
// The leading slot of a roll menu's row (CharacterRollPicker, NpcRollPicker): the symbol of what is rolled (rules §5, one look
// per element). A hit die shows its die; a system with no symbol of its own keeps the dice.

import { Dices } from 'lucide-react';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { attackGlyph } from '@/components/sheet/tab-sheet/fight/model';
import { DieIcon } from '@/components/ui/DieButton';
import { nameSymbol } from '@/components/ui/nameSymbol';
import type { RollOption } from '@/utils/characterRolls';
import { dieForExpression } from '@/utils/rollFormula';
import type { FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';

/** One size for every symbol of the list (rules §5). */
const SIZE = 18;

function symbolOfRoll(opt: RollOption, inventory: readonly FifthEditionInventoryItem[]) {
  if (opt.hitDiceIndex !== undefined) {
    const face = dieForExpression(opt.expression);
    return face ? <DieIcon face={face} size={SIZE} /> : null;
  }
  if (opt.attack) return <SymbolGlyph src={attackGlyph(opt.attack, undefined, inventory, undefined)} className="size-4.5" />;
  const rolled = /^(.*?) (Saving Throw|Save|Check)$/.exec(opt.purpose);
  if (!rolled) return null;
  if (rolled[2] !== 'Check') return nameSymbol(rolled[1], { what: 'save', size: SIZE });
  // A skill of the player's own ("Thieves' tools") shows the ability it is rolled with.
  return nameSymbol(rolled[1], { what: 'skill', size: SIZE }) ?? nameSymbol(opt.ability ?? rolled[1], { what: 'ability', size: SIZE });
}

export default function RollRowSymbol({ option, inventory = [] }: { option: RollOption; inventory?: readonly FifthEditionInventoryItem[] }) {
  return (
    <span aria-hidden="true" data-roll-symbol="" className="grid size-4.5 shrink-0 place-items-center text-brand-ink">
      {symbolOfRoll(option, inventory) ?? <Dices className="size-4.5" />}
    </span>
  );
}
