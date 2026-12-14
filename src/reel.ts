/**
 * Builds the reel: the hub section to the left of the starting note, then the starting note, then the
 * related notes to its right, most relevant first (links, tags and words together, see relevance.ts).
 * Pure functions only, with no Obsidian imports, so the ordering rules can be tested in Node.
 */

export type Section = "hub" | "origin" | "related";
export type Kind = Section;

export interface ReelEntry {
  path: string;
  section: Section;
  kind: Kind;
  /** Relevance relative to the most relevant note (0–1), for related entries */
  relevance?: number;
  /** Hub score relative to the strongest hub (0–1), for hub entries */
  hubScore?: number;
  /** The starting note links to this note */
  linkOut?: boolean;
  /** This note links to the starting note */
  linkIn?: boolean;
  /** Tags shared with the starting note after the cutoff, rarest first */
  sharedTags?: string[];
  /** Title words shared with the starting note, rarest first */
  sharedTitleWords?: string[];
  /** Keywords of the text shared with the starting note, strongest first */
  sharedBodyWords?: string[];
}

export interface NoteTags {
  path: string;
  mtime: number;
  /** Normalized tags (see normalizeTags) */
  tags: Set<string>;
}

export interface ReelInput {
  origin: string;
  /** Hubs around the origin, strongest first (see hubs.ts). They are placed left of the origin. */
  hubs: { path: string; relative: number }[];
  /** Related notes, most relevant first (see relevance.ts), hubs already left out */
  related: { path: string; relative: number; linkOut: boolean; linkIn: boolean; sharedTags: string[]; sharedTitleWords?: string[]; sharedBodyWords?: string[] }[];
  /** Links of the origin, for marking hubs that are also linked */
  linkedToOrigin: Set<string>;
}

/** Lowercases, strips "#", and with `nested` adds each parent of a nested tag ("a/b" also gives "a"). */
export function normalizeTags(raw: Iterable<string>, nested: boolean): Set<string> {
  const out = new Set<string>();
  for (const r of raw) {
    const tag = r.replace(/^#/, "").toLowerCase();
    if (!tag) continue;
    out.add(tag);
    if (nested) {
      const parts = tag.split("/");
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join("/");
        if (parent) out.add(parent);
      }
    }
  }
  return out;
}

export interface TagStats {
  /** Number of Markdown notes in the vault */
  n: number;
  /** Notes per tag */
  df: Map<string, number>;
}

export function tagStats(notes: Iterable<NoteTags>): TagStats {
  const df = new Map<string, number>();
  let n = 0;
  for (const note of notes) {
    n++;
    for (const tag of note.tags) df.set(tag, (df.get(tag) ?? 0) + 1);
  }
  return { n, df };
}

/**
 * A tag is cut when more than `cutoff` of the vault's notes carry it,
 * unless it is on `limit` notes or fewer: those can all fit in the reel.
 */
export function isCut(df: number, n: number, cutoff: number, limit: number): boolean {
  return df > limit && df / n > cutoff;
}

/**
 * The reel, in order: hubs (weakest first, so the strongest is next to the origin), origin, related notes.
 * Each note appears once; a hub keeps its place in the hub section.
 */
export function buildReel(input: ReelInput): ReelEntry[] {
  const seen = new Set<string>([input.origin]);
  const hubs: ReelEntry[] = [];
  for (const h of input.hubs) {
    if (seen.has(h.path)) continue;
    seen.add(h.path);
    const linked = input.linkedToOrigin.has(h.path);
    hubs.push({ path: h.path, section: "hub", kind: "hub", hubScore: h.relative, linkOut: linked || undefined });
  }
  const related: ReelEntry[] = [];
  for (const r of input.related) {
    if (seen.has(r.path)) continue;
    seen.add(r.path);
    related.push({
      path: r.path,
      section: "related",
      kind: "related",
      relevance: r.relative,
      linkOut: r.linkOut || undefined,
      linkIn: r.linkIn || undefined,
      sharedTags: r.sharedTags.length ? r.sharedTags : undefined,
      sharedTitleWords: r.sharedTitleWords?.length ? r.sharedTitleWords : undefined,
      sharedBodyWords: r.sharedBodyWords?.length ? r.sharedBodyWords : undefined,
    });
  }
  return [...hubs.reverse(), { path: input.origin, section: "origin", kind: "origin" }, ...related];
}

/** With fewer related notes than this, the carousel suggests turning on body words */
export const FEW_RELATED = 5;

/**
 * Whether to suggest turning on body words: only while they are off, the hint is not turned off, and the
 * starting note has few related notes. Nothing is suggested for an empty reel (a missing starting note).
 */
export function suggestBodyWords(entries: readonly ReelEntry[], bodyWeightPercent: number, hintOn: boolean): boolean {
  if (!hintOn || bodyWeightPercent > 0 || entries.length === 0) return false;
  return entries.filter((e) => e.section === "related").length < FEW_RELATED;
}

/** Index of the starting note in a reel. */
export function originIndex(entries: ReelEntry[]): number {
  return Math.max(0, entries.findIndex((e) => e.kind === "origin"));
}

/**
 * Which slider ticks to draw. The first and last note of each section, the last note and the current note
 * are always drawn; the rest are thinned so that drawn ticks are at least `minGap` pixels apart on average.
 */
export function visibleTicks(sections: Section[], current: number, width: number, minGap: number): number[] {
  const n = sections.length;
  if (n === 0) return [];
  const step = n <= 1 || width <= 0 ? 1 : Math.max(1, Math.ceil((minGap * (n - 1)) / width));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const boundary = i === 0 || i === n - 1 || sections[i] !== sections[i - 1] || sections[i] !== sections[i + 1];
    if (boundary || i === current || i % step === 0) out.push(i);
  }
  return out;
}
