// Added for Mistwarden on 2027-01-01.
/** The stored character taken out of the editor: published as a template, or as a file. */

import { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import NewCharacterTemplateModal from '@/components/character/NewCharacterTemplateModal';
import { Block, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { RowGroup } from '@/components/ui/Row';
import characterService from '@/services/character.service';
import type { Character } from '@/types';

/** 6 px of ink before the word (index.css, .ink-gap). */
const SYMBOL = 'ink-gap size-4 shrink-0';

export default function KeepCopy({ character }: { character: Character }) {
  const [template, setTemplate] = useState(false);
  return (
    <RowGroup title="Keep a copy">
      <Block data-box="">
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="soft" onClick={() => setTemplate(true)}><FileText className={SYMBOL} aria-hidden="true" />Save as template</Button>
          <Button type="button" variant="soft" onClick={() => characterService.exportCharacterJSON(character)}><Download className={SYMBOL} aria-hidden="true" />Export</Button>
        </div>
        <Hint>Both take the character as last saved. A template is there for everyone to copy.</Hint>
      </Block>
      {template && (
        <NewCharacterTemplateModal initial={{ name: character.name, gameSystem: character.gameSystem, data: character.data, tokenImageUrl: character.tokenImageUrl }}
          onClose={() => setTemplate(false)} onCreated={() => setTemplate(false)} />
      )}
    </RowGroup>
  );
}
