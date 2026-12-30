import { Platform } from "obsidian";
import type { WorkspaceItem, WorkspaceLeaf } from "obsidian";
import { INJECTED, els, isEl } from "./util";
import { EASE } from "./constants";
import type { GlassShelfPlugin } from "./host";

// 태블릿 위젯 (체험, 사용자 요청): 서랍 안 보기를 데스크톱 위젯처럼 둥근 유리 틀 하나로 그린다(테마 .workspace-drawer.lg-dwg).
// 서랍 위 보기 전환 줄은 숨기고, 틀 밖 편집창 쪽에 점(.lg-dwg-dots)만 둔다(화살표·펼치기 없음, 사용자 요청).
// 틀 위에서 좌우로 밀면 이전·다음 탭으로 넘기고(위아래는 그대로 스크롤), 넘길 때는 카드가 좌우로 넘어간다.
// 보기는 Obsidian 이 서랍에 하나만 붙이므로(recomputeChildrenDimensions), 넘기는 동안만 옛 보기 요소를 다시 붙여 움직인 뒤 뗀다.
// Obsidian 메서드는 가로채지 않는다: 탭을 바꿀 때는 공개 API(revealLeaf)를 쓴다

type Drawer = WorkspaceItem & { children: WorkspaceLeaf[]; currentTab?: number };

// 넘기기 시간(ms)과 작은 카드 크기, 좌우로 밀어 넘기는 거리(px)
const DWG_MS = 520;
const DWG_SCALE = 0.92;
const DWG_SWIPE = 48;
// 휠·트랙패드로 넘기기: 이만큼 모이면 한 칸, 이만큼(ms) 멈추면 모은 칸만큼 넘긴다 (데스크톱 위젯과 같다)
const DWG_WHEEL_STEP = 100;
const DWG_WHEEL_IDLE_MS = 180;

