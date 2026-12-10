import { getApiConfig } from '@/api/config';
import { authStore } from '@/stores/authStore';
import { getRuntimeConfig } from '@/runtime';
import type { AnalyticsEvent } from './types';

/**
 * Mirrors the existing analytics events into CinelarTV's profile-event stream,
 * which feeds the per-profile taste model used for recommendations.
 *
 * This provider is independent of GA4: it works even when VITE_GA_ID is unset.
 * Everything is best-effort — telemetry must never affect playback or UI.
 */

interface PersonalizationEvent {
  event_type: string;
  client_event_id: string;
  occurred_at: string;
  content_id?: string | null;
  episode_id?: string | null;
  properties: Record<string, string | number>;
}

const ENDPOINT = '/events/batch.json';
// 200: el home emite ~200 impresiones al cargar; con 50 salían 4 POSTs
// simultáneos compitiendo con getExplore(). El flush por timer (5 s) y
// pagehide/visibilitychange siguen cubriendo el resto.
const MAX_QUEUE = 200;
const FLUSH_INTERVAL_MS = 5000;

let queue: PersonalizationEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let initialized = false;

function eventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

function asString(value: unknown): string | undefined {
  if (value == null) return undefined;
  const text = String(value).trim();
  return text || undefined;
}

function asNumber(value: unknown): number | undefined {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function deviceFamily(): string {
  try {
    return getRuntimeConfig().device.family;
  } catch {
    return 'unknown';
  }
}

function mapEvent(event: AnalyticsEvent): PersonalizationEvent | null {
  const params = (event.params ?? {}) as Record<string, unknown>;
  const contentId = asString(params.content_id);
  const episodeId = asString(params.episode_id);
  const base = {
    client_event_id: eventId(),
    occurred_at: new Date().toISOString(),
    content_id: contentId ?? null,
    episode_id: episodeId ?? null,
  };

  const withProperties = (
    eventType: string,
    properties: Record<string, string | number>,
  ): PersonalizationEvent => ({ ...base, event_type: eventType, properties });

  switch (event.event) {
    case 'play_intent':
      return contentId ? withProperties('content_click', {
        source: asString(params.source) ?? 'bigscreen',
      }) : null;

    case 'playback_start':
      return contentId ? withProperties('play_start', {
        source: asString(params.source) ?? 'detail',
        device_type: deviceFamily(),
      }) : null;

    case 'playback_pause':
      return contentId ? withProperties('pause', {
        position_from: asNumber(params.position_s) ?? 0,
      }) : null;

    case 'playback_resume':
      return contentId ? withProperties('resume', {
        position_from: asNumber(params.position_s) ?? 0,
      }) : null;

    case 'playback_seek':
      return contentId ? withProperties('seek', {
        position_from: asNumber(params.from_s) ?? 0,
        position_to: asNumber(params.to_s) ?? 0,
      }) : null;

    case 'playback_complete':
      return contentId ? withProperties('complete', {
        seconds: asNumber(params.duration_s) ?? 0,
      }) : null;

    case 'playback_exit': {
      if (!contentId) return null;
      const watchedPct = asNumber(params.watched_pct) ?? 0;
      if (params.reason === 'ended' || watchedPct >= 90) {
        return withProperties('complete', {});
      }
      if (watchedPct < 10) {
        return withProperties('abandon', {});
      }
      return null;
    }

    case 'content_impression':
      return contentId ? withProperties('impression', {
        section: asString(params.row_id) ?? 'bigscreen',
        position: asNumber(params.row_position) ?? 0,
      }) : null;

    case 'content_select':
      return contentId ? withProperties('content_click', {
        section: asString(params.source) ?? 'bigscreen',
        position: asNumber(params.row_position) ?? 0,
      }) : null;

    case 'search_submit': {
      const query = asString(params.query);
      return query ? withProperties('search', { query }) : null;
    }

    case 'search_result_select':
      return contentId ? withProperties('search_click', {
        query: asString(params.query) ?? '',
        section: 'search',
        position: asNumber(params.position) ?? 0,
      }) : null;

    case 'continue_watching_select':
      return contentId ? withProperties('resume', {
        position_from: asNumber(params.resume_position_s) ?? 0,
      }) : null;

    default:
      return null;
  }
}

export function initPersonalization(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('pagehide', () => flushPersonalization(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPersonalization(true);
  });
}

export function enqueuePersonalization(event: AnalyticsEvent): void {
  const mapped = mapEvent(event);
  if (!mapped) return;

  queue.push(mapped);
  if (queue.length >= MAX_QUEUE) flushPersonalization();
  else if (flushTimer === null) {
    flushTimer = setTimeout(() => flushPersonalization(), FLUSH_INTERVAL_MS);
  }
}

export function flushPersonalization(keepalive = false): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queue.length === 0) return;

  const accessToken = authStore.getState().getAccessToken();
  if (!accessToken) {
    queue = [];
    return;
  }

  const events = queue;
  queue = [];

  const { CLIENT_ENDPOINT } = getApiConfig();
  fetch(`${CLIENT_ENDPOINT}${ENDPOINT}`, {
    method: 'POST',
    credentials: 'omit',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ events }),
    keepalive,
  }).catch(() => { /* best effort */ });
}

export default { initPersonalization, enqueuePersonalization, flushPersonalization };
