import { LitElement, html, css } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { SpatialNavigation } from '@noriginmedia/norigin-spatial-navigation-core';
import { FocusableRegistrar } from './spatialFocus';
import { resolveEpisodeThumbnail } from '@/utils/helpers';
import type { FlatEpisode } from './RailEpisodeItem.svelte';

const PARENT_FOCUS_KEY = 'watch-root';
const NEXT_COUNTDOWN = 10;

@customElement('tv-player-next-card')
export class PlayerNextCardElement extends LitElement {
  static styles = css`
    /* El hijo es absolute: sin caja propia, contain layout lo convertiria
       en bloque contenedor de altura 0 y el bottom se calcularia arriba de
       la pantalla. Ocupamos el player entero y dejamos pasar el pointer. */
    :host {
      display: block;
      position: absolute;
      inset: 0;
      pointer-events: none;
      contain: layout style;
    }

    .next-card {
      position: absolute;
      bottom: clamp(5rem, 10vh, 8rem);
      right: clamp(1.5rem, 3vw, 2.5rem);
      z-index: 25;
      width: clamp(14rem, 18vw, 17rem);
      pointer-events: auto;
      transition:
        opacity var(--motion-base, 220ms) ease-out,
        transform var(--motion-base, 220ms) var(--ease-out-expo, ease-out);
    }
    .next-card.hidden { opacity: 0; transform: translateY(.75rem); pointer-events: none; }

    .head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: .625rem; }
    .eyebrow {
      color: rgba(255, 255, 255, .55); font-size: .6875rem; font-weight: 700;
      text-transform: uppercase; letter-spacing: .09em;
    }
    .countdown {
      color: #fff; font-size: .8125rem; font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .countdown-track {
      height: .1875rem; border-radius: 999px; background: rgba(255, 255, 255, .16);
      overflow: hidden; margin-bottom: .5rem;
    }
    .countdown-track span {
      display: block; height: 100%; background: #fff;
      transform-origin: left center;
      transition: transform 400ms linear;
      will-change: transform;
    }

    /* Tile completo: thumbnail + texto. Un solo foco, sin hijos enfocables. */
    .tile {
      display: block; position: relative;
      border-radius: .75rem; overflow: hidden;
      background: var(--color-surface, #1c1c1e);
      outline: none;
      transition:
        box-shadow var(--motion-fast, 120ms) ease-out,
        transform var(--motion-base, 220ms) var(--ease-out-expo, ease-out);
      will-change: transform;
    }
    .tile[data-focused="true"] {
      box-shadow: 0 0 0 .25rem #fff;
      transform: translateZ(0) scale(1.01);
    }
    .thumb { position: relative; aspect-ratio: 16 / 9; background: rgba(255, 255, 255, .06); }
    .thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .placeholder {
      display: flex; align-items: center; justify-content: center;
      width: 100%; height: 100%; color: rgba(255, 255, 255, .3);
    }
    .info { padding: .625rem .75rem .75rem; }
    .title {
      color: #fff; font-size: 1rem; font-weight: 700; line-height: 1.2;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .subtitle {
      margin-top: .1875rem; color: rgba(255, 255, 255, .6); font-size: .8125rem;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }

    .footer { display: flex; align-items: center; justify-content: space-between; gap: .5rem; margin-top: .625rem; }
    .hint { color: rgba(255, 255, 255, .45); font-size: .75rem; }
    .cancel {
      display: inline-flex; align-items: center; gap: .25rem;
      padding: .375rem .625rem; border-radius: 999px;
      background: rgba(255, 255, 255, .08); color: rgba(255, 255, 255, .8);
      font-size: .8125rem; font-weight: 600; outline: none; cursor: pointer;
      transition: background-color var(--motion-fast, 120ms) ease-out, color var(--motion-fast, 120ms) ease-out;
    }
    .cancel[data-focused="true"] { background: #fff; color: #000; }
    .cancel svg { flex: 0 0 auto; }

    @media (prefers-reduced-motion: reduce) {
      .next-card, .tile, .cancel, .countdown-track span { transition: none; }
    }
  `;

  @property({ type: Object, attribute: false }) episode: FlatEpisode | null = null;
  @property({ type: String }) contentId: string | null = null;
  @property({ type: String, attribute: 'client-endpoint' }) clientEndpoint = '';

  @state() private _showing = false;
  @state() private _countdown = NEXT_COUNTDOWN;

