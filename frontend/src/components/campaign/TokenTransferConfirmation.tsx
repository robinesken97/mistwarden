// ============================================
// Which tokens go along when the table moves
//
// Shown before the table is moved to another map, from the Map Library's
// Set Active and from Bring everyone here while the GM prepares a map: the
// tokens on the table's map, to tick the ones that go with it.
// ============================================

import { useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type { CampaignMap, Token } from '@/types';
import Button from '@/components/ui/Button';
import { Block, BlockHeader } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { groupCreatures } from '@/utils/creatureGroups';
import { CheckList, CheckRow } from '@/components/character/RadioRow';
import CombatantPicture, { tokenPictureEntry } from './CombatantPicture';

export interface TokenTransferProps {
  tokens: Token[];
  /** The table's map, the one the tokens are on: named, since the map on screen may be another. */
  fromMap: Pick<CampaignMap, 'name'> | null;
  targetMap: CampaignMap;
  onConfirm: (selectedTokenIds: string[]) => void;
  onCancel: () => void;
  isSwitching: boolean;
  /** In a dialog, which is the card already: no frame of its own, so the names have the frame's 32 px (rules §4, no framed inner boxes). */
  plain?: boolean;
}

export default function TokenTransferConfirmation({
  tokens,
  fromMap,
  targetMap,
  onConfirm,
  onCancel,
  isSwitching,
  plain = false,
}: TokenTransferProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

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
    const down = token.hp ? token.hp.current <= 0 : false;
    return (
      <CheckRow
        key={token.id}
        checked={selected.has(token.id)}
        onChange={() => toggleToken(token.id)}
        // The token's picture and its name in the accent ink, as the combat list and the Start Combat dialog show them.
        lead={<CombatantPicture entry={tokenPictureEntry(token)} token={token} down={down} slot />}
        title={<span className="text-brand-ink">{token.name}</span>}
        pill={token.layer === 'spirit' ? <span className="rounded-sm bg-spirit-purple/10 px-1 text-xs text-spirit-ink">spirit</span> : undefined}
        // As the Start Combat dialog: the dimmed picture says why.
        line={down ? <span className="library-row-parts"><span className="font-semibold text-danger-ink">Down</span></span> : undefined}
      />
    );
  };

  return (
    <div className={plain ? undefined : 'rounded-lg border border-warm-amber/30 bg-surface p-4'}>
      <Block>
        {/* The warning stands level with the head's first line: its slot is one cap high at the top, the 20 px icon centred on it, so a head of four lines does not leave it floating in the middle. */}
        <Row
          flush
          className="[&>.row-ring]:h-[.7em]! supports-[vertical-align:1cap]:[&>.row-ring]:h-[1cap]! [&>.row-ring]:self-start! [&>.row-ring]:[align-content:unsafe_center]!"
          lead={<AlertTriangle className="size-5 text-accent-ink" aria-hidden="true" />}
          title={<>{fromMap ? <>{fromMap.name}, the table&apos;s map,</> : <>The table&apos;s map</>} has {tokens.length} token{tokens.length !== 1 ? 's' : ''}</>}
          line={<>Select which to transfer to <span className="font-medium">{targetMap.name}</span>.</>}
        />

        {/* Filled like the Cancel and Switch Map pair below (a ghost pair floated: 28 px of air over its words, 44 under). The head's note to the pair's frame is 24 (rules §1); the list keeps the rows' own air under it. */}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Button type="button" variant="soft" onClick={selectAll}>Select all</Button>
          <Button type="button" variant="soft" onClick={selectNone}>Select none</Button>
        </div>

        {/* Several can go along, so each token is a CheckRow (an empty square, a filled one with a check once chosen). The list grows with the window (the 27.25rem is what the "Bring everyone here" dialog spends around it, so that host does not scroll as a whole too; 25.25 without the frame's 2 rem) and fades where it scrolls. */}
        <CheckList label="Tokens to bring" groups={groups.length > 1} scrolls={plain ? 'max-h-[max(12rem,calc(100dvh-25.25rem))]' : 'max-h-[max(12rem,calc(100dvh-27.25rem))]'}>
          {groups.length > 1 ? groups.map((group) => {
            const ids = group.items.map((t) => t.id);
            const chosen = groupChosen(ids);
            return (
              <RowGroup key={group.key} as="div">
                {/* The head is a row of its own that stands for its group: a label over a real checkbox, as the rows are, its mark in the rows' checkbox column. Its fill stops where the first row's own begins (4 px past the words); the checkbox itself reaches 16 px past them, the touch target (the first row, painted later, takes the overlap). */}
                {/* The right line is cut 32 px (mark 20, air 12), so the words stay on the row's middle. */}
                <BlockHeader as="h3" tone="sub" count={group.items.length}
                  className="relative isolate cursor-pointer [&>.group-line:last-child]:[clip-path:inset(0_2rem_0_0)] before:absolute before:-inset-x-3 before:-inset-y-1.5 before:-z-10 before:rounded-lg before:content-[''] hover:before:bg-ink/[.08] has-[:focus-visible]:before:outline-2 has-[:focus-visible]:before:-outline-offset-2 has-[:focus-visible]:before:outline-brand">
                  {group.label}
                  <span aria-hidden="true" className="absolute right-0 top-1/2 flex -translate-y-1/2">
                    {chosen ? <span className="grid size-5 place-items-center rounded-md bg-brand text-brand-text"><Check className="size-4" /></span> : <span className="block size-5 rounded-md border border-ink/40" />}
                  </span>
                  <input type="checkbox" aria-label={`${group.label}, all ${group.items.length}`} checked={chosen} onChange={() => toggleGroup(ids)}
                    className="absolute -inset-x-3 -inset-y-4 m-0 size-auto appearance-none opacity-0 focus:outline-none" />
                </BlockHeader>
                <CheckList>{group.items.map(tokenRow)}</CheckList>
              </RowGroup>
            );
          }) : tokens.length > 0 && groups[0].items.map(tokenRow)}
        </CheckList>

        {/* One two-column grid at every width and in every state, as on dev. */}
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="soft" onClick={onCancel} disabled={isSwitching}>Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={() => onConfirm(Array.from(selected))} loading={isSwitching}>
            {isSwitching ? 'Switching' : 'Switch Map'}
          </Button>
        </div>
      </Block>
    </div>
  );
}
