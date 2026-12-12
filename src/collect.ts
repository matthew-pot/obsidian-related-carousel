import { App, TFile, getAllTags, getLinkpath, parseFrontMatterAliases, type Reference } from "obsidian";
import type { BodyIndex } from "./bodyindex";
import { rankHubs, type LinkGraph } from "./hubs";
import { buildReel, normalizeTags, type NoteTags, type ReelEntry } from "./reel";
import { prepareRelevance, rankPrepared, type Layer, type PreparedRelevance } from "./relevance";
import type { ReelSettings } from "./settings-defaults";
import { titleWords } from "./terms";

function isNote(f: unknown): f is TFile {
  return f instanceof TFile && f.extension === "md";
}

/**
 * The vault's link graph between Markdown notes, self-links dropped.
 * With `embeds`, it is metadataCache.resolvedLinks, which counts links, embeds and property links alike.
 * Without, embeds are left out, so each note's cached links and property links are resolved instead.
 */
export function linkGraph(app: App, embeds: boolean): LinkGraph {
  const out = new Map<string, Set<string>>();
  const mtime = new Map<string, number>();
  const files = app.vault.getMarkdownFiles();
  for (const f of files) mtime.set(f.path, f.stat.mtime);
  const add = (src: string, dst: string) => {
    if (dst === src || !mtime.has(dst)) return;
    let s = out.get(src);
    if (!s) out.set(src, (s = new Set()));
    s.add(dst);
  };
  if (embeds) {
    const resolved = app.metadataCache.resolvedLinks;
    for (const src of Object.keys(resolved)) {
      if (!mtime.has(src)) continue;
      for (const dst of Object.keys(resolved[src] ?? {})) add(src, dst);
    }
  } else {
    for (const f of files) {
      const cache = app.metadataCache.getFileCache(f);
      const refs: Reference[] = [...(cache?.links ?? []), ...(cache?.frontmatterLinks ?? [])];
      for (const ref of refs) {
        const dest = app.metadataCache.getFirstLinkpathDest(getLinkpath(ref.link), f.path);
        if (isNote(dest)) add(f.path, dest.path);
      }
    }
  }
  return { out, mtime };
}

/**
 * Tags of every Markdown note, from the metadata cache only (files are not read).
 * Counted here rather than with metadataCache.getTags(), which is not part of the public API.
 */
export function allNoteTags(app: App, nested: boolean, files: readonly TFile[] = app.vault.getMarkdownFiles()): NoteTags[] {
  return files.map((f) => {
    const cache = app.metadataCache.getFileCache(f);
    return { path: f.path, mtime: f.stat.mtime, tags: normalizeTags(cache ? getAllTags(cache) ?? [] : [], nested) };
  });
}

/** Content words of every Markdown note's title (its file name) and aliases, by path. */
export function allTitleWords(app: App): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of app.vault.getMarkdownFiles()) {
    const aliases = parseFrontMatterAliases(app.metadataCache.getFileCache(f)?.frontmatter ?? null) ?? [];
    out.set(f.path, titleWords(f.basename, aliases));
  }
  return out;
}

/** What is kept between carousels: everything that does not depend on the starting note. */
interface Prepared {
  key: string;
  bodyLayer: Layer | undefined;
  graph: LinkGraph;
  relevance: PreparedRelevance;
}

/**
 * Keeps the link graph, the relevance network and the baseline π between carousels. They depend on the
 * whole vault but not on the starting note, and notes open as carousels by default, so rebuilding them for
 * every note opened would repeat the same work over the whole vault each time. Call invalidate() whenever
 * links, tags, titles or notes change (main.ts does on metadata cache and vault events); settings are part
 * of the key, and a new body layer (see BodyIndex) is noticed by identity.
 */
export class ReelCache {
  private generation = 0;
  private prepared: Prepared | null = null;

  invalidate(): void {
    this.generation++;
    this.prepared = null;
  }

  get(s: ReelSettings, bodyLayer: Layer | undefined, make: () => Omit<Prepared, "key" | "bodyLayer">): Omit<Prepared, "key" | "bodyLayer"> {
    const key = [this.generation, s.embedsAsLinks, s.expandNestedTags, s.cutoffPercent, s.relatedLimit, s.linkWeightPercent, s.titleWeightPercent, s.bodyWeightPercent].join("\u0000");
    const p = this.prepared;
    if (p && p.key === key && p.bodyLayer === bodyLayer) return p;
    this.prepared = { key, bodyLayer, ...make() };
    return this.prepared;
  }
}

/**
 * The carousel for `origin`. Note text is read (through `bodies`) only when the body word weight is above 0;
 * everything else comes from the metadata cache. With `cache`, the parts that do not depend on the starting
 * note are reused from the last carousel when nothing has changed since.
 */
export async function collectReel(app: App, origin: TFile, s: ReelSettings, bodies?: BodyIndex, cache?: ReelCache): Promise<ReelEntry[]> {
  const cutoff = s.cutoffPercent / 100;
  // One list of notes for the body layer and the network, so both have the notes in the same order
  const files = app.vault.getMarkdownFiles();
  const bodyLayer = s.bodyWeightPercent > 0 && bodies ? await bodies.layer(files.map((f) => f.path), cutoff, s.relatedLimit) : undefined;
  const make = () => {
    const graph = linkGraph(app, s.embedsAsLinks);
    const relevance = prepareRelevance({
      notes: allNoteTags(app, s.expandNestedTags, files),
      links: graph.out,
      cutoff,
      limit: s.relatedLimit,
      linkWeight: s.linkWeightPercent / 100,
      titleWeight: s.titleWeightPercent / 100,
      bodyWeight: s.bodyWeightPercent / 100,
      titleWords: s.titleWeightPercent > 0 ? allTitleWords(app) : undefined,
      bodyLayer,
    });
    return { graph, relevance };
  };
  const { graph, relevance } = cache ? cache.get(s, bodyLayer, make) : make();
  const hubs = s.hubLimit > 0 ? rankHubs(graph, origin.path, s.hubLimit) : [];
  const related = rankPrepared(
    relevance,
    { origin: origin.path, links: graph.out, limit: s.relatedLimit, exclude: new Set(hubs.map((h) => h.path)) },
    (p) => graph.mtime.get(p) ?? 0,
  );
  const linkedToOrigin = new Set<string>(graph.out.get(origin.path) ?? []);
  for (const [src, dsts] of graph.out) if (dsts.has(origin.path)) linkedToOrigin.add(src);
  return buildReel({ origin: origin.path, hubs, related, linkedToOrigin });
}
