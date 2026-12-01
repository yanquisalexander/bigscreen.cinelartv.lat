<script lang="ts">
  // Skeleton de detalle con la geometría real de CinelarTV: hero del mismo
  // alto que ContentPresentation, selector, rail de episodios y fila de
  // recomendaciones. Solo tokens/colores del proyecto, sin palette propia.
  interface Props {
    heroHeightRem: number;
  }

  let { heroHeightRem }: Props = $props();

  const EPISODES = 6;
  const RECOMMENDATIONS = 6;
</script>

<div class="detail-skeleton" role="status" aria-label="Cargando contenido">
  <div class="skeleton-hero" style="height: {heroHeightRem}rem;" aria-hidden="true">
    <div class="sk-art"></div>
    <div class="sk-shade"></div>
    <div class="skeleton-info">
      <div class="sk sk-title"></div>
      <div class="sk sk-subtitle"></div>
      <div class="sk sk-line" style="width: 92%;"></div>
      <div class="sk sk-line" style="width: 64%;"></div>
      <div class="sk-actions">
        <div class="sk sk-cta sk-cta-primary"></div>
        <div class="sk sk-cta"></div>
      </div>
    </div>
  </div>

  <div class="skeleton-sections" aria-hidden="true">
    <div class="sk sk-section-title" style="width: 8rem;"></div>
    <div class="sk sk-season"></div>
    <div class="sk-rail">
      {#each Array.from({ length: EPISODES }) as _, i (i)}
        <div class="sk-episode">
          <div class="sk sk-thumb" style="animation-delay: {i * 0.07}s;"></div>
          <div class="sk sk-ep-title" style="animation-delay: {i * 0.07}s;"></div>
          <div class="sk sk-ep-desc" style="animation-delay: {i * 0.07}s; width: {i % 2 ? 78 : 92}%;"></div>
        </div>
      {/each}
    </div>

    <div class="sk sk-section-title sk-section-title--rec" style="width: 13rem;"></div>
    <div class="sk-rail">
      {#each Array.from({ length: RECOMMENDATIONS }) as _, i (i)}
        <div class="sk-episode">
          <div class="sk sk-thumb" style="animation-delay: {(EPISODES + i) * 0.07}s;"></div>
          <div class="sk sk-ep-title" style="animation-delay: {(EPISODES + i) * 0.07}s;"></div>
        </div>
      {/each}
    </div>
  </div>

  <span class="sr-only">Cargando contenido…</span>
</div>

<style>
  .detail-skeleton {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--color-bg);
  }

  /* Misma animación `pulse` que usa el skeleton del home. */
  .sk {
    background: var(--color-surface);
    animation: pulse 2s ease-in-out infinite;
    will-change: opacity;
  }
  :global(body.app-quality-lite) .sk { animation: none; }

  .skeleton-hero {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    background: var(--color-bg);
  }
  .sk-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    background: var(--color-surface-elevated);
    -webkit-mask-image: linear-gradient(to right, transparent 0%, black 26%), linear-gradient(to top, transparent 0%, black 58%);
    -webkit-mask-composite: destination-in;
    mask-image: linear-gradient(to right, transparent 0%, black 26%), linear-gradient(to top, transparent 0%, black 58%);
    mask-composite: intersect;
  }
  /* Mismo degradado que .shade de ContentPresentation. */
  .sk-shade {
    position: absolute;
    inset: 0;
    z-index: 1;
    background: linear-gradient(90deg, #0a0a0a 0%, rgba(10,10,10,.94) 26%, rgba(10,10,10,.75) 42%, rgba(10,10,10,.15) 68%, transparent), linear-gradient(0deg, #0a0a0a 0%, rgba(10,10,10,.85) 16%, rgba(10,10,10,.45) 36%, transparent 68%);
  }
  .skeleton-info {
    position: relative;
    z-index: 2;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-end;
    box-sizing: border-box;
    max-width: 34rem;
    width: 100%;
    /* Idéntico padding inferior al hero real de detalle (sin --hero-overlap). */
    padding: calc(var(--topnav-h) + 0.6667rem) 0 1.25rem var(--browse-inset, var(--tv-content-inset));
  }
  .sk-title { width: 19rem; max-width: 100%; height: 4.5rem; border-radius: .5rem; margin-bottom: .6rem; }
  .sk-subtitle { width: 11rem; height: .8125rem; border-radius: .25rem; margin-bottom: .6667rem; }
  .sk-line { height: .9rem; border-radius: .25rem; margin-bottom: .5rem; }
  .sk-actions { display: flex; align-items: center; gap: .8333rem; margin-top: .5rem; }
  .sk-cta { height: 2.5rem; border-radius: 999rem; }
  .sk-cta-primary { width: 10.5rem; }
  .sk-cta:not(.sk-cta-primary) { width: 9rem; }

  /* Mismo spacing/padding que .detail-sections. */
  .skeleton-sections {
    position: relative;
    z-index: 2;
    padding: 0 4rem 5rem var(--browse-inset, var(--tv-content-inset));
    display: flex;
    flex-direction: column;
    gap: 2.5rem;
  }
  .sk-section-title { height: 1.5rem; border-radius: .25rem; }
  .sk-section-title--rec { margin-top: 1rem; }
  .sk-season { width: 9rem; height: 2.5rem; border-radius: .5rem; }
  .sk-rail {
    display: flex;
    /* Ancho y gap reales de DetailEpisodeRail. */
    gap: 1.25rem;
    overflow: hidden;
  }
  .sk-episode { flex: 0 0 auto; width: 14.5rem; }
  .sk-thumb { width: 100%; aspect-ratio: 16 / 9; border-radius: clamp(0.5rem, 0.7vw, 0.625rem); }
  .sk-ep-title { width: 72%; height: .875rem; border-radius: .25rem; margin-top: .55rem; }
  .sk-ep-desc { height: .75rem; border-radius: .25rem; margin-top: .4rem; }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
</style>
