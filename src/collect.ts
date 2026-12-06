import { App, TFile, getAllTags, getLinkpath, parseFrontMatterAliases, type Reference } from "obsidian";
import type { BodyIndex } from "./bodyindex";
import { rankHubs, type LinkGraph } from "./hubs";
import { buildReel, normalizeTags, type NoteTags, type ReelEntry } from "./reel";
import { rankRelated } from "./relevance";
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
export function allNoteTags(app: App, nested: boolean): NoteTags[] {
  return app.vault.getMarkdownFiles().map((f) => {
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

/**
 * The carousel for `origin`. Note text is read (through `bodies`) only when the body word weight is above 0;
 * everything else comes from the metadata cache.
 */
export async function collectReel(app: App, origin: TFile, s: ReelSettings, bodies?: BodyIndex): Promise<ReelEntry[]> {
  const graph = linkGraph(app, s.embedsAsLinks);
  const hubs = s.hubLimit > 0 ? rankHubs(graph, origin.path, s.hubLimit) : [];
  const notes = allNoteTags(app, s.expandNestedTags);
  const cutoff = s.cutoffPercent / 100;
  const bodyLayer = s.bodyWeightPercent > 0 && bodies ? await bodies.layer(notes.map((n) => n.path), cutoff, s.relatedLimit) : undefined;
  const related = rankRelated(
    {
      origin: origin.path,
      notes,
      links: graph.out,
      cutoff,
      limit: s.relatedLimit,
      linkWeight: s.linkWeightPercent / 100,
      titleWeight: s.titleWeightPercent / 100,
      bodyWeight: s.bodyWeightPercent / 100,
      titleWords: s.titleWeightPercent > 0 ? allTitleWords(app) : undefined,
      bodyLayer,
      exclude: new Set(hubs.map((h) => h.path)),
    },
    (p) => graph.mtime.get(p) ?? 0,
  );
  const linkedToOrigin = new Set<string>(graph.out.get(origin.path) ?? []);
  for (const [src, dsts] of graph.out) if (dsts.has(origin.path)) linkedToOrigin.add(src);
  return buildReel({ origin: origin.path, hubs, related, linkedToOrigin });
}
