import type { VastAd, VastMediaFile } from '@/types/vast';
import { getCachedIp } from '@/services/ip-info';
import { getRuntimeConfig } from '@/runtime';

const MAX_WRAPPER_DEPTH = 5;
const MAX_RETRIES = 2;

type PlaceholderFn = () => string;
type VastAdInternal = VastAd & { _wrapperUrl?: string };

// ─── Safe env ────────────────────────────────────────────────────────────────
const safeWin = () => {
  try { return typeof window !== 'undefined' ? window : undefined; } catch { return undefined; }
};
const safeDoc = () => {
  try { return typeof document !== 'undefined' ? document : undefined; } catch { return undefined; }
};
const safeNav = () => {
  try { return typeof navigator !== 'undefined' ? navigator : undefined; } catch { return undefined; }
};

function getCachedIpSafe(): string {
  try {
    const ip = getCachedIp?.();
    if (!ip || ip === 'undefined' || ip === 'null') return '';
    return encodeURIComponent(String(ip));
  } catch { return ''; }
}

// ─── Placeholder registry ────────────────────────────────────────────────────
const PLACEHOLDERS: Record<string, PlaceholderFn> = {
  DESCRIPTION_URL: () => { try { return encodeURIComponent(safeWin()?.location.href ?? ''); } catch { return ''; } },
  PAGE_URL: () => { try { return encodeURIComponent(safeWin()?.location.href ?? ''); } catch { return ''; } },
  DOMAIN: () => { try { return encodeURIComponent(safeWin()?.location.hostname ?? ''); } catch { return ''; } },
  REFERRER: () => { try { return encodeURIComponent(safeDoc()?.referrer ?? ''); } catch { return ''; } },
  APP_NAME: () => encodeURIComponent('CineLar'),
  PLAYER_WIDTH: () => String(safeWin()?.innerWidth || 1280),
  PLAYER_HEIGHT: () => String(safeWin()?.innerHeight || 720),
  WIDTH: () => String(safeWin()?.innerWidth || 1280),
  HEIGHT: () => String(safeWin()?.innerHeight || 720),
  USER_AGENT: () => { try { return encodeURIComponent(safeNav()?.userAgent ?? ''); } catch { return ''; } },
  DEVICEUA: () => { try { return encodeURIComponent(safeNav()?.userAgent ?? ''); } catch { return ''; } },
  UA: () => { try { return encodeURIComponent(safeNav()?.userAgent ?? ''); } catch { return ''; } },
  LANGUAGE: () => { try { return encodeURIComponent(safeNav()?.language || 'es'); } catch { return 'es'; } },
  IP: () => getCachedIpSafe(),
  DEVICEIP: () => getCachedIpSafe(),
  CLIENT_IP: () => getCachedIpSafe(),
};

export function registerPlaceholder(key: string, fn: PlaceholderFn): void {
  PLACEHOLDERS[key.toUpperCase()] = fn;
}

/** Unificado: 1 cachebuster por request, maneja ERRORCODE */
function resolveUrl(rawUrl: string, errorCode?: string): string {
  if (!rawUrl) return rawUrl;
  const cacheBuster = String(Math.floor(Math.random() * 1e10));
  const ts = String(Date.now());

  return rawUrl.replace(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g, (match, key: string) => {
    const upper = key.toUpperCase();
    if (['CACHEBUSTER', 'CACHE_BUSTER', 'CB'].includes(upper)) return cacheBuster;
    if (['TIMESTAMP', 'TIMESTAMP_ISO'].includes(upper)) return ts;
    if (upper === 'ERRORCODE') return errorCode != null ? String(errorCode) : '';
    if (upper === 'TIMESTAMP' || key === 'timestamp') return ts; // compat

    const fn = PLACEHOLDERS[upper] ?? PLACEHOLDERS[key];
    if (fn) {
      try {
        const v = fn();
        if (v == null || v === 'undefined' || v === 'null') return '';
        return v;
      } catch { return ''; }
    }
    return match; // macro desconocida se preserva
  });
}

// Mantener compatibilidad con nombre viejo
export const resolveTagUrl = resolveUrl;

