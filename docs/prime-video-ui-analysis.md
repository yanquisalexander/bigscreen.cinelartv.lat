# Reverse engineering UI de Prime Video (APK 3.0.476.457)

APK analizado: `com.amazon.avod.thirdpartyclient_3.0.476.457 ... apkmirror.com.apk` (203 MB, 13 DEX).
Decompilado con apktool 3.0.3 en `C:\Users\alexb\Dev\APktool-MCP\work\prime_video_decompiled`.
Las clases de Amazon **no están ofuscadas** (solo ofuscaron recursos), así que se puede leer la lógica directamente del smali.

---

## 1. El "cursor fijo": `FixedFocusLinearLayoutManager`

Archivo:
`smali_classes12/com/amazon/avod/vodv2/view/FixedFocusLinearLayoutManager.smali`

Es un `LinearLayoutManager` customizado. La idea: **el cursor/resaltado permanece clavado en una posición de pantalla y las filas se deslizan horizontalmente por debajo**. El foco nunca "salta" de un sitio a otro: es la fila la que se desplaza hasta colocar la siguiente card bajo el cursor.

| Método | Líneas | Qué hace |
|---|---|---|
| `requestChildRectangleOnScreen()` | 894-917 | Devuelve **`false`** siempre. Desactiva el comportamiento por defecto de Android de "desplazar lo justo para ver el view enfocado". El framework nunca mueve el ancla. |
| `onRequestChildFocus()` | 841-892 | Guarda `mSelectedPosition = getChildAdapterPosition(focused)` y llama a `smoothScrollToPosition(position)` **siempre** que cambia el foco, aunque el item ya fuera visible. |
| `smoothScrollToPosition()` | 919-1009 | Reutiliza un único `TopSmoothScroller`; si no está busy lo crea; hace `setTargetPosition` + `startSmoothScroll`. Evita scrollers solapados. |
| `computeScrollOffset()` | 221-293 | Reporta el **índice del item enfocado** (o del primero visible) como offset de scroll, no píxeles. El indicador sigue al foco, no al contenido. |
| `onLayoutCompleted()` | 819-839 | Llama a `updateRecyclerViewFocusability()` para no dejar el RV atrapando foco cuando no hay items. |
| `onFocusSearchFailed()` | 566-817 | Al llegar al borde, hace `smoothScrollToPosition(0 / itemCount-1)` y devuelve `null`: la lista se desplaza para "destapar" más contenido **sin mover el foco**. |

### `TopSmoothScroller` (la animación)

Archivo: `.../FixedFocusLinearLayoutManager$TopSmoothScroller.smali`

- `mAlignmentMargin` = `@dimen/pvui_spacing_none` = **0 dp** → el item enfocado se alinea exactamente al borde de inicio del viewport (arriba/izquierda). Eso es el "cursor fijo".
- `calculateDtToFit()` (líneas 219-234): `boxStart - viewStart + mAlignmentMargin` — ignora `snapPreference`, por eso siempre ancla al inicio.
- `calculateTimeForDeceleration()` (236-279): `max(240 ms, round(default × 2.0f))`. Mínimo **240 ms** y el doble del tiempo estándar de deceleración de Android (usa el `DecelerateInterpolator` por defecto de `LinearSmoothScroller`).
- `onStop()` (311-380): si el target aún no existe en el layout (virtualización), reintenta **una vez** con `View.post(...)` (`mIsSearchRetrying`). Resiliencia con listas virtuales.

### `OverExtendItemDecoration` (el truco del final de lista)

Archivo: `.../FixedFocusLinearLayoutManager$OverExtendItemDecoration.smali`, líneas 62-145.

A `getItemOffsets()` del **último item** le aplica `outRect.set(0, 0, 0, parent.getHeight())`: añade un viewport entero de espacio después del último elemento. Así el último item también puede llegar al ancla fija; el cursor **nunca se despega** ni aunque no queden más datos.

---

## 2. Énfasis por distancia al centro en las filas del home

Archivo:
`smali_classes8/com/amazon/avod/discovery/viewcontrollers/EmphasizedScrollListener.smali`

