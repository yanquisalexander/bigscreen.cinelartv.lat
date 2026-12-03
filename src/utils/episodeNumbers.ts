/**
 * El API no es consistente: hay series cuyo primer episodio tiene
 * position 0 (0-based) y otras cuyo primero tiene position 1 (1-based).
 * Detectamos la base por el mínimo de positions de la serie y calculamos
 * el número visible una sola vez.
 */
export interface Positioned {
  position?: number | null;
}

export function detectEpisodeBase(episodes: readonly Positioned[]): 0 | 1 {
  const positions = episodes
    .map((ep) => ep.position)
    .filter((p): p is number => typeof p === 'number');
  return positions.length > 0 && Math.min(...positions) === 0 ? 0 : 1;
}

export function displayEpisodeNumber(
  position: number | null | undefined,
  index: number,
  base: 0 | 1,
): number {
  if (typeof position !== 'number') return index + 1;
  return base === 0 ? position + 1 : position;
}
