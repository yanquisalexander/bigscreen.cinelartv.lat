import { SpatialNavigation, setFocus } from '@noriginmedia/norigin-spatial-navigation-core';
import type { KeyPressDetails, FocusableComponentLayout, FocusDetails } from '@noriginmedia/norigin-spatial-navigation-core';
import { playInteractionSound } from '@/lib/sounds';
import { useOverlayPanelStore } from '@/stores/overlayPanelStore';

export interface SpatialNavParams {
  focusKey: string;
  parentFocusKey?: string;
  focusable?: boolean;
  trackChildren?: boolean;
  saveLastFocusedChild?: boolean;
  preferredChildFocusKey?: string;
  autoRestoreFocus?: boolean;
  forceFocus?: boolean;
  isFocusBoundary?: boolean;
  playSound?: boolean;
  sound?: 'focus' | 'select' | 'back' | 'none';
  autoFocus?: boolean;
  onEnterPress?: (details?: KeyPressDetails) => void;
  onArrowPress?: (direction: string, details: KeyPressDetails) => boolean;
  onFocus?: (layout: FocusableComponentLayout, details: FocusDetails) => void;
  onBlur?: (layout: FocusableComponentLayout, details: FocusDetails) => void;
  onUpdateFocus?: (focused: boolean) => void;
  onUpdateHasFocusedChild?: (hasFocusedChild: boolean) => void;
}

let keySeq = 0;
export function generateFocusKey(prefix = 'sn-item'): string {
  return `${prefix}-${++keySeq}`;
}

/**
 * Marca al contenedor padre para que los hermanos se atenúen por CSS.
 * Lleva la cuenta de nodos enfocados por padre en un Set: antes cada blur
 * hacía un querySelector sobre todo el subárbol del contenedor (O(N) por
 * tecla, p. ej. todo el grid de búsqueda).
 */
const focusedNodesByParent = new WeakMap<Element, Set<HTMLElement>>();

function markParentFocus(node: HTMLElement, focused: boolean): void {
  const parent =
    node.parentElement?.closest('[data-focus-container]') ??
    node.parentElement?.closest('[data-focus-key]');
  if (!parent) return;

  let set = focusedNodesByParent.get(parent);
  if (!set) {
    set = new Set();
    focusedNodesByParent.set(parent, set);
  }
  if (focused) set.add(node);
  else set.delete(node);

  if (set.size > 0) parent.setAttribute('data-focused-child', 'true');
  else parent.removeAttribute('data-focused-child');
}

