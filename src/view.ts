import { Component, ItemView, Keymap, MarkdownRenderer, Platform, Scope, TFile, debounce, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type RelatedReel from "./main";
import { collectReel } from "./collect";
import { bottomInset } from "./inset";
import { t } from "./i18n";
import { originIndex, suggestBodyWords, visibleTicks, type ReelEntry, type Section } from "./reel";

export const VIEW_TYPE = "related-reel";
export const ICON = "gallery-horizontal";

/** Space left between the slider and Obsidian's mobile navigation bar, in pixels */
const NAVBAR_GAP_PX = 8;
/** The navigation bar slides in and out in about 0.3 s; it is measured again once that is over */
const NAVBAR_SETTLE_MS = 400;

/** Pixels the pointer must move before a gesture is classified as horizontal or vertical */
const DECIDE_PX = 10;
/** A gesture is horizontal when |dx| exceeds |dy| by this factor */
const HORIZONTAL_RATIO = 1.2;
/** Share of the view width a drag must cover to change notes */
const SWIPE_FRACTION = 0.2;
/** Or a quick flick: at least this many pixels at this speed (px/ms) */
const FLICK_PX = 30;
const FLICK_SPEED = 0.4;
/** Accumulated trackpad deltaX that changes notes */
const WHEEL_THRESHOLD = 60;
/** Quiet time that ends one trackpad swipe, including its inertia */
const WHEEL_QUIET_MS = 220;
/** Minimum average gap between slider ticks, in pixels */
const TICK_GAP_PX = 7;
/** Quiet time after an edit before the slides of the edited note are rendered again */
const RERENDER_MS = 300;

interface ReelState {
  origin?: string;
  current?: string;
}

interface Slide {
  index: number;
  path: string;
  el: HTMLElement;
  comp: Component;
}

interface Drag {
  pointerId: number;
  x0: number;
  y0: number;
  t0: number;
  dx: number;
  mode: "pending" | "horizontal" | "ignore";
  target: EventTarget | null;
}

function basename(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.md$/i, "");
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * True for an HTML element of any window. Since Obsidian 1.16, `instanceof` matches the elements of pop-out windows
 * too. Before, each pop-out window had its own HTMLElement class, which only Obsidian's instanceOf() (now deprecated)
 * saw through.
 */
function isHTMLElement(target: EventTarget | null | undefined): target is HTMLElement {
  if (!target) return false;
  if (target instanceof HTMLElement) return true;
  const old = target as unknown as { instanceOf?: (type: unknown) => boolean };
  return typeof old.instanceOf === "function" && old.instanceOf(HTMLElement);
}

/** Whether `el` or an ancestor up to `stop` can scroll horizontally in `dir` (+1: towards the end, -1: towards the start). */
function canScrollX(el: EventTarget | null, stop: HTMLElement, dir: number): boolean {
  let node = el instanceof Element ? el : null;
  while (node && node !== stop) {
    if (isHTMLElement(node) && node.scrollWidth > node.clientWidth + 1) {
      const ox = getComputedStyle(node).overflowX;
      if (ox === "auto" || ox === "scroll") {
        if (dir > 0 && node.scrollLeft + node.clientWidth < node.scrollWidth - 1) return true;
        if (dir < 0 && node.scrollLeft > 0) return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

/** Why a related note is related, for the header. */
function relationLabels(e: ReelEntry): string[] {
  const out: string[] = [];
  if (e.linkOut && e.linkIn) out.push(t("relMutual"));
  else if (e.linkOut) out.push(t("relLinkOut"));
  else if (e.linkIn) out.push(t("relLinkIn"));
  if (e.sharedTags?.length) out.push(t("relTags"));
  if (e.sharedTitleWords?.length) out.push(t("relTitleWords"));
  if (e.sharedBodyWords?.length) out.push(t("relBodyWords"));
  if (out.length === 0) out.push(t("relIndirect"));
  return out;
}

/** Tick style for a related note: linked, tagged, both, or anything else (sharing only words, or indirect). */
function relationClass(e: ReelEntry): "both" | "link" | "tag" | "indirect" {
  const linked = !!(e.linkOut || e.linkIn);
  const tagged = !!e.sharedTags?.length;
  return linked && tagged ? "both" : linked ? "link" : tagged ? "tag" : "indirect";
}

function isTextInput(el: EventTarget | null): boolean {
  return isHTMLElement(el) && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
}

export class ReelView extends ItemView {
  plugin: RelatedReel;
  originPath = "";
  entries: ReelEntry[] = [];
  index = 0;
  private pendingCurrent: string | null = null;
  private slides = new Map<number, Slide>();
  private building = 0;

  private originEl!: HTMLElement;
  private kindEl!: HTMLElement;
  private counterEl!: HTMLElement;
  private prevBtn!: HTMLElement;
  private nextBtn!: HTMLElement;
  private rerootBtn!: HTMLElement;
  private viewportEl!: HTMLElement;
  private messageEl!: HTMLElement;
  private hintEl!: HTMLElement;
  private sliderEl!: HTMLElement;
  private trackEl!: HTMLElement;
  private ticksEl!: HTMLElement;
  private thumbEl!: HTMLElement;
  private tooltipEl!: HTMLElement;
  private labelsEl!: HTMLElement;

  private drag: Drag | null = null;
  private wheelAcc = 0;
  private wheelLocked = false;
  private wheelTimer: number | null = null;
  private sliderDragging = false;
  /** Notes edited since their slides were rendered */
  private edited = new Set<string>();
  private rerenderEdited = debounce(() => this.renderEdited(), RERENDER_MS, true);

  constructor(leaf: WorkspaceLeaf, plugin: RelatedReel) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = true;
    this.scope = new Scope(this.app.scope);
    this.scope.register([], "ArrowRight", (e) => this.onArrow(e, 1));
    this.scope.register([], "ArrowLeft", (e) => this.onArrow(e, -1));
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.originPath ? t("viewTitle", basename(this.originPath)) : "Related Carousel";
  }

  override getIcon(): string {
    return ICON;
  }

  override getState(): Record<string, unknown> {
    const state: Record<string, unknown> = { ...super.getState() };
    state.origin = this.originPath;
    const cur = this.entries[this.index];
    if (cur) state.current = cur.path;
    return state;
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const s = (state ?? {}) as ReelState;
    if (typeof s.origin === "string" && s.origin !== this.originPath) {
      // Moving an open carousel to another starting note is recorded, so Back returns to the previous one
      if (this.originPath) result.history = true;
      this.originPath = s.origin;
      this.pendingCurrent = typeof s.current === "string" ? s.current : null;
      this.entries = [];
      this.index = 0;
      await this.rebuild();
    }
    await super.setState(state, result);
  }

  override async onOpen(): Promise<void> {
    this.addAction("file-text", t("switchToNormal"), () => void this.plugin.autoOpen.switchToNormal(this));
    const root = this.contentEl;
    root.empty();
    root.addClass("rr-view");

    const header = root.createDiv({ cls: "rr-header" });
    const info = header.createDiv({ cls: "rr-info" });
    this.originEl = info.createDiv({ cls: "rr-origin" });
    this.originEl.addEventListener("click", () => this.go(originIndex(this.entries)));
    const meta = info.createDiv({ cls: "rr-meta" });
    this.counterEl = meta.createSpan({ cls: "rr-counter" });
    this.kindEl = meta.createSpan({ cls: "rr-kind" });
    const buttons = header.createDiv({ cls: "rr-buttons" });
    const button = (icon: string, label: string, onClick: () => void): HTMLElement => {
      const b = buttons.createEl("button", { cls: "clickable-icon rr-button", attr: { "aria-label": label } });
      setIcon(b, icon);
      b.addEventListener("click", onClick);
      return b;
    };
    this.prevBtn = button("chevron-left", t("btnPrev"), () => this.go(this.index - 1));
    this.nextBtn = button("chevron-right", t("btnNext"), () => this.go(this.index + 1));
    this.rerootBtn = button("crosshair", t("btnReroot"), () => void this.startFromCurrent());
    button("refresh-cw", t("btnRefresh"), () => void this.rebuild(true));
    button("square-pen", t("btnOpen"), () => void this.openCurrentInEditor());

    this.hintEl = root.createDiv({ cls: "rr-hint" });
    this.viewportEl = root.createDiv({ cls: "rr-viewport" });
    this.messageEl = root.createDiv({ cls: "rr-message" });

    this.sliderEl = root.createDiv({ cls: "rr-slider" });
    this.trackEl = this.sliderEl.createDiv({ cls: "rr-track", attr: { role: "slider", "aria-label": t("sliderLabel"), tabindex: "0" } });
    this.ticksEl = this.trackEl.createDiv({ cls: "rr-ticks" });
    this.thumbEl = this.trackEl.createDiv({ cls: "rr-thumb" });
    this.tooltipEl = this.trackEl.createDiv({ cls: "rr-tooltip" });
    this.labelsEl = this.sliderEl.createDiv({ cls: "rr-labels" });

    this.registerGestures();
    this.registerSlider();
    this.registerDomEvent(this.viewportEl, "click", (e) => this.onBodyClick(e));
    this.registerDomEvent(this.viewportEl, "mouseover", (e) => this.onBodyHover(e));
    const ro = new ResizeObserver(() => this.renderSlider());
    ro.observe(this.trackEl);
    this.register(() => ro.disconnect());
    this.watchNavbar();

    if (this.originPath && this.entries.length === 0) await this.rebuild();
    else this.refreshUI();
  }

  override onResize(): void {
    this.updateBottomInset();
  }

  /**
   * On phones, Obsidian's navigation bar can float over the bottom of the view (the floating bar, or the bar
   * in auto full screen), and where it sits depends on the Obsidian version, the theme and the device. So the
   * bar is measured rather than assumed: the slider is lifted by exactly the part of the view the bar covers
   * (or that runs past the bottom of the screen), and sits right under the note, just above the bar.
   */
  private watchNavbar(): void {
    if (!Platform.isMobile) return;
    const doc = this.contentEl.doc;
    let timer: number | null = null;
    const update = () => {
      this.updateBottomInset();
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        this.updateBottomInset();
      }, NAVBAR_SETTLE_MS);
    };
    // The bar is shown, hidden and restyled through classes on the body
    const mo = new MutationObserver(update);
    mo.observe(doc.body, { attributes: true, attributeFilter: ["class", "style"] });
    this.register(() => {
      mo.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    });
    this.registerDomEvent(this.contentEl.win, "resize", update);
    this.registerEvent(this.app.workspace.on("css-change", update));
    this.registerEvent(this.app.workspace.on("layout-change", update));
    update();
  }

  private updateBottomInset(): void {
    if (!Platform.isMobile || !this.sliderEl) return;
    const view = this.contentEl.getBoundingClientRect();
    if (view.height === 0) return; // hidden tab
    let coverTop = Infinity;
    const bar = this.contentEl.doc.querySelector(".mobile-navbar");
    if (isHTMLElement(bar)) {
      const r = bar.getBoundingClientRect();
      const cs = getComputedStyle(bar);
      const shown = r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.05;
      if (shown && r.left < view.right && r.right > view.left) coverTop = r.top;
    }
    const inset = bottomInset(view.bottom, this.contentEl.win.innerHeight, coverTop, NAVBAR_GAP_PX);
    this.contentEl.setCssProps({ "--rr-bottom-inset": `${inset}px` });
  }

  override async onClose(): Promise<void> {
    this.rerenderEdited.cancel();
    this.clearSlides();
    if (this.wheelTimer !== null) window.clearTimeout(this.wheelTimer);
  }

  /** Waits until the metadata cache has resolved links, so a reel restored at startup is complete. */
  private waitForCache(): Promise<void> {
    const mc = this.app.metadataCache as unknown as { resolved?: boolean };
    if (mc.resolved !== false) return Promise.resolve();
    return new Promise((resolve) => {
      const ref = this.app.metadataCache.on("resolved", () => {
        this.app.metadataCache.offref(ref);
        resolve();
      });
      this.registerEvent(ref);
    });
  }

  /**
   * Computes the reel. The reel is computed only when the view opens and when asked to (the rebuild button,
   * the command, a settings change), so notes do not move while you read. `keep` keeps the current note in view.
   */
  async rebuild(keep = false): Promise<void> {
    if (!this.originPath || !this.viewportEl) return;
    const token = ++this.building;
    const keepPath = keep ? this.entries[this.index]?.path ?? null : this.pendingCurrent;
    this.pendingCurrent = null;
    this.messageEl.setText(t("loading"));
    await this.waitForCache();
    if (token !== this.building) return;
    // The first carousel after body words are turned on reads every note; say so, since it can take a while
    if (this.plugin.settings.bodyWeightPercent > 0 && this.plugin.bodies.isEmpty()) this.messageEl.setText(t("loadingBodies"));
    if (token !== this.building) return;
    const origin = this.app.vault.getAbstractFileByPath(this.originPath);
    if (!(origin instanceof TFile)) {
      this.clearSlides();
      this.entries = [];
      this.index = 0;
      this.messageEl.setText(t("originMissing", this.originPath));
      this.refreshUI();
      return;
    }
    // Reading note text for body words can take a moment the first time; the old slides stay until then
    const entries = await collectReel(this.app, origin, this.plugin.settings, this.plugin.bodies, this.plugin.cache);
    if (token !== this.building) return;
    this.clearSlides();
    this.entries = entries;
    const at = keepPath ? this.entries.findIndex((e) => e.path === keepPath) : -1;
    this.index = at >= 0 ? at : originIndex(this.entries);
    this.messageEl.setText(this.entries.length <= 1 ? t("noRelated") : "");
    this.refreshUI();
  }

  /** Follows renames of notes in the reel without recomputing it. */
  onRename(file: TFile, oldPath: string): void {
    let changed = false;
    if (this.originPath === oldPath) {
      this.originPath = file.path;
      changed = true;
    }
    for (const e of this.entries) {
      if (e.path === oldPath) {
        e.path = file.path;
        changed = true;
      }
    }
    for (const s of this.slides.values()) {
      if (s.path === oldPath) {
        s.path = file.path;
        const title = s.el.querySelector(".rr-note-title");
        if (title) title.setText(file.basename);
      }
    }
    if (changed) {
      this.renderSlider();
      this.refreshTabTitle();
      this.updateHeader();
      this.app.workspace.requestSaveLayout();
    }
  }

  /**
   * Re-renders a slide whose note was deleted, so it shows that the note is gone. When the starting note
   * itself is deleted, the carousel says so instead of showing a start that no longer exists.
   */
  onDelete(path: string): void {
    if (path === this.originPath) {
      void this.rebuild();
      return;
    }
    for (const s of [...this.slides.values()]) {
      if (s.path === path) this.removeSlide(s.index);
    }
    this.ensureSlides();
    this.layout(0, false);
  }

  /**
   * Shows the edits made to a note (in another tab, or by sync) on its slides. The order of the carousel is
   * kept, so notes do not move while you read; only the text of the slides is rendered again.
   */
  onModify(path: string): void {
    if (![...this.slides.values()].some((s) => s.path === path)) return;
    this.edited.add(path);
    this.rerenderEdited();
  }

  private renderEdited(): void {
    // Wait until a drag is over, so the slides do not jump under the finger
    if (this.drag || this.sliderDragging) {
      this.rerenderEdited();
      return;
    }
    const edited = this.edited;
    this.edited = new Set();
    for (const s of [...this.slides.values()]) {
      if (!edited.has(s.path)) continue;
      const scrollTop = s.el.querySelector(".rr-slide-scroll")?.scrollTop ?? 0;
      this.removeSlide(s.index);
      this.createSlide(s.index, scrollTop);
    }
    this.layout(0, false);
  }

  /**
   * Starts the carousel again from the note in view, in the same tab. The change is recorded in the tab's
   * history, so Back returns to the carousel of the previous starting note.
   */
  async startFromCurrent(): Promise<void> {
    const e = this.entries[this.index];
    if (!e || e.kind === "origin" || !(this.app.vault.getAbstractFileByPath(e.path) instanceof TFile)) return;
    await this.leaf.setViewState({ type: VIEW_TYPE, active: true, state: { origin: e.path } });
  }

  go(target: number, animate = true): void {
    if (this.entries.length === 0) return;
    const i = Math.max(0, Math.min(this.entries.length - 1, target));
    if (i === this.index) {
      this.layout(0, animate);
      return;
    }
    this.index = i;
    this.ensureSlides();
    this.layout(0, animate);
    this.updateHeader();
    this.renderSlider();
    this.app.workspace.requestSaveLayout();
  }

  async openCurrentInEditor(): Promise<void> {
    const entry = this.entries[this.index];
    const file = entry ? this.app.vault.getAbstractFileByPath(entry.path) : null;
    if (file instanceof TFile) await this.plugin.autoOpen.openNormal(this.app.workspace.getLeaf("tab"), file);
  }

  private refreshUI(): void {
    this.ensureSlides();
    this.layout(0, false);
    this.updateHeader();
    this.renderSlider();
    this.refreshTabTitle();
    this.updateHint();
  }

  /**
   * Suggests turning on body words when few notes are related to the starting note. The hint always says
   * what turning them on costs (reading every note, memory, a new order for every carousel) and how to undo
   * it, and it can be turned off for good.
   */
  updateHint(): void {
    if (!this.hintEl) return;
    const s = this.plugin.settings;
    const show = suggestBodyWords(this.entries, s.bodyWeightPercent, s.bodyHint);
    this.hintEl.empty();
    if (!show) return;
    this.hintEl.createDiv({ cls: "rr-hint-text", text: t("hintText") });
    const notes = this.app.vault.getMarkdownFiles().length;
    this.hintEl.createDiv({ cls: "rr-hint-caution", text: t("hintCaution", notes, t("setBodyWeightName")) });
    const buttons = this.hintEl.createDiv({ cls: "rr-hint-buttons" });
    const on = buttons.createEl("button", { cls: "mod-cta", text: t("hintEnable") });
    on.addEventListener("click", () => void this.plugin.enableBodyWords());
    const off = buttons.createEl("button", { text: t("hintDismiss") });
    off.addEventListener("click", () => void this.plugin.dismissBodyHint());
  }

  private refreshTabTitle(): void {
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
  }

  // ---- Slides ----

  private clearSlides(): void {
    for (const i of [...this.slides.keys()]) this.removeSlide(i);
  }

  private removeSlide(i: number): void {
    const s = this.slides.get(i);
    if (!s) return;
    this.removeChild(s.comp);
    s.el.remove();
    this.slides.delete(i);
  }

  /** Keeps only the current note and its neighbors rendered. */
  private ensureSlides(): void {
    const n = this.entries.length;
    for (const [i, s] of [...this.slides]) {
      if (Math.abs(i - this.index) > 1 || this.entries[i]?.path !== s.path) this.removeSlide(i);
    }
    for (let i = this.index - 1; i <= this.index + 1; i++) {
      if (i < 0 || i >= n || this.slides.has(i)) continue;
      this.createSlide(i);
    }
  }

  /** `scrollTop`: where to scroll the slide once it is rendered (to keep the place when it is rendered again). */
  private createSlide(i: number, scrollTop = 0): void {
    const entry = this.entries[i];
    if (!entry) return;
    const el = this.viewportEl.createDiv({ cls: "rr-slide" });
    el.dataset.index = String(i);
    const comp = new Component();
    this.addChild(comp);
    const slide: Slide = { index: i, path: entry.path, el, comp };
    this.slides.set(i, slide);
    this.positionSlide(slide, 0);
    void this.renderSlide(slide, entry, scrollTop);
  }

  private async renderSlide(slide: Slide, entry: ReelEntry, scrollTop = 0): Promise<void> {
    const scroller = slide.el.createDiv({ cls: "rr-slide-scroll" });
    const page = scroller.createDiv({ cls: "rr-page" });
    const file = this.app.vault.getAbstractFileByPath(entry.path);
    if (!(file instanceof TFile)) {
      page.createDiv({ cls: "rr-note-missing", text: t("noteMissing", entry.path) });
      return;
    }
    page.createDiv({ cls: "rr-note-title inline-title", text: file.basename });
    if (entry.sharedTags?.length || entry.sharedTitleWords?.length || entry.sharedBodyWords?.length) {
      const tags = page.createDiv({ cls: "rr-shared-tags" });
      for (const tag of entry.sharedTags ?? []) tags.createSpan({ cls: "rr-shared-tag", text: `#${tag}` });
      // A word shared both in the titles and in the text is shown once, as a title word
      const titleSet = new Set(entry.sharedTitleWords ?? []);
      for (const w of entry.sharedTitleWords ?? []) tags.createSpan({ cls: "rr-shared-word rr-shared-title-word", text: w, attr: { "aria-label": t("relTitleWords") } });
      for (const w of entry.sharedBodyWords ?? []) {
        if (!titleSet.has(w)) tags.createSpan({ cls: "rr-shared-word", text: w, attr: { "aria-label": t("relBodyWords") } });
      }
    }
    const body = page.createDiv({ cls: "rr-body markdown-preview-view markdown-rendered" });
    try {
      const text = await this.app.vault.cachedRead(file);
      if (!this.slides.has(slide.index) || this.slides.get(slide.index) !== slide) return;
      const fmEnd = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset;
      const md = fmEnd !== undefined ? text.slice(fmEnd) : text;
      if (md.trim() === "") body.createDiv({ cls: "rr-empty-note", text: t("emptyNote") });
      else {
        await MarkdownRenderer.render(this.app, md, body, file.path, slide.comp);
        // Wide tables scroll sideways inside their own wrapper instead of squeezing their columns
        for (const table of Array.from(body.querySelectorAll("table"))) {
          const wrap = createDiv({ cls: "rr-table-wrap" });
          table.replaceWith(wrap);
          wrap.appendChild(table);
        }
      }
      if (scrollTop > 0) scroller.scrollTop = scrollTop;
    } catch (e) {
      console.error("[Related Carousel] render failed", e);
      body.createDiv({ cls: "rr-error", text: t("renderFailed", errorMessage(e)) });
    }
  }

  private positionSlide(s: Slide, dragPx: number): void {
    const offset = s.index - this.index;
    s.el.setCssProps({ "--rr-offset": `${offset * 100}%`, "--rr-drag": `${dragPx}px` });
    s.el.toggleClass("rr-current", offset === 0);
    s.el.setAttr("aria-hidden", offset === 0 ? null : "true");
  }

  private layout(dragPx: number, animate: boolean): void {
    this.viewportEl.toggleClass("rr-animate", animate);
    for (const s of this.slides.values()) this.positionSlide(s, dragPx);
  }

  // ---- Header ----

  private updateHeader(): void {
    if (!this.counterEl) return;
    const n = this.entries.length;
    const e = this.entries[this.index];
    this.originEl.setText(basename(this.originPath));
    this.counterEl.setText(n > 0 ? t("counter", this.index + 1, n) : "");
    let kind = "";
    if (e) {
      if (e.kind === "origin") kind = t("kindOrigin");
      else if (e.kind === "hub") kind = t("kindHub", (e.hubScore ?? 0).toFixed(2)) + (e.linkOut ? ` · ${t("alsoLinked")}` : "");
      else kind = [t("kindRelated", (e.relevance ?? 0).toFixed(2)), ...relationLabels(e)].join(" · ");
    }
    this.kindEl.setText(kind);
    this.kindEl.dataset.section = e?.section ?? "";
    this.rerootBtn.toggleClass("is-disabled", !e || e.kind === "origin");
    this.prevBtn.toggleClass("is-disabled", this.index <= 0);
    this.nextBtn.toggleClass("is-disabled", this.index >= n - 1);
  }

  // ---- Slider ----

  private fraction(i: number): number {
    const n = this.entries.length;
    return n <= 1 ? 0 : i / (n - 1);
  }

  private renderSlider(): void {
    if (!this.ticksEl) return;
    const n = this.entries.length;
    this.ticksEl.empty();
    this.labelsEl.empty();
    this.sliderEl.toggleClass("rr-hidden", n === 0);
    if (n === 0) return;
    const sections: Section[] = this.entries.map((e) => e.section);
    const pct = (i: number) => `${this.fraction(i) * 100}%`;

    // Section bands and boundaries
    const ranges: { section: Section; from: number; to: number }[] = [];
    sections.forEach((s, i) => {
      const last = ranges[ranges.length - 1];
      if (last && last.section === s) last.to = i;
      else ranges.push({ section: s, from: i, to: i });
    });
    const sectionName: Record<Section, () => string> = {
      hub: () => t("sectionHubs"),
      origin: () => t("sectionOrigin"),
      related: () => t("sectionRelated"),
    };
    ranges.forEach((r, k) => {
      const count = r.to - r.from + 1;
      if (r.section === "origin") {
        this.labelsEl.createSpan({ cls: "rr-label rr-label-origin", text: sectionName.origin() });
        return;
      }
      // Bands reach halfway to the neighboring notes, so each boundary sits between two sections
      const from = n <= 1 ? 0 : Math.max(0, (r.from - 0.5) / (n - 1));
      const to = n <= 1 ? 1 : Math.min(1, (r.to + 0.5) / (n - 1));
      const band = this.ticksEl.createDiv({ cls: `rr-band rr-band-${r.section}` });
      band.setCssProps({ "--rr-left": `${from * 100}%`, "--rr-width": `${(to - from) * 100}%` });
      // Boundaries next to the origin are marked by its own tick
      const prev = ranges[k - 1];
      if (prev && prev.section !== "origin") {
        const div = this.ticksEl.createDiv({ cls: "rr-boundary" });
        div.setCssProps({ "--rr-left": `${from * 100}%` });
      }
      const label = this.labelsEl.createSpan({ cls: `rr-label rr-label-${r.section}`, text: t("sectionCount", sectionName[r.section](), count) });
      label.setCssProps({ "--rr-grow": String(count) });
    });

    // Ticks, thinned when they do not fit
    const width = this.ticksEl.clientWidth;
    for (const i of visibleTicks(sections, this.index, width, TICK_GAP_PX)) {
      const e = this.entries[i];
      if (!e) continue;
      const tick = this.ticksEl.createDiv({ cls: `rr-tick rr-tick-${e.section}` });
      if (e.section === "related") tick.addClass(`rr-rel-${relationClass(e)}`);
      if (i === this.index) tick.addClass("rr-tick-current");
      tick.setCssProps({ "--rr-left": pct(i) });
    }
    if (!this.sliderDragging) this.placeThumb(this.index);
    this.trackEl.setAttr("aria-valuemin", "1");
    this.trackEl.setAttr("aria-valuemax", String(n));
    this.trackEl.setAttr("aria-valuenow", String(this.index + 1));
    this.trackEl.setAttr("aria-valuetext", basename(this.entries[this.index]?.path ?? ""));
  }

  private placeThumb(i: number): void {
    const left = `${this.fraction(i) * 100}%`;
    this.thumbEl.setCssProps({ "--rr-left": left });
    this.tooltipEl.setCssProps({ "--rr-left": left });
    this.thumbEl.dataset.section = this.entries[i]?.section ?? "";
  }

  private indexAt(clientX: number): number {
    const rect = this.ticksEl.getBoundingClientRect();
    const n = this.entries.length;
    if (n <= 1 || rect.width <= 0) return 0;
    const f = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(f * (n - 1));
  }

  private registerSlider(): void {
    let pending = this.index;
    const show = (i: number) => {
      pending = i;
      this.placeThumb(i);
      this.tooltipEl.setText(basename(this.entries[i]?.path ?? ""));
    };
    this.registerDomEvent(this.trackEl, "pointerdown", (e) => {
      if (this.entries.length <= 1 || e.button !== 0) return;
      e.preventDefault();
      try { this.trackEl.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      this.sliderDragging = true;
      this.sliderEl.addClass("rr-dragging");
      show(this.indexAt(e.clientX));
    });
    this.registerDomEvent(this.trackEl, "pointermove", (e) => {
      if (!this.sliderDragging) return;
      show(this.indexAt(e.clientX));
    });
    const end = (commit: boolean) => {
      if (!this.sliderDragging) return;
      this.sliderDragging = false;
      this.sliderEl.removeClass("rr-dragging");
      if (commit) this.go(pending, Math.abs(pending - this.index) === 1);
      else this.placeThumb(this.index);
    };
    this.registerDomEvent(this.trackEl, "pointerup", () => end(true));
    this.registerDomEvent(this.trackEl, "pointercancel", () => end(false));
    this.registerDomEvent(this.trackEl, "keydown", (e) => {
      if (e.key === "Home") this.go(0);
      else if (e.key === "End") this.go(this.entries.length - 1);
      else return;
      e.preventDefault();
    });
    // Keep the system's edge swipes (such as opening a sidebar on mobile) from starting on the slider
    for (const type of ["touchstart", "touchmove"] as const) {
      this.registerDomEvent(this.sliderEl, type, (e) => e.stopPropagation(), { passive: true });
    }
  }

  // ---- Gestures ----

  private registerGestures(): void {
    const vp = this.viewportEl;
    this.registerDomEvent(vp, "pointerdown", (e) => {
      if (!this.plugin.settings.gestures || e.pointerType === "mouse" || this.entries.length <= 1) return;
      if (!e.isPrimary) {
        this.cancelDrag();
        return;
      }
      this.drag = { pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, dx: 0, mode: "pending", target: e.target };
    });
    this.registerDomEvent(vp, "pointermove", (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.pointerId) return;
      const dx = e.clientX - d.x0;
      const dy = e.clientY - d.y0;
      if (d.mode === "pending") {
        if (Math.hypot(dx, dy) < DECIDE_PX) return;
        // Finger moving left scrolls a wide table towards its end; let such content scroll first.
        if (Math.abs(dx) > Math.abs(dy) * HORIZONTAL_RATIO && !canScrollX(d.target, vp, -Math.sign(dx))) {
          d.mode = "horizontal";
          try { vp.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
          vp.addClass("rr-dragging");
        } else {
          d.mode = "ignore";
          return;
        }
      }
      if (d.mode !== "horizontal") return;
      e.preventDefault();
      const atEdge = (dx > 0 && this.index === 0) || (dx < 0 && this.index === this.entries.length - 1);
      d.dx = atEdge ? dx / 3 : dx;
      this.layout(d.dx, false);
    });
    const finish = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.pointerId) return;
      this.drag = null;
      if (d.mode !== "horizontal") return;
      vp.removeClass("rr-dragging");
      vp.addClass("rr-suppress-click");
      window.setTimeout(() => vp.removeClass("rr-suppress-click"), 0);
      const width = vp.clientWidth || 1;
      const speed = d.dx / Math.max(1, e.timeStamp - d.t0);
      if (e.type === "pointerup" && (d.dx < -width * SWIPE_FRACTION || (d.dx < -FLICK_PX && speed < -FLICK_SPEED))) this.go(this.index + 1);
      else if (e.type === "pointerup" && (d.dx > width * SWIPE_FRACTION || (d.dx > FLICK_PX && speed > FLICK_SPEED))) this.go(this.index - 1);
      else this.layout(0, true);
    };
    this.registerDomEvent(vp, "pointerup", finish);
    this.registerDomEvent(vp, "pointercancel", finish);
    // Suppress the click that follows a horizontal drag
    this.registerDomEvent(vp, "click", (e) => {
      if (vp.hasClass("rr-suppress-click")) {
        e.preventDefault();
        e.stopPropagation();
        vp.removeClass("rr-suppress-click");
      }
    }, { capture: true });

    // Inside the view, horizontal touch gestures belong to the reel, not to the sidebar swipe of the mobile app
    for (const type of ["touchstart", "touchmove"] as const) {
      this.registerDomEvent(vp, type, (e) => {
        if (this.plugin.settings.gestures && this.entries.length > 1) e.stopPropagation();
      }, { passive: true });
    }

    // Two-finger trackpad swipes (desktop)
    this.registerDomEvent(vp, "wheel", (e) => this.onWheel(e), { passive: false });
  }

  private cancelDrag(): void {
    if (this.drag?.mode === "horizontal") {
      this.viewportEl.removeClass("rr-dragging");
      this.layout(0, true);
    }
    this.drag = null;
  }

  private onWheel(e: WheelEvent): void {
    if (!this.plugin.settings.gestures || this.entries.length <= 1 || e.ctrlKey) return;
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (!this.wheelLocked && this.wheelAcc === 0 && !horizontal) return;
    if (!this.wheelLocked && this.wheelAcc === 0 && canScrollX(e.target, this.viewportEl, Math.sign(e.deltaX))) return;
    if (horizontal) e.preventDefault();
    if (this.wheelTimer !== null) window.clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => {
      this.wheelAcc = 0;
      this.wheelLocked = false;
      this.wheelTimer = null;
    }, WHEEL_QUIET_MS);
    if (this.wheelLocked || !horizontal) return;
    this.wheelAcc += e.deltaX;
    if (Math.abs(this.wheelAcc) >= WHEEL_THRESHOLD) {
      // Fingers moving right to left give a positive deltaX: the next note comes in from the right
      this.go(this.index + Math.sign(this.wheelAcc));
      this.wheelLocked = true;
    }
  }

  private onArrow(e: KeyboardEvent, dir: number): boolean | void {
    if (isTextInput(e.target) || this.entries.length === 0) return true;
    this.go(this.index + dir);
    return false;
  }

  // ---- Links in rendered notes ----

  private onBodyClick(e: MouseEvent): void {
    const el = e.target;
    if (!(el instanceof Element)) return;
    const path = this.entries[this.index]?.path ?? "";
    const a = el.closest("a");
    if (a && a.classList.contains("internal-link")) {
      e.preventDefault();
      const href = a.dataset.href ?? a.getAttribute("href") ?? "";
      // Links open outside the reel, so the reel stays where it is
      void this.app.workspace.openLinkText(href, path, Keymap.isModEvent(e) || "tab");
      return;
    }
    // Rendered checkboxes are not saved back to the note, so they are not toggled
    if (el.closest("input.task-list-item-checkbox")) e.preventDefault();
  }

  private onBodyHover(e: MouseEvent): void {
    const el = e.target;
    if (!(el instanceof Element)) return;
    const a = el.closest("a.internal-link");
    if (!isHTMLElement(a)) return;
    this.app.workspace.trigger("hover-link", {
      event: e,
      source: VIEW_TYPE,
      hoverParent: this,
      targetEl: a,
      linktext: a.dataset.href ?? a.getAttribute("href"),
      sourcePath: this.entries[this.index]?.path ?? "",
    });
  }
}
