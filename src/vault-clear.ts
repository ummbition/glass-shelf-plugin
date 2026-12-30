import { Platform } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { els } from "./util";
import type { GlassShelfPlugin } from "./host";

// 왼쪽 패널 아래에는 보관함 줄(.workspace-sidedock-vault-profile)이 떠 있다. 코어 보기는 테마가 목록을 그 밑으로 지나가게 맞춰 두었고,
// 플러그인 보기(사용자 설치)는 여기서 화면을 보고 맞춘다 (사용자 요청: 플러그인마다 고치지 않고 우리 쪽 규칙 하나로).
// 보기 안에서 패널 바닥에 닿은 요소를 찾아, 스크롤되는 칸이면 칸 안쪽 끝을 보관함 줄만큼 비우고(.lg-vault-pad: 목록이 보관함 줄 밑으로 비치며 지나간다),
// 스크롤되지 않는 바닥 영역(달력·입력칸·버튼 줄)이면 그만큼 위로 올린다(.lg-vault-lift). 칸 바탕은 건드리지 않아 패널 끝까지 그대로 깔린다
const CORE_VIEWS = new Set(["file-explorer", "search", "bookmarks", "tag", "outline", "backlink", "outgoing-link", "all-properties", "file-properties", "localgraph", "graph", "empty"]);
// 그림·캔버스·웹 화면은 바닥에 닿아도 손대지 않는다
const SKIP_TAGS = new Set(["CANVAS", "SVG", "IFRAME", "WEBVIEW", "VIDEO", "IMG"]);
const MARKS = ["lg-vault-pad", "lg-vault-lift"];

export const vaultClearMethods = {
  vaultClearAll(this: GlassShelfPlugin) {
    if (Platform.isMobile || this.unloaded) return;
    const ws = this.app.workspace;
    ws.iterateAllLeaves((leaf) => {
      if (leaf.getRoot() === ws.leftSplit) this.vaultClear(leaf);
    });
  },

  // 한 보기를 맞춘다. 보기 칸·크기·자식이 바뀌면 다시 맞추게 감시를 단다(보기 칸마다 한 번)
  vaultClear(this: GlassShelfPlugin, leaf: WorkspaceLeaf) {
    const root = leaf.view && leaf.view.containerEl;
    if (!root) return;
    const clear = () => root.querySelectorAll<HTMLElement>(".lg-vault-pad, .lg-vault-lift").forEach((e) => {
      e.classList.remove(...MARKS);
      e.style.removeProperty("--lg-vault-pb");
      e.style.removeProperty("--lg-vault-mb");
    });
    const type = leaf.view.getViewType();
    const doc = root.ownerDocument;
    const vault = doc.querySelector<HTMLElement>(".workspace-split.mod-left-split .workspace-sidedock-vault-profile");
    if (CORE_VIEWS.has(type) || !vault || !vault.getClientRects().length || !root.getClientRects().length) return clear();
    const lr = root.getBoundingClientRect();
    const vr = vault.getBoundingClientRect();
    // 보관함 줄과 겹치는 높이 (아래 묶음만 겹친다)
    const h = Math.round(lr.bottom - vr.top);
    if (h <= 0) return clear();
    if (!root.lgVaultObs) {
      const win = doc.defaultView || window;
      let timer = 0;
      const again = () => {
        if (timer) return;
        // 목록을 스크롤하는 동안 줄이 계속 바뀌어도 자주 다시 재지 않게 묶는다
        timer = win.setTimeout(() => {
          timer = 0;
          if (!this.unloaded && root.isConnected) this.vaultClear(leaf);
        }, 150);
      };
      const mo = new win.MutationObserver(again);
      mo.observe(root, { childList: true, subtree: true });
      const ro = new win.ResizeObserver(again);
      ro.observe(root);
      root.lgVaultObs = mo;
      this.observers.push(mo, ro);
      this.register(() => {
        clear();
        delete root.lgVaultObs;
      });
    }
    const content = root.querySelector<HTMLElement>(":scope > .view-content") || root;
    const pads: HTMLElement[] = [];
    const lifts: HTMLElement[] = [];
    const bottomOf = (e: HTMLElement) => e.getBoundingClientRect().bottom;
    // 패널 바닥에 닿은(1px 안) 보이는 자식
    const atBottom = (e: HTMLElement) => els(e.children).filter((k) => {
      if (SKIP_TAGS.has(k.tagName.toUpperCase())) return false;
      const r = k.getBoundingClientRect();
      return r.height > 0 && r.width > 0 && Math.abs(r.bottom - lr.bottom) <= 1.5;
    });
    // 지금 넘치지 않아도 스크롤 칸이면 비운다: 목록이 늘어 넘치는 순간 마지막 줄이 보관함 줄 밑에 깔리지 않게
    const scrollable = (e: HTMLElement) => {
      const oy = getComputedStyle(e).overflowY;
      return oy === "auto" || oy === "scroll";
    };
    const walk = (e: HTMLElement, depth: number) => {
      if (depth > 12) return;
      const kids = atBottom(e);
      // 스크롤 칸이라도 넘치지 않고 자식 하나가 칸을 꽉 채우면 감싸기일 뿐이다(Obsidian 보기 칸 .view-content 등): 그 안으로 들어간다
      const wrapper = e.scrollHeight <= e.clientHeight + 1 && kids.some((k) => k.getBoundingClientRect().height >= e.clientHeight - 1);
      if (scrollable(e) && !wrapper) {
        pads.push(e);
        return;
      }
      if (!kids.length) {
        // 바닥에 붙은 고정 영역. 보기 거의 전체를 차지하는 것(지도·그림 판 등)은 올리지 않는다
        if (e !== content && e.getBoundingClientRect().height < lr.height * 0.5) lifts.push(e);
        return;
      }
      kids.forEach((k) => walk(k, depth + 1));
    };
    // 이미 맞춘 것은 표시를 떼고 원래 크기로 잰다
    clear();
    if (Math.abs(bottomOf(content) - lr.bottom) <= 1.5) walk(content, 0);
    for (const e of pads) {
      e.style.setProperty("--lg-vault-pb", getComputedStyle(e).paddingBottom);
      e.classList.add("lg-vault-pad");
    }
    for (const e of lifts) {
      e.style.setProperty("--lg-vault-mb", getComputedStyle(e).marginBottom);
      e.classList.add("lg-vault-lift");
    }
    root.style.setProperty("--lg-vault-gap", `${h}px`);
  },
};
