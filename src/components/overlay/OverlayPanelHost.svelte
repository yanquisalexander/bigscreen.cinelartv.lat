<script lang="ts">
  import { overlayPanelStore, svelteOverlayPanelStore, type PanelConfig, type PanelItem } from '@/stores/overlayPanelStore';
  import { closePanel, backPanel } from '@/services/overlayPanel';
  import FocusContainer from '@/components/tv/FocusContainer.svelte';
  import Focusable from '@/components/tv/Focusable.svelte';
  import { isBackKey } from '@/utils/helpers';
  import { setFocus, getCurrentFocusKey, doesFocusableExist } from '@noriginmedia/norigin-spatial-navigation-core';
  import {
    Info,
    Settings,
    Play,
    Volume2,
    Shield,
    Palette,
    RotateCcw,
    LogIn,
    User,
    Tv,
    Star,
    Search,
    Check,
    X,
    ChevronRight,
    Download,
    RefreshCw,
    MapPin,
  } from '@lucide/svelte';

  const ICON_MAP: Record<string, any> = {
    info: Info,
    settings: Settings,
    play: Play,
    volume: Volume2,
    shield: Shield,
    palette: Palette,
    rotate: RotateCcw,
    login: LogIn,
    user: User,
    tv: Tv,
    star: Star,
    search: Search,
    check: Check,
    x: X,
    chevronRight: ChevronRight,
    download: Download,
    refresh: RefreshCw,
    mapPin: MapPin,
  };

  let animState = $state<'in' | 'out' | 'hidden'>('hidden');
  let lastPanel = $state<PanelConfig | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  let hostEl = $state<HTMLDivElement | null>(null);

  /**
   * Primer item realmente enfocable del panel (los readOnly no registran
   * focusable, así que enfocarlos haría un setFocus fallido).
   */
  function firstFocusableItem(p: PanelConfig): PanelItem | null {
    // Sin fallback al primer ítem: los readOnly no se registran como
    // enfocables y un setFocus a su key deja el foco en una key fantasma
    // (core la acepta como focusKey), rompiendo la navegación del home.
    return p.items.find((i) => !i.readOnly) ?? null;
  }

  /** ¿Está el foco espacial actualmente dentro del panel? (sin querySelector) */
  function panelHasFocus(): boolean {
    const key = getCurrentFocusKey();
    return key === 'overlay-panel' || (key != null && key.startsWith('panel-item-'));
  }

  function focusFirstPanelItem(p: PanelConfig): void {
    const item = firstFocusableItem(p);
    if (!item) return;
    setTimeout(() => {
      const key = `panel-item-${item.id}`;
      try {
        if (doesFocusableExist(key)) setFocus(key);
      } catch { /* focusable aún no registrado */ }
    }, 50);
  }

  // Defensa activa: mientras el panel está abierto, el foco DOM pertenece al
  // panel. Si cualquier cosa (hero del home al terminar de cargar, filas,
  // topnav, restore de memoria de navegación) mueve el foco fuera, lo
  // traemos de vuelta. `focusin` burbujea, así que captura cualquier
  // setFocus/node.focus() fuera del panel.
  $effect(() => {
    const p = $svelteOverlayPanelStore.panel;
    if (!p) return;

    // Guarda de re-entrada: en cada blur del documento se programa un
    // rAF; sin esto, navegar el home con un panel abierto encadenaba
    // rAF + setFocus por tecla (y en WebViews de TV eso escala a
    // thrash/OOM). Como máximo un reclaim pendiente por frame, y solo
    // si el ítem destino está realmente registrado.
    let reclaimPending = false;
    let reclaimRafId = 0;
    const reclaim = (rAF = true) => {
      const item = firstFocusableItem(p);
      if (!item) return;
      const key = `panel-item-${item.id}`;
      const apply = () => {
        reclaimPending = false;
        reclaimRafId = 0;
        if (panelHasFocus()) return;
        try {
          if (doesFocusableExist(key)) setFocus(key);
        } catch { /* noop */ }
      };
      if (rAF) {
        if (reclaimPending) return;
        reclaimPending = true;
        reclaimRafId = requestAnimationFrame(apply);
      } else {
        apply();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (hostEl?.contains(target)) return;
      // El foco escapó del panel: recuperarlo.
      reclaim();
    };

    // Reemplaza el sondeo por setInterval(400ms) con querySelector: los
    // eventos sn-focus/sn-blur de spatialNav ahora burbujean al documento.
    // sn-blur cubre el caso "foco perdido sin nuevo foco": al frame
    // siguiente ya se sabe si el foco quedó fuera del panel.
    const onSnFocus = (e: Event) => {
      const target = e.target as Node | null;
      if (!target || hostEl?.contains(target)) return;
      reclaim();
    };
    const onSnBlur = () => {
      requestAnimationFrame(() => {
        if (!panelHasFocus()) reclaim(false);
      });
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('sn-focus', onSnFocus);
    document.addEventListener('sn-blur', onSnBlur);

    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('sn-focus', onSnFocus);
      document.removeEventListener('sn-blur', onSnBlur);
      if (reclaimRafId) cancelAnimationFrame(reclaimRafId);
    };
  });

  // Back key listener for overlays
  $effect(() => {
    const handleBack = (e: KeyboardEvent) => {
      if (!isBackKey(e)) return;
      if (!overlayPanelStore.getState().panel) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      backPanel();
    };

    window.addEventListener('keydown', handleBack, true);
    return () => {
      window.removeEventListener('keydown', handleBack, true);
    };
  });

  $effect(() => {
    const p = $svelteOverlayPanelStore.panel;
    if (p) {
      lastPanel = p;
      animState = 'in';
      focusFirstPanelItem(p);
    } else if (animState === 'in') {
      animState = 'out';
      const timer = setTimeout(() => {
        animState = 'hidden';
      }, 220);
      return () => clearTimeout(timer);
    }
  });

  function scrollItemIntoView(itemId: string) {
    const el = listEl?.querySelector<HTMLElement>(`[data-focus-key="panel-item-${itemId}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }
</script>

{#if animState !== 'hidden' && lastPanel}
  <div
    bind:this={hostEl}
    class="fixed top-0 right-0 z-[9980] {animState === 'in' ? 'animate-panel-in' : 'animate-panel-out'}"
    style="top: 1.5rem; right: 1.5rem; bottom: 1.5rem; width: clamp(19rem, 26vw, 25.5rem);"
  >
    <FocusContainer
      focusKey="overlay-panel"
      trackChildren={true}
      saveLastFocusedChild={true}
      preferredChildFocusKey={firstFocusableItem(lastPanel) ? `panel-item-${firstFocusableItem(lastPanel)!.id}` : undefined}
      class="w-full h-full flex flex-col bg-[#181818] rounded-[1.5rem] p-6 overflow-hidden shadow-[0_16px_64px_rgba(0,0,0,0.6)]"
    >
      <!-- header -->
      <div class="shrink-0 mb-6">
        {#if lastPanel.headerImageUrl}
          <img
            src={lastPanel.headerImageUrl}
            alt=""
            class="w-[clamp(3rem,6vw,4.5rem)] h-[clamp(3rem,6vw,4.5rem)] rounded-2xl object-cover mb-4"
          />
        {/if}
        <h2 class="text-white text-[1.75rem] font-semibold leading-tight">
          {lastPanel.title}
        </h2>
        {#if lastPanel.subtitle}
          <p class="text-text-secondary text-[1rem] mt-2 leading-snug">
            {lastPanel.subtitle}
          </p>
        {/if}
      </div>

      <!-- item list -->
      <div bind:this={listEl} class="flex-1 overflow-y-auto hide-scrollbar flex flex-col gap-2">
        {#each lastPanel.items as item, index (item.id)}
          {#if item.readOnly}
            <div class="px-4 py-3">
              {#if item.qrSvg}
                <div class="flex flex-col items-center gap-3 py-2">
                  <div class="bg-white rounded-2xl p-3 shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
                    <div class="qr-panel-svg [&>svg]:!w-[clamp(9rem,14vw,12rem)] [&>svg]:!h-[clamp(9rem,14vw,12rem)]">
                      {@html item.qrSvg}
                    </div>
                  </div>
                  {#if item.qrCaption}
                    <p class="text-text-secondary text-[0.875rem] text-center leading-snug max-w-[18rem]">
                      {item.qrCaption}
                    </p>
                  {/if}
                </div>
              {/if}
              {#if item.title}
                <p class="text-white/85 text-[0.9375rem] leading-snug {item.qrSvg ? 'mt-2' : ''}">
                  {item.title}
                </p>
              {/if}
              {#if item.subtitle}
                <p class="text-text-secondary text-[0.875rem] mt-1 leading-snug">
                  {item.subtitle}
                </p>
              {/if}
            </div>
          {:else}
            {@const IconComponent = item.icon ? ICON_MAP[item.icon] : null}
            <Focusable
              focusKey={`panel-item-${item.id}`}
              onEnterPress={() => {
                item.onSelect?.();
                if (item.closeOnSelect !== false) {
                  closePanel();
                }
              }}
              onFocus={() => scrollItemIntoView(item.id)}
              onArrowPress={(direction) => {
                if (direction === 'up' && index === 0) return false;
                if (direction === 'down' && index === lastPanel!.items.length - 1) return false;
                if (direction === 'left' || direction === 'right') return false;
                return true;
              }}
              focusedClass="bg-white/12"
              class="flex items-center gap-3 w-full rounded-xl border border-transparent px-4 py-3 cursor-pointer"
              playSound={true}
            >
              {#if item.imageUrl || IconComponent}
                <span class="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center bg-surface flex-shrink-0">
                  {#if item.imageUrl}
                    <img
                      src={item.imageUrl}
                      alt=""
                      class="w-full h-full object-cover"
                      onerror={(e) => {
                        (e.currentTarget as HTMLElement).style.display = 'none';
                      }}
                    />
                  {:else if IconComponent}
                    <IconComponent class="w-5 h-5 text-white/70" />
                  {/if}
                </span>
              {/if}
              <div class="flex-1 min-w-0">
                <p class="text-white text-[1.0625rem] font-medium truncate">
                  {item.title}
                </p>
                {#if item.subtitle}
                  <p class="text-text-secondary text-[0.875rem] mt-0.5 truncate">
                    {item.subtitle}
                  </p>
                {/if}
              </div>
            </Focusable>
          {/if}
        {/each}
      </div>
    </FocusContainer>
  </div>
{/if}
