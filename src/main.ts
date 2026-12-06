import { MarkdownView, Notice, Plugin, TFile, debounce, type WorkspaceLeaf } from "obsidian";
import { AutoOpen } from "./autoopen";
import { BodyIndex } from "./bodyindex";
import { t } from "./i18n";
import { DEFAULT_SETTINGS, ReelSettingTab, mergeSettings, type ReelSettings } from "./settings";
import { ICON, ReelView, VIEW_TYPE } from "./view";

export default class RelatedReel extends Plugin {
  override settings: ReelSettings = { ...DEFAULT_SETTINGS };
  autoOpen = new AutoOpen(this);
  /** Words of note text, read only when the body word weight is above 0 */
  bodies = new BodyIndex(this.app);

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

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFile) || file.extension !== "md") return;
      menu.addItem((item) => item
        .setTitle(t("menuOpen"))
        .setIcon(ICON)
        .onClick(() => void this.openReel(file)));
    }));

    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      if (!(file instanceof TFile)) return;
      for (const view of this.views()) view.onRename(file, oldPath);
    }));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      for (const view of this.views()) view.onDelete(file.path);
    }));
  }

  views(): ReelView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE)
      .map((leaf: WorkspaceLeaf) => leaf.view)
      .filter((v): v is ReelView => v instanceof ReelView);
  }

  override onunload(): void {
    this.autoOpen.unload();
    this.bodies.clear();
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
