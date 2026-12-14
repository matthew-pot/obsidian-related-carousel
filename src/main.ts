import { MarkdownView, Notice, Plugin, TFile, debounce, type WorkspaceLeaf } from "obsidian";
import { AutoOpen } from "./autoopen";
import { BodyIndex } from "./bodyindex";
import { ReelCache } from "./collect";
import { t } from "./i18n";
import { BODY_HINT_WEIGHT, DEFAULT_SETTINGS, ReelSettingTab, mergeSettings, type ReelSettings } from "./settings";
import { ICON, ReelView, VIEW_TYPE } from "./view";

export default class RelatedReel extends Plugin {
  override settings: ReelSettings = { ...DEFAULT_SETTINGS };
  autoOpen = new AutoOpen(this);
  /** Words of note text, read only when the body word weight is above 0 */
  bodies = new BodyIndex(this.app);
  /** The parts of a carousel that do not depend on its starting note, kept until the vault changes */
  cache = new ReelCache();

  /** Rebuilds open reels after a settings change, once the slider has stopped moving. */
  scheduleRebuild = debounce(() => {
    for (const view of this.views()) void view.rebuild(true);
  }, 500, true);

  override async onload(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
    this.registerView(VIEW_TYPE, (leaf) => new ReelView(leaf, this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: "Related Carousel", defaultMod: true });
    this.addSettingTab(new ReelSettingTab(this.app, this));

    this.autoOpen.load();
    this.addRibbonIcon(ICON, t("toggleView"), () => void this.toggleCurrent());
    this.addCommand({
      id: "toggle",
      name: t("toggleView"),
      icon: ICON,
      checkCallback: (checking) => {
        const ok = !!this.app.workspace.getActiveViewOfType(ReelView) || !!this.app.workspace.getActiveViewOfType(MarkdownView)?.file;
        if (ok && !checking) void this.toggleCurrent();
        return ok;
      },
    });

    this.addCommand({
      id: "open-from-current",
      name: t("cmdOpen"),
      icon: ICON,
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.openReel(file);
        return true;
      },
    });
    const viewCommand = (id: string, name: string, run: (view: ReelView) => void) => {
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const view = this.app.workspace.getActiveViewOfType(ReelView);
          if (!view) return false;
          if (!checking) run(view);
          return true;
        },
      });
    };
    viewCommand("next", t("cmdNext"), (v) => v.go(v.index + 1));
    viewCommand("previous", t("cmdPrev"), (v) => v.go(v.index - 1));
    viewCommand("rebuild", t("cmdRefresh"), (v) => void v.rebuild(true));
    viewCommand("open-in-editor", t("cmdOpenInEditor"), (v) => void v.openCurrentInEditor());
    this.addCommand({
      id: "start-from-current",
      name: t("cmdReroot"),
      icon: "crosshair",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(ReelView);
        if (!view || (view.entries[view.index]?.kind ?? "origin") === "origin") return false;
        if (!checking) void view.startFromCurrent();
        return true;
      },
    });

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      menu.addItem((item) => item
        .setTitle(t("menuOpen"))
        .setIcon(ICON)
        .onClick(() => void this.openReel(file)));
    }));

    // Links, tags, titles and the set of notes feed the cached network; any change to them invalidates it
    const invalidate = () => this.cache.invalidate();
    this.registerEvent(this.app.metadataCache.on("changed", invalidate));
    this.registerEvent(this.app.metadataCache.on("resolve", invalidate));
    this.registerEvent(this.app.metadataCache.on("deleted", invalidate));
    this.registerEvent(this.app.vault.on("create", invalidate));
    this.registerEvent(this.app.vault.on("modify", (file) => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      for (const view of this.views()) view.onModify(file.path);
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      invalidate();
      if (!(file instanceof TFile)) return;
      for (const view of this.views()) view.onRename(file, oldPath);
    }));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      invalidate();
      for (const view of this.views()) view.onDelete(file.path);
    }));
  }

  views(): ReelView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE)
      .map((leaf: WorkspaceLeaf) => leaf.view)
      .filter((v): v is ReelView => v instanceof ReelView);
  }

  /** Shows or hides the body word hint in open carousels after the settings it depends on change. */
  refreshHints(): void {
    for (const view of this.views()) view.updateHint();
  }

  /** The "turn on" button of the hint: sets the body word weight and rebuilds open carousels. */
  async enableBodyWords(): Promise<void> {
    if (this.settings.bodyWeightPercent > 0) return;
    this.settings.bodyWeightPercent = BODY_HINT_WEIGHT;
    await this.saveSettings();
    new Notice(t("noticeBodyOn", BODY_HINT_WEIGHT, t("setBodyWeightName")), 10000);
    this.refreshHints();
    this.scheduleRebuild();
  }

  /** The "don't show again" button of the hint. */
  async dismissBodyHint(): Promise<void> {
    this.settings.bodyHint = false;
    await this.saveSettings();
    new Notice(t("noticeHintOff", t("setBodyHintName")), 8000);
    this.refreshHints();
  }

  override onunload(): void {
    this.autoOpen.unload();
    this.bodies.clear();
    this.cache.invalidate();
  }

  /** Switches the current tab between Related Carousel and the normal view. */
  async toggleCurrent(): Promise<void> {
    const reel = this.app.workspace.getActiveViewOfType(ReelView);
    if (reel) {
      await this.autoOpen.switchToNormal(reel);
      return;
    }
    const md = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (md?.file && md.file.extension === "md") {
      await this.autoOpen.switchToReel(md.leaf, md.file);
      return;
    }
    new Notice(t("noticeOpenNoteFirst"));
  }

  /** Opens a reel starting from `file` in a new tab. */
  async openReel(file: TFile): Promise<void> {
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { origin: file.path } });
    await this.app.workspace.revealLeaf(leaf);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
