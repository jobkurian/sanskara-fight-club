import type { FighterId } from './types';

export const PLAYABLE: FighterId[] = ['roy', 'rajan', 'sunitha', 'valli'];
export const BOSS: FighterId = 'swami';

/**
 * Campaign: the chosen fighter faces the other three in a shuffled order,
 * with King Swami always closing the run.
 */
export function buildCampaign(player: FighterId, rand: () => number = Math.random): FighterId[] {
  const others = PLAYABLE.filter((id) => id !== player);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = others[i];
    others[i] = others[j];
    others[j] = tmp;
  }
  if (player === BOSS) {
    return others;
  }
  return [...others, BOSS];
}
