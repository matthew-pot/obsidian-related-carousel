import type { App, TFile } from "obsidian";
import { buildBodyLayer, type Layer } from "./relevance";
import { bodyTermCounts } from "./terms";

/** Files read at once while indexing; reading in batches lets the interface keep up between them. */
const BATCH = 40;

interface Entry {
  mtime: number;
  size: number;
  terms: Map<string, number>;
}

/**
 * Term frequencies of the text of every Markdown note, for the body word layer (see relevance.ts).
 * Notes are read with vault.cachedRead and kept in memory; on later builds only notes whose modification
 * time or size changed are read again, so opening a carousel reads the whole vault only the first time.
 * Used only when the body word weight is above 0.
 */
export class BodyIndex {
  private entries = new Map<string, Entry>();
  private running: Promise<Map<string, Map<string, number>>> | null = null;
  /** Bumped whenever a note's terms change or a note goes away */
  private version = 0;
  private cached: { key: string; layer: Layer } | null = null;

  constructor(private app: App) {}

  /** Term frequencies by path, for the vault's current Markdown notes. */
  terms(): Promise<Map<string, Map<string, number>>> {
    // Two carousels rebuilding at once share one pass over the vault
    this.running ??= this.update().finally(() => (this.running = null));
    return this.running;
  }

  /**
   * The body layer for `paths` (in that order). It does not depend on the starting note, so it is kept and
   * reused until a note's text changes, a note is added, removed or renamed, or the cutoff changes.
   */
  async layer(paths: readonly string[], cutoff: number, limit: number): Promise<Layer> {
    const terms = await this.terms();
    const key = `${this.version}\u0000${cutoff}\u0000${limit}\u0000${paths.join("\u0000")}`;
    if (this.cached?.key !== key) this.cached = { key, layer: buildBodyLayer(paths, terms, cutoff, limit) };
    return this.cached.layer;
  }

  /** Whether no note has been read yet, so the next carousel reads every note. */
  isEmpty(): boolean {
    return this.entries.size === 0;
  }

  clear(): void {
    this.entries.clear();
    this.cached = null;
    this.version++;
  }

  private async update(): Promise<Map<string, Map<string, number>>> {
    const files = this.app.vault.getMarkdownFiles();
    const live = new Set(files.map((f) => f.path));
    for (const path of [...this.entries.keys()]) {
      if (live.has(path)) continue;
      this.entries.delete(path);
      this.version++;
    }
    const stale = files.filter((f) => {
      const e = this.entries.get(f.path);
      return !e || e.mtime !== f.stat.mtime || e.size !== f.stat.size;
    });
    for (let i = 0; i < stale.length; i += BATCH) {
      await Promise.all(stale.slice(i, i + BATCH).map((f) => this.read(f)));
    }
    const out = new Map<string, Map<string, number>>();
    for (const [path, e] of this.entries) out.set(path, e.terms);
    return out;
  }

  private async read(f: TFile): Promise<void> {
    try {
      const text = await this.app.vault.cachedRead(f);
      const fmEnd = this.app.metadataCache.getFileCache(f)?.frontmatterPosition?.end.offset;
      const prose = fmEnd !== undefined ? text.slice(fmEnd) : text.replace(/^---\n[\s\S]*?\n---(\n|$)/, "");
      this.entries.set(f.path, { mtime: f.stat.mtime, size: f.stat.size, terms: bodyTermCounts(prose, f.basename) });
      this.version++;
    } catch (e) {
      console.error("[Related Carousel] could not read", f.path, e);
      this.entries.delete(f.path);
      this.version++;
    }
  }
}
