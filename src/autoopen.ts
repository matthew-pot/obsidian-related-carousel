import { MarkdownView, TFile, WorkspaceLeaf, type OpenViewState } from "obsidian";
import type RelatedReel from "./main";
import { wrapMethod } from "./patch";
import { ReelView, VIEW_TYPE } from "./view";

/** A note created this recently opens in the normal editor, so its title can be typed right away. */
const RECENT_CREATE_MS = 5000;

/**
 * Opens notes in Related Carousel by default. Notes opened in a tab of the main area (from the file explorer,
 * search, links, the quick switcher or at startup) show as a reel starting from that note, in the same tab.
 * Switching a tab to the normal view keeps it normal until another note is opened in it.
 */
export class AutoOpen {
  /** Tabs switched to the normal view, with the note they show */
  private normalLeaves = new WeakMap<WorkspaceLeaf, TFile>();
  private converting = new WeakSet<WorkspaceLeaf>();
  private recentlyCreated = new Map<string, number>();
  private unpatch: (() => void) | null = null;
  private ready = false;

  constructor(private plugin: RelatedReel) {}

  private get app() {
    return this.plugin.app;
  }

  private get enabled(): boolean {
    return this.plugin.settings.autoOpen;
  }

  load(): void {
    this.patchOpenFile();
    const ws = this.app.workspace;
    this.plugin.registerEvent(ws.on("active-leaf-change", (leaf) => {
      if (this.ready && leaf) this.maybeConvert(leaf);
    }));
    this.plugin.registerEvent(ws.on("layout-change", () => {
      if (this.ready) this.convertAll();
    }));
    ws.onLayoutReady(() => {
      this.ready = true;
      this.plugin.registerEvent(this.app.vault.on("create", (f) => {
        if (!(f instanceof TFile)) return;
        const now = Date.now();
        this.recentlyCreated.set(f.path, now);
        for (const [path, at] of this.recentlyCreated) if (now - at > RECENT_CREATE_MS) this.recentlyCreated.delete(path);
      }));
      this.plugin.registerEvent(ws.on("file-open", () => this.convertAll()));
      this.convertAll();
    });
  }

  unload(): void {
    this.unpatch?.();
    this.unpatch = null;
  }

  /** Whether a leaf is a tab in the main area or a pop-out window, not a sidebar. */
  isMainArea(leaf: WorkspaceLeaf | null | undefined): leaf is WorkspaceLeaf {
    if (!leaf) return false;
    const root = leaf.getRoot() as unknown;
    const ws = this.app.workspace;
    if (!root || root === ws.leftSplit || root === ws.rightSplit) return false;
    // Workspace.floatingSplit (internal) holds pop-out windows; only compared by identity
    const floating = (ws as unknown as { floatingSplit?: unknown }).floatingSplit;
    return root === ws.rootSplit || (floating != null && root === floating);
  }

  private isRecentlyCreated(file: TFile): boolean {
    const at = this.recentlyCreated.get(file.path);
    return at !== undefined && Date.now() - at < RECENT_CREATE_MS;
  }

  /** Whether opening `file` in `leaf` should show a reel. Records the exceptions that stay normal. */
  private shouldOpenReel(leaf: WorkspaceLeaf, file: unknown, openState?: OpenViewState): file is TFile {
    if (!this.enabled || !(file instanceof TFile) || file.extension !== "md" || !this.isMainArea(leaf)) return false;
    const normal = this.normalLeaves.get(leaf);
    if (normal) {
      if (normal === file) return false;
      this.normalLeaves.delete(leaf);
    }
    const subpath = openState?.eState?.subpath;
    if (this.isRecentlyCreated(file) || (typeof subpath === "string" && subpath.startsWith("#^")) || openState?.eState?.match) {
      this.normalLeaves.set(leaf, file);
      return false;
    }
    return true;
  }

  /** Wraps WorkspaceLeaf.openFile so that notes open as a reel. */
  private patchOpenFile(): void {
    if (this.unpatch) return;
    const sample = this.app.workspace.getMostRecentLeaf();
    const proto = (typeof WorkspaceLeaf === "function" ? WorkspaceLeaf.prototype : null) ?? (sample ? (Object.getPrototypeOf(sample) as WorkspaceLeaf) : null);
    if (!proto || typeof proto.openFile !== "function") return;
    const shouldOpenReel = (leaf: WorkspaceLeaf, file: TFile, openState?: OpenViewState) => this.shouldOpenReel(leaf, file, openState);
    this.unpatch = wrapMethod(proto, "openFile", (original) => async function (this: WorkspaceLeaf, file: TFile, openState?: OpenViewState): Promise<void> {
      if (shouldOpenReel(this, file, openState)) {
        await this.setViewState({ type: VIEW_TYPE, active: openState?.active ?? true, state: { origin: file.path } }, openState?.eState);
        return;
      }
      await Reflect.apply(original, this, [file, openState]);
    });
  }

  private markdownFile(leaf: WorkspaceLeaf): TFile | null {
    if (leaf.isDeferred || !(leaf.view instanceof MarkdownView)) return null;
    return leaf.view.file;
  }

  /** Converts Markdown tabs that were opened some other way (startup, history, other plugins). */
  convertAll(): void {
    if (!this.enabled) return;
    this.app.workspace.iterateAllLeaves((leaf) => this.maybeConvert(leaf));
  }

  private maybeConvert(leaf: WorkspaceLeaf): void {
    if (!this.enabled || !this.isMainArea(leaf) || this.converting.has(leaf)) return;
    const file = this.markdownFile(leaf);
    if (!file || !this.shouldOpenReel(leaf, file, { eState: { subpath: leaf.getViewState().state?.subpath } })) return;
    const active = this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf === leaf;
    this.converting.add(leaf);
    window.setTimeout(() => void (async () => {
      try {
        if (!this.enabled || this.normalLeaves.get(leaf) === file || this.markdownFile(leaf) !== file) return;
        await leaf.setViewState({ type: VIEW_TYPE, active, state: { origin: file.path } });
      } finally {
        this.converting.delete(leaf);
      }
    })(), 0);
  }

  /** Shows `file` in the normal editor in `leaf`, and keeps that tab normal for this note. */
  async openNormal(leaf: WorkspaceLeaf, file: TFile): Promise<void> {
    this.normalLeaves.set(leaf, file);
    await leaf.openFile(file);
  }

  /** Switches a reel tab to the normal view of the note it shows. */
  async switchToNormal(view: ReelView): Promise<void> {
    const path = view.entries[view.index]?.path ?? view.originPath;
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) await this.openNormal(view.leaf, file);
  }

  /** Switches a normal Markdown tab to a reel starting from its note. */
  async switchToReel(leaf: WorkspaceLeaf, file: TFile): Promise<void> {
    this.normalLeaves.delete(leaf);
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { origin: file.path } });
  }
}
