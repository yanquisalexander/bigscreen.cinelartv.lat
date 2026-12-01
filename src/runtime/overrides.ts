import type { AppQuality, OverrideMap } from './types';

const STORAGE_KEY = 'cinelar_quality_override';
const QUALITIES: readonly AppQuality[] = ['LITE', 'STANDARD', 'FULL_ANIMATION'];

function readStored(): AppQuality | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)?.toUpperCase();
    return value && QUALITIES.includes(value as AppQuality) ? (value as AppQuality) : null;
  } catch {
    return null;
  }
}

/**
 * Permite forzar el tier desde la URL o localStorage, sin recompilar:
 *   ?quality=STANDARD            → aplica solo en esta carga
 *   ?quality=STANDARD&persist=1  → además lo guarda
 *   ?quality=AUTO                → borra el guardado y vuelve a la detección
 *
 * Se aplica como override global (`*`), que `applyOverrides` prioriza en último
 * lugar. El resto de flags se derivan del tier detectado, pero hoy solo el
 * valor `appQuality` gobierna la clase `app-quality-*` del body.
 */
export function readRuntimeOverrides(): OverrideMap | undefined {
  if (typeof window === 'undefined') return undefined;

  const params = new URLSearchParams(window.location.search);
  const raw = params.get('quality');

  if (raw?.toUpperCase() === 'AUTO') {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    return undefined;
  }

  const requested = (raw ?? readStored() ?? '')?.toUpperCase().replace('-', '_');
  if (!QUALITIES.includes(requested as AppQuality)) return undefined;

  if (raw && params.get('persist') === '1') {
    try { localStorage.setItem(STORAGE_KEY, requested); } catch { /* ignore */ }
  }

  return { '*': { appQuality: requested as AppQuality } };
}