// ─── XML helpers ─────────────────────────────────────────────────────────────
function parseDuration(dur: string): number {
  if (!dur) return 0;
  const clean = dur.trim();
  if (!clean || clean.endsWith('%')) return 0;
  const parts = clean.split(':').map(p => parseFloat(p));
  if (parts.some(isNaN)) return parseFloat(clean) || 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function parseSkipOffset(raw: string | null | undefined, duration: number): number {
  if (!raw) return -1;
  const s = raw.trim();
  if (!s) return -1;
  if (s.endsWith('%')) {
    const p = parseFloat(s);
    if (isNaN(p) || duration <= 0) return -1;
    return (p / 100) * duration;
  }
  if (s.toLowerCase().endsWith('s')) {
    const sec = parseFloat(s);
    return !isNaN(sec) && sec > 0 ? sec : -1;
  }
  const sec = parseDuration(s);
  return sec > 0 ? sec : -1;
}

function getAttr(node: Element | null, name: string): string {
  return node?.getAttribute(name) ?? '';
}

function getFirstText(parent: Element | null, tag: string): string {
  if (!parent) return '';
  const el = parent.getElementsByTagName(tag)[0];
  return el?.textContent?.trim() ?? '';
}

function getAllTexts(parent: Element | null, tag: string): string[] {
  if (!parent) return [];
  return Array.from(parent.getElementsByTagName(tag))
    .map(n => n.textContent?.trim())
    .filter((v): v is string => Boolean(v));
}

function parseIconUrl(scope: Element): string | undefined {
  const iconNodes = scope.getElementsByTagName('Icon');
  for (let i = 0; i < iconNodes.length; i++) {
    const staticRes = iconNodes[i].getElementsByTagName('StaticResource')[0];
    const url = staticRes?.textContent?.trim();
    if (url) return url;
  }
  return undefined;
}

/** Muchos servidores (p. ej. AdColony/Rejiju) envían el logo como Companion
    en vez de como Icon IAB. Sin esto el avatar cae a la letra inicial. */
function parseCompanionIcon(scope: Element): string | undefined {
  const companions = scope.getElementsByTagName('Companion');
  for (let i = 0; i < companions.length; i++) {
    const res = companions[i].getElementsByTagName('StaticResource')[0];
    const url = res?.textContent?.trim();
    if (!url) continue;
    const creativeType = (res?.getAttribute('creativeType') || '').toLowerCase();
    if (!creativeType.startsWith('image/') && !/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url)) continue;
    return url;
  }
  return undefined;
}

function parseCompanionClickThrough(scope: Element): string | undefined {
  const nodes = scope.getElementsByTagName('CompanionClickThrough');
  return nodes[0]?.textContent?.trim() || undefined;
}

/** AdParameters suele traer <CompanionBannerData> con el copy real del anuncio
    (Headline / CTABrandname). Se lee de forma tolerante: con/sin xmlEncoded. */
function parseAdParameters(scope: Element): { headline?: string; ctaText?: string } {
  const raw = scope.getElementsByTagName('AdParameters')[0]?.textContent?.trim();
  if (!raw) return {};
  try {
    // La declaración XML dentro de CDATA no puede llevar texto delante.
    const clean = raw.replace(/^\s*<\?xml[^>]*\?>\s*/i, '');
    const doc = new DOMParser().parseFromString(`<adparams>${clean}</adparams>`, 'text/xml');
    if (doc.querySelector('parsererror')) return {};
    return {
      headline: doc.getElementsByTagName('Headline')[0]?.textContent?.trim() || undefined,
      ctaText: doc.getElementsByTagName('CTABrandname')[0]?.textContent?.trim() || undefined,
    };
  } catch {
    return {};
  }
}

function parseMediaFiles(linearEl: Element): VastMediaFile[] {
  const files: VastMediaFile[] = [];
  const nodes = linearEl.getElementsByTagName('MediaFile');
  for (let i = 0; i < nodes.length; i++) {
    const mf = nodes[i];
    const type = getAttr(mf, 'type').toLowerCase();
    // Progressive (mp4/webm) y HLS nativo. Se descarta VPAID/no-video.
    const isVideo = type.startsWith('video/') || type === 'application/vnd.apple.mpegurl';
    if (!isVideo) continue;
    const url = mf.textContent?.trim();
    if (!url) continue;
    files.push({
      url,
      type,
      width: parseInt(getAttr(mf, 'width') || '0', 10) || 0,
      height: parseInt(getAttr(mf, 'height') || '0', 10) || 0,
      bitrate: parseInt(getAttr(mf, 'bitrate') || '0', 10) || 0,
      minBitrate: parseInt(getAttr(mf, 'minBitrate') || '0', 10) || 0,
      maxBitrate: parseInt(getAttr(mf, 'maxBitrate') || '0', 10) || 0,
      codec: getAttr(mf, 'codec') || undefined,
      delivery: getAttr(mf, 'delivery') || undefined,
    });
  }
  return files;
}

