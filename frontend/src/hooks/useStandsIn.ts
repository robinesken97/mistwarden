import { useContext } from 'react';
import { AuthContext } from '@/contexts/AuthContext';
import { useStandIns } from '@/utils/standIns';

/** Whether the viewer edits this character as its stand-in: its name, picture, class and level are for its own player, and the server refuses them (routes/characters.ts). */
export function useStandsIn(characterId: string): boolean {
  const userId = useContext(AuthContext)?.user?.id;
  return useStandIns((s) => !!userId && s.held[characterId]?.userId === userId);
}
