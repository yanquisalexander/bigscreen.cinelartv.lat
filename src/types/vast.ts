export interface VastMediaFile {
  url: string;
  type: string;
  width: number;
  height: number;
  bitrate: number;
  /** Atributo `codec` del VAST (avc1, hvc1, vp9...). Se usa para probar soporte real. */
  codec?: string;
  /** progressive | streaming. */
  delivery?: string;
  minBitrate?: number;
  maxBitrate?: number;
}

export interface VastAd {
  id?: string;
  system?: string;
  title?: string;
  advertiser?: string;
  description?: string;
  /** Headline de AdParameters/CompanionBannerData (copy promocional del creativo). */
  headline?: string;
  /** CTABrandname de AdParameters. */
  ctaText?: string;
  iconUrl?: string;
  impressionUrls: string[];
  clickThroughUrl?: string;
  clickTrackingUrls: string[];
  mediaFiles: VastMediaFile[];
  duration: number;
  skipOffset: number;
  errorUrls: string[];
  trackingEvents: { event: string; url: string }[];
}

export type AdBreakType = 'preroll' | 'midroll' | 'postroll';

export interface AdBreak {
  type: AdBreakType;
  timeOffset?: number;
  tagUrl: string;
}

export interface AdConfig {
  prerollTag: string;
  postrollTag: string;
  midrollInterval: number;
  midrollTag: string;
  maxWrapperDepth: number;
  skipOffset: number;
}
