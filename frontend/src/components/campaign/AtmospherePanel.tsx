/**
 * AtmospherePanel
 * Atmosphere & Immersion
 *
 * Slide-over panel. The GM's provides:
 *   1. The Now playing card and the queue under it (AtmosphereMusic, Mistwarden)
 *   2. Moods: tint, weather and playlist in one tap (AtmosphereMoods, Mistwarden)
 *   3. The playlists (AtmosphereMusic)
 *   4. The weather of the scene on screen and its sheltered areas (AtmosphereWeather, Mistwarden)
 *
 * A player's (Mistwarden) shows what plays and the queue, read-only, and
 * adding to the queue while the GM lets players add.
 *
 * Emits atmosphere.control and atmosphere.queue WebSocket events.
 * AtmospherePlayer (mounted at CampaignPage level) handles the echo back
 * from the server for all clients.
 */

import { Music } from 'lucide-react';
import SlideOver, { SlideOverClose, useSlideOverTitleId } from '@/components/ui/SlideOver';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { ScrollBody } from '@/components/ui/Modal';
import { useCampaign } from '@/contexts/CampaignContext';
import { useAuth } from '@/contexts/AuthContext';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { MusicSources, NowPlayingCard, QueueList } from './AtmosphereMusic';
import { MoodGrid, useMoods } from './AtmosphereMoods';
import AtmosphereWeather from './AtmosphereWeather';

// ============================================
// Props
// ============================================

interface AtmospherePanelProps {
  isOpen: boolean;
  onClose: () => void;
}

// ============================================
// Component
// ============================================

/** The head: the shared tall panel head (tile, title, line under it) with the dialogs' X; its 24 px sides are the body's, so the tile starts on the body's left line and the X's ink ends on its right line; it names the dialog. The line's own -5 px bottom margin is dropped so the tile and the X stand on the middle of the two lines' ink. */
function AtmosphereHead({ subtitle }: { subtitle: string }) {
  const titleId = useSlideOverTitleId();
  return <PanelHeader icon={Music} title="Atmosphere" titleId={titleId} subtitle={subtitle} actions={<SlideOverClose />} className="px-u16!" />;
}

export default function AtmospherePanel({ isOpen, onClose }: AtmospherePanelProps) {
  const { campaign, userRole } = useCampaign();
  const isGM = userRole === 'GM';
  const playersMayQueue = useAtmosphereStore((s) => !!s.nowPlaying?.playersMayQueue);
  const { user } = useAuth();
  const moodList = useMoods(isOpen && isGM ? campaign?.id : undefined);
  const moodId = useAtmosphereStore((s) => s.nowPlaying?.mood?.id ?? null);
  const moodName = moodList.moods?.find((m) => m.id === moodId)?.name ?? null;

  // ============================================
  // Render
  // ============================================

  return (
    <SlideOver
      open={isOpen}
      onClose={onClose}
      className="max-w-md bg-soft-cream border-l border-hairline shadow-2xl flex flex-col"
    >
      {/* Header */}
      <AtmosphereHead subtitle={isGM ? 'Moods, music and weather' : 'The music at the table'} />

      <ScrollBody className="min-h-0 flex-1 overflow-y-auto px-u16 pb-u16">
      {isGM ? (
      <>
        <NowPlayingCard moodName={moodName} />
        <QueueList isGM userId={user?.id} />
        {isOpen && campaign && <MoodGrid campaignId={campaign.id} {...moodList} />}
        {/* Music (Mistwarden): the playlists, and YouTube where the server allows it */}
        {isOpen && campaign && <MusicSources campaignId={campaign.id} userId={user?.id} />}
        {campaign && <AtmosphereWeather campaignId={campaign.id} onEditShelters={onClose} />}
      </>
      ) : (
      <>
        <NowPlayingCard readOnly />
        <QueueList isGM={false} userId={user?.id} />
        {playersMayQueue && isOpen && campaign && <MusicSources campaignId={campaign.id} userId={user?.id} forPlayer />}
      </>
      )}
      </ScrollBody>
    </SlideOver>
  );
}