export function spatialNav(node: HTMLElement, initialParams: SpatialNavParams) {
  let currentParams = { ...initialParams };
  let currentFocusKey = currentParams.focusKey;

  function register(params: SpatialNavParams) {
    currentFocusKey = params.focusKey;
    SpatialNavigation.addFocusable({
      focusKey: params.focusKey,
      node,
      parentFocusKey: params.parentFocusKey ?? 'SN:ROOT',
      focusable: params.focusable ?? true,
      trackChildren: params.trackChildren ?? false,
      saveLastFocusedChild: params.saveLastFocusedChild ?? false,
      autoRestoreFocus: params.autoRestoreFocus ?? true,
      forceFocus: params.forceFocus ?? false,
      isFocusBoundary: params.isFocusBoundary ?? false,
      preferredChildFocusKey: params.preferredChildFocusKey,
      onEnterPress: (details) => {
        if (params.playSound !== false && params.sound !== 'none') {
          playInteractionSound(params.sound ?? 'select');
        }
        params.onEnterPress?.(details);
      },
      onEnterRelease: () => {},
      onArrowPress: (direction, details) => {
        if (params.onArrowPress) {
          return params.onArrowPress(direction, details);
        }
        return true;
      },
      onArrowRelease: () => {},
      // `data-focused` lo escribe SOLO esta acción, desde onFocus/onBlur.
      // Antes también lo escribían onUpdateFocus y el binding de Svelte
      // (Focusable.svelte): tres escrituras del mismo atributo por
      // transición de foco, que invalidaban estilo en cada tecla.
      onFocus: (layout, details) => {
        node.setAttribute('data-focused', 'true');
        markParentFocus(node, true);
        if (params.playSound !== false) {
          playInteractionSound('focus');
        }
        params.onFocus?.(layout, details);
        node.dispatchEvent(new CustomEvent('sn-focus', { bubbles: true, detail: { layout, details } }));
      },
      onBlur: (layout, details) => {
        node.removeAttribute('data-focused');
        markParentFocus(node, false);
        params.onBlur?.(layout, details);
        node.dispatchEvent(new CustomEvent('sn-blur', { bubbles: true, detail: { layout, details } }));
      },
      onUpdateFocus: (focused) => {
        params.onUpdateFocus?.(focused);
      },
      onUpdateHasFocusedChild: (hasFocusedChild) => {
        if (hasFocusedChild) {
          node.setAttribute('data-focused-child', 'true');
        } else {
          node.removeAttribute('data-focused-child');
        }
        params.onUpdateHasFocusedChild?.(hasFocusedChild);
      },
    });

    node.setAttribute('data-focus-key', params.focusKey);

    if (params.autoFocus) {
      setTimeout(() => {
        // Si hay un panel overlay abierto (p. ej. el panel de actualización
        // nativo), el foco le pertenece: no lo robamos desde el home/hero
        // cuando el contenido termina de montarse.
        if (useOverlayPanelStore.getState().panel) return;
        setFocus(params.focusKey);
      }, 0);
    }
  }

  register(currentParams);

  return {
    update(newParams: SpatialNavParams) {
      const oldKey = currentFocusKey;
      const oldParent = currentParams.parentFocusKey ?? 'SN:ROOT';
      currentParams = { ...newParams };

      // `updateFocusable` no acepta `parentFocusKey`: si el padre cambió
      // hay que re-registrar el focusable.
      if (oldKey !== newParams.focusKey || oldParent !== (newParams.parentFocusKey ?? 'SN:ROOT')) {
        SpatialNavigation.removeFocusable({ focusKey: oldKey });
        register(currentParams);
      } else {
        SpatialNavigation.updateFocusable(newParams.focusKey, {
          node,
          preferredChildFocusKey: newParams.preferredChildFocusKey,
          focusable: newParams.focusable ?? true,
          isFocusBoundary: newParams.isFocusBoundary ?? false,
          onEnterPress: (d) => {
            if (newParams.playSound !== false && newParams.sound !== 'none') {
              playInteractionSound(newParams.sound ?? 'select');
            }
            newParams.onEnterPress?.(d);
          },
          onEnterRelease: () => {},
          onArrowPress: newParams.onArrowPress ? (dir, d) => newParams.onArrowPress!(dir, d) : () => true,
          onArrowRelease: () => {},
          onFocus: (layout, details) => {
            node.setAttribute('data-focused', 'true');
            markParentFocus(node, true);
            if (newParams.playSound !== false) {
              playInteractionSound('focus');
            }
            newParams.onFocus?.(layout, details);
            node.dispatchEvent(new CustomEvent('sn-focus', { bubbles: true, detail: { layout, details } }));
          },
          onBlur: (layout, details) => {
            node.removeAttribute('data-focused');
            markParentFocus(node, false);
            newParams.onBlur?.(layout, details);
            node.dispatchEvent(new CustomEvent('sn-blur', { bubbles: true, detail: { layout, details } }));
          },
          // Antes faltaban: tras el primer update() el core perdía estos
          // callbacks (data-focused-child y el estado de foco de Svelte).
          onUpdateFocus: (focused) => {
            newParams.onUpdateFocus?.(focused);
          },
          onUpdateHasFocusedChild: (hasFocusedChild) => {
            if (hasFocusedChild) {
              node.setAttribute('data-focused-child', 'true');
            } else {
              node.removeAttribute('data-focused-child');
            }
            newParams.onUpdateHasFocusedChild?.(hasFocusedChild);
          },
        });
      }
    },
    destroy() {
      // removeFocusable solo invoca onUpdateFocus(false): hay que limpiar
      // el atributo y la marca del padre o queda foco fantasma en el DOM.
      node.removeAttribute('data-focused');
      markParentFocus(node, false);
      SpatialNavigation.removeFocusable({ focusKey: currentFocusKey });
    },
  };
}
