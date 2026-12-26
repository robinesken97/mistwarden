import { useEffect } from 'react';
import type socketClient from '@/services/socket';
import type { useToast } from '@/contexts/ToastContext';
import type { AmmoOffer } from '@/types';

/** The server rolled an attack and spent no ammunition (suggest mode, or only magic ammunition left). The offer comes with the attack's answer, or from the server where another player made the attack. Each is a message with the button that takes the piece. */
export function useAmmoOffers(
  socket: typeof socketClient | null | undefined,
  showToast: ReturnType<typeof useToast>['showToast'],
): void {
  useEffect(() => {
    if (!socket) return;
    const offer = ({ characterId, attack, ammoName, left }: AmmoOffer) => showToast(`${ammoName}: ${left} left.`, 'info', 15_000, {
      label: 'Spend 1',
      onClick: () => void socket.spendAmmo({ characterId, attack }).then((answer) => {
        if (!answer.ok) showToast(answer.error, 'error');
        else if (answer.warning) showToast(answer.warning, 'info');
      }),
    });
    socket.on('ammo.offer', offer);
    return () => socket.off('ammo.offer', offer);
  }, [socket, showToast]);
}
