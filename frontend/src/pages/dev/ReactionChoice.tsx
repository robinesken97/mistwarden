// Added for Mistwarden on 2026-12-19.
// ============================================
// DRAFT, dev only (/dev/act?choice=a | b, imported by nothing live): a reaction card with SEVERAL reactions to choose from (Shield or
// Uncanny Dodge on one hit). The server offers them already (combatEvents.ts reactionsOf) and refuses an answer that names none
// ("Pick one of the reactions offered"); the live ReactionCard shows them as segments since 25.12. (/dev/act?cards=reaction-choice). Two other looks:
//   a  the rows are choices (RadioRow), Use stays off until one is chosen. One press more, but no reaction is spent by a slip.
//   b  every row has its own Use button, Skip alone below. One press.
// ============================================

import { useState } from 'react';
import { WandSparkles } from 'lucide-react';
import RadioRow, { RadioList } from '@/components/character/RadioRow';
import { StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import AutomationHint from '@/components/ui/AutomationHint';
import Button from '@/components/ui/Button';
import ElementIcon from '@/components/ui/ElementIcon';
import { What, Who } from '@/components/ui/FeedLine';
import PromptCard from '@/components/ui/PromptCard';
import { spellSymbol } from '@/utils/libraryRowContent';

const OPTIONS = [
  { key: 'shield', name: 'Shield', parts: ['1st level', 'AC +5 until your next turn'], icon: <WandSparkles className="size-5" strokeWidth={1.75} /> },
  { key: 'dodge', name: 'Uncanny Dodge', parts: ['Rogue', 'Half the damage'], icon: <ElementIcon name="reaction" size={20} /> },
];
const GREY_RING = spellSymbol(null).ring;
const disc = (icon: React.ReactNode) => <SymbolDisc ring={GREY_RING} className="size-10">{icon}</SymbolDisc>;
const none = () => undefined;

export default function ReactionChoice({ variant }: { variant: 'a' | 'b' }) {
  const [picked, setPicked] = useState<string | null>(null);
  const common = {
    title: 'Reaction', icon: <ElementIcon name="reaction" size={20} />, countdown: { left: 24 },
    lead: <><Who>Cult Fanatic</Who>&apos;s attack hits <What>you</What></>, note: 'One reaction a round.',
    children: <AutomationHint ruleKey="reactions">Asked by the app.</AutomationHint>,
  };
  if (variant === 'a') {
    return (
      <PromptCard {...common} leadAir
        row={(
          <li className="list-none">
            <RadioList label="Reaction">
              {OPTIONS.map((o) => (
                <RadioRow key={o.key} name="reaction" value={o.key} checked={picked === o.key} onChange={() => setPicked(o.key)} lead={disc(o.icon)} title={o.name}
                  line={<span className="library-row-parts">{o.parts.map((p) => <span key={p}>{p}</span>)}</span>} />
              ))}
            </RadioList>
          </li>
        )}
        primary={{ label: picked ? `Use ${OPTIONS.find((o) => o.key === picked)?.name}` : 'Use', onClick: none, disabled: !picked }}
        secondary={{ label: 'Skip', onClick: none }}
      />
    );
  }
  return (
    <PromptCard {...common} leadAir
      row={OPTIONS.map((o) => (
        <StaticLibraryRow key={o.key} symbol={disc(o.icon)} name={o.name} parts={o.parts}
          slots={[{ width: 72, node: <Button variant="soft-accent" className="w-full" onClick={none} aria-label={`Use ${o.name}`}>Use</Button> }]} />
      ))}
      primary={{ label: 'Skip', onClick: none, soft: true }}
    />
  );
}