  private registrar = new FocusableRegistrar();
  private _nextTimer: ReturnType<typeof setInterval> | null = null;
  private _focusablePlayRegistered = false;
  private _focusableCancelRegistered = false;
  // El usuario puede descartarla: mientras sigamos en el mismo episodio no
  // debe reaparecer aunque currentTime siga dentro del segmento next_episode.
  private _dismissed = false;

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._nextTimer) { clearInterval(this._nextTimer); this._nextTimer = null; }
    this.registrar.unregisterAll();
  }

  updated(changedProperties: Map<string, unknown>) {
    if (changedProperties.has('episode')) {
      // Episode nuevo: reset del descarte (por ejemplo al avanzar al siguiente).
      this._dismissed = false;
      if (!this.episode) this._hide();
    }
  }

  render() {
    if (!this.episode) return html``;

    const ep = this.episode;
    const thumb = resolveEpisodeThumbnail(ep.images, ep.thumbnail_resized ?? ep.thumbnail, this.clientEndpoint);
    const seasonEpisode = `T${ep.seasonNumber} E${(ep.position ?? 0) + 1}`;

    return html`
      <div class="next-card ${this._showing ? '' : 'hidden'}" data-next-card>
        <div class="head">
          <span class="eyebrow">A continuación</span>
          <span class="countdown" data-next-countdown>${this._countdown}s</span>
        </div>
        <div class="countdown-track"><span style="transform: scaleX(${(this._countdown / NEXT_COUNTDOWN).toFixed(2)})"></span></div>

        <tv-focusable
          focus-key="watch-next-play" parent-focus-key="watch-root" data-focused="false" class="tile"
        >
          <div class="thumb">
            ${thumb
              ? html`<img src=${thumb} alt="" decoding="async" />`
              : html`<div class="placeholder">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <polygon points="6 4 20 12 6 20 6 4"></polygon>
                  </svg>
                </div>`}
          </div>
          <div class="info">
            <div class="title" data-next-title>${ep.title}</div>
            <div class="subtitle">${seasonEpisode}${ep.description ? ` · ${ep.description}` : ''}</div>
          </div>
        </tv-focusable>

        <div class="footer">
          <span class="hint">Enter para ver ahora</span>
          <tv-focusable
            focus-key="watch-next-cancel" parent-focus-key="watch-root" data-focused="false" class="cancel"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
            Cancelar
          </tv-focusable>
        </div>
      </div>
    `;
  }

  public show() {
    if (this._showing || this._dismissed) return;
    this._showing = true;
    this._countdown = NEXT_COUNTDOWN;
    this._syncFocusables();
    this._notifyVisibility(true);

    if (this._nextTimer) clearInterval(this._nextTimer);
    this._nextTimer = setInterval(() => {
      this._countdown--;
      if (this._countdown <= 0) {
        if (this._nextTimer) clearInterval(this._nextTimer);
        this._navigateToNext();
      }
    }, 1000);
  }

  public hide() {
    this._hide();
  }

  /** El usuario pulsó Cancelar: no volver a mostrar en este episodio. */
  public dismiss() {
    this._dismissed = true;
    this._hide();
  }

  private _hide() {
    const wasShowing = this._showing;
    this._showing = false;
    if (this._nextTimer) { clearInterval(this._nextTimer); this._nextTimer = null; }
    this.registrar.unregisterAll();
    this._focusablePlayRegistered = false;
    this._focusableCancelRegistered = false;
    if (wasShowing) this._notifyVisibility(false);
  }

  private _notifyVisibility(visible: boolean) {
    this.dispatchEvent(new CustomEvent('next-card-visibility', {
      bubbles: true, composed: true, detail: { visible },
    }));
  }

  private _syncFocusables() {
    const tile = this.renderRoot.querySelector('.tile') as HTMLElement | null;
    const cancel = this.renderRoot.querySelector('.cancel') as HTMLElement | null;

    if (tile && !this._focusablePlayRegistered) {
      this._focusablePlayRegistered = true;
      this.registrar.register([{
        focusKey: 'watch-next-play',
        node: tile,
        parentFocusKey: PARENT_FOCUS_KEY,
        onEnterPress: () => this._dispatch('play-next'),
        onArrowPress: (dir: string) => {
          if (dir === 'down') SpatialNavigation.setFocus('watch-next-cancel');
          return false; // foco confinado: la navegación espacial no elige otro control
        },
        onFocus: () => tile.setAttribute('data-focused', 'true'),
        onBlur: () => tile.setAttribute('data-focused', 'false'),
      }]);
    }

    if (cancel && !this._focusableCancelRegistered) {
      this._focusableCancelRegistered = true;
      this.registrar.register([{
        focusKey: 'watch-next-cancel',
        node: cancel,
        parentFocusKey: PARENT_FOCUS_KEY,
        onEnterPress: () => this._dispatch('cancel-next'),
        onArrowPress: (dir: string) => {
          if (dir === 'up') SpatialNavigation.setFocus('watch-next-play');
          return false;
        },
        onFocus: () => cancel.setAttribute('data-focused', 'true'),
        onBlur: () => cancel.setAttribute('data-focused', 'false'),
      }]);
    }
  }

  private _navigateToNext() {
    if (!this.episode || !this.contentId) return;
    this._dispatch('play-next');
  }

  private _dispatch(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
  }

  public focusPlay() { SpatialNavigation.setFocus('watch-next-play'); }
  public focusCancel() { SpatialNavigation.setFocus('watch-next-cancel'); }
}

declare global {
  interface HTMLElementTagNameMap {
    'tv-player-next-card': PlayerNextCardElement;
  }
}
