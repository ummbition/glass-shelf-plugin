import { Menu, Platform } from "obsidian";
import type { WorkspaceItem, WorkspaceLeaf } from "obsidian";
import { tr, INJECTED } from "./util";
import type { GlassShelfPlugin } from "./host";

// 태블릿 서랍 위아래 나누기 (체험, 사용자 요청): 데스크톱 패널처럼 서랍 안을 위아래로 나눠 두 보기를 함께 본다.
// Obsidian 서랍은 고른 보기 하나만 화면에 붙이고 나머지는 떼어 둔다(recomputeChildrenDimensions 가 고른 칸을 갈아 끼운다).
// 그래서 아래 칸(.lg-dsplit)을 서랍 탭 칸 안에 따로 두고, ··· 메뉴에서 고른 보기의 요소를 거기에 옮겨 붙인다.
// Obsidian 메서드는 가로채지 않는다. 그 보기를 위 칸에서 고르면 Obsidian 이 위로 가져가므로 그동안은 아래 칸을 접는다.
// 고른 보기는 보기 종류(view type)로 기억한다(설정 drawerBottom)

type Drawer = WorkspaceItem & { children: WorkspaceLeaf[]; currentTab?: number };

export const drawerSplitMethods = {
  drawerSplitOn(this: GlassShelfPlugin) {
    return Platform.isTablet;
  },

  // 서랍 ··· 메뉴에 아래 칸 고르기를 단다 (sidebar setupDrawerMore 가 부른다)
  drawerSplitMenu(this: GlassShelfPlugin, menu: Menu, drawer: WorkspaceItem, side: "left" | "right") {
    if (!this.drawerSplitOn()) return;
    const d = drawer as Drawer;
    const cur = d.children[d.currentTab || 0];
    const pinned = this.settings.drawerBottom[side] || "";
    const others = d.children.filter((l) => l !== cur);
    if (!others.length) return;
    menu.addSeparator();
    menu.addItem((item) => {
      item.setTitle(tr("아래 칸에 함께 보기", "Show below")).setIcon("rows-2");
      const sub = item.setSubmenu();
      for (const l of others) {
        const type = l.view.getViewType();
        sub.addItem((si) =>
          si
            .setTitle(l.getDisplayText())
            .setIcon(l.view.getIcon())
            .setChecked(type === pinned)
            .onClick(() => this.drawerSplitSet(drawer, side, type === pinned ? "" : type))
        );
      }
      if (pinned) sub.addItem((si) => si.setTitle(tr("나누지 않기", "No split")).setIcon("square").onClick(() => this.drawerSplitSet(drawer, side, "")));
    });
  },

  drawerSplitSet(this: GlassShelfPlugin, drawer: WorkspaceItem, side: "left" | "right", type: string) {
    this.settings.drawerBottom = { ...this.settings.drawerBottom, [side]: type };
    void this.saveSettings();
    this.drawerSplitSync(drawer, side);
  },

  // 서랍마다 한 번: 위 칸 보기가 바뀌면(고른 칸 교체) 아래 칸을 다시 맞춘다
  drawerSplitWire(this: GlassShelfPlugin, drawer: WorkspaceItem | null, side: "left" | "right") {
    const c = drawer && drawer.containerEl;
    const content = c && c.querySelector<HTMLElement>(".workspace-drawer-active-tab-content");
    if (!drawer || !c || !content || c.lgDsplitWired) return;
    c.lgDsplitWired = true;
    const obs = new MutationObserver(() => !this.unloaded && this.drawerSplitSync(drawer, side));
    obs.observe(content, { childList: true });
    this.observers.push(obs);
    this.register(() => {
      c.lgDsplitWired = false;
      const slot = c.querySelector<HTMLElement>(".lg-dsplit");
      // 옮겨 붙인 보기 요소는 떼어 둔다(Obsidian 이 고를 때 다시 붙인다)
      if (slot) {
        slot.querySelectorAll<HTMLElement>(":scope > .workspace-leaf").forEach((l) => l.remove());
        slot.remove();
      }
      c.classList.remove("lg-dsplit-on");
    });
    this.drawerSplitSync(drawer, side);
  },

  drawerSplitSync(this: GlassShelfPlugin, drawer: WorkspaceItem, side: "left" | "right") {
    const d = drawer as Drawer;
    const c = d.containerEl;
    const box = c.querySelector<HTMLElement>(".workspace-drawer-tab-container");
    if (!box) return;
    const type = this.drawerSplitOn() ? this.settings.drawerBottom[side] || "" : "";
    const cur = d.children[d.currentTab || 0];
    const leaf = type ? d.children.find((l) => l.view.getViewType() === type) || null : null;
    const show = !!leaf && leaf !== cur;
    let slot = box.querySelector<HTMLElement>(":scope > .lg-dsplit");
    if (!show) {
      // 아래 칸 보기를 위에서 골랐으면 Obsidian 이 이미 위로 가져갔다. 아니면(나누기를 끔) 떼어 둔다
      if (slot) {
        slot.querySelectorAll<HTMLElement>(":scope > .workspace-leaf").forEach((l) => {
          if (!cur || l !== cur.containerEl) l.remove();
        });
      }
      c.classList.toggle("lg-dsplit-on", false);
      return;
    }
    if (!slot) {
      slot = box.createDiv({ cls: ["lg-dsplit", INJECTED] });
      slot.createDiv({ cls: "lg-dsplit-title" });
    }
    const title = slot.querySelector<HTMLElement>(":scope > .lg-dsplit-title");
    if (title && title.textContent !== leaf.getDisplayText()) title.setText(leaf.getDisplayText());
    // 다른 보기 요소가 남아 있으면 떼고 고른 보기를 붙인다
    slot.querySelectorAll<HTMLElement>(":scope > .workspace-leaf").forEach((l) => l !== leaf.containerEl && l.remove());
    if (leaf.containerEl.parentElement !== slot) slot.appendChild(leaf.containerEl);
    c.classList.toggle("lg-dsplit-on", true);
    // 늦게 불러오는 보기는 깨우고, 붙인 뒤 크기를 다시 재게 한다
    void leaf.loadIfDeferred();
    window.requestAnimationFrame(() => {
      if (!this.unloaded && leaf.containerEl.parentElement === slot) leaf.onResize();
    });
  },
};
