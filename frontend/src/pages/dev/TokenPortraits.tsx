// Added for Mistwarden on 2027-01-01.
// ============================================
// /dev/token-portrait: the real token card and the real creature block with the token's picture in their head, every kind of picture
// at once (campaign/TokenPortrait.tsx). Dev only. At the table itself: /dev/themes-table?art=figure&block=1
//   ?cards=token|block   only these (both without it)
//   ?only=round,owl      only these pictures (tokenArt/samples.ts), ?first=12 the first ones
//   ?docked              the token cards as a phone's dock has them
//   ?edit=round          the DM's window "Picture in the card" over that picture (by-hand: one already set)
// ============================================

import { useEffect, useState } from 'react';
import { Pin, X } from 'lucide-react';
import { GameSystem, TokenDisposition, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { ToastProvider } from '@/contexts/ToastContext';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import CreatureSheet from '@/components/campaign/map/creature/CreatureSheet';
import { CardPictureDialog } from '@/components/assets/FramingDialog';
import IconButton from '@/components/ui/IconButton';
import { framingAssetId, rememberFraming } from '@/hooks/useAssetFraming';
import { CARD_COLUMN, TABLE_CARD } from '@/constants/layout';
import { cn } from '@/utils/cn';
import { CAPTAIN_BLOCK, tokenArt } from './tokenArt/captain';
import { sampleArt, SAMPLES } from './tokenArt/samples';
import { noop, Table, token } from './panelHarness';

const Q = new URLSearchParams(location.search);
const ONLY = Q.get('only')?.split(',');
const CARDS = Q.get('cards');
const sample = (id: string, name: string, disposition: TokenDisposition, imageUrl: string, i = 0) => ({
  ...token(id, name, TokenType.NPC, disposition), id, imageUrl, hp: { current: 52 - i, max: 65, temp: 0 }, statBlock: CAPTAIN_BLOCK,
}) as Token;

/** Every sample, one the DM framed on the face (Adjust framing), one cut by hand for the card, and one with no picture. */
async function samples(): Promise<Token[]> {
  const made = await Promise.all(SAMPLES.map(async (s, i) => sample(s.id, s.name, s.disposition, await sampleArt(s), i)));
  // Framings go by the asset id an address ends with, and a blob's ends with one.
  const blob = () => sampleArt({ ...SAMPLES[0], size: [512, 512] });
  const [framed, byHand, atSide] = [await blob(), await blob(), await blob()];
  rememberFraming(framingAssetId(framed)!, { focusX: 0.53, focusY: 0.06, zoom: 2 });
  rememberFraming(framingAssetId(byHand)!, { focusX: 0.5, focusY: 0.5, zoom: 1, card: { focusX: 0.55, focusY: 0.13, zoom: 3 } });
  rememberFraming(framingAssetId(atSide)!, { focusX: 0, focusY: 0.1, zoom: 4 });
  return [
    ...made.slice(0, Number(Q.get('first') ?? 99)),
    ...(Q.has('first') ? [] : [
      sample('framed', 'Framed on the face', TokenDisposition.HOSTILE, framed),
      sample('at-side', 'Framed at its side', TokenDisposition.HOSTILE, atSide),
      sample('by-hand', 'Cut by hand', TokenDisposition.HOSTILE, byHand),
      sample('none', 'No picture', TokenDisposition.HOSTILE, tokenArt('none')),
    ]),
  ].filter((t) => !ONLY || ONLY.includes(t.id));
}

export default function TokenPortraits() {
  const [tokens, setTokens] = useState<Token[]>([]);
  useEffect(() => { void samples().then(setTokens); }, []);
  useEffect(() => { useGameStore.getState().setTokens(tokens, 'keep'); }, [tokens]);
  const docked = Q.has('docked');
  const edited = tokens.find((t) => t.id === Q.get('edit'));
  return (
    <Table tokens={tokens}>
      <ToastProvider>
        <main className="grid min-h-page grid-cols-[repeat(auto-fill,minmax(min(100%,25rem),1fr))] items-start gap-4 p-4">
          <h1 className="sr-only">The token&apos;s picture in its card</h1>
          {CARDS !== 'block' && tokens.map((t) => (
            <div key={t.id} data-sample={t.id} className="relative [&>[data-token-card]]:relative [&>[data-token-card]]:inset-auto">
              <TokenDetailsCard token={t} hp={{ ...t.hp! }} imageSrc={t.imageUrl || undefined} mayMove={false} onClose={noop} docked={docked} gmView />
            </div>
          ))}
          {CARDS !== 'token' && tokens.map((t) => (
            <section key={t.id} data-sample={t.id} aria-label={`${t.name} stat block`} className={cn('relative flex max-h-[44rem] min-h-0 max-w-full flex-col text-ink', CARD_COLUMN.width, TABLE_CARD)}>
              <CreatureSheet
                token={t} statBlock={t.statBlock!} gameSystem={GameSystem.FIFTH_EDITION} onRoll={noop} onApply={noop} grip={{}}
                buttons={<>
                  <IconButton ghost size="hit" icon={Pin} label="Pin" className="-mr-3 w-8" onClick={noop} />
                  <IconButton ghost size="hit" icon={X} label="Close" className="w-8" onClick={noop} />
                </>}
              />
            </section>
          ))}
          {edited && <CardPictureDialog open onClose={noop} assetId={framingAssetId(edited.imageUrl) ?? edited.id} src={edited.imageUrl} name={edited.name} />}
        </main>
      </ToastProvider>
    </Table>
  );
}
