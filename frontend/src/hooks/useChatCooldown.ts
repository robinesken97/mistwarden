// Added for Mistwarden on 2026-12-23.
// The campaign's chat cooldown, counted down after each message a box sends (the Chat tab's and the log's).

import { useEffect, useState } from 'react';
import type { Campaign } from '@/types';

export function useChatCooldown(campaign: Pick<Campaign, 'chatCooldownEnabled' | 'chatCooldownSeconds'> | null | undefined) {
  const [canSend, setCanSend] = useState(true);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds > 0) {
      const timer = setTimeout(() => {
        setCooldownSeconds((prev) => prev - 1);
      }, 1000);

      return () => clearTimeout(timer);
    } else if (cooldownSeconds === 0 && !canSend) {
      setCanSend(true);
    }

    return undefined;
  }, [cooldownSeconds, canSend]);

  /** Start the cooldown (only if the DM has enabled it for this campaign). */
  const startCooldown = () => {
    if (!campaign?.chatCooldownEnabled) return;
    setCanSend(false);
    setCooldownSeconds(campaign.chatCooldownSeconds ?? 5);
  };

  return { canSend, cooldownSeconds, startCooldown };
}
