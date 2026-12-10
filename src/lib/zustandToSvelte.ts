/**
 * Adapts a Zustand store to a Svelte-compatible readable store.
 *
 * Zustand stores have `.subscribe(listener)` but with a different signature
 * from Svelte stores. Svelte stores require:
 *   - `subscribe(run: (value: T) => void): () => void`
 *
 * This adapter bridges the gap, allowing `$zustandStore` syntax in Svelte templates.
 *
 * Usage:
 *   import { useAuthStore } from '@/stores/authStore';
 *   import { zustandToSvelte } from '@/lib/zustandToSvelte';
 *   const authStore = zustandToSvelte(useAuthStore);
 *   // Now use $authStore in the template
 *
 * Sin selector, los `set()` con valores idénticos (p. ej. fijar el mismo
 * backdropUrl en cada foco) notificaban a todos los subscriptores y
 * disparaban efectos/timers. Ahora se suprime la notificación cuando el
 * estado es superficialmente igual al anterior, y se puede pasar un
 * selector + igualdad para suscribirse solo a una porción del estado:
 *
 *   const tokens = zustandToSvelte(useAuthStore, (s) => s.tokens);
 */

import type { StoreApi } from 'zustand';
import type { Readable } from 'svelte/store';

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  const recordA = a as Record<string, unknown>;
  const recordB = b as Record<string, unknown>;
  return keysA.every((key) => Object.is(recordA[key], recordB[key]));
}

export function zustandToSvelte<T>(store: StoreApi<T>): Readable<T>;
export function zustandToSvelte<T, S>(
  store: StoreApi<T>,
  selector: (state: T) => S,
  equalityFn?: (a: S, b: S) => boolean,
): Readable<S>;
export function zustandToSvelte<T, S>(
  store: StoreApi<T>,
  selector?: (state: T) => S,
  equalityFn?: (a: S, b: S) => boolean,
): Readable<S> {
  const select = (selector ?? ((state: T) => state as unknown as S)) as (state: T) => S;
  return {
    subscribe(run: (value: S) => void) {
      let prev = select(store.getState());
      // Call immediately with current state (Svelte requires this)
      run(prev);
      // Subscribe to future changes, skipping no-op sets.
      return store.subscribe((state) => {
        const next = select(state);
        const equal = equalityFn
          ? equalityFn(prev, next)
          : selector
            ? Object.is(prev, next)
            : shallowEqual(prev, next);
        if (equal) return;
        prev = next;
        run(next);
      });
    },
  };
}