export const widgetTabletMethods = {
  // 태블릿 서랍을 위젯으로 (core refresh 의 모바일 쪽에서 부른다)
  drawerWidget(this: GlassShelfPlugin, drawer: WorkspaceItem | null, side: "left" | "right") {
    const c = drawer && drawer.containerEl;
    if (!drawer || !c) return;
    const on = Platform.isTablet && this.tabAnimOf(side) === "widget";
    if (c.classList.contains("lg-dwg") !== on) c.classList.toggle("lg-dwg", on);
    const box = c.querySelector<HTMLElement>(".workspace-drawer-tab-container");
    const content = c.querySelector<HTMLElement>(".workspace-drawer-active-tab-content");
    if (!box || !content) return;
    // 틀 안에서 시작한 터치는 Obsidian 서랍 밀기가 건너뛴다 (좌우로 밀어 탭을 넘긴다)
    if (on) content.dataset.ignoreSwipe = "true";
    else if (content.dataset.ignoreSwipe) delete content.dataset.ignoreSwipe;
    if (!on) {
      box.querySelectorAll(".lg-dwg-dots, .lg-dwg-title").forEach((e) => e.remove());
      return;
    }
    // 위젯 방식은 편집창 툴바가 화면 끝까지 보여야 한다 (사용자 요청, 데스크톱 위젯 툴바와 같다): 서랍은 툴바 밑에서 시작한다(테마 --lg-dwg-top)
    const bar = c.ownerDocument.querySelector<HTMLElement>(".mod-root .workspace-tabs.mod-top > .workspace-tab-header-container");
    const top = bar && bar.getClientRects().length ? `${Math.round(bar.getBoundingClientRect().bottom)}px` : "";
    if (top && c.style.getPropertyValue("--lg-dwg-top") !== top) c.style.setProperty("--lg-dwg-top", top);
    if (!c.lgDwgWired) {
      c.lgDwgWired = true;
      // 보기가 바뀌면(서랍이 붙인 보기 교체) 점·이름을 맞추고 카드를 넘긴다
      const obs = new MutationObserver((recs) => {
        if (this.unloaded || !c.classList.contains("lg-dwg")) return;
        let gone: HTMLElement | null = null;
        let came: HTMLElement | null = null;
        for (const r of recs) {
          r.removedNodes.forEach((n) => {
            if (isEl(n) && n.classList.contains("workspace-leaf")) gone = n;
          });
          r.addedNodes.forEach((n) => {
            if (isEl(n) && n.classList.contains("workspace-leaf")) came = n;
          });
        }
        this.drawerWidgetSync(drawer);
        if (gone && came && gone !== came) this.drawerWidgetFlip(drawer, gone, came);
      });
      obs.observe(content, { childList: true });
      this.observers.push(obs);
      this.drawerWidgetSwipe(drawer, content);
      // 휠·트랙패드: 틀 위에서는 좌우로 밀 때만(위아래는 스크롤), 점 위에서는 어느 쪽이든 넘긴다 (사용자 요청)
      this.registerDomEvent(content, "wheel", (e: WheelEvent) => {
        if (c.classList.contains("lg-dwg") && Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.drawerWidgetWheel(drawer, e, e.deltaX);
      }, { passive: false });
      this.registerDomEvent(box, "wheel", (e: WheelEvent) => {
        if (!c.classList.contains("lg-dwg") || !isEl(e.target) || !e.target.closest(".lg-dwg-dots")) return;
        this.drawerWidgetWheel(drawer, e, Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX);
      }, { passive: false });
    }
    this.drawerWidgetSync(drawer);
  },

  // 고정한 서랍(태블릿에서 서랍을 고정하면 편집창 옆에 붙는다)이 위젯이면 편집창 툴바를 그쪽 화면 끝까지 늘린다 (사용자 요청: 위젯의 핵심.
  // 데스크톱 위젯 툴바 .lg-wg-fl·.lg-wg-fr 과 같은 방식): 맨 위 줄 왼쪽·오른쪽 끝 탭 묶음에 .lg-dwg-fl·.lg-dwg-fr 을 붙이고 테마가 툴바를 화면 기준으로 고정한다.
  // 고정 여부(isPinned)·접힘(collapsed)은 Obsidian 서랍 값을 읽기만 한다
  drawerWidgetBar(this: GlassShelfPlugin) {
    const ws = this.app.workspace;
    const pinned = (s: unknown) => {
      const d = s as (Drawer & { isPinned?: boolean; collapsed?: boolean }) | null;
      return !!d && Platform.isTablet && !!d.isPinned && !d.collapsed && d.containerEl.classList.contains("lg-dwg");
    };
    const l = pinned(ws.leftSplit);
    const r = pinned(ws.rightSplit);
    const root = ws.rootSplit && ws.rootSplit.containerEl;
    if (!root) return;
    const rr = root.getBoundingClientRect();
    for (const t of els(root.querySelectorAll<HTMLElement>(".workspace-tabs.mod-top"))) {
      const b = t.getBoundingClientRect();
      const fl = l && Math.abs(b.left - rr.left) < 1;
      const fr = r && Math.abs(b.right - rr.right) < 1;
      if (t.classList.contains("lg-dwg-fl") !== fl) t.classList.toggle("lg-dwg-fl", fl);
      if (t.classList.contains("lg-dwg-fr") !== fr) t.classList.toggle("lg-dwg-fr", fr);
      const y = `${Math.round(b.top)}px`;
      if ((fl || fr) && t.style.getPropertyValue("--lg-dwg-y") !== y) t.style.setProperty("--lg-dwg-y", y);
    }
  },

  // 점(탭마다 하나, 고른 탭은 진한 점)과 틀 안 왼쪽 위 탭 이름
  drawerWidgetSync(this: GlassShelfPlugin, drawer: WorkspaceItem) {
    const d = drawer as Drawer;
    const box = d.containerEl.querySelector<HTMLElement>(".workspace-drawer-tab-container");
    if (!box) return;
    const cur = d.currentTab || 0;
    let title = box.querySelector<HTMLElement>(":scope > .lg-dwg-title");
    if (!title) {
      title = box.createDiv({ cls: ["lg-wg-title", "lg-dwg-title", INJECTED] });
      title.createSpan();
    }
    const span = title.querySelector<HTMLElement>(":scope > span");
    const name = d.children[cur] ? d.children[cur].getDisplayText() : "";
    if (span && span.textContent !== name) span.setText(name);
    let dots = box.querySelector<HTMLElement>(":scope > .lg-dwg-dots");
    if (!dots) {
      dots = box.createDiv({ cls: ["lg-dwg-dots", INJECTED] });
      // 점을 누르면 그 탭으로
      dots.addEventListener("click", (e) => {
        const pip = isEl(e.target) ? e.target.closest<HTMLElement>(".lg-wg-pip") : null;
        if (!pip || !dots) return;
        const i = els(dots.children).indexOf(pip);
        const leaf = d.children[i];
        if (leaf) void this.app.workspace.revealLeaf(leaf);
      });
    }
    const n = d.children.length;
    while (dots.childElementCount < n) dots.createDiv({ cls: "lg-wg-pip" });
    while (dots.childElementCount > n && dots.lastElementChild) dots.lastElementChild.remove();
    els(dots.children).forEach((p, i) => {
      if (p.classList.contains("is-active") !== (i === cur)) p.classList.toggle("is-active", i === cur);
    });
    // 탭이 하나면 점을 숨긴다(데스크톱 위젯과 같다)
    dots.classList.toggle("lg-dwg-one", n < 2);
  },

  // 틀 위에서 좌우로 밀면 탭을 넘긴다. 위아래 스크롤은 브라우저에 맡긴다(테마 touch-action: pan-y).
  // 서랍을 닫는 Obsidian 의 밀기는 data-ignore-swipe 가 달린 요소 안에서 시작한 터치를 건너뛴다(Obsidian 이 마련한 표시, drawerWidget 이 단다).
  // 그대로 두면 왼쪽으로 밀 때 서랍이 따라 밀려 닫혔다(측정). 틀 밖(서랍 아래 줄·바탕)에서 밀면 원래대로 닫힌다
  drawerWidgetSwipe(this: GlassShelfPlugin, drawer: WorkspaceItem, content: HTMLElement) {
    const d = drawer as Drawer;
    let x0 = 0;
    let y0 = 0;
    let mode: "" | "x" | "y" = "";
    this.registerDomEvent(content, "touchstart", (e: TouchEvent) => {
      if (!d.containerEl.classList.contains("lg-dwg") || e.touches.length !== 1) return;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      mode = "";
    }, { passive: true });
    this.registerDomEvent(content, "touchmove", (e: TouchEvent) => {
      if (!d.containerEl.classList.contains("lg-dwg") || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - x0;
      const dy = e.touches[0].clientY - y0;
      if (!mode && Math.hypot(dx, dy) > 10) mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
    }, { passive: true });
    this.registerDomEvent(content, "touchend", (e: TouchEvent) => {
      if (mode !== "x") return;
      const t = e.changedTouches[0];
      const dx = t ? t.clientX - x0 : 0;
      mode = "";
      if (Math.abs(dx) < DWG_SWIPE) return;
      // 왼쪽으로 밀면 다음 탭, 오른쪽으로 밀면 이전 탭 (끝에서는 한 바퀴)
      const n = d.children.length;
      if (n < 2) return;
      const step = dx < 0 ? 1 : -1;
      const next = d.children[((d.currentTab || 0) + step + n) % n];
      d.containerEl.lgDwgDir = step;
      void this.app.workspace.revealLeaf(next);
    });
  },

  // 휠 양을 모아 한 칸(DWG_WHEEL_STEP)마다 넘길 칸을 세고, 멈추면(DWG_WHEEL_IDLE_MS) 그만큼 넘긴다. 아래·오른쪽으로 돌리면 다음 탭
  drawerWidgetWheel(this: GlassShelfPlugin, drawer: WorkspaceItem, e: WheelEvent, delta: number) {
    const d = drawer as Drawer;
    const c = d.containerEl;
    e.preventDefault();
    e.stopPropagation();
    const w = c.lgDwgWheel || (c.lgDwgWheel = { acc: 0, pending: 0, timer: 0 });
    if (Math.sign(delta) !== Math.sign(w.acc)) w.acc = 0;
    w.acc += e.deltaMode === 1 ? delta * 16 : delta;
    while (Math.abs(w.acc) >= DWG_WHEEL_STEP) {
      const s = Math.sign(w.acc);
      w.pending += s;
      w.acc -= s * DWG_WHEEL_STEP;
    }
    window.clearTimeout(w.timer);
    w.timer = window.setTimeout(() => {
      w.timer = 0;
      w.acc = 0;
      const p = w.pending;
      w.pending = 0;
      const n = d.children.length;
      if (!p || n < 2) return;
      const next = d.children[((((d.currentTab || 0) + p) % n) + n) % n];
      c.lgDwgDir = Math.sign(p);
      void this.app.workspace.revealLeaf(next);
    }, DWG_WHEEL_IDLE_MS);
  },

  // 카드를 좌우로 넘긴다: 옛 카드는 재빨리 작아져 밀려 나가고, 새 카드는 작은 채 바로 뒤를 따라와 커지며 틀을 채운다 (데스크톱 위젯 넘기기를 가로로)
  drawerWidgetFlip(this: GlassShelfPlugin, drawer: WorkspaceItem, oldEl: HTMLElement, newEl: HTMLElement) {
    const d = drawer as Drawer;
    const content = d.containerEl.querySelector<HTMLElement>(".workspace-drawer-active-tab-content");
    if (!content || !content.offsetParent) return;
    const dir = d.containerEl.lgDwgDir || 1;
    d.containerEl.lgDwgDir = 0;
    const w = content.clientWidth;
    const dxIn = w * DWG_SCALE + 16;
    const dxOut = (w * (1 + DWG_SCALE)) / 2 + 16;
    // 떼어진 옛 보기 요소를 넘기는 동안만 다시 붙인다. 넘기는 동안 두 보기는 각자 카드(.lg-dwg-card, 바탕·그림자)로 그린다:
    // 보기 칸은 틀 유리가 보이게 비워 두어 카드끼리, 카드와 틀이 구별되지 않았다 (사용자 지적)
    oldEl.classList.add("lg-dwg-old", "lg-dwg-card");
    newEl.classList.add("lg-dwg-card");
    content.appendChild(oldEl);
    const opt: KeyframeAnimationOptions = { duration: DWG_MS, fill: "both" };
    const s = String(DWG_SCALE);
    const ease = "cubic-bezier(0.3, 0, 0.1, 1)";
    const anims = [
      oldEl.animate([{ translate: "0 0" }, { translate: `${-dir * dxOut}px 0` }], { ...opt, easing: ease }),
      oldEl.animate([{ scale: "1", easing: EASE.settle }, { scale: s, offset: 0.3 }, { scale: s }], opt),
      newEl.animate([{ translate: `${dir * dxIn}px 0` }, { translate: "0 0" }], { ...opt, easing: ease }),
      newEl.animate([{ scale: s }, { scale: s, offset: 0.4, easing: EASE.settle }, { scale: "1" }], opt),
    ];
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      anims.forEach((a) => a.cancel());
      oldEl.classList.remove("lg-dwg-old", "lg-dwg-card");
      newEl.classList.remove("lg-dwg-card");
      // Obsidian 이 그사이 다시 붙이지 않았으면(고른 보기가 아니면) 뗀다
      const cur = d.children[d.currentTab || 0];
      if (!cur || cur.containerEl !== oldEl) oldEl.remove();
    };
    anims[3].onfinish = end;
    window.setTimeout(end, DWG_MS + 200);
  },
};