function parseTrackingEvents(scope: Element): { event: string; url: string }[] {
  const events: { event: string; url: string }[] = [];
  const nodes = scope.getElementsByTagName('Tracking');
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const event = getAttr(node, 'event');
    const url = node.textContent?.trim();
    if (event && url) events.push({ event, url });
  }
  return events;
}

// ─── Selección inteligente de media ──────────────────────────────────────────
const HLS_MIME = 'application/vnd.apple.mpegurl';

/** Extensiones de codec aceptadas por canPlayType() a partir del `codec` del VAST. */
function codecProbes(codec?: string): string[] {
  if (!codec) return [];
  const c = codec.toLowerCase();
  if (/^(avc1|avc|h264)$/.test(c)) return ['avc1.42E01E', 'avc1.4D401E', 'avc1.64001F', 'avc1'];
  if (/^(hevc|hvc1|hev1)$/.test(c)) return ['hvc1.1.6.L93.B0', 'hev1.1.6.L93.B0'];
  if (c === 'vp9') return ['vp09.00.10.08'];
  if (c === 'vp8') return ['vp8'];
  if (c === 'av01') return ['av01.0.04M.08'];
  return [codec];
}

/** Los servidores de ads a veces etiquetan como HLS una URL plantilla .mp4.
    Sólo una lista m3u8 real puede pasarle al <video> nativo. */
function looksLikeRealHls(url: string): boolean {
  return /\.m3u8(\?|$)|format=m3u8|[?&][^=]*=m3u8/i.test(url);
}

function isPlayable(file: VastMediaFile, video?: HTMLVideoElement): boolean {
  const mime = file.type.toLowerCase();
  if (!video || typeof video.canPlayType !== 'function') {
    return mime.startsWith('video/'); // sin elemento: fallback seguro, nunca HLS a ciegas
  }
  if (mime === HLS_MIME) {
    return !!video.canPlayType(mime) && looksLikeRealHls(file.url);
  }
  if (!mime.startsWith('video/')) return false;
  if (video.canPlayType(mime)) return true;
  return codecProbes(file.codec).some(c => !!video.canPlayType(`${mime}; codecs="${c}"`));
}

function isConstrainedNetwork(): boolean {
  try {
    const nav = safeNav() as (Navigator & { connection?: any; mozConnection?: any }) | undefined;
    const c = nav?.connection ?? nav?.mozConnection;
    if (!c) return false;
    return /2g/.test(String(c.effectiveType ?? '')) ||
      (typeof c.downlink === 'number' && c.downlink < 1.5);
  } catch {
    return false;
  }
}

/** Objetivo en píxeles físicos: tamaño real del player, DPR limitado a 2
    y escala según el tier de calidad del dispositivo (LITE decodea menos). */
function targetResolution(video?: HTMLVideoElement, playerW?: number, playerH?: number) {
  const win = safeWin();
  const cssW = playerW || video?.clientWidth || win?.innerWidth || 1280;
  const cssH = playerH || video?.clientHeight || win?.innerHeight || 720;
  const dpr = Math.min(win?.devicePixelRatio || 1, 2);
  let scale = 0.9;
  try {
    const q = getRuntimeConfig().appQuality;
    if (q === 'LITE') scale = 0.7;
    else if (q === 'FULL_ANIMATION') scale = 1;
  } catch { /* runtime no inicializado */ }
  return {
    width: Math.max(1, Math.round(cssW * dpr * scale)),
    height: Math.max(1, Math.round(cssH * dpr * scale)),
  };
}

/** En LITE el decoder de la TV es el cuello de botella: ~430x360 es el
    techo razonable para un anuncio. En STANDARD/FULL no hay límite. */
