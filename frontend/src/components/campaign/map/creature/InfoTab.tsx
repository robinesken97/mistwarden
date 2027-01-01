// Added for Mistwarden on 2026-12-25.
// The creature block's "Info" tab: what no turn needs. The DM's alone, as the whole block is.

import { useEffect, useState } from 'react';
import { Footprints, Scale, Shield } from 'lucide-react';
import type { NpcStatBlock, Token } from '@/types';
import { api } from '@/services/api';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { RowGroup } from '@/components/ui/Row';
import { DieIcon } from '@/components/ui/DieButton';
import type { DieFace } from '@/utils/rollFormula';
import DiceTerm from '@/components/ui/DiceTerm';
import ElementIcon from '@/components/ui/ElementIcon';
import { VALUE_WORD } from '@/components/ui/AbilityWord';
import { elementSymbol } from '@/components/ui/nameSymbol';
import Markdown from '@/components/common/Markdown';
import { xpText } from '@/utils/sheetMechanics';
import { cn } from '@/utils/cn';
import { said, hitDie } from './model';
import { capitalWords } from '@/utils/capitalWords';

/** The library's creature this token was placed from: its description and where it comes from. */
function useLibraryCreature(token?: Token) {
  const campaignId = useOptionalCampaign()?.campaign?.id;
  const [found, setFound] = useState<{ id: string; description?: string; source?: string } | null>(null);
  const id = token?.creatureTemplateId;
  useEffect(() => {
    if (!id || !campaignId) return;
    let stale = false;
    api.getCreature(campaignId, id).then(
      (creature) => { if (!stale) setFound({ id, description: creature.statBlock?.description, source: creature.source }); },
      // A creature that cannot be read leaves the group out.
      () => {},
    );
    return () => { stale = true; };
  }, [campaignId, id]);
  return found && found.id === id ? found : null;
}

/** The sketch's line symbols keep 1.6 px of stroke at 14 px. */
const SYMBOL = 'size-3.5 shrink-0 [stroke-width:1.6] [&_*]:[vector-effect:non-scaling-stroke]';
/** Text in 20 px line boxes, measured by ink as the sketch: the half leading takes no room over or under it. */
const TRIMMED = 'my-[calc((1cap-1.25rem)/2)] text-sm leading-5';

/** Without a `token` it is the library's creature itself; its source is the opened row's to say. */
export default function InfoTab({ token, statBlock }: { token?: Token; statBlock: NpcStatBlock }) {
  const library = useLibraryCreature(token);
  // The token's own text wins over the library's.
  const description = said(statBlock.description ?? library?.description);
  // The stat block's own notes and the token's, the same text once.
  const notes = [...new Set([said(statBlock.notes), said(token?.notes ?? undefined)])].filter(Boolean).join('\n\n');
  const facts = [
    { label: 'Alignment', icon: <Scale className={SYMBOL} aria-hidden="true" />, value: said(statBlock.alignment && capitalWords(statBlock.alignment)) },
    { label: 'Armor', icon: <Shield className={SYMBOL} aria-hidden="true" />, value: said(statBlock.armorDescription) },
    // The head names the figures alone: "(hover)" and "(40 ft. in wolf form)" stand here.
    { label: 'Speed', icon: <Footprints className={SYMBOL} aria-hidden="true" />, value: statBlock.speed?.includes('(') ? statBlock.speed : undefined },
    { label: 'Languages', icon: <ElementIcon name="languages" size={14} className={SYMBOL} />, value: said(statBlock.languages) },
    { label: 'Hit Dice', icon: <DieIcon face={hitDie(statBlock.hitDice) as DieFace} size={14} className="shrink-0 text-ink-muted" />, value: said(statBlock.hitDice) && <DiceTerm groups={[{ expression: statBlock.hitDice! }]} size={14} tap={false} /> },
    { label: 'XP', icon: elementSymbol('xp', 14, SYMBOL), value: statBlock.xp != null ? xpText(statBlock.xp) : undefined },
  ].filter((fact) => fact.value);
  return (
    <>
      {facts.length > 0 && (
        <RowGroup title="Details">
          <dl className="-mt-1 -mb-[3px] grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm leading-5">
            {facts.map((fact) => (
              <div key={fact.label} className="contents">
                <dt className="flex h-5 items-center gap-1.5 whitespace-nowrap text-ink-muted"><span data-ink-gap="" className="flex shrink-0">{fact.icon}</span>{fact.label}</dt>
                <dd className={cn('min-w-0 break-words', VALUE_WORD)}>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </RowGroup>
      )}
      {description && (
        <RowGroup title="Description">
          <div className={cn(TRIMMED, 'break-words text-ink-secondary')}><Markdown>{description}</Markdown></div>
        </RowGroup>
      )}
      {notes && (
        <RowGroup title="Notes">
          <p className={cn(TRIMMED, 'whitespace-pre-wrap break-words text-ink-secondary')}>{notes}</p>
        </RowGroup>
      )}
      {library?.source === 'srd' && <p className="mt-4 text-sm text-ink-secondary [text-box:trim-both_cap_alphabetic]"><b className="font-bold text-ink">Source:</b> SRD 5.1</p>}
    </>
  );
}