- En cada `onScrolled()` (205-230) recalcula: `centro = firstVisible + ceil((lastVisible - firstVisible) / 2)` (80-203).
- Item del centro → alpha `@dimen/landing_hero_image_center_alpha` = **1.0**.
- Resto de items visibles → alpha `@dimen/landing_hero_image_off_center_alpha` = **0.5** (440-444).
- Lo aplica con `View.setAlpha(float)` solo a views ya montadas (`findViewByPosition`).

Es un "focus depth" ligado a la **posición geométrica**, no a un flag booleano de foco, y se actualiza durante el scroll (no solo al enfocar).

---

## 3. Sistema de motion de Amazon (Fable)

`res/values/integers.xml` líneas 321-356:

| Token | Valor |
|---|---|
| `fable_motion_duration_instant` | 0 ms |
| `fable_motion_duration_fast` | 100 ms |
| `fable_motion_duration_medium` | 200 ms |
| `fable_motion_duration_extended` | 300 ms |
| `fable_motion_duration_standard` | 400 ms |
| `fable_motion_duration_slow` | 800 ms |

`res/anim/nextup_card_image_press.xml`: scale `1.0 → 0.9` en **100 ms**, pivot 50%/50%.
`res/anim/pvui_motion_enter_overlay_standard_scale.xml`: scale `0.5 → 1.0` con `fable_motion_duration_standard` (400 ms).
`res/anim/mtrl_card_lowers_interpolator.xml`: `pathInterpolator(0.4, 0.0, 0.6, 1.0)`.

También aparecen llamadas a `setInitialPrefetchItemCount`, `setItemViewCacheSize`, `setHasFixedSize` y `setRecycledViewPool` en el código de listas (prefetch y reciclaje explícitos).

---

## 4. Comparación con CinelarTV Bigscreen

Ya teníamos bien encaminado: virtualización de filas (`VirtualizedRow`, `Top10Row`, `VirtualizedShelves`), ancla del item enfocado en `x=0`, motion tokens y tiers de calidad (`full/standard/lite`).

Gaps detectados frente a Prime Video:

1. **Track scroll**: `transition: transform 150ms linear` — lineal y corto, frente a los `≥240ms` con deceleración de Prime. Se siente mecánico.
2. **Sin over-extension real**: `getMaxScroll()` solo reserva `0.4 × viewport` al final, insuficiente para que el último card llegue al ancla (se queda ~38% del ancho). Prime añade un viewport completo.
3. **Dim de hermanos binario**: `opacity: 0.55` para todos los no-focalizados, en vez de 1.0/0.5 por distancia al centro.
4. **Estilos de foco escritos en JS** (`card.style.opacity`, `thumb.style.transform`, `filter`, `boxShadow`, `borderColor`, `desc.style.transition`...): fuerzan recálculo de estilos por focus y, lo importante, **rompen los tiers de calidad**: en `app-quality-lite` el CSS pone `filter:none` pero el inline style de JS lo vuelve a aplicar.
5. **Doble scroll por foco**: `onFocus()` llama a `scrollToCard()` y `revealAndFocusCard()` también lo llama.
6. **`Top10Row.syncFocusables()`** desregistra y re-registra **todas** las cards en cada cambio de rango virtual (la versión de `VirtualizedRow` ya es incremental).

---

## 5. Cambios aplicados en este repo

Ver el diff de `src/components/home/VirtualizedRow.svelte`, `src/components/home/Top10Row.svelte` y `src/index.css`:

