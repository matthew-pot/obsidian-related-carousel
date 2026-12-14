import { App, PluginSettingTab, Setting, SettingDefinitionItem, SliderComponent, requireApiVersion } from "obsidian";
import type RelatedReel from "./main";
import { t } from "./i18n";
import { FEW_RELATED } from "./reel";

export { BODY_HINT_WEIGHT, DEFAULT_SETTINGS, mergeSettings, type ReelSettings } from "./settings-defaults";

/**
 * From Obsidian 1.13.0 a slider always shows its value next to it, and setDynamicTooltip() is deprecated.
 * Earlier versions show the value only through that tooltip, so it is still turned on there.
 */
function showSliderValue(sl: SliderComponent): SliderComponent {
  if (!requireApiVersion("1.13.0")) {
    const legacy = sl as unknown as { setDynamicTooltip?: () => unknown };
    legacy.setDynamicTooltip?.();
  }
  return sl;
}

interface SettingRow {
  name: string;
  desc?: string;
  build: (setting: Setting) => void;
}

export class ReelSettingTab extends PluginSettingTab {
  plugin: RelatedReel;

  constructor(app: App, plugin: RelatedReel) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /** The settings, shared by the declarative API (1.13.0 and later) and display() (earlier versions). */
  private rows(): SettingRow[] {
    const s = this.plugin.settings;
    /** `rebuild`: the change affects how the reel is built, so open reels are rebuilt. */
    const save = async (rebuild: boolean) => {
      await this.plugin.saveSettings();
      if (rebuild) this.plugin.scheduleRebuild();
    };
    const toggle = (key: "autoOpen" | "gestures" | "embedsAsLinks" | "expandNestedTags", rebuild: boolean) => (setting: Setting) => {
      setting.addToggle((tg) => tg.setValue(s[key]).onChange(async (v) => {
        s[key] = v;
        await save(rebuild);
      }));
    };
    const slider = (key: "relatedLimit" | "linkWeightPercent" | "titleWeightPercent" | "bodyWeightPercent" | "cutoffPercent" | "hubLimit", min: number, max: number, step: number) => (setting: Setting) => {
      setting.addSlider((sl) => showSliderValue(sl.setLimits(min, max, step).setValue(s[key])).onChange(async (v) => {
        s[key] = v;
        await save(true);
      }));
    };
    return [
      {
        name: t("setAutoOpenName"),
        desc: t("setAutoOpenDesc"),
        build: (setting) => {
          setting.addToggle((tg) => tg.setValue(s.autoOpen).onChange(async (v) => {
            s.autoOpen = v;
            await save(false);
            if (v) this.plugin.autoOpen.convertAll();
          }));
        },
      },
      { name: t("setGesturesName"), desc: t("setGesturesDesc"), build: toggle("gestures", false) },
      { name: t("setRelatedLimitName"), desc: t("setRelatedLimitDesc"), build: slider("relatedLimit", 5, 100, 5) },
      { name: t("setLinkWeightName"), desc: t("setLinkWeightDesc"), build: slider("linkWeightPercent", 0, 100, 5) },
      { name: t("setTitleWeightName"), desc: t("setTitleWeightDesc"), build: slider("titleWeightPercent", 0, 50, 5) },
      { name: t("setBodyWeightName"), desc: t("setBodyWeightDesc"), build: slider("bodyWeightPercent", 0, 50, 5) },
      {
        name: t("setBodyHintName"),
        desc: t("setBodyHintDesc", FEW_RELATED),
        build: (setting) => {
          setting.addToggle((tg) => tg.setValue(s.bodyHint).onChange(async (v) => {
            s.bodyHint = v;
            await save(false);
            this.plugin.refreshHints();
          }));
        },
      },
      { name: t("setCutoffName"), desc: t("setCutoffDesc"), build: slider("cutoffPercent", 1, 100, 1) },
      { name: t("setHubLimitName"), desc: t("setHubLimitDesc"), build: slider("hubLimit", 0, 30, 1) },
      { name: t("setEmbedsName"), desc: t("setEmbedsDesc"), build: toggle("embedsAsLinks", true) },
      { name: t("setNestedName"), desc: t("setNestedDesc"), build: toggle("expandNestedTags", true) },
    ];
  }

  private static applyRow(setting: Setting, row: SettingRow): void {
    setting.setName(row.name);
    if (row.desc) setting.setDesc(row.desc);
    row.build(setting);
  }

  /** Obsidian 1.13.0 and later: settings rendered declaratively and indexed for settings search. */
  override getSettingDefinitions(): SettingDefinitionItem[] {
    return this.rows().map((row) => ({
      name: row.name,
      desc: row.desc,
      render: (setting: Setting) => ReelSettingTab.applyRow(setting, row),
    }));
  }

  /** Obsidian before 1.13.0, where getSettingDefinitions() is not called. */
  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    for (const row of this.rows()) ReelSettingTab.applyRow(new Setting(containerEl), row);
  }
}
