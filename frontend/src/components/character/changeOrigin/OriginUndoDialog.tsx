// Added for Mistwarden on 2027-01-02.
/** The question before the sheet from before a change of class, race or background comes back: what was changed since, which goes too. */
import { useState, type ReactNode } from 'react';
import { CircleCheckBig, Feather, Footprints, Heart, PenLine, Shield, ShieldCheck, Swords, Undo2 } from 'lucide-react';
import { AbilitiesSymbol, BackgroundSymbol, ClassSymbol, SpeciesSymbol, SpellsSymbol } from '@/components/character/stepSymbols';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { ListGroup } from '@/components/common/ChangeList';
import StateIcon from '@/components/ui/StateIcon';
import { originWords } from '@/utils/originWords';

/** The symbol a part has elsewhere; what has none gets the pen of a change by hand. */
const SYMBOLS: Record<string, ReactNode> = {
  Class: <ClassSymbol className="size-[1.0625rem]" />, Race: <SpeciesSymbol />, Background: <BackgroundSymbol />, 'Ability scores': <AbilitiesSymbol />,
  'Saving throws': <ShieldCheck aria-hidden="true" />, Skills: <CircleCheckBig aria-hidden="true" />, 'Hit point maximum': <Heart aria-hidden="true" />, 'Armor Class': <Shield aria-hidden="true" />,
  Speed: <Footprints aria-hidden="true" />, Darkvision: <StateIcon name="eye" />, Features: <Feather aria-hidden="true" />, Spells: <SpellsSymbol aria-hidden="true" />, Attacks: <Swords aria-hidden="true" />,
};

export default function OriginUndoDialog({ parts, names = {}, stays, edition, onGoBack, onKeep }: { /** As utils/originUndo.ts changedSince names them. */ parts: readonly string[]; /** What is another in a part, by its name (changedNames). */ names?: Record<string, string[]>; /** Said where the inventory stays too. */ stays?: string | false; edition?: string; onGoBack: () => Promise<void>; onKeep: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog isOpen list icon={Undo2} variant="unsaved" title="Go back to before the change?" message={[parts.length > 0 && 'What was changed since goes too. Damage, conditions and coins stay as they are now.', stays].filter(Boolean).join(' ')}
      confirmLabel="Go back" cancelLabel="Keep it" isLoading={busy} onCancel={onKeep} onConfirm={() => { setBusy(true); void onGoBack().finally(() => setBusy(false)); }}>
      {parts.length > 0 && <ListGroup name="Changed since" rows={parts.map((part) => ({ id: part, symbol: SYMBOLS[part] ?? <PenLine aria-hidden="true" />, title: part === 'Race' ? originWords(edition).One : part, parts: names[part] }))} />}
    </ConfirmDialog>
  );
}
