// Added for Mistwarden on 2026-12-19.
// ============================================
// Robin's icon picks of 19.12. in context, for ui-check and the contact sheet: a dev-only route (/dev/element-icons, App.tsx, never in a
// production build). Every symbol of ui/ElementIcon at 14, 16, 18 and 20 px, in a row beside a 16 px word and as a block-header symbol,
// then the live parts that draw them (the consequence marks, the DC part, the upcast line, the reaction title tile).
//   /dev/element-icons
// ============================================

import ElementIcon, { type ElementIconName } from '@/components/ui/ElementIcon';
import ConsequenceMark, { CONSEQUENCE_MARKS, type MarkKind } from '@/components/ui/ConsequenceMark';
import DcPart from '@/components/ui/DcPart';
import TitleTile from '@/components/ui/TitleTile';
import { BlockHeader } from '@/components/ui/Block';
import { UpcastLine } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';

const CAP = '[text-box:trim-both_cap_alphabetic]';
const ELEMENTS: { name: ElementIconName; word: string }[] = [
  { name: 'reaction', word: 'Reaction' },
  { name: 'pointer', word: 'Pointer' },
  { name: 'half', word: 'Half damage' },
  { name: 'resisted', word: 'Resisted' },
  { name: 'immune', word: 'Immune' },
  { name: 'vulnerable', word: 'Vulnerable' },
  { name: 'upcast', word: 'Upcast' },
  { name: 'cloak', word: 'Cloak of Protection' },
  { name: 'dc', word: 'DC 15' },
  { name: 'dice', word: 'Dice set' },
  { name: 'languages', word: 'Languages' },
];

export default function ElementIconsDev() {
  return (
    <div className="min-h-page bg-canvas px-4 py-6 text-ink">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <section data-sheet="symbols" aria-label="Symbols in context" className="rounded-xl bg-card p-4">
          <h1 className="m-0 mb-4 text-base leading-5 font-bold">Symbols</h1>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {ELEMENTS.map(({ name, word }) => (
              <li key={name} data-element={name} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="flex w-28 shrink-0 items-center gap-3 text-ink-secondary">
                  {[14, 16, 18, 20].map((size) => <ElementIcon key={size} name={name} size={size} />)}
                </span>
                <span className="inline-flex w-48 items-center gap-2 text-base leading-5">
                  <ElementIcon name={name} size={18} className="text-ink-secondary" /><span className={CAP}>{word}</span>
                </span>
                <BlockHeader as="div" icon={<ElementIcon name={name} size={20} />}>{word}</BlockHeader>
              </li>
            ))}
          </ul>
        </section>
        <section data-sheet="parts" aria-label="Live parts" className="flex flex-col gap-4 rounded-xl bg-card p-4">
          <h2 className="m-0 text-base leading-5 font-bold">Live parts</h2>
          <ul className="m-0 flex list-none flex-wrap gap-6 p-0 text-base leading-5">
            {(Object.keys(CONSEQUENCE_MARKS) as MarkKind[]).map((kind) => (
              <li key={kind} className="inline-flex items-center gap-2"><ConsequenceMark kind={kind} /><span className={CAP}>{CONSEQUENCE_MARKS[kind].word}</span></li>
            ))}
          </ul>
          <p className="m-0 text-base leading-5"><DcPart dc={15} ability="dexterity" /></p>
          <UpcastLine words="+1d6 fire per level above 3rd" />
          <div className="flex items-center gap-3 text-base leading-5 font-bold"><TitleTile icon={<ElementIcon name="reaction" size={20} />} />Reaction</div>
        </section>
      </div>
    </div>
  );
}
