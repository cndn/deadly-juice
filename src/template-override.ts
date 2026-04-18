/**
 * Template override shim — reads window.GAME_TEMPLATE (set by the game-studio
 * preview iframe) and returns a URL resolver + string overrides.
 *
 * When window.GAME_TEMPLATE is NOT set (the default — dev, direct browse),
 * every function returns the caller's fallback unchanged.
 */
interface StudioShotFull {
  shotId?: string;
  actId?: string;
  durationSec?: number;
  subjects?: string[];
  setting?: string;
  videoUrl?: string;
  action?: string;
  actingBeat?: string;
  subtitle?: string;
  spokenLine?: string;
  speakerName?: string;
  englishOverlay?: string;
}
interface TemplateOverride {
  baseAssetUrl?: string;
  meta?: { title?: string; format?: string };
  assets?: {
    characters?: Record<string, { url?: string; prompt?: string }>;
    items?: Record<string, { url?: string; prompt?: string }>;
    backgrounds?: Record<string, { url?: string; prompt?: string }>;
    cover?: Record<string, { url?: string; prompt?: string }>;
  };
  shots?: StudioShotFull[];
}

function getOverride(): TemplateOverride | null {
  if (typeof window === 'undefined') return null;
  const t = (window as unknown as { GAME_TEMPLATE?: TemplateOverride }).GAME_TEMPLATE;
  return t && typeof t === 'object' ? t : null;
}

function resolveUrl(baseUrl: string | undefined, relative: string | undefined, fallback: string): string {
  const rel = relative ?? fallback;
  if (/^https?:\/\//i.test(rel)) return rel;
  if (!baseUrl) return rel;
  return `${baseUrl.replace(/\/+$/, '')}${rel.startsWith('/') ? '' : '/'}${rel}`;
}

/** Character image URL — category is `character-nobg`, id is e.g. `apple-dull`. */
export function characterUrl(id: string): string {
  const o = getOverride();
  const entry = o?.assets?.characters?.[id];
  return resolveUrl(o?.baseAssetUrl, entry?.url, `/assets/character-nobg/${id}.png`);
}

/** Item image URL — id is e.g. `lens-glass_shard`. */
export function itemUrl(id: string): string {
  const o = getOverride();
  const entry = o?.assets?.items?.[id];
  return resolveUrl(o?.baseAssetUrl, entry?.url, `/assets/item-nobg/${id}.png`);
}

/** Background image URL — id is e.g. `bg-kitchen`. */
export function backgroundUrl(id: string): string {
  const o = getOverride();
  const entry = o?.assets?.backgrounds?.[id];
  return resolveUrl(o?.baseAssetUrl, entry?.url, `/assets/background/${id}.png`);
}

/** Video URL — shotId is e.g. `s1_arrival`. File is e.g. `s1_arrival.mp4`. */
export function videoUrl(shotId: string, fileFallback: string): string {
  const o = getOverride();
  const entry = o?.shots?.find((s) => s.shotId === shotId);
  return resolveUrl(o?.baseAssetUrl, entry?.videoUrl, `/videos/${fileFallback}`);
}

/** Look up a shot's overlay/subtitle/spokenLine from the template (fallbacks to original). */
export function shotOverride(shotId: string): { subtitle?: string; spokenLine?: string; englishOverlay?: string } | null {
  const o = getOverride();
  const entry = o?.shots?.find((s) => s.shotId === shotId);
  if (!entry) return null;
  const out: { subtitle?: string; spokenLine?: string; englishOverlay?: string } = {};
  if (entry.subtitle !== undefined) out.subtitle = entry.subtitle;
  if (entry.spokenLine !== undefined) out.spokenLine = entry.spokenLine;
  if (entry.englishOverlay !== undefined) out.englishOverlay = entry.englishOverlay;
  return out;
}

/** Game title override (from meta.title). */
export function titleOverride(fallback: string): string {
  const o = getOverride();
  return o?.meta?.title ?? fallback;
}

// ── Studio mode (game-studio iframe) ────────────────────────────────────────

export interface StudioShot {
  shotId: string;
  actId: string;
  durationSec: number;
  subjects: string[];
  setting: string;
  englishOverlay: string;
  action?: string;
  actingBeat?: string;
  subtitle?: string;
  spokenLine?: string;
  speakerName?: string;
}

/**
 * True when a GAME_TEMPLATE is injected (the engine is running inside the
 * game-studio preview iframe). In studio mode we render shot cards from the
 * template's `shots[]` data instead of playing the pre-baked fruit videos —
 * so a remixed prompt about Mars or Manhattan doesn't show fruit characters
 * reading Chinese-noir dialogue.
 */
export function isStudioMode(): boolean {
  return getOverride() !== null;
}

/** Full shot record from the template, or null if not under studio mode. */
export function getStudioShot(shotId: string): StudioShot | null {
  const o = getOverride();
  if (!o?.shots) return null;
  const entry = o.shots.find((s) => s?.shotId === shotId);
  if (!entry) return null;
  const {
    shotId: sid,
    actId,
    durationSec,
    subjects,
    setting,
    englishOverlay,
  } = entry;
  if (
    typeof sid !== 'string' ||
    typeof actId !== 'string' ||
    typeof durationSec !== 'number' ||
    !Array.isArray(subjects) ||
    typeof setting !== 'string' ||
    typeof englishOverlay !== 'string'
  ) {
    return null;
  }
  const out: StudioShot = {
    shotId: sid,
    actId,
    durationSec,
    subjects,
    setting,
    englishOverlay,
  };
  if (typeof entry.action === 'string') out.action = entry.action;
  if (typeof entry.actingBeat === 'string') out.actingBeat = entry.actingBeat;
  if (typeof entry.subtitle === 'string') out.subtitle = entry.subtitle;
  if (typeof entry.spokenLine === 'string') out.spokenLine = entry.spokenLine;
  if (typeof entry.speakerName === 'string') out.speakerName = entry.speakerName;
  return out;
}
