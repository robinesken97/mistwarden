// Added for Mistwarden on 2027-01-01.
/** The stored character taken out of the editor: published as a template, or as a file. */

import { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import NewCharacterTemplateModal from '@/components/character/NewCharacterTemplateModal';
import { Block, BlockHeader, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import characterService from '@/services/character.service';
import type { Character } from '@/types';

export default function KeepCopy({ character }: { character: Character }) {
  const [template, setTemplate] = useState(false);
  return (
    <Block className="mt-7">
      <BlockHeader>Keep a copy</BlockHeader>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="soft" icon={FileText} onClick={() => setTemplate(true)}>Save as template</Button>
        <Button type="button" variant="soft" icon={Download} onClick={() => characterService.exportCharacterJSON(character)}>Export</Button>
      </div>
      <Hint>Both take the character as last saved. A template is there for everyone to copy.</Hint>
      {template && (
        <NewCharacterTemplateModal initial={{ name: character.name, gameSystem: character.gameSystem, data: character.data, tokenImageUrl: character.tokenImageUrl }}
          onClose={() => setTemplate(false)} onCreated={() => setTemplate(false)} />
      )}
    </Block>
  );
}
