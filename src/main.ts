import './services/polyfills';
import { mount } from 'svelte';
import './index.css';
import App from './App.svelte';
import { initCtvTools } from './services/ctvTools';
import { initRuntime, getRuntimeConfig } from './runtime';
import { readRuntimeOverrides } from './runtime/overrides';
import { $body } from './lib/dom-selector';
import { authStore, useAuthStore } from '@/stores/authStore';
import { configStore } from '@/stores/configStore';
import { startTokenScheduler } from '@/features/auth/tokenScheduler';
import { initAnalytics, trackAppLaunch, trackAppError } from '@/lib/analytics';
import { initAppNavigation } from '@/services/appNavigation';
import { initTvScale } from '@/services/tvScale';

let stopTvScale = () => {};
if (import.meta.hot) import.meta.hot.dispose(() => stopTvScale());


// ── Initialize stores immediately ───────────────────────────────────────────
void authStore.getState().initialize();
configStore.getState().loadConfig();
startTokenScheduler(useAuthStore);

// ── Runtime & CTV tools ──────────────────────────────────────────────────────
initRuntime({ overrides: readRuntimeOverrides() });
initCtvTools();
initAppNavigation();

// ── Analytics ────────────────────────────────────────────────────────────────
initAnalytics();
trackAppLaunch();

// ── Global error tracking ────────────────────────────────────────────────────
window.addEventListener('unhandledrejection', (e) => {
  trackAppError('unhandled_rejection', String(e.reason?.message ?? e.reason ?? 'Unknown'), e.reason?.stack);
});
window.addEventListener('error', (e) => {
  trackAppError('uncaught_error', e.message ?? 'Unknown', e.error?.stack);
});


// ── Apply quality class to body ──────────────────────────────────────────────
const runtimeConfig = getRuntimeConfig();
const { appQuality } = runtimeConfig;
$body?.classList.add(`app-quality-${appQuality.toLowerCase().replaceAll('_', '-')}`);

// ── Wait for splash animation to finish before mounting Svelte ──────────────
function mountApp() {
  // The splash temporarily scales <html> and restores it before this runs.
  // Take ownership only now, so restoreRoot() cannot overwrite the app scale.
  stopTvScale();
  stopTvScale = initTvScale();
  mount(App, { target: document.getElementById('root')! });
  document.getElementById('loading-screen')?.remove();
  document.getElementById('animation')?.remove();
}

if (document.getElementById('loading-screen')?.style.opacity === '1') {
  mountApp();
} else {
  document.addEventListener('splash:ended', mountApp, { once: true });
}