function decodeCapPixels(): number {
  try {
    return getRuntimeConfig().appQuality === 'LITE' ? 430 * 360 : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** Penaliza upscale (borroso), sobre-decode (innecesario) y distinta proporción. */
function fitScore(
  file: VastMediaFile,
  target: { width: number; height: number },
  constrained: boolean,
  decodeCap: number,
): number {
  const w = file.width || 0;
  const h = file.height || 0;
  if (!w || !h) return 1000;
  const fill = Math.min(w / target.width, h / target.height);
  const upscale = fill < 1 ? (1 - fill) * 1200 : 0;
  const oversize = fill > 1.12 ? (fill - 1.12) * 250 : 0;
  const aspect = Math.abs(w / h - target.width / target.height) * 100;
  // Coste de decode: en LITE castiga rendimientos por encima del techo.
  const decodeCost = decodeCap === Number.POSITIVE_INFINITY ? 0 : Math.max(0, (w * h) / decodeCap - 1) * 300;
  const bandwidth = constrained
    ? (file.bitrate || 0) * 1.5
    : -(file.bitrate || 0) * 0.05; // a igual encaje, el más nítido
  const adaptive = file.delivery === 'streaming' ? -25 : 0;
  return upscale + oversize + aspect + decodeCost + bandwidth + adaptive;
}

function parseVastXml(xmlText: string): { ads: VastAdInternal[]; topErrorUrls: string[] } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');

  if (doc.querySelector('parsererror')) {
    return { ads: [], topErrorUrls: [] };
  }

  const topErrorUrls = Array.from(doc.querySelectorAll('VAST > Error'))
    .map(n => n.textContent?.trim())
    .filter((v): v is string => Boolean(v));

  const adNodes = Array.from(doc.getElementsByTagName('Ad'));
  const ads: VastAdInternal[] = [];

  for (const adNode of adNodes) {
    const id = getAttr(adNode, 'id');
    const inline = adNode.querySelector('InLine');
    const wrapper = adNode.querySelector('Wrapper');

    const perAdErrors = getAllTexts(adNode, 'Error');

    if (inline) {
      const adParams = parseAdParameters(inline);
      const system = getFirstText(inline, 'AdSystem');
      const title = getFirstText(inline, 'AdTitle');
      const advertiser = getFirstText(inline, 'Advertiser');
      const description = getFirstText(inline, 'Description') || adParams.headline;
      const iconUrl = parseIconUrl(inline) || parseCompanionIcon(inline);
      const impressionUrls = Array.from(inline.getElementsByTagName('Impression'))
        .map(n => n.textContent?.trim())
        .filter((v): v is string => Boolean(v));

      let mediaFiles: VastMediaFile[] = [];
      let duration = 0;
      let skipOffset = -1;
      let clickThroughUrl: string | undefined;
      let clickTrackingUrls: string[] = [];
      let trackingEvents: { event: string; url: string }[] = [];

      const creatives = inline.getElementsByTagName('Creative');
      for (let c = 0; c < creatives.length; c++) {
        const linear = creatives[c].querySelector('Linear');
        if (!linear) continue;

        if (mediaFiles.length === 0) {
          const durStr = getFirstText(linear, 'Duration');
          duration = parseDuration(durStr);
          const rawSkip = linear.getAttribute('skipoffset') || linear.getAttribute('skipOffset') || linear.getAttribute('skip-offset');
          skipOffset = parseSkipOffset(rawSkip, duration);
          mediaFiles = parseMediaFiles(linear);
          // VAST estándar usa <VideoClicks><ClickThrough>, no <VideoClickThrough>.
          // Aceptamos ambos nombres por si el tag del servidor varía.
          const ct =
            getFirstText(linear, 'ClickThrough') ||
            getFirstText(linear, 'VideoClickThrough') ||
            getFirstText(linear, 'ClickThroughUrl') ||
            parseCompanionClickThrough(inline);
          if (ct) clickThroughUrl = ct;
          clickTrackingUrls = getAllTexts(linear, 'ClickTracking');
        }
        trackingEvents.push(...parseTrackingEvents(linear));
      }

      ads.push({
        id,
        system,
        title,
        advertiser,
        description,
        headline: adParams.headline,
        ctaText: adParams.ctaText,
        iconUrl,
        impressionUrls,
        clickThroughUrl,
        clickTrackingUrls,
        mediaFiles,
        duration,
        skipOffset,
        errorUrls: perAdErrors.length ? perAdErrors : topErrorUrls,
        trackingEvents,
      });
    } else if (wrapper) {
      const wrapperAdTagUri = getFirstText(wrapper, 'VASTAdTagURI');
      if (!wrapperAdTagUri) continue;

      const wrapperImpressions = getAllTexts(wrapper, 'Impression');
      const wrapperTracking = parseTrackingEvents(wrapper);
      const wrapperClickTracking = getAllTexts(wrapper, 'ClickTracking');
      const wrapperParams = parseAdParameters(wrapper);
      const advertiser = getFirstText(wrapper, 'Advertiser');
      const description = getFirstText(wrapper, 'Description') || wrapperParams.headline;
      const iconUrl = parseIconUrl(wrapper) || parseCompanionIcon(wrapper);

      ads.push({
        id,
        system: getFirstText(wrapper, 'AdSystem'),
        title: getFirstText(wrapper, 'AdTitle'),
        advertiser,
        description,
        headline: wrapperParams.headline,
        ctaText: wrapperParams.ctaText,
        iconUrl,
        impressionUrls: wrapperImpressions,
        clickThroughUrl: getFirstText(wrapper, 'ClickThrough') || parseCompanionClickThrough(wrapper) || undefined,
        clickTrackingUrls: wrapperClickTracking,
        mediaFiles: [],
        duration: 0,
        skipOffset: -1,
        errorUrls: perAdErrors.length ? perAdErrors : topErrorUrls,
        trackingEvents: wrapperTracking,
        _wrapperUrl: wrapperAdTagUri,
      } as VastAdInternal);
    }
  }

  return { ads, topErrorUrls };
}

// ─── Tracking ────────────────────────────────────────────────────────────────
const activePixels = new Set<HTMLImageElement>();

function fireSingleUrl(rawUrl: string, retriesLeft = MAX_RETRIES, errorCode?: string): void {
  if (!rawUrl) return;
  const resolved = resolveUrl(rawUrl, errorCode);
  if (!resolved) return;

  try {
    const img = new Image();
    activePixels.add(img);
    const cleanup = () => activePixels.delete(img);
    img.onload = cleanup;
    img.onerror = () => {
      cleanup();
      if (retriesLeft > 0) {
        const delay = 1000 * (MAX_RETRIES - retriesLeft + 1);
        setTimeout(() => fireSingleUrl(rawUrl, retriesLeft - 1, errorCode), delay);
      }
    };
    img.src = resolved;
    setTimeout(cleanup, 6000); // TV WebViews a veces no disparan onload
    return;
  } catch { }

  // Fallback final
  try {
    fetch(resolved, { method: 'GET', mode: 'no-cors', credentials: 'omit', keepalive: true } as any)
      .catch(() => {
        if (retriesLeft > 0) setTimeout(() => fireSingleUrl(rawUrl, retriesLeft - 1, errorCode), 2000);
      });
  } catch { }
}

function fireUrls(urls: string[], errorCode?: string): void {
  for (const u of urls) if (u) fireSingleUrl(u, MAX_RETRIES, errorCode);
}

// ─── Public API ──────────────────────────────────────────────────────────────

export async function fetchVast(
  tagUrl: string,
  depth = 0,
  timeoutMs = 7000,
  visited = new Set<string>(),
): Promise<VastAd | null> {
  if (depth >= MAX_WRAPPER_DEPTH) return null;

  const url = resolveUrl(tagUrl);
  if (visited.has(url)) {
    fireUrls([], '303'); // loop detectado
    return null;
  }
  visited.add(url);

  const fetchStart = Date.now();
  let xmlText: string;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { signal: controller.signal, credentials: 'omit' });
      if (!resp.ok) {
        fireUrls([], '502');
        return null;
      }
      xmlText = await resp.text();
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null; // timeout -> el caller intentará siguiente Ad
  }

  const { ads, topErrorUrls } = parseVastXml(xmlText);
  if (ads.length === 0) {
    fireUrls(topErrorUrls, '100');
    return null;
  }

  // IAB: probar Ads en orden
  for (const ad of ads) {
    if (ad._wrapperUrl) {
      const elapsed = Date.now() - fetchStart;
      const remaining = timeoutMs - elapsed;
      if (remaining <= 500) {
        fireUrls(ad.errorUrls, '301');
        continue;
      }
      const innerAd = await fetchVast(ad._wrapperUrl, depth + 1, remaining, visited);
      if (innerAd) {
        // Merge según spec: wrapper primero
        innerAd.impressionUrls = [...ad.impressionUrls, ...innerAd.impressionUrls];
        innerAd.trackingEvents = [...ad.trackingEvents, ...innerAd.trackingEvents];
        innerAd.errorUrls = [...ad.errorUrls, ...innerAd.errorUrls];
        innerAd.clickTrackingUrls = [...(ad.clickTrackingUrls ?? []), ...(innerAd.clickTrackingUrls ?? [])];
        if (ad.clickThroughUrl && !innerAd.clickThroughUrl) {
          innerAd.clickThroughUrl = ad.clickThroughUrl;
        }
        if (!innerAd.title && ad.title) innerAd.title = ad.title;
        if (!innerAd.advertiser && ad.advertiser) innerAd.advertiser = ad.advertiser;
        if (!innerAd.description && ad.description) innerAd.description = ad.description;
        if (!innerAd.headline && ad.headline) innerAd.headline = ad.headline;
        if (!innerAd.ctaText && ad.ctaText) innerAd.ctaText = ad.ctaText;
        if (!innerAd.iconUrl && ad.iconUrl) innerAd.iconUrl = ad.iconUrl;
        if (innerAd.skipOffset <= 0 && ad.skipOffset > 0) innerAd.skipOffset = ad.skipOffset;
        return innerAd;
      }
      // wrapper falló, sigue al siguiente Ad hermano
      continue;
    }

    if (ad.mediaFiles && ad.mediaFiles.length > 0) {
      return ad;
    }
  }

  // Ningún Ad válido
  const allErrors = ads.flatMap(a => a.errorUrls);
  fireUrls(allErrors.length ? allErrors : topErrorUrls, '405');
  return null;
}

