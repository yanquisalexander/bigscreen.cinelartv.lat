export interface CardBadge {
  label: string;
  icon?: string;
  color?: string | null;
  key?: string;
  badgeType?: string;
}

/** Normaliza el `content_badge` del API (campo libre en ContentItem). */
export function getCardBadge(item: unknown): CardBadge | null {
  if (typeof item !== 'object' || item === null) return null;
  const raw = (item as Record<string, unknown>).content_badge;
  if (typeof raw !== 'object' || raw === null) return null;

  const badge = raw as Record<string, unknown>;
  const label = typeof badge.label === 'string' ? badge.label.trim() : '';
  if (!label) return null;

  return {
    label,
    icon: typeof badge.icon === 'string' ? badge.icon : undefined,
    color: typeof badge.color === 'string' && badge.color ? badge.color : null,
    key: typeof badge.key === 'string' ? badge.key : undefined,
    badgeType: typeof badge.badge_type === 'string' ? badge.badge_type : undefined,
  };
}
