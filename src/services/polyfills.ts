// NOTE: `core-js/stable` was removed intentionally.
// `compat.ts` gates the whole app to Chrome >= 80, which natively supports
// every ES2015+ feature core-js would polyfill (Promise, Map, Set, Symbol,
// Object.assign, padStart, flatMap, fromEntries, fetch, AbortController...).
// Shipping the full core-js bundle was ~100KB+ of pure dead weight on TV
// WebViews and delayed first paint. Only the few genuinely-missing APIs are
// polyfilled below, each feature-detected so they are no-ops on modern TVs.
// Imports condicionales: compat.ts exige Chrome >= 80, que trae fetch,
// AbortController y ResizeObserver nativos. Importarlas estáticamente
// metía ~28 KB en el bundle inicial de TODAS las TVs para no usarlas
// nunca. Solo se descargan (chunk aparte) donde realmente faltan.
if (typeof fetch === 'undefined' || typeof window.Response === 'undefined') {
  void import('whatwg-fetch');
}
if (typeof AbortController === 'undefined') {
  void import('abortcontroller-polyfill/dist/abortcontroller-polyfill-only');
}

type IdleDeadline = {
  didTimeout: boolean;
  timeRemaining: () => number;
};

type IdleCallbackHandle = number;
type IdleCallback = (deadline: IdleDeadline) => void;

type WindowWithCompat = Window &
  typeof globalThis & {
    requestIdleCallback?: (callback: IdleCallback, options?: { timeout?: number }) => IdleCallbackHandle;
    cancelIdleCallback?: (handle: IdleCallbackHandle) => void;
  };

const compatWindow = window as WindowWithCompat;

if (!AbortSignal.timeout) {
  AbortSignal.timeout = (milliseconds: number) => {
    const controller = new AbortController();
    const timeoutError = typeof DOMException === 'function'
      ? new DOMException('The operation timed out.', 'TimeoutError')
      : Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' });

    setTimeout(() => {
      controller.abort(timeoutError);
    }, milliseconds);

    return controller.signal;
  };
}

if (!compatWindow.queueMicrotask) {
  compatWindow.queueMicrotask = (callback) => {
    Promise.resolve()
      .then(callback)
      .catch((error) => setTimeout(() => {
        throw error;
      }, 0));
  };
}

if (!compatWindow.requestIdleCallback) {
  compatWindow.requestIdleCallback = (callback) => {
    const start = Date.now();
    return window.setTimeout(() => {
      callback({
        didTimeout: false,
        timeRemaining: () => Math.max(0, 50 - (Date.now() - start)),
      });
    }, 1);
  };
}

if (!compatWindow.cancelIdleCallback) {
  compatWindow.cancelIdleCallback = (handle) => window.clearTimeout(handle);
}

if (!compatWindow.ResizeObserver) {
  void import('resize-observer-polyfill').then((mod) => {
    compatWindow.ResizeObserver = mod.default as unknown as typeof ResizeObserver;
  }).catch(() => { /* degradar en silencio */ });
}

function detectFlexGap() {
  const flex = document.createElement('div');
  flex.style.display = 'flex';
  flex.style.flexDirection = 'column';
  flex.style.rowGap = '1px';

  const childA = document.createElement('div');
  const childB = document.createElement('div');
  childA.style.height = '1px';
  childB.style.height = '1px';
  flex.appendChild(childA);
  flex.appendChild(childB);

  document.body.appendChild(flex);
  const supported = flex.scrollHeight === 3;
  document.body.removeChild(flex);

  document.documentElement.classList.toggle('no-flex-gap', !supported);
}

if (document.body) {
  detectFlexGap();
} else {
  document.addEventListener('DOMContentLoaded', detectFlexGap, { once: true });
}
