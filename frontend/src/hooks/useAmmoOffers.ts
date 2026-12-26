import { useEffect } from 'react';
import type socketClient from '@/services/socket';
import type { useToast } from '@/contexts/ToastContext';
import { useAuth } from '@/contexts/AuthContext';
import type { AmmoOffer } from '@/types';

/** The server rolled an attack and spent no ammunition (suggest mode, or only magic ammunition left). The offer comes with the attack's answer, or from the server where another player made the attack. Each is a message with the button that takes the piece, one for one offer: pressed again, here or elsewhere, nothing is said. */
export function useAmmoOffers(
  socket: typeof socketClient | null | undefined,
  showToast: ReturnType<typeof useToast>['showToast'],
): void {
  const userId = useAuth().user?.id;
  useEffect(() => {
    if (!socket) return;
    const offer = ({ id, characterId, characterName, ownerId, attack, ammoName, left }: AmmoOffer) => showToast(ownerId === userId ? `${ammoName}: ${left} left.` : `${characterName}: ${ammoName}, ${left} left.`, 'info', 15_000, {
      label: 'Spend 1',
      onClick: () => void socket.spendAmmo({ characterId, attack, offerId: id }).then((answer) => {
        if (!answer.ok) showToast(answer.error, 'error');
        else if (answer.warning && !answer.repeated) showToast(answer.warning, 'info');
      }),
    });
    socket.on('ammo.offer', offer);
    return () => socket.off('ammo.offer', offer);
  }, [socket, showToast, userId]);
}
