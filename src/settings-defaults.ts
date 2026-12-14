/** Settings data and defaults, with no Obsidian imports so tests can load them. */

export interface ReelSettings {
  /** Open notes in Related Carousel by default */
  autoOpen: boolean;
  /** Accept horizontal swipes inside the Related Carousel view */
  gestures: boolean;
  /** Maximum number of related notes right of the starting note; also the tag cutoff exemption threshold */
  relatedLimit: number;
  /** β: share of each step of the relevance walk taken along links rather than tags, in percent */
  linkWeightPercent: number;
  /** Share of each step of the relevance walk taken through words of note titles, in percent (0–50) */
  titleWeightPercent: number;
  /** Share of each step of the relevance walk taken through words of note text, in percent (0–50); 0 reads no files */
  bodyWeightPercent: number;
  /** Suggest turning on body words, above the carousel, when they are off and few notes are related */
  bodyHint: boolean;
  /** Tag cutoff, in percent of the vault's Markdown notes */
  cutoffPercent: number;
  /** Count embeds of Markdown notes as links */
  embedsAsLinks: boolean;
  /** A note tagged a/b also counts as tagged a */
  expandNestedTags: boolean;
  /** Maximum number of hubs shown left of the starting note; 0 turns the hub section off */
  hubLimit: number;
}

/** Body word weight set by the "turn on" button of the hint, the same as the default title word weight */
export const BODY_HINT_WEIGHT = 20;

export const DEFAULT_SETTINGS: ReelSettings = {
  autoOpen: true,
  gestures: true,
  relatedLimit: 30,
  linkWeightPercent: 50,
  titleWeightPercent: 20,
  bodyWeightPercent: 0,
  bodyHint: true,
  cutoffPercent: 10,
  embedsAsLinks: true,
  expandNestedTags: true,
  hubLimit: 10,
};

/** Merges saved data over the defaults, keeping only known keys whose type matches. */
export function mergeSettings(data: unknown): ReelSettings {
  const out: ReelSettings = { ...DEFAULT_SETTINGS };
  if (!data || typeof data !== "object") return out;
  const src = data as Record<string, unknown>;
  const target = out as unknown as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof ReelSettings)[]) {
    if (typeof src[key] === typeof DEFAULT_SETTINGS[key]) target[key] = src[key];
  }
  // Before 0.1.0 was finished, the limit was "tagLimit"
  if (typeof src.relatedLimit !== "number" && typeof src.tagLimit === "number") out.relatedLimit = src.tagLimit;
  out.relatedLimit = Math.min(200, Math.max(1, Math.round(out.relatedLimit)));
  out.linkWeightPercent = Math.min(100, Math.max(0, Math.round(out.linkWeightPercent)));
  out.titleWeightPercent = Math.min(50, Math.max(0, Math.round(out.titleWeightPercent)));
  out.bodyWeightPercent = Math.min(50, Math.max(0, Math.round(out.bodyWeightPercent)));
  out.cutoffPercent = Math.min(100, Math.max(1, out.cutoffPercent));
  out.hubLimit = Math.min(50, Math.max(0, Math.round(out.hubLimit)));
  return out;
}