- **`Cursor fijo real**: `.home-focus-cursor` / `.top10-focus-cursor` viven en el **viewport**, no en el track. Se quedan en `x=0` con `opacity:1` mientras la fila se desplaza por debajo. Antes el borde estaba pegado a la card y "viajaba" con ella durante la animación; las cards ahora solo ganan brillo. Las reglas que dependen de `data-focused-child` van en `index.css` porque Svelte poda selectores con atributos dinámicos.
- `--motion-scroll` + `--ease-decelerate` con valores por tier (240/140/120 ms), y transición del track con esa curva.
- `getMaxScroll()` = `(items.length - 1) * step`: ancla fija también en el último item (equivalente al `OverExtendItemDecoration`).
- Alpha de hermanos 0.55 → **0.5**, el valor de `landing_hero_image_off_center_alpha`. Se mantiene ligado al foco (no al centro geométrico) para no reintroducir writes de estilo en cada frame del scroll; el énfasis continuo por distancia queda como siguiente paso opcional.
- Foco 100% en CSS con `[data-focused="true"]`, sin writes inline; los tiers `lite`/`standard` vuelven a aplicarse de verdad.
- Registro incremental de focusables en `Top10Row`.
- Eliminado el doble `scrollToCard()` en `onFocus`.

---

## 6. Dimensión y separación de cards (cv: 80rem = 1280 px)

Medidas TV de Prime (`res/values-sw600dp/dimens.xml`, ~1920dp en 1080p):

| | Prime Video | CinelarTV antes | CinelarTV ahora |
|---|---|---|---|
| Card 16:9 | `pvui_title_card_standard_16_9` = 320×180 dp → 13.33×7.5 rem | 14.57 rem | **13.37 rem** |
| Gap | `pvui_carousel_spacing_between_cards` = 16 dp → 0.67 rem | 1.25 rem | **0.75 rem** |
| Inset lateral | `pvui_spacing_large` = 24 dp → 1 rem | 4 rem | 4 rem (sin cambio, shared con nav/hero/detalle) |
| Cards visibles | ~5.6 | 4.6 | **5.1** |
| Radio esquina | `card_corner_radius` = 12 dp → 0.5 rem | 0.5–0.625 rem | sin cambio ✅ |
| Top 10 | póster 2:3 ~12.1×18.1 rem | 3:4 10×13.33 rem | sin cambio (a petición) |

Fórmula nueva: `(screenW - inset*2) / 5.1 - gap`. La misma se replicó en `getPredictedMetrics()` de `VirtualizedRow` y en `CARD_W_ESTIMATE` de `VirtualizedShelves` para que el primer render no salte al medir.

---

## 7. Hero

Datos del APK:

- `HeroCarouselViewController` (`smali_classes8/.../viewcontrollers/`) tiene auto-rotación (`enqueueAutoScrollNext`, `autoRotateRunnable`, `shouldEnableAutoScroll`), solo con >1 slide, accesibilidad desactivada y animaciones del dispositivo activadas.
- `landing_hero_image_maximum_screen_height_percentage` = **0.5** → el arte ocupa como máximo la mitad de la pantalla.
- `pvui_autoplaying_tentpole_carousel_overlap_ratio` = **0.25** → el hero se solapa con la primera fila.
- `pvui_autoplaying_hero_title_art_height` = 72 dp (40 dp shrunken) → altura reservada al logo/título, consistente entre slides.
- `res/layout/landing_card_layout.xml` incluye `card_focus_outline` con `@drawable/focus_selector_hc_outline`: el foco es un overlay, igual que en las filas.

Cambios aplicados en `ContentPresentation.svelte` y `HomeScreen.svelte`:

- `direction: 'left' | 'right' | 'none'`. `HomeScreen` la calcula comparando el índice de la card recién enfocada con el anterior, **dentro del timer de 240 ms** del preview, para que texto e imagen arranquen juntos.
- Transición `heroSlide` (transform + opacity, `cubicOut`): lo que entra lo hace desde el lado de la marcha; lo que sale, por el contrario. Solo propiedades de composición.
- Un único bloque `.hero-copy` recibe la transición: título, badge, metadata y sinopsis se deslizan **a la vez** (sin delays). No lleva `out:`: el bloque anterior se retira en el mismo frame, evitando que el texto aparezca duplicado (los `out:` dentro de `{#key}` mantienen viejo y nuevo juntos en el flex column).
- Imagen en dos capas: `.artwork-layer` recibe la transición direccional; el `<img>` hace un paneo continuo (`hero-image-pan`, 16 s `alternate`). Separar los transform evita que peleen. Desactivado en `app-quality-lite`.
- Altura del bloque de identidad fija (`4.5rem`) ya existente, mantenida; el `.hero-copy` agrupa el texto animado sin re-monter los botones de acción (sus focus keys se conservan).

### Segunda pasada (carrusel completo + full-bleed)

- **Slides propios**: `heroItems = banner_content` (o la primera fila como fallback) e `heroIndex`. `selectedItem` (preview de card) sigue teniendo prioridad, pero se limpia al enfocar el hero o al navegar con flechas.
- **Dots**: `slideIndex` / `slideCount` en `ContentPresentation`. Punto 5dp, activo 10dp conseguido con `transform: scaleX(2)` (no anima `width`), gap 5dp, 200 ms — medidas `fable_pagination_dot_*`.
- **Auto-rotación**: 8 s, solo con el hero enfocado, >1 slide, sin tráiler a pantalla completa y sin `app-quality-lite` / `prefers-reduced-motion`. Se reprograma tras cada navegación manual (`void heroIndex` en el effect).
- **Flechas**: `heroArrow(dir)` — derecha avanza, izquierda retrocede (o sale a la nav si está en el primer slide), arriba a la nav, abajo a las filas. `moveHero()` cancela el preview pendiente para que no restaure la card.
- **Imagen full-bleed**: `.artwork-layer` pasa a `inset:0; width:100%` y `object-position: center 35%`, con el mismo degradado izquierdo; encuadre consistente entre slides.

Pendiente / opcional: encoger el título en modo `compact` (72 dp → 40 dp en Prime; aquí sigue en `4.5rem`).

---

## 8. Tier LITE en TVs donde Prime sí anima

Causa: `body.app-quality-lite` ponía `--motion-scroll: 0ms`. Eso cortaba justo la animación más barata (un `translateX` compuesto), mientras Prime la conserva en hardware modesto. LITE sí debe seguir sin `backdrop-filter`, `filter`, `box-shadow`, paneos ni partículas.

Cambios:

- `src/index.css`: `--motion-scroll: 120ms` en LITE (antes 0). El resto de tokens de LITE siguen en 0.
- `src/runtime/resolveRuntimePolicy.ts`: el perfil STANDARD bajó de `RAM >= 1.2 GB` a `>= 1.0 GB` (el corte duro `<1GB` ya se aplica antes), para TVs que declaran exactamente 1 GB.
- `src/runtime/overrides.ts` + `main.ts`: override manual sin recompilar:
  - `?quality=STANDARD` → fuerza el tier en esa carga.
  - `?quality=STANDARD&persist=1` → lo guarda en `localStorage` (`cinelar_quality_override`).
  - `?quality=AUTO` → borra el guardado y vuelve a la detección automática.
  - También acepta `LITE` y `FULL-ANIMATION`.

Nota: `applyOverrides` cambia `appQuality` (y con él la clase `app-quality-*` del body); los flags derivados del tier detectado no se usan hoy en la UI.

---

## 9. Header / top nav

Datos del APK (`res/layout/header.xml`, `res/values/dimens.xml`, `PVUITopNavigationAnimatedV2Kt`):

- Logo: `header_bar_logo_height` = 24 dp (`pvui_spacing_large`), margen inicial 20 dp (`pvui_spacing_margins`).
- Top nav: márgenes superior/inferior 4 dp (`pvui_spacing_xxsmall`), derecha 16 dp, separación horizontal entre entries 6 dp.
- `pvui_top_navigation_focused_border_inset` = **2 dp** → el foco es un **contorno inward**, no un relleno invertido.
- Indicador: Fable usa `tabIndicator` con `design_tab_indicator_anim_duration_ms` = **300 ms** y gravidad `bottom` → subrayado, no pastilla.

Cambios en `src/components/layout/TopNav.svelte`:

- Foco de pestañas y utilities: `box-shadow: inset 0 0 0 .125rem #fff`, fondo transparente y texto blanco (antes pastilla blanca con texto negro). Las pestañas llevan `focusStyle="none"` para que `Focusable` no añada `tv-focus-depth`, que traía `scale(1.03)`, `filter` y `box-shadow: 0 14px 36px...` y producía un halo extraño. Reglas `:global` porque `data-focused` se setea desde JS y Svelte podaría selectores locales.
- Indicador activo: de pastilla gris a **subrayado blanco de 2dp** en la parte inferior, con transición `transform/width` de 300 ms y `var(--ease-out-expo)`.
- Se descartó el scrim superior: oscurecía demasiado y el hero ya tiene su propio degradado.
