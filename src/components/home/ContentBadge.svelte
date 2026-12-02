<script lang="ts">
  import type { CardBadge } from '@/utils/badges';

  let {
    badge,
  }: {
    badge: CardBadge;
  } = $props();
</script>

<!-- Badge estilo Prime Video: bloque blanco sólido, texto negro en
     mayúsculas, arriba-derecha. Sin blur, sin borde, sin sombra. -->
<span class="card-badge" aria-label={badge.label}>{badge.label}</span>

<style>
  .card-badge {
    position: absolute;
    /* Pegado al borde: la esquina la recorta el overflow+border-radius
       de .home-card-thumb / .top10-poster. */
    top: 0;
    right: 0;
    z-index: 4;
    display: block;
    max-width: 100%;
    height: 1.125rem;
    padding: 0 .3125rem;
    box-sizing: border-box;
    background: #fff;
    color: #000;
    font-size: .5625rem;
    font-weight: 800;
    letter-spacing: .0125em;
    line-height: 1.125rem;
    text-transform: uppercase;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
  }
</style>
