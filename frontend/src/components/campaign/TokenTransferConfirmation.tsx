// ============================================
// Which tokens go along when the table moves
//
// Shown before the table is moved to another map, from the Map Library's
// Set Active and from Bring everyone here while the GM prepares a map: the
// tokens on the table's map, to tick the ones that go with it.
// ============================================

import { useState } from 'react';
import { Check, MapPin } from 'lucide-react';
import type { CampaignMap, Token } from '@/types';
import Button from '@/components/ui/Button';
import { Block, BlockHeader } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import Modal, { ModalLead, SCROLL_TO_EDGE } from '@/components/ui/Modal';
import { groupCreatures } from '@/utils/creatureGroups';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { useCharacterHp } from '@/stores/gameStore';
import CombatantPicture, { tokenPictureEntry } from './CombatantPicture';

export interface TokenTransferProps {
  tokens: Token[];
  /** The table's map, the one the tokens are on: named, since the map on screen may be another. */
  fromMap: Pick<CampaignMap, 'name'> | null;
  targetMap: CampaignMap;
  onConfirm: (selectedTokenIds: string[]) => void;
  onCancel: () => void;
  isSwitching: boolean;
  /** The dialog's title: what was pressed to get here. */
  title?: string;
}

export default function TokenTransferConfirmation({
  tokens,
  fromMap,
  targetMap,
  onConfirm,
  onCancel,
  isSwitching,
  title = 'Switch scene',
}: TokenTransferProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const characterHp = useCharacterHp();
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');

  const toggleToken = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Party first, then Friendly, Indifferent and Hostile (one group alone has no head); the GM's list, so the dispositions are the GM's to see.
  const groups = groupCreatures(tokens, (t) => ({ type: t.type, disposition: t.disposition, name: t.name }));
  const groupChosen = (ids: string[]) => ids.every((id) => selected.has(id));
  // A group's head checks the whole group, or clears it while the whole group is checked.
  const toggleGroup = (ids: string[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const all = ids.every((id) => prev.has(id));
      for (const id of ids) {
        if (all) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(tokens.map((t) => t.id)));
  const selectNone = () => setSelected(new Set());

  const tokenRow = (token: Token) => {
    const dead = !!(token.characterId && characterHp[token.characterId]?.dead);
    const down = token.hp ? token.hp.current <= 0 : false;
    return (
      <CheckRow
        key={token.id}
        checked={selected.has(token.id)}
        onChange={() => toggleToken(token.id)}
        // The token's picture and its name in the accent ink, as the combat list and the Start Combat dialog show them.
        lead={<CombatantPicture entry={tokenPictureEntry(token)} token={token} down={down} slot />}
        title={token.name}
        pill={token.layer === 'spirit' ? <span className="rounded-sm bg-spirit-purple/10 px-1 text-xs text-spirit-ink">spirit</span> : undefined}
        // As the Start Combat dialog: the dimmed picture says why.
        line={dead || down ? <span className="library-row-parts"><span className={cn('font-semibold', dead ? 'text-ink-muted' : 'text-danger-ink')}>{dead ? 'Dead' : 'Down'}</span></span> : undefined}
      />
    );
  };

  return (
    <Modal
      open
      onClose={onCancel}
      title={title}
      icon={MapPin}
      // md, not sm: beside the title's tile "Bring everyone here" would wrap in 24 rem (rules §7).
      size="md"
      fitContent
      phoneSheet
      closeDisabled={isSwitching}
      footer={<>
        <Button type="button" variant="soft" onClick={onCancel} disabled={isSwitching}>Cancel</Button>
        <Button type="button" variant="soft-accent" onClick={() => onConfirm(Array.from(selected))} loading={isSwitching}>
          {isSwitching ? 'Switching' : 'Switch scene'}
        </Button>
      </>}
    >
      {/* Only the list's side scrolls, between the head and the buttons; it fades where there is more. */}
      <div ref={bodyRef} data-list-rows="" className={cn('-ml-3 -my-1 min-h-0 overflow-y-auto overscroll-contain py-1 pl-3', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
      <Block>
        <ModalLead>{fromMap ? <>{fromMap.name}, the scene the players are on,</> : <>The scene the players are on</>} has {tokens.length} token{tokens.length !== 1 ? 's' : ''}. Select which to transfer to <b className="font-bold text-ink">{targetMap.name}</b>.</ModalLead>

        <div className="-mt-3 grid grid-cols-2 gap-3">
          <Button type="button" variant="soft" onClick={selectAll}>Select all</Button>
          <Button type="button" variant="soft" onClick={selectNone}>Select none</Button>
        </div>

        {/* Several can go along, so each token is a CheckRow (an empty square, a filled one with a check once chosen). */}
        <div className="-mt-3">
          <CheckList label="Tokens to bring" groups={groups.length > 1}>
            {groups.length > 1 ? groups.map((group) => {
              const ids = group.items.map((t) => t.id);
              const chosen = groupChosen(ids);
              return (
                <RowGroup key={group.key} as="div">
                  {/* The head stands for its group: a real checkbox over the whole line, its mark beside the count in the middle (rules §2, what belongs to the head stands with the word). */}
                  <BlockHeader as="h3" tone="sub" count={group.items.length}
                    // The mark and the box stand beside the heading, not in it: its name is the group and its count.
                    end={<>
                      {/* The mark stands in the rows' check box column (RadioRow), the right line ends before it. */}
                      <span aria-hidden="true" className="absolute right-0 top-1/2 flex -translate-y-1/2">
                        {chosen ? <span className="grid size-5 place-items-center rounded-md bg-brand text-brand-text"><Check className="size-4" /></span> : <span className="block size-5 rounded-md border border-ink/40" />}
                      </span>
                      <input type="checkbox" aria-label={`${group.label}, all ${group.items.length}`} checked={chosen} onChange={() => toggleGroup(ids)} className="absolute -inset-x-3 -inset-y-4 m-0 size-auto appearance-none opacity-0 focus:outline-none" />
                    </>}
                    className="relative isolate cursor-pointer [&>.group-word>span]:contents [&>.group-line:last-child]:[clip-path:inset(0_2rem_0_0)] before:absolute before:-inset-x-3 before:-inset-y-1.5 before:-z-10 before:rounded-lg before:content-[''] hover:before:bg-ink/[.08] has-[:focus-visible]:before:outline-2 has-[:focus-visible]:before:-outline-offset-2 has-[:focus-visible]:before:outline-brand"
                  >
                    {group.label}
                  </BlockHeader>
                  <CheckList>{group.items.map(tokenRow)}</CheckList>
                </RowGroup>
              );
            }) : tokens.length > 0 && groups[0].items.map(tokenRow)}
          </CheckList>
        </div>
      </Block>
      </div>
    </Modal>
  );
}
