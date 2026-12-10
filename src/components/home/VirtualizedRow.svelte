<script lang="ts">
  import { TV_SCALE_EVENT } from '@/services/tvScale';
  import { tick } from 'svelte';
  import { setFocus, doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation-core';
  import { FocusableRegistrar } from '@/components/tv/spatialFocus';
  import { setFocusContext } from '@/lib/spatial/spatialContext';
  import { useAmbientStore } from '@/stores/ambientStore';
  import type { ContentItem } from '@/types/content';
  import { resolveBackdrop, resolveImageUrl } from '@/utils/helpers';
  import { getCardBadge } from '@/utils/badges';
  import ContentBadge from './ContentBadge.svelte';

  interface EpisodeInfo {
    title?: string;
    position?: number | null;
    thumbnail?: string | null;
    thumbnail_resized?: string | null;
  }

  interface Props {
    title?: string;
    items: ContentItem[];
    sectionKind?: string;
    categoryIndex: number;
    focusKey: string;
    clientEndpoint: string;
    parentFocusKey?: string;
    onCardEnterPress: (item: ContentItem) => void;
    onCardArrowPress?: (direction: string, catIdx: number) => boolean;
    onUpdateHasFocusedChild?: (hasFocused: boolean) => void;
    onMeasureHeight?: (height: number) => void;
    onCardFocus?: (item: ContentItem, catIdx: number, key: string) => void;
    initialItemId?: string;
  }

  let {
    title,
    items,
    sectionKind,
    categoryIndex,
    focusKey,
    clientEndpoint,
    parentFocusKey = 'SN:ROOT',
    onCardEnterPress,
    onCardArrowPress,
    onUpdateHasFocusedChild,
    onMeasureHeight,
    onCardFocus,
    initialItemId,
  }: Props = $props();

  setFocusContext(focusKey);

  const OVERSCAN = 2;
  const registrar = new FocusableRegistrar();
  let renderedKeys: string[] = [];
  // Mapas id→ítem/índice reconstruidos en cada sync: los closures de foco
  // resolvían con findIndex/find sobre toda la fila en cada tecla.
  let indexByItemId = new Map<string, number>();
  let itemById = new Map<string, ContentItem>();
  let focusedCardEl: HTMLElement | null = null;
  let rawViewportWidth = 0;

  // ── Métricas predichas para el primer render ─────────────────────────────
  // Antes itemWidth/itemGap arrancaban en 0: todas las cards se montaban
  // apiladas en x=0 y, al medirse en el efecto, se "desagrupaban" de golpe
  // (con transición de 250ms, un salto raro). Como el ancho de card es una
  // fórmula cerrada sobre variables CSS (.tv-browse-card-width sobre
  // --tv-screen-width/--tv-content-inset/--tv-card-gap, ya aplicadas por
  // initTvScale antes de montar), lo predecimos aquí y computeMetrics()
  // solo ajusta después si la medición real difiere unos píxeles.
  function getPredictedMetrics() {
    const fallback = { rem: 16, itemWidth: 0, itemGap: 0.75, viewportWidth: 0 };
    if (typeof document === 'undefined' || typeof window === 'undefined') return fallback;
    const rootStyle = getComputedStyle(document.documentElement);
    const rem = parseFloat(rootStyle.fontSize) || 16;
    const screenWRem = parseFloat(rootStyle.getPropertyValue('--tv-screen-width')) || window.innerWidth / rem;
    const insetRem = parseFloat(rootStyle.getPropertyValue('--tv-content-inset')) || 4;
    const gapRem = parseFloat(rootStyle.getPropertyValue('--tv-card-gap')) || 0.75;
    // Misma fórmula que --tv-browse-card-width en index.css.
    const cardWRem = (screenWRem - insetRem * 2) / 5.1 - gapRem;
    return {
      rem,
      itemWidth: cardWRem * rem,
      itemGap: gapRem * rem,
      // viewportWidth = clientWidth - paddingL - paddingR, ver computeMetrics()
      viewportWidth: window.innerWidth - insetRem * 2 * rem,
    };
  }

  const predicted = getPredictedMetrics();
  const predictedStep = predicted.itemWidth + predicted.itemGap;
  const rememberedIndex = initialItemId ? items.findIndex((item) => item.id === initialItemId) : -1;
  // Ancla fija: el último item también puede llegar al borde de inicio
  // (equivalente al OverExtendItemDecoration de Prime Video).
  const predictedMaxScroll = Math.max(0, (items.length - 1) * predictedStep);

  let viewportEl = $state<HTMLDivElement | null>(null);
  let scrollLeft = $state(
    rememberedIndex >= 0 && predictedStep > 0
      ? Math.max(0, Math.min(rememberedIndex * predictedStep, predictedMaxScroll))
      : 0,
  );
  let viewportWidth = $state(predicted.viewportWidth);
  let itemWidth = $state(predicted.itemWidth);
  let itemGap = $state(predicted.itemGap);
  let metricsMeasured = false;
  let remSize = $state(predicted.rem);

  function getStep() {
    return itemWidth + itemGap;
  }

  function getMaxScroll() {
    const step = getStep();
    if (step <= 0) return 0;
    return Math.max(0, (items.length - 1) * step);
  }

  function getVisibleRange() {
    const step = getStep();
    if (step <= 0 || viewportWidth <= 0) {
      return { start: 0, end: Math.min(items.length, 10) };
    }
    const start = Math.max(0, Math.floor(scrollLeft / step) - OVERSCAN);
    const visibleCount = Math.ceil(viewportWidth / step);
    const end = Math.min(items.length, start + visibleCount + OVERSCAN * 2);
    return { start, end };
  }

  const visibleRange = $derived(getVisibleRange());

  const visibleItems = $derived(
    items.slice(visibleRange.start, visibleRange.end).map((item, i) => ({
      item,
      index: visibleRange.start + i,
    })),
  );

  function computeMetrics() {
    if (!viewportEl) return;
    const firstMeasurement = !metricsMeasured;
    // ResizeObserver + TV_SCALE_EVENT pueden disparar sin cambios reales:
    // la medición completa inserta un div, fuerza layout y lee estilos.
    const rawW = viewportEl.clientWidth;
    const remNow = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    if (!firstMeasurement && rawW > 0 && rawW === rawViewportWidth && remNow === remSize && itemWidth > 0) {
      return;
    }
    rawViewportWidth = rawW;
    remSize = remNow;

    const temp = document.createElement('div');
    temp.style.cssText =
      'position:absolute;visibility:hidden;width:var(--tv-browse-card-width);height:0;overflow:hidden;';
    viewportEl.appendChild(temp);
    itemWidth = temp.offsetWidth;
    temp.remove();

    const padding = getComputedStyle(viewportEl);
    viewportWidth = viewportEl.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);

    const track = viewportEl.querySelector<HTMLElement>('[data-virtual-track]');
    itemGap = track ? parseFloat(getComputedStyle(track).columnGap) || 0.75 * remSize : 0.75 * remSize;

    metricsMeasured = true;
    const remembered = items.findIndex(item => item.id === initialItemId);
    if (firstMeasurement && remembered >= 0) scrollToCard(remembered);

    if (onMeasureHeight) {
      const shelfEl = viewportEl?.closest('.home-shelf');
      if (shelfEl) {
        onMeasureHeight(shelfEl.getBoundingClientRect().height + (parseFloat(getComputedStyle(shelfEl).marginBottom) || 0));
      } else {
        const thumbH = Math.round(itemWidth * 9 / 16);
        const titleH = 36;
        const padY = 28;
        onMeasureHeight(thumbH + titleH + padY);
      }
    }
  }

  function scrollToCard(index: number) {
    const step = getStep();
    if (step <= 0) return;
    const x = index * step;
    const maxS = getMaxScroll();
    scrollLeft = Math.max(0, Math.min(x, maxS));
  }

  async function revealAndFocusCard(index: number) {
    if (index < 0 || index >= items.length) return;
    const item = items[index];
    if (!item) return;

    scrollToCard(index);
    await tick();
    syncFocusables();
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    const key = `home-row-${categoryIndex}-item-${item.id}`;
    try {
      if (doesFocusableExist(key)) setFocus(key);
    } catch {
      /* noop */
    }
  }

  let rowHasFocus = false;

  function syncFocusables() {
    indexByItemId = new Map(items.map((it, i) => [it.id, i]));
    itemById = new Map(items.map((it) => [it.id, it]));
    if (!viewportEl) {
      for (const key of renderedKeys) registrar.unregister(key);
      renderedKeys = [];
      return;
    }

    const previousKeys = new Set(renderedKeys);
    const nextKeys = new Set<string>();
    const cards = viewportEl.querySelectorAll<HTMLElement>('.home-card');
    cards.forEach((card) => {
      const idx = parseInt(card.getAttribute('data-card-index') ?? '-1', 10);
      if (idx < 0 || idx >= items.length) return;
      const item = items[idx];
      const itemId = item.id;
      const key = `home-row-${categoryIndex}-item-${itemId}`;
      nextKeys.add(key);
      if (previousKeys.has(key)) return;

      registrar.register([
        {
          focusKey: key,
          node: card,
          parentFocusKey,
          onEnterPress: () => {
            const currentItem = itemById.get(itemId);
            if (currentItem) onCardEnterPress(currentItem);
          },
          onArrowPress: (direction: string) => {
            const currentIndex = indexByItemId.get(itemId) ?? -1;
            if (currentIndex < 0) return true;
            if (direction === 'up' || direction === 'down') {
              return onCardArrowPress?.(direction, categoryIndex) ?? true;
            }
            if (direction === 'left') {
              if (currentIndex === 0) return onCardArrowPress?.('left', categoryIndex) ?? true;
              void revealAndFocusCard(currentIndex - 1);
              return false;
            }
            if (direction === 'right') {
              if (currentIndex === items.length - 1) return true;
              void revealAndFocusCard(currentIndex + 1);
              return false;
            }
            return true;
          },
          onFocus: () => {
            // El estado visual se gobierna solo con [data-focused] desde CSS:
            // cero writes inline por tecla y los tiers lite/standard se respetan.
            card.setAttribute('data-focused', 'true');
            focusedCardEl = card;
            viewportEl?.setAttribute('data-focused-child', 'true');
            const currentItem = itemById.get(itemId);
            if (!currentItem) return;
            const ambientUrl = resolveBackdrop(currentItem.images, currentItem.banner_resized ?? currentItem.banner, clientEndpoint, 'small');
            useAmbientStore.getState().setBackdropUrl(ambientUrl ?? null);
            onCardFocus?.(currentItem, categoryIndex, key);
            if (!rowHasFocus) {
              rowHasFocus = true;
              onUpdateHasFocusedChild?.(true);
            }
          },
          onBlur: () => {
            card.setAttribute('data-focused', 'false');
            if (focusedCardEl === card) focusedCardEl = null;
            // Al entrar otra card, su onFocus ya corrió en este mismo tick y
            // focusedCardEl apunta a ella: sin querySelector por blur.
            setTimeout(() => {
              if (focusedCardEl) return;
              viewportEl?.removeAttribute('data-focused-child');
              if (rowHasFocus) {
                rowHasFocus = false;
                onUpdateHasFocusedChild?.(false);
              }
            }, 0);
          },
        },
      ]);
    });

    for (const key of previousKeys) {
      if (!nextKeys.has(key)) registrar.unregister(key);
    }
    renderedKeys = Array.from(nextKeys);

    // removeFocusable no invoca nuestro onBlur: si la card enfocada salió
    // de la ventana virtualizada, limpiar el estado de foco de la fila.
    if (focusedCardEl && !focusedCardEl.isConnected) {
      focusedCardEl = null;
      viewportEl.removeAttribute('data-focused-child');
      if (rowHasFocus) {
        rowHasFocus = false;
        onUpdateHasFocusedChild?.(false);
      }
    }
  }

  function progressPercent(item: ContentItem): number {
    if (!item.progress || !item.duration) return 0;
    return Math.min(100, Math.round((item.progress / item.duration) * 100));
  }

  const isContinueWatching = $derived(sectionKind === 'continue_watching');

  function getEpisode(item: ContentItem): EpisodeInfo | null {
    const ep = (item as Record<string, unknown>)?.episode;
    if (typeof ep !== 'object' || ep === null) return null;
    return ep as EpisodeInfo;
  }

  function episodeLabel(item: ContentItem): string | null {
    const ep = getEpisode(item);
    if (!ep) return null;
    // El API manda el título del episodio ("Episodio 29", "Kally Cambia de
    // Vida"...). position no es fiable: hay series 0-based y 1-based.
    return ep.title || null;
  }

  function remainingLabel(item: ContentItem): string | null {
    if (!item.duration) return null;
    const left = Math.max(0, item.duration - (item.progress ?? 0));
    if (left <= 0) return null;
    const h = Math.floor(left / 3600);
    const m = Math.round((left % 3600) / 60);
    if (h > 0) return m > 0 ? `${h} h ${m} min restantes` : `${h} h restantes`;
    if (m > 0) return `${m} min restantes`;
    return 'Menos de 1 min restante';
  }

  function episodeThumb(item: ContentItem): string | null {
    const ep = getEpisode(item);
    if (!ep) return null;
    return resolveImageUrl(ep.thumbnail_resized ?? ep.thumbnail, clientEndpoint);
  }

  $effect(() => {
    if (viewportEl && !metricsMeasured) {
      computeMetrics();
    }
  });

  $effect(() => {
    if (!viewportEl) return;
    const observer = new ResizeObserver(() => {
      if (viewportEl) {
        computeMetrics();
      }
    });
    observer.observe(viewportEl);
    window.addEventListener(TV_SCALE_EVENT, computeMetrics);
    return () => { observer.disconnect(); window.removeEventListener(TV_SCALE_EVENT, computeMetrics); };
  });

  $effect(() => {
    return () => {
      registrar.unregisterAll();
    };
  });

  $effect(() => {
    void visibleItems;
    syncFocusables();
  });
