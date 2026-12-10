import { useSettingsStore } from '@/stores/settingsStore';

export type InteractionSound = 'focus' | 'select' | 'back' | 'error';

/** WAV mono cortos (<150ms) servidos localmente: sin red, sin autoplay bloqueado. */
const SOUND_SOURCES: Record<InteractionSound, string> = {
  focus: '/resources/sounds/cursor.wav',
  select: '/resources/sounds/select.wav',
  back: '/resources/sounds/back.wav',
  error: '/resources/sounds/error.wav',
};

const SOUND_VOLUME: Record<InteractionSound, number> = {
  focus: 0.35,
  select: 0.4,
  back: 0.32,
  error: 0.3,
};

const sources = new Map<InteractionSound, HTMLAudioElement>();

/** Carga diferida: solo se crea el Audio cuando el sonido se usa por primera vez. */
function getSource(kind: InteractionSound): HTMLAudioElement | null {
  const cached = sources.get(kind);
  if (cached) return cached;

  try {
    const source = new Audio();
    source.src = SOUND_SOURCES[kind];
    source.preload = 'auto';
    source.volume = SOUND_VOLUME[kind];
    source.load();
    sources.set(kind, source);
    return source;
  } catch {
    // Algunos WebView antiguos lanzan al construir Audio — degradar en silencio.
    return null;
  }
}

export function playInteractionSound(kind: InteractionSound): void {
  if (!useSettingsStore.getState().navigationSoundEnabled) return;

  const source = getSource(kind);
  if (!source) return;

  try {
    // Reusar el elemento: clonar un HTMLAudioElement por pulsación creaba
    // trabajo de GC y decoders en cada flecha. Reiniciar el mismo WAV
    // corto (<150 ms) suena igual para un tick de foco.
    if (source.readyState >= 2) source.currentTime = 0;
    source.volume = SOUND_VOLUME[kind];
    const playing = source.play() as Promise<void> | undefined;
    playing?.catch(() => {});
  } catch {
    // play() puede fallar en WebView — degradar en silencio.
  }
}

/** Alias conservado para los callers existentes. */
export function playFocusSound(): void {
  playInteractionSound('focus');
}
