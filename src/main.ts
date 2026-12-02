import { Notice, Plugin, TFile, debounce, type WorkspaceLeaf } from "obsidian";
import { t } from "./i18n";
import { DEFAULT_SETTINGS, ReelSettingTab, mergeSettings, type ReelSettings } from "./settings";
import { ICON, ReelView, VIEW_TYPE } from "./view";

export default class RelatedReel extends Plugin {
  override settings: ReelSettings = { ...DEFAULT_SETTINGS };

  /** Rebuilds open reels after a settings change, once the slider has stopped moving. */
  scheduleRebuild = debounce(() => {
    for (const view of this.views()) void view.rebuild(true);
  }, 500, true);

  override async onload(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
    this.registerView(VIEW_TYPE, (leaf) => new ReelView(leaf, this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: "Related Reel", defaultMod: true });
    this.addSettingTab(new ReelSettingTab(this.app, this));

    this.addRibbonIcon(ICON, t("cmdOpen"), () => this.openFromActive());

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

  private views(): ReelView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE)
      .map((leaf: WorkspaceLeaf) => leaf.view)
      .filter((v): v is ReelView => v instanceof ReelView);
  }

  private openFromActive(): void {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice(t("noticeOpenNoteFirst"));
      return;
    }
    void this.openReel(file);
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