</script>

<div class="home-shelf mb-[clamp(0.5rem,1.2vh,1rem)]">
  {#if title}
    <h2
      class="text-[1.25rem] font-medium text-white/95 mb-[clamp(0.35rem,0.7vh,0.5rem)] px-[var(--tv-content-inset)]"
    >
      {title}
    </h2>
  {/if}
  <div
    bind:this={viewportEl}
    class="home-row-viewport relative overflow-hidden"
    data-focus-container={focusKey}
    role="row"
    aria-label={title || undefined}
  >
    <div
      class="relative"
      data-virtual-track
      style="height: calc(var(--tv-browse-card-width) * 0.5625 + 4rem); column-gap: var(--tv-card-gap); transform: translateX({-scrollLeft / remSize}rem) translateZ(0); will-change: transform; transition: transform var(--motion-scroll) var(--ease-decelerate);"
    >
      {#each visibleItems as { item, index } (item.id)}
        {@const x = index * getStep()}
        {@const bannerImage = resolveBackdrop(
          item.images,
          item.banner_resized ?? item.banner,
          clientEndpoint,
          'medium',
        )}
        {@const thumbImage = isContinueWatching ? (episodeThumb(item) ?? bannerImage) : bannerImage}
        {@const progress = progressPercent(item)}
        {@const epLabel = isContinueWatching ? episodeLabel(item) : null}
        {@const remainLabel = isContinueWatching ? remainingLabel(item) : null}
        {@const badge = getCardBadge(item)}

        <div
          class="home-card"
          data-card-index={index}
          data-focused="false"
          role="button"
          tabindex="-1"
          aria-label={item.title}
          style="width: var(--tv-browse-card-width); --card-x: {x / remSize}rem;"
        >
          <div class="home-card-thumb">
            {#if thumbImage}
              <img
                src={thumbImage}
                alt={item.title}
                loading="lazy"
                decoding="async"
              />
            {:else}
              <div class="home-card-fallback">{(item.title ?? '?').charAt(0)}</div>
            {/if}
            {#if badge}
              <ContentBadge {badge} />
            {/if}
            {#if progress > 0}
              <div class="home-card-progress">
                <div class="home-card-progress-bar" style="width: {progress}%;"></div>
              </div>
            {/if}
          </div>
          <div class="home-card-meta">
            <p class="home-card-title">{item.title}</p>
            {#if isContinueWatching && (epLabel || remainLabel)}
              <p class="home-card-sub">
                {#if epLabel}<span class="home-card-sub-ep">{epLabel}</span>{/if}
                {#if epLabel && remainLabel}<span class="home-card-sub-sep"> · </span>{/if}
                {#if remainLabel}<span class="home-card-sub-rem">{remainLabel}</span>{/if}
              </p>
            {:else if item.description}
              <p class="home-card-desc">{item.description}</p>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    <!-- Cursor fijo: no se mueve con el track. La fila se desliza por debajo
         y la card enfocada llega hasta él (comportamiento de Prime Video). -->
    <div class="home-focus-cursor" aria-hidden="true"></div>
  </div>
</div>

<style>
  .home-row-viewport {
    margin-left: calc(var(--tv-content-inset) - .25rem);
    padding-left: .25rem;
    padding-right: var(--tv-content-inset);
    /* Aísla el layout/pintado de la fila: el scroll del track no invalida
       al resto de shelves (clave en WebViews de TV con poco CPU). */
    contain: layout paint;
  }

  /* El marco de foco vive en el viewport, NO en el track:permanece clavado
     en x=0 mientras las cards se desplazan horizontalmente por debajo. */
  .home-focus-cursor {
    position: absolute;
    top: .25rem;
    left: .25rem;
    width: var(--tv-browse-card-width);
    height: calc(var(--tv-browse-card-width) * 0.5625);
    border: 0.125rem solid var(--color-focus-ring);
    border-radius: clamp(0.5rem, 0.7vw, 0.625rem);
    box-shadow: 0 18px 45px rgba(0, 0, 0, .7), inset 0 0 0 1px rgba(255, 255, 255, .35);
    transform: scale(1.03) translateZ(0);
    opacity: 0;
    pointer-events: none;
    z-index: 3;
    will-change: opacity;
    transition: opacity var(--motion-fast) ease-out;
  }
  .home-card {
    position: absolute;
    top: 0;
    left: 0;
    display: block;
    box-sizing: border-box;
    margin: 0;
    padding: 0.25rem 0 0 0;
    outline: 0;
    color: #fff;
    text-align: left;
    cursor: pointer;
    transform: translateX(var(--card-x, 0rem));
    border: none;
    transition: transform 250ms cubic-bezier(0.4, 0, 0.2, 1);
  }

  .home-card:focus-visible {
    outline: none;
  }

  .home-card-thumb {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    background: #262626;
    border-radius: clamp(0.5rem, 0.7vw, 0.625rem);
    border: 0.125rem solid transparent;
    transition: border-color var(--motion-fast) ease-out, transform var(--motion-base) var(--ease-out-expo), filter var(--motion-base) ease-out, box-shadow var(--motion-base) ease-out;
    /* Sin will-change permanente: forzaba una capa de composición por
       tarjeta visible (~10-15 capas) en WebViews con poca GPU. */
  }

  .home-card-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .home-card-fallback {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #333;
    font-size: 1.5rem;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.5);
  }

  .home-card-meta {
    padding: clamp(0.35rem, 0.5vw, 0.45rem) clamp(0.1rem, 0.2vw, 0.15rem);
  }

  .home-card-title {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.25;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: rgba(255, 255, 255, 0.9);
  }

  .home-card-desc {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 400;
    line-height: 1.35;
    color: rgba(255, 255, 255, 0.6);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .home-card-sub {
    margin: 0.125rem 0 0 0;
    font-size: 0.75rem;
    font-weight: 400;
    line-height: 1.35;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: rgba(255, 255, 255, 0.55);
  }

  .home-card-sub-ep {
    color: rgba(255, 255, 255, 0.85);
    font-weight: 500;
  }

  .home-card-sub-sep {
    color: rgba(255, 255, 255, 0.3);
  }

  .home-card-sub-rem {
    color: rgba(255, 255, 255, 0.55);
  }

  .home-card-progress {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 0.1875rem;
    background: rgba(255, 255, 255, 0.15);
    z-index: 3;
  }

  .home-card-progress-bar {
    height: 100%;
    background: #fff;
  }
</style>
