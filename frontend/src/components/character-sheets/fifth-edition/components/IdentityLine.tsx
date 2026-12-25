// Added for Mistwarden on 2026-12-21.
/**
 * The sheet head's "who": the species, each class with its level (and subclass) and the alignment as inline parts, a short
 * hairline between two (index.css, .parts-line), the species and each class behind its symbol (rules §5). Whole parts wrap.
 * A screen reader hears the sentence ("Human, Paladin 5").
 */

import { OriginGlyph } from '@/components/campaign/OptionIcon';
import { useOriginSymbol } from '@/hooks/useOriginSymbol';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

/** "Wizard 6 (Evocation) / Fighter 1", from the class levels where the sheet keeps them, else its class line. */
function classLine(data: FifthEditionCharacterData): string {
  const classes = (data.classes ?? []).filter((c) => c?.name);
  if (classes.length === 0) return [data.class, data.level ? `${data.level}` : ''].filter(Boolean).join(' ');
  return classes.map((c) => `${c.name} ${c.level}${c.subclass ? ` (${c.subclass})` : ''}`).join(' / ');
}

export function IdentityLine({ data, campaignId = null }: { data: FifthEditionCharacterData; campaignId?: string | null }) {
  const origin = useOriginSymbol(campaignId);
  const said = [data.race, classLine(data), data.alignment].filter((part) => part && `${part}`.trim()).join(', ');
  if (!said) return null;
  const split = (data.classes ?? []).filter((c) => c?.name);
  // A sheet with no class split has one part: its class line as typed, then the level.
  const classes: Array<{ name?: string; level?: number; subclass?: string }> = split.length ? split : [{ name: data.class, level: data.level }].filter((c) => c.name || c.level);
  return (
    <div data-identity className="parts-line pt-2 pb-1.5 text-base">
      <p className="sr-only">{said}</p>
      <p className="library-row-parts" aria-hidden="true">
        {data.race?.trim() && <span className="text-ink-secondary"><OriginGlyph kind="species" name={data.race} symbol={origin('species', data.race)}>{data.race}</OriginGlyph></span>}
        {classes.map((c, i) => (
          <span key={i} className="text-ink-secondary">
            {c.name
              ? <OriginGlyph kind="class" name={c.name.replace(/\d+/g, '').split('/')[0].trim()}>{[c.name, c.level].filter(Boolean).join('\u00a0')}</OriginGlyph>
              : c.level}
            {c.subclass && ` (${c.subclass})`}
          </span>
        ))}
        {data.alignment?.trim() && <span className="text-ink-secondary">{data.alignment}</span>}
      </p>
    </div>
  );
}