/** Candidatos ordenados de mejor a peor para el dispositivo actual.
    Se exponen todos para poder reintentar si el primero falla al decodificar. */
export function selectMediaFiles(
  ad: VastAd,
  playerWidth?: number,
  playerHeight?: number,
  video?: HTMLVideoElement,
): VastMediaFile[] {
  const all = ad?.mediaFiles ?? [];
  if (!all.length) return [];

  const playable = all.filter(f => f.url && isPlayable(f, video));
  // Si el WebView reporta soporte raro, no nos quedamos sin anuncio: probamos
  // los progressive igualmente antes de abortar el break.
  const candidates = playable.length ? playable : all.filter(f => f.url && f.type.startsWith('video/'));
  if (!candidates.length) return [];

  const target = targetResolution(video, playerWidth, playerHeight);
  const constrained = isConstrainedNetwork();
  const decodeCap = decodeCapPixels();
  return candidates.sort((a, b) => {
    const diff = fitScore(a, target, constrained, decodeCap) - fitScore(b, target, constrained, decodeCap);
    if (Math.abs(diff) > 0.5) return diff;
    return constrained
      ? (a.bitrate || 0) - (b.bitrate || 0)
      : (b.bitrate || 0) - (a.bitrate || 0);
  });
}

export function selectMediaFile(
  ad: VastAd,
  playerWidth?: number,
  playerHeight?: number,
  video?: HTMLVideoElement,
): VastMediaFile | null {
  return selectMediaFiles(ad, playerWidth, playerHeight, video)[0] ?? null;
}

export function trackImpression(ad: VastAd): void {
  fireUrls(ad.impressionUrls);
}

export function trackEvent(ad: VastAd, eventName: string): void {
  const urls = ad.trackingEvents.filter(t => t.event === eventName).map(t => t.url);
  // NO fallback fraudulento. Si no hay cuartiles, no se dispara nada.
  fireUrls(urls);
}

export function trackClick(ad: VastAd): void {
  fireUrls(ad.clickTrackingUrls ?? []);
}

export function trackError(ad: VastAd, errorCode = '405'): void {
  fireUrls(ad.errorUrls, errorCode);
}