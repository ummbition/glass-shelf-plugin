import { setIcon } from "obsidian";
import type { WorkspaceItem, WorkspaceLeaf } from "obsidian";
import { tr, INJECTED, els, isEl, laidOut } from "./util";
import { EASE } from "./constants";
import type { GlassShelfPlugin } from "./host";

// 탭 전환 효과 "위젯" (사용자 요청, 데스크톱만): 패널의 탭 묶음마다 둥근 유리 틀(Apple 위젯처럼, 테마 .lg-tab-widget)이 되고
// 보기 버튼은 틀 안 위쪽에, 그 밑 왼쪽에 지금 탭 이름(강조색)을 둔다. 탭 줄은 숨기고, 틀 밖·패널 안 편집창 쪽 여백 가운데에 세로 조절 표시
// '︿ • • • ﹀'(옅은 화살표·점, 고른 탭은 흰 점, 화살표·점마다 그림자)를 늘 둔다. 점을 누르면 표시가 우리 알약으로 커지며 기호만 있는 세로 탭 줄
// (Obsidian 원래 탭)이 그 안에 떠, 원래처럼 눌러 옮기거나 끌어 옮긴다. 마우스가 멀어지거나 한동안 아무 반응이 없으면 다시 작아진다.
// 탭이 바뀌면 유리 틀은 그대로 두고 그 안에서 보기가 카드로 넘어간다: 이동하면서 작아지고, 이동하고, 이동하면서 커져 꽉 찬다 (카드 사이에 여백)

// 넘기기 (사용자 요청: iPad 위젯 스택 녹화를 따라): 옛 카드는 처음 0 ~ WG_SHRINK 동안 재빨리 작아지고, 새 카드는 작은 채 옛 카드 바로 뒤를
// 따라 들어오다 WG_GROW ~ 1 동안 커져 틀을 채운다. 둘은 작은 카드 사이 여백(WG_GAP)을 두고 처음부터 끝까지 같이 이동한다.
// 빠르기보다 부드럽게 (사용자 요청): 녹화(약 0.35초)보다 길게 두고, 이동은 천천히 시작하되 짧게 붙고(WG_EASE 앞 0.3) 도착은 길게 늦춘다(뒤 0.1)
const WG_MS = 600;
const WG_SHRINK = 0.3;
const WG_GROW = 0.4;
const WG_EASE = "cubic-bezier(0.3, 0, 0.1, 1)";
const WG_DELAY_MS = 60;
// 넘어가는 동안 카드 크기(배율)와 작은 카드 사이 여백(px). 카드 사이 거리는 작은 카드 높이 + 이 여백이라, 옛 카드가 작아지면 새 카드가 바로 밑에서 보인다
const WG_SCALE = 0.92;
const WG_GAP = 16;
// 탭 줄이 떠 있는 동안 마우스가 벗어나면 WG_BAR_CLOSE_MS 뒤, 아무 반응이 없으면 WG_BAR_IDLE_MS 뒤에 접는다(ms)
const WG_BAR_CLOSE_MS = 250;
const WG_BAR_IDLE_MS = 2500;
// 탭을 끌고 있을 때 조절 표시에서 이만큼(px) 안에 오면 탭 줄을 펼친다
const WG_DRAG_NEAR = 40;
// 펼친 알약이 나타나고 사라지는 움직임: 크기는 버튼 줄 알약 버튼과 같다 (sidebar navBtnEnter·foldGhost).
// 투명도는 나타날 때 앞 30% 안에 다 차고, 사라질 때 뒤 50% 에서만 빠진다 (사용자 요청: 반투명한 동안 뒤가 비쳐 거슬렸다).
// 투명도는 크기와 따로 짧은 움직임으로 건다: 투명도가 걸린 동안은 그 요소가 뒤 흐림의 경계가 되어 알약 유리의 흐림이 뒤를 보지 못해,
// 커지는 내내 흐림 없이 보이다가 다 커진 뒤에야 흐려졌다 (사용자 지적)
const WG_SHOW_MS = 240;
const WG_HIDE_MS = 200;
const wgShow = (x: HTMLElement) => {
  x.animate([{ scale: "0.4" }, { scale: "1" }], { duration: WG_SHOW_MS, easing: EASE.settle });
  x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: WG_SHOW_MS * 0.3 });
};
const wgHide = (x: HTMLElement): Animation[] => [
  x.animate([{ scale: "1" }, { scale: "0.6" }], { duration: WG_HIDE_MS, easing: EASE.exit, fill: "forwards" }),
  x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: WG_HIDE_MS * 0.5, delay: WG_HIDE_MS * 0.5, fill: "forwards" }),
];
// 접힌 조절 표시의 화살표는 마우스가 표시에서 이만큼(px) 안에 오면 보인다
const WG_ARROW_NEAR = 40;
// 틀(내용 칸) 높이가 이만큼(px)보다 낮으면 버튼 줄을 오른쪽 위 ··· 하나로 묶고 탭 이름을 버튼 줄로 올린다 (사용자 요청)
const WG_SHORT_H = 240;
// 조절 표시에서 휠로 넘기기: 휠 양이 이만큼 모이면 한 탭(마우스 휠 한 칸 = 100), 이만큼(ms) 휠이 없으면 연달아 돌리기가 끝난 것으로 본다
const WG_WHEEL_STEP = 100;
const WG_WHEEL_IDLE_MS = 180;

export const widgetMethods = {
  // 위젯 방식 패널 (CSS: .workspace-split.lg-tab-widget). 데스크톱만. 패널마다 마우스 감시를 한 번 단다
  markTabWidget(this: GlassShelfPlugin, split: WorkspaceItem | null, side: "left" | "right") {
    if (!split || !split.containerEl) return;
    const el = split.containerEl;
    const on = this.tabAnimOf(side) === "widget";
    el.classList.toggle("lg-tab-widget", on);
    if (!on) {
      el.querySelectorAll<HTMLElement>(".lg-wg-dots, .lg-wg-title").forEach((d) => d.remove());
      el.querySelectorAll<HTMLElement>(".lg-wg-open").forEach((t) => t.classList.remove("lg-wg-open"));
      el.querySelectorAll<HTMLElement>(".lg-wg-short").forEach((t) => t.classList.remove("lg-wg-short"));
      el.querySelectorAll<HTMLElement>(".lg-wg-leaf-up, .lg-wg-leaf-down").forEach((l) => l.classList.remove("lg-wg-leaf-up", "lg-wg-leaf-down"));
      return;
    }
    this.widgetDragWire();
    if (el.lgWgWired) return;
    el.lgWgWired = true;
    // 마우스 이동은 한 프레임에 한 번만 본다 (마지막 이동 기준): 이동마다 조절 표시 자리를 재고 타이머를 다시 걸었는데,
    // 클래스·타이머는 어차피 다음 그리기에 반영되므로 프레임마다 한 번이면 같다 (자석 attachMagnet 과 같은 방식)
    let frame = 0;
    let last: PointerEvent | null = null;
    this.registerDomEvent(el, "pointermove", (e: PointerEvent) => {
      last = e;
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (!this.unloaded) this.widgetHover(el, last);
      });
    });
    this.registerDomEvent(el, "pointerleave", () => {
      // 벗어난 뒤 남은 프레임이 지난 자리로 다시 판정하지 않게
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      this.widgetHover(el, null);
    });
    this.register(() => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    });
  },

  // 위젯 방식 패널이 하나라도 있으면 편집창 툴바를 좌우 끝까지 쓴다 (사용자 요청, 테마 body.lg-wg-bar): 편집창 맨 위 줄의 탭 묶음 중 왼쪽 끝 묶음은 왼쪽 패널 폭만큼,
  // 오른쪽 끝 묶음은 오른쪽 패널 폭만큼 툴바를 늘리고(.lg-wg-xl/xr, --lg-wg-xl/xr), 패널은 툴바 아래에서 시작한다(--lg-wg-tbh, 툴바 높이).
  // 툴바가 접혀 있을 때(.lg-mini)는 높이를 새로 재지 않는다
  widgetToolbar(this: GlassShelfPlugin) {
    const doc = document;
    const ws = this.app.workspace;
    // 툴바는 위젯 패널 쪽으로만 늘린다: 위젯이 아닌 패널은 원래대로 화면 위쪽까지 간다 (사용자 요청)
    const wl = this.tabAnimOf("left") === "widget";
    const wr = this.tabAnimOf("right") === "widget";
    const on = (wl || wr) && !this.unloaded;
    doc.body.classList.toggle("lg-wg-bar", on);
    // 오른쪽 패널이 위젯이면 창 제어 알약이 툴바 위에 놓인다 (테마 body.lg-wg-r)
    doc.body.classList.toggle("lg-wg-r", on && wr);
    // 위젯 패널의 열기·닫기 버튼은 위젯 안이 아니라 편집창 툴바 맨 끝에 늘 둔다 (테마 body.lg-wg-l·lg-wg-r 이 위젯 안 버튼과 Obsidian 토글을 숨긴다)
    doc.body.classList.toggle("lg-wg-l", on && wl);
    const rootEl = ws.rootSplit && ws.rootSplit.containerEl;
    const groups = rootEl ? els(rootEl.querySelectorAll<HTMLElement>(".workspace-tabs")) : [];
    if (!on || !rootEl) {
      groups.forEach((t) => t.classList.remove("lg-wg-xl", "lg-wg-xr", "lg-wg-full", "lg-wg-fl", "lg-wg-fr"));
      if (rootEl) rootEl.querySelectorAll(".lg-wg-ptgl").forEach((b) => b.remove());
      doc.body.style.removeProperty("--lg-wg-tbh");
      this.wgAllFull = false;
      return;
    }
    // 값이 바뀔 때만 넣는다: 같은 값을 다시 넣어도 스타일을 다시 계산하고, 패널 높이가 다시 바뀌어 감시가 또 불리면 브라우저가 경고를 남긴다
    const put = (el: HTMLElement, name: string, v: string) => {
      if (el.style.getPropertyValue(name) !== v) el.style.setProperty(name, v);
    };
    const rr = rootEl.getBoundingClientRect();
    // 패널의 지금 폭(열고 닫히는 동안에도 그 폭)만큼: 닫힘 표시만 보고 0 으로 두면 패널이 줄어드는 동안 툴바만 원래 자리로 튀었다 (사용자 지적)
    const side = (s: typeof ws.leftSplit) => (s && s.containerEl ? s.containerEl.getBoundingClientRect().width : 0);
    let lw = -1;
    let rw = -1;
    const widths = () => {
      if (lw < 0) {
        lw = side(ws.leftSplit);
        rw = side(ws.rightSplit);
      }
    };
    let tbh = 0;
    let allFull = true;
    for (const t of groups) {
      const header = t.querySelector<HTMLElement>(":scope > .workspace-tab-header-container");
      if (!header) continue;
      const r = t.getBoundingClientRect();
      const top = Math.abs(r.top - rr.top) < 1;
      const atL = top && Math.abs(r.left - rr.left) < 1;
      const atR = top && Math.abs(r.right - rr.right) < 1;
      // 편집창 맨 위 줄에 묶음이 하나면 툴바를 화면 기준으로 고정한다: 두 패널 다 위젯이면 창 끝에서 끝까지(테마 .lg-wg-full),
      // 한쪽만 위젯이면 그쪽 창 끝에서 편집창 반대쪽 끝까지(.lg-wg-fl·.lg-wg-fr). 패널 폭을 재서 맞추면
      // 여닫는 동안 한두 프레임씩 늦어 툴바가 깜빡였다 (사용자 지적, 측정: 툴바 왼쪽 끝이 −384~+384px 어긋남)
      const one = atL && atR;
      const full = one && wl && wr;
      const fl = one && wl && !wr;
      const fr = one && wr && !wl;
      const fixed = full || fl || fr;
      // 위젯 패널 쪽 끝 묶음만 그 패널 폭만큼 늘린다. 패널 폭은 늘릴 묶음이 있을 때만 잰다
      const xl = atL && wl && !fixed ? (widths(), lw) : 0;
      const xr = atR && wr && !fixed ? (widths(), rw) : 0;
      if (top && !fixed) allFull = false;
      t.classList.toggle("lg-wg-full", full);
      t.classList.toggle("lg-wg-fl", fl);
      t.classList.toggle("lg-wg-fr", fr);
      t.classList.toggle("lg-wg-xl", xl > 0);
      t.classList.toggle("lg-wg-xr", xr > 0);
      put(header, "--lg-wg-xl", `${xl}px`);
      put(header, "--lg-wg-xr", `${xr}px`);
      put(header, "--lg-wg-y", `${rr.top}px`);
      this.widgetPanelBtn(header, "left", atL && wl);
      this.widgetPanelBtn(header, "right", atR && wr);
      if (top && !t.classList.contains("lg-mini")) tbh = Math.max(tbh, header.offsetHeight);
    }
    if (tbh) put(doc.body, "--lg-wg-tbh", `${tbh}px`);
    this.wgAllFull = allFull;
    // 패널 폭이 바뀌면(끌어서 넓히거나 접고 펼치면) 다시 잰다. 맨 위 줄 묶음이 모두 창 끝에서 끝까지 고정이면(보통) 패널 폭과 상관없어
    // 여닫는 동안 아무것도 하지 않는다 (묶음이 늘거나 줄면 화면 갱신이 다시 부른다). 같은 프레임에 맞춘다(다음 프레임으로 미루면 한 프레임 늦었다)
    if (!this.wgToolbarRo) {
      this.wgToolbarRo = new ResizeObserver(() => {
        if (!this.wgAllFull) this.widgetToolbar();
      });
      for (const s of [ws.leftSplit, ws.rightSplit, ws.rootSplit]) if (s && s.containerEl) this.wgToolbarRo.observe(s.containerEl);
      const ro = this.wgToolbarRo;
      this.register(() => ro.disconnect());
    }
  },

  // 위젯 패널의 열기·닫기 버튼 (사용자 요청): 위젯 안에 두지 않고 편집창 툴바 맨 왼쪽·오른쪽에 패널이 열려 있든 닫혀 있든 늘 둔다.
  // 패널을 닫으면 Obsidian 이 같은 자리에 제 토글을 띄우지만, 버튼이 바뀌며 깜빡이지 않게 그것은 숨기고(테마) 이 버튼 하나로 여닫는다.
  // 기호는 Obsidian 토글의 것을 그대로 옮겨 그린다
  widgetPanelBtn(this: GlassShelfPlugin, header: HTMLElement, side: "left" | "right", want: boolean) {
    const cls = side === "left" ? "lg-wg-ptgl-l" : "lg-wg-ptgl-r";
    const had = header.querySelector<HTMLElement>(`:scope > .${cls}`);
    if (!want || had) {
      if (!want && had) had.remove();
      return;
    }
    const ws = this.app.workspace;
    const split = side === "left" ? ws.leftSplit : ws.rightSplit;
    const label = side === "left" ? tr("왼쪽 패널 열기·닫기", "Toggle left sidebar") : tr("오른쪽 패널 열기·닫기", "Toggle right sidebar");
    const btn = this.makeButton("lg-panel-toggle", side === "left" ? "panel-left" : "panel-right", label, () => (split.collapsed ? split.expand() : split.collapse()));
    btn.classList.add("lg-wg-ptgl", cls);
    if (side === "left") btn.classList.add("lg-panel-toggle-left");
    const svg = header.ownerDocument.querySelector<SVGElement>(`.sidebar-toggle-button.mod-${side} svg`);
    const own = btn.querySelector("svg");
    if (svg && own) own.replaceWith(svg.cloneNode(true));
    if (side === "left") {
      const band = header.querySelector<HTMLElement>(":scope > .lg-drag-band");
      if (band) band.after(btn);
      else header.prepend(btn);
    } else header.appendChild(btn);
  },

  // 위젯 방식에서 창 제어 알약(오른쪽 위)을 그 아래 툴바 알약과 같은 바탕으로 (사용자 요청): 오른쪽 끝 툴바가 폴더 색으로 칠해져 있으면
  // 그 알약 채움 바탕(--lg-folder-fill)을 옮겨 단다(테마 .lg-wg-wc, --lg-wc-bg). 창 제어 알약은 편집창 밖 요소라 변수를 물려받지 못한다
  widgetWc(this: GlassShelfPlugin) {
    const wc = document.querySelector<HTMLElement>(".titlebar-button-container.mod-right");
    if (!wc) return;
    const rootEl = this.app.workspace.rootSplit && this.app.workspace.rootSplit.containerEl;
    const tabs = rootEl ? rootEl.querySelector<HTMLElement>(".workspace-tabs.lg-wg-full, .workspace-tabs.lg-wg-fr, .workspace-tabs.lg-wg-xr") : null;
    const bg = document.body.classList.contains("lg-wg-bar") && tabs && tabs.classList.contains("lg-folder-tinted") ? tabs.style.getPropertyValue("--lg-folder-fill") : "";
    wc.classList.toggle("lg-wg-wc", !!bg);
    if (bg) {
      if (wc.style.getPropertyValue("--lg-wc-bg") !== bg) wc.style.setProperty("--lg-wc-bg", bg);
    } else wc.style.removeProperty("--lg-wc-bg");
  },

  // 탭 끌기(Obsidian 탭은 브라우저 끌어 놓기를 쓴다): 끄는 동안에는 마우스 이동이 오지 않아 탭 줄이 반응 없음으로 접혔다 (사용자 지적).
  // 끄는 동안은 접지 않고, 끈 채 조절 표시 근처(WG_DRAG_NEAR)에 오면 그 묶음의 탭 줄을 펼친다 (다른 패널의 탭을 옮겨 넣을 때). 끝나면 바로 접는다
  widgetDragWire(this: GlassShelfPlugin) {
    if (this.wgDragWired) return;
    this.wgDragWired = true;
    let frame = 0;
    let at: { x: number; y: number } | null = null;
    const check = () => {
      frame = 0;
      if (!at || !this.wgDragging) return;
      for (const tabsEl of els(document.querySelectorAll<HTMLElement>(".lg-tab-widget .workspace-tabs"))) {
        const dots = tabsEl.querySelector<HTMLElement>(":scope > .lg-wg-dots");
        if (!dots) continue;
        const r = dots.getBoundingClientRect();
        const near = at.x >= r.left - WG_DRAG_NEAR && at.x <= r.right + WG_DRAG_NEAR && at.y >= r.top - WG_DRAG_NEAR && at.y <= r.bottom + WG_DRAG_NEAR;
        if (near && !tabsEl.classList.contains("lg-wg-open")) this.widgetBar(tabsEl, true);
      }
    };
    // 끄는 동안 펼친 탭 줄은 가로로 편다(테마 .lg-wg-drag): Obsidian 은 놓을 자리를 화면 가로 위치로 정해 세로 줄에서는 위아래로 꽂을 수 없었다
    // 돌리기는 dragstart 가 끝난 뒤에: 브라우저는 dragstart 직후 누른 자리에 끄는 탭이 아직 있는지 다시 보고 없으면 끌기를 취소한다.
    // 그 자리에서 바로 돌리면 오른쪽 패널은 탭이 누른 자리에서 벗어나 끌리지 않았다 (사용자 지적, 측정: dragstart 45ms 뒤 dragend)
    this.registerDomEvent(document, "dragstart", () => {
      this.wgDragging = true;
      window.setTimeout(() => {
        if (!this.wgDragging) return;
        document.querySelectorAll<HTMLElement>(".lg-tab-widget .workspace-tabs.lg-wg-open").forEach((t) => t.classList.add("lg-wg-drag"));
      }, 0);
    });
    this.registerDomEvent(
      document,
      "dragover",
      (e: DragEvent) => {
        if (!this.wgDragging) return;
        at = { x: e.clientX, y: e.clientY };
        if (!frame) frame = window.requestAnimationFrame(check);
      },
      { passive: true }
    );
    const end = () => {
      if (!this.wgDragging) return;
      this.wgDragging = false;
      at = null;
      document.querySelectorAll<HTMLElement>(".lg-tab-widget .workspace-tabs.lg-wg-drag").forEach((t) => t.classList.remove("lg-wg-drag"));
      // 끌기가 끝나면 펼친 탭 줄을 바로 접는다 (사용자 요청): 탭이 들어오고 나가 탭 수가 바뀌어도 알약 길이(--lg-wg-bh)는 펼칠 때 잰 그대로라
      // 탭이 알약 밖으로 나가거나 줄이 깨져 보였다
      document.querySelectorAll<HTMLElement>(".lg-tab-widget .workspace-tabs.lg-wg-open").forEach((t) => this.widgetBar(t, false));
    };
    this.registerDomEvent(document, "dragend", end);
    this.registerDomEvent(document, "drop", () => window.setTimeout(end, 0));
  },

  // 탭 묶음을 맞춘다 (renderNavRow 가 부른다): 탭 이름·조절 표시를 고치고, 고른 탭이 바뀌었으면 카드를 넘긴다
  widgetSync(this: GlassShelfPlugin, tabsEl: HTMLElement, leaf: WorkspaceLeaf | null) {
    if (!tabsEl.closest(".lg-tab-widget")) {
      tabsEl.lgWgLeaf = null;
      return;
    }
    const group = leaf && leaf.parent && "children" in leaf.parent ? leaf.parent.children : null;
    this.widgetTitle(tabsEl, leaf);
    this.widgetDots(tabsEl, group, leaf);
    // 묶음 높이가 바뀌면(나눈 묶음 사이를 끌 때) 낮은 틀인지 다시 본다. 머리 줄 크기 감시(sidebar foldWatched)는 폭만 본다
    if (!tabsEl.lgWgRo) {
      let lastH = -1;
      const ro = new ResizeObserver(() => {
        const h = tabsEl.clientHeight;
        if (h === lastH) return;
        lastH = h;
        if (!this.unloaded && tabsEl.closest(".lg-tab-widget")) this.widgetTitle(tabsEl, this.activeLeafOf(tabsEl));
      });
      ro.observe(tabsEl);
      tabsEl.lgWgRo = ro;
      this.register(() => ro.disconnect());
    }
    const prev = tabsEl.lgWgLeaf;
    tabsEl.lgWgLeaf = leaf;
    const stepped = tabsEl.lgWgDir;
    tabsEl.lgWgDir = 0;
    // 펼친 탭 줄에서 탭을 골랐으면(화살표·휠이 아니면) 곧 접는다 (사용자 지적: 마우스가 탭 줄 위에 남아 있으면 2.5초 뒤에야 접혀, 빨리 닫힐 때와 느리게 닫힐 때가 있었다)
    if (prev && leaf && prev !== leaf && !stepped && tabsEl.classList.contains("lg-wg-open")) {
      window.clearTimeout(tabsEl.lgWgCloseTimer);
      tabsEl.lgWgCloseTimer = window.setTimeout(() => this.widgetBar(tabsEl, false), WG_BAR_CLOSE_MS);
    }
    if (!prev || !leaf || prev === leaf || !group) return;
    const from = group.indexOf(prev);
    const to = group.indexOf(leaf);
    if (from < 0 || to < 0 || !tabsEl.offsetParent) return;
    // 화살표로 옮겼으면 누른 방향: 맨 아래에서 아래로 가 맨 위 탭이 되어도 아래 화살표처럼 넘긴다 (사용자 요청)
    this.widgetFlip(tabsEl, prev, leaf, stepped || (to > from ? 1 : -1));
  },

  // 버튼 줄 밑 왼쪽에 지금 탭 이름 (강조색, 사용자 요청)
  widgetTitle(this: GlassShelfPlugin, tabsEl: HTMLElement, leaf: WorkspaceLeaf | null) {
    const header = tabsEl.querySelector<HTMLElement>(":scope > .workspace-tab-header-container");
    if (!header) return;
    let t = header.querySelector<HTMLElement>(":scope > .lg-wg-title");
    if (!t) t = header.createDiv({ cls: ["lg-wg-title", INJECTED] });
    // 이름은 안쪽 글자 칸에 넣어 글자 폭을 따로 잰다
    let text = t.querySelector<HTMLElement>(":scope > span");
    if (!text) {
      t.empty();
      text = t.createSpan();
    }
    const name = leaf ? leaf.getDisplayText() : "";
    if (text.textContent !== name) text.setText(name);
    // 접힌 패널에서는 버튼이 모두 폭 0이라 올리는 쪽으로 잘못 판단했다. 다시 보이면 머리 줄 크기 감시(foldWatched)가 다시 부른다
    if (!laidOut(header)) return;
    // 틀이 낮으면 버튼 줄을 오른쪽 위 ··· 하나로 묶고(테마 .lg-wg-short) 이름은 늘 버튼 줄로 올린다 (사용자 요청: 낮은 틀에서 내용 자리를 넓힌다)
    const frame = tabsEl.querySelector<HTMLElement>(":scope > .workspace-tab-container");
    const short = !!frame && frame.clientHeight < WG_SHORT_H;
    tabsEl.classList.toggle("lg-wg-short", short);
    if (short) {
      tabsEl.classList.toggle("lg-wg-title-up", !!name);
      this.widgetLeafUp(leaf, !!name);
      return;
    }
    // 탭 이름 자리(왼쪽 위)에 버튼이 없으면 이름을 버튼 줄로 올린다(테마 .lg-wg-title-up, 사용자 요청). 버튼이 커지며 나타나는(scale) 중일 수 있어
    // 화면 자리 대신 배치 자리(offsetLeft)로 잰다. 사라지는 버튼·숨은 ··· 은 빼고 본다.
    // 이름 상자는 좌우 끝까지 걸쳐 있어 상자 폭이 아니라 글자 폭으로 잰다 (사용자 지적: 오른쪽 끝 접기 버튼까지 겹친다고 보고 올리지 않았다)
    const room = t.offsetLeft + text.offsetLeft + text.offsetWidth + 8;
    const leftOf = (el: HTMLElement) => {
      let x = 0;
      let e: HTMLElement | null = el;
      while (e && e !== header) {
        x += e.offsetLeft;
        e = e.offsetParent as HTMLElement | null;
      }
      return e === header ? x : Infinity;
    };
    const busy = els(header.querySelectorAll<HTMLElement>(".lg-nav-btn:not(.lg-nav-leaving), .lg-panel-toggle, .lg-nav-more:not(.lg-nav-more-off), .sidebar-toggle-button")).some(
      (b) => b.offsetWidth > 0 && b.getClientRects().length > 0 && leftOf(b) < room
    );
    tabsEl.classList.toggle("lg-wg-title-up", !busy && !!name);
    this.widgetLeafUp(leaf, !busy && !!name);
  },

  // 내용 위 여백(--header-height)은 보기마다 제 이름 자리로 정한다 (테마 .lg-wg-leaf-up·.lg-wg-leaf-down). 묶음의 이름 자리(.lg-wg-title-up)는 지금 보기를 따라
  // 바뀌어, 숨은 보기의 위 여백도 같이 바뀌었다: 버튼 없는 보기로 갔다 오면 개요가 줄어든 여백으로 먼저 보여 스크롤이 당겨졌고, 버튼 뒤에 비치던 내용이 내려가 있었다
  // (사용자 지적, 측정: 개요 위 여백 80 → 47px, 스크롤 60 → 51). 숨은 보기는 마지막 값을 그대로 지닌다
  widgetLeafUp(this: GlassShelfPlugin, leaf: WorkspaceLeaf | null, up: boolean) {
    const el = leaf && leaf.containerEl;
    if (!el) return;
    if (el.classList.contains("lg-wg-leaf-up") !== up) el.classList.toggle("lg-wg-leaf-up", up);
    if (el.classList.contains("lg-wg-leaf-down") === up) el.classList.toggle("lg-wg-leaf-down", !up);
  },

  // 조절 표시: 세로로 [︿] 점들 [﹀]. 점은 탭마다 하나, 고른 탭은 흰 점. 화살표는 이전·다음 탭으로, 점을 누르면 탭 줄을 띄운다.
  // 탭 줄이 떠 있는 동안에는 점을 숨기고 표시가 우리 알약으로 탭 줄 길이만큼 커져 위아래에 화살표만 남는다
  widgetDots(this: GlassShelfPlugin, tabsEl: HTMLElement, group: WorkspaceLeaf[] | null, leaf: WorkspaceLeaf | null) {
    let dots = tabsEl.querySelector<HTMLElement>(":scope > .lg-wg-dots");
    if (!dots) {
      dots = tabsEl.createDiv({ cls: ["lg-wg-dots", INJECTED] });
      const prev = dots.createDiv({ cls: ["lg-wg-arrow", "lg-wg-prev"] });
      setIcon(prev, "chevron-up");
      dots.createDiv({ cls: "lg-wg-pips" });
      const next = dots.createDiv({ cls: ["lg-wg-arrow", "lg-wg-next"] });
      setIcon(next, "chevron-down");
      dots.addEventListener("pointerdown", (e) => e.stopPropagation());
      dots.addEventListener("wheel", (e) => this.widgetWheel(tabsEl, e), { passive: false });
      // 펼친 탭 줄 위에서도 휠로 넘긴다 (펼쳤을 때만). 표시와 함께 한 번만 단다(표시는 플러그인을 다시 켜면 새로 만든다)
      const inner = tabsEl.querySelector<HTMLElement>(":scope > .workspace-tab-header-container > .workspace-tab-header-container-inner");
      if (inner)
        this.registerDomEvent(inner, "wheel", (e: WheelEvent) => {
          if (tabsEl.classList.contains("lg-wg-open") && tabsEl.closest(".lg-tab-widget")) this.widgetWheel(tabsEl, e);
        }, { passive: false });
      dots.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const arrow = isEl(e.target) ? e.target.closest<HTMLElement>(".lg-wg-arrow") : null;
        if (arrow) {
          this.widgetStep(tabsEl, arrow.classList.contains("lg-wg-next") ? 1 : -1);
          this.widgetIdle(tabsEl);
        } else if (!tabsEl.classList.contains("lg-wg-open")) this.widgetBar(tabsEl, true);
      });
    }
    const pips = dots.querySelector<HTMLElement>(":scope > .lg-wg-pips");
    if (!pips) return;
    const n = group ? group.length : 0;
    let at = group && leaf ? group.indexOf(leaf) : -1;
    // 휠로 갈 곳을 미리 보여 주는 중이면 그 점을 흰 점으로 둔다: 탭 줄을 다시 그릴 때(점 표시가 바뀌어도 불린다) 지금 탭으로 되돌아갔다
    const p = tabsEl.lgWgWheel ? tabsEl.lgWgWheel.pending : 0;
    if (p && n && at >= 0) at = (((at + p) % n) + n) % n;
    while (pips.childElementCount < n) pips.createDiv({ cls: "lg-wg-pip" });
    while (pips.childElementCount > n && pips.lastElementChild) pips.lastElementChild.remove();
    els(pips.children).forEach((p, i) => p.classList.toggle("is-active", i === at));
    // 접힌 알약 높이를 점 개수로 정해 둔다(테마): 높이가 자동이면 펼치고 접을 때 높이가 한 번에 바뀌었다
    if (dots.style.getPropertyValue("--lg-wg-n") !== String(n)) dots.setCssProps({ "--lg-wg-n": String(n) });
  },

  // 조절 표시(접힌 점·펼친 알약·탭 줄)에서 휠을 돌리면 이전·다음 탭으로 넘긴다 (사용자 요청). 아래로 돌리면 다음 탭.
  // 돌리는 동안은 넘기지 않고 칸 수만 모아 조절 표시에 갈 곳을 바로 보여 주고(widgetPreview), 휠이 멈추면 그 탭으로 한 번에 넘긴다
  // (사용자 요청: 드르륵 돌려도 한 칸씩만 넘어가거나, 한 번 넘어갔다가 다시 넘어가지 않게)
  widgetWheel(this: GlassShelfPlugin, tabsEl: HTMLElement, e: WheelEvent) {
    e.preventDefault();
    e.stopPropagation();
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const w = tabsEl.lgWgWheel || (tabsEl.lgWgWheel = { acc: 0, pending: 0, timer: 0 });
    // 방향이 바뀌면 새로 모은다
    if (Math.sign(d) !== Math.sign(w.acc)) w.acc = 0;
    w.acc += e.deltaMode === 1 ? d * 16 : d;
    let n = 0;
    while (Math.abs(w.acc) >= WG_WHEEL_STEP) {
      const s = Math.sign(w.acc);
      n += s;
      w.acc -= s * WG_WHEEL_STEP;
    }
    if (n) {
      w.pending += n;
      this.widgetPreview(tabsEl, w.pending);
    }
    window.clearTimeout(w.timer);
    w.timer = window.setTimeout(() => {
      w.timer = 0;
      w.acc = 0;
      const p = w.pending;
      w.pending = 0;
      this.widgetPreview(tabsEl, 0);
      if (p) this.widgetStep(tabsEl, p);
    }, WG_WHEEL_IDLE_MS);
    this.widgetIdle(tabsEl);
  },

  // 휠로 갈 곳(지금 탭에서 p 칸, 끝에서 한 바퀴)을 조절 표시에 미리 보여 준다: 접힌 점은 그 점을 흰 점으로, 펼친 탭 줄은 그 탭을 고른 탭처럼
  // (.lg-wg-pick, 고른 탭 하이라이트는 그동안 끈다 .lg-wg-picking). p 가 0 이면 원래대로
  widgetPreview(this: GlassShelfPlugin, tabsEl: HTMLElement, p: number) {
    const leaf = this.activeLeafOf(tabsEl);
    const group = leaf && leaf.parent && "children" in leaf.parent ? leaf.parent.children : null;
    if (!leaf || !group) return;
    const n = group.length;
    const cur = group.indexOf(leaf);
    const to = p ? (((cur + p) % n) + n) % n : cur;
    const pips = tabsEl.querySelector<HTMLElement>(":scope > .lg-wg-dots > .lg-wg-pips");
    if (pips) els(pips.children).forEach((el, i) => el.classList.toggle("is-active", i === to));
    const heads = els(tabsEl.querySelectorAll<HTMLElement>(":scope > .workspace-tab-header-container > .workspace-tab-header-container-inner > .workspace-tab-header"));
    heads.forEach((h, i) => h.classList.toggle("lg-wg-pick", !!p && i === to && to !== cur));
    tabsEl.classList.toggle("lg-wg-picking", !!p && to !== cur);
  },

  // 이전·다음 탭으로
  widgetStep(this: GlassShelfPlugin, tabsEl: HTMLElement, d: number) {
    const leaf = this.activeLeafOf(tabsEl);
    const group = leaf && leaf.parent && "children" in leaf.parent ? leaf.parent.children : null;
    if (!leaf || !group) return;
    // 끝에서 한 바퀴 돈다: 맨 위에서 위로 가면 맨 아래 탭으로 (사용자 요청). 휠로 여러 칸을 한 번에 넘길 수 있다(d 가 ±2 이상)
    const n = group.length;
    const next = group[(((group.indexOf(leaf) + d) % n) + n) % n];
    if (!next || next === leaf) return;
    tabsEl.lgWgDir = Math.sign(d);
    this.app.workspace.setActiveLeaf(next, { focus: true });
    // 화면 갱신이 방향을 쓰지 않고 끝났으면(같은 탭 등) 다음 옮기기에 남지 않게
    window.setTimeout(() => (tabsEl.lgWgDir = 0), 0);
  },

  // 탭 줄이 떠 있는 동안 마우스가 조절 표시·탭 줄 위에 있으면 두고, 벗어나면 조금 뒤 접는다
  widgetHover(this: GlassShelfPlugin, split: HTMLElement, e: PointerEvent | null) {
    // 접힌 표시의 화살표는 근처에 오면 보인다 (사용자 요청, 테마 .lg-wg-near)
    for (const dots of els(split.querySelectorAll<HTMLElement>(".workspace-tabs > .lg-wg-dots"))) {
      let near = false;
      if (e) {
        const r = dots.getBoundingClientRect();
        near = e.clientX >= r.left - WG_ARROW_NEAR && e.clientX <= r.right + WG_ARROW_NEAR && e.clientY >= r.top - WG_ARROW_NEAR && e.clientY <= r.bottom + WG_ARROW_NEAR;
      }
      if (dots.classList.contains("lg-wg-near") !== near) dots.classList.toggle("lg-wg-near", near);
    }
    for (const tabsEl of els(split.querySelectorAll<HTMLElement>(".workspace-tabs.lg-wg-open"))) {
      const dots = tabsEl.querySelector<HTMLElement>(":scope > .lg-wg-dots");
      const inner = tabsEl.querySelector<HTMLElement>(":scope > .workspace-tab-header-container > .workspace-tab-header-container-inner");
      const over = !!e && isEl(e.target) && [dots, inner].some((x) => !!x && x.contains(e.target as Node));
      if (over) this.widgetIdle(tabsEl);
      else {
        window.clearTimeout(tabsEl.lgWgCloseTimer);
        tabsEl.lgWgCloseTimer = window.setTimeout(() => this.widgetBar(tabsEl, false), WG_BAR_CLOSE_MS);
      }
    }
  },

  // 탭 줄을 띄운 채 마우스가 그 둘레에 있으면 접기를 미룬다. 아무 반응이 없으면 WG_BAR_IDLE_MS 뒤 접는다
  widgetIdle(this: GlassShelfPlugin, tabsEl: HTMLElement) {
    if (!tabsEl.classList.contains("lg-wg-open")) return;
    window.clearTimeout(tabsEl.lgWgCloseTimer);
    tabsEl.lgWgCloseTimer = window.setTimeout(() => this.widgetBar(tabsEl, false), WG_BAR_IDLE_MS);
  },

  // 기호만 있는 세로 탭 줄을 조절 표시 자리에 띄운다(open). 표시는 우리 알약으로 탭 줄 길이만큼 커지고, 탭 줄은 커지며 나타나 작아지며 사라진다.
  // 탭 줄 자리는 틀 높이 가운데(테마 --lg-wg-h), 알약 길이는 탭 줄 길이(--lg-wg-bh)로 잡는다
  widgetBar(this: GlassShelfPlugin, tabsEl: HTMLElement, open: boolean) {
    window.clearTimeout(tabsEl.lgWgCloseTimer);
    const inner = tabsEl.querySelector<HTMLElement>(":scope > .workspace-tab-header-container > .workspace-tab-header-container-inner");
    const dots = tabsEl.querySelector<HTMLElement>(":scope > .lg-wg-dots");
    const was = tabsEl.classList.contains("lg-wg-open");
    const closing = tabsEl.lgWgCloseAnims;
    if (closing) {
      tabsEl.lgWgCloseAnims = null;
      closing.forEach((a) => a.cancel());
    }
    if (!open) {
      // 탭을 끄는 동안은 접지 않는다 (끝나면 다시 센다)
      if (!was || this.wgDragging) return;
      // 메뉴가 떠 있는 동안도 접지 않는다: 탭을 우클릭해 연 메뉴로 마우스를 옮기면 탭 줄을 벗어난 것으로 보고 접혔다 (사용자 지적).
      // 메뉴가 닫힐 때까지 조금씩 미뤄 본다
      if (document.querySelector(".menu:not(.lg-menu-ghost)")) {
        tabsEl.lgWgCloseTimer = window.setTimeout(() => this.widgetBar(tabsEl, false), WG_BAR_CLOSE_MS);
        return;
      }
      // 알약과 탭 줄이 한 몸으로 함께 작아지며 사라지고(사용자 요청: 내용과 알약이 따로 닫히는 느낌), 그다음 접힌 표시가 나타난다.
      // 사라지기·나타나기는 버튼 줄 알약 버튼과 같다(사용자 요청: foldGhost 0.6배·200ms, navBtnEnter 0.4배·240ms)
      const close = () => {
        tabsEl.classList.remove("lg-wg-open", "lg-wg-drag");
        this.widgetBarMark(tabsEl);
        if (dots) {
          dots.style.removeProperty("--lg-wg-bh");
          wgShow(dots);
        }
      };
      const anims = [inner, dots].filter((x): x is HTMLElement => !!x).flatMap((x) => wgHide(x));
      if (!anims.length) return close();
      tabsEl.lgWgCloseAnims = anims;
      anims[0].onfinish = () => {
        if (tabsEl.lgWgCloseAnims !== anims) return;
        tabsEl.lgWgCloseAnims = null;
        close();
        anims.forEach((a) => a.cancel());
      };
      return;
    }
    tabsEl.setCssProps({ "--lg-wg-h": `${tabsEl.clientHeight}px` });
    tabsEl.classList.add("lg-wg-open");
    this.widgetBarMark(tabsEl);
    tabsEl.classList.toggle("lg-wg-drag", !!this.wgDragging);
    if (inner) {
      // 탭 줄은 가로 줄을 90도 돌린 것이라 화면에서의 길이는 배치 폭이다
      if (dots) dots.setCssProps({ "--lg-wg-bh": `${inner.offsetWidth}px` });
      // 알약과 탭 줄이 한 몸으로 알약 버튼처럼 커지며 나타난다 (사용자 요청: 버튼 줄 알약 버튼 나타나기와 같게)
      for (const x of [inner, dots]) if (x) wgShow(x);
    }
    this.widgetIdle(tabsEl);
  },

  // 탭 줄을 띄운 동안 패널 폭 조절 손잡이를 끈다 (테마 .lg-wg-bar-open): 펼친 알약이 패널 끝 너머로 넘쳐, 알약 끝의 탭·화살표를 누르려다
  // 패널 폭 조절이 잡혔다 (사용자 지적). 패널 안 묶음 중 하나라도 펼쳐 있으면 켠다
  widgetBarMark(this: GlassShelfPlugin, tabsEl: HTMLElement) {
    const split = tabsEl.closest<HTMLElement>(".mod-left-split, .mod-right-split");
    if (!split) return;
    const on = !!split.querySelector(".workspace-tabs.lg-wg-open");
    if (split.classList.contains("lg-wg-bar-open") !== on) split.classList.toggle("lg-wg-bar-open", on);
  },

  // 카드 넘기기: 유리 틀(내용 칸)은 그대로 두고 그 안에서 옛 보기·새 보기를 각자 카드로 그려(.lg-wg-card) 틀에 가려진 채 옮긴다.
  // 이동은 처음부터 끝까지 이어지고, 옛 카드는 처음에 재빨리 작아져 밀려 나가고 새 카드는 그 바로 뒤를 작은 채 따라와 커지면서 틀을 채운다.
  // Obsidian 이 숨긴 옛 보기(display: none)를 움직이는 동안만 다시 보이게 하고, 끝나면 그때도 고른 탭이 아니면 다시 숨긴다
  widgetFlip(this: GlassShelfPlugin, tabsEl: HTMLElement, from: WorkspaceLeaf, to: WorkspaceLeaf, dir: number) {
    if (tabsEl.lgWgEnd) tabsEl.lgWgEnd();
    const cont = tabsEl.querySelector<HTMLElement>(":scope > .workspace-tab-container");
    const oldEl = from.containerEl;
    const newEl = to.containerEl;
    if (!cont || !oldEl || !newEl || oldEl.parentElement !== cont || newEl.parentElement !== cont) return;
    // 위아래로 넘긴다 (사용자 요청): 다음 탭이면 옛 카드가 위로 올라가고 새 카드가 아래에서 올라온다
    const h = cont.clientHeight;
    // 새 카드는 작은 옛 카드 바로 뒤(작은 카드 높이 + 여백)에서 출발하고, 옛 카드는 틀 밖으로 다 나가도록 더 멀리 간다:
    // 같은 거리면 새 카드가 끝에 커질 때 옛 카드 끝이 틀 안에 남아 겹쳤다(측정 22px)
    const dyIn = h * WG_SCALE + WG_GAP;
    const dyOut = (h * (1 + WG_SCALE)) / 2 + WG_GAP;
    const hidden = oldEl.style.display === "none";
    oldEl.style.removeProperty("display");
    oldEl.classList.add("lg-wg-card", "lg-wg-old");
    newEl.classList.add("lg-wg-card");
    const out = -dir * dyOut;
    // 탭이 바뀐 첫머리(Obsidian 이 새 보기를 그리고 버튼 줄을 바꾸는 한두 프레임)는 무거워 프레임이 끊긴다: 그 뒤에 움직이기 시작한다
    // (사용자 요청: 부드럽게. 측정: 첫 네 프레임 중 하나가 30~75ms). 그동안 카드는 출발 자리에 있다
    const opt: KeyframeAnimationOptions = { duration: WG_MS, delay: WG_DELAY_MS, fill: "both" };
    const s = String(WG_SCALE);
    const anims = [
      oldEl.animate([{ translate: "0 0" }, { translate: `0 ${out}px` }], { ...opt, easing: WG_EASE }),
      oldEl.animate([{ scale: "1", easing: EASE.settle }, { scale: s, offset: WG_SHRINK }, { scale: s }], opt),
      newEl.animate([{ translate: `0 ${dir * dyIn}px` }, { translate: "0 0" }], { ...opt, easing: WG_EASE }),
      newEl.animate([{ scale: s }, { scale: s, offset: WG_GROW, easing: EASE.settle }, { scale: "1" }], opt),
    ];
    let ended = false;
    // 넘기는 동안 새로 맞추기(탭이 바뀌어 불린다, 한 번에 약 20ms)는 끝난 뒤로 미룬다 (사용자 요청: 부드럽게. 트레이스: 첫머리 끊김)
    this.panelBusyUntil = Math.max(this.panelBusyUntil || 0, window.performance.now() + WG_DELAY_MS + WG_MS + 50);
    // 새 보기 안에 검색 제안 목록이 열려 있으면(검색 탭은 고르면 검색창에 입력이 가 제안이 뜬다) 움직이는 검색창을 따라 다시 놓는다:
    // 목록은 열릴 때 한 번 자리를 잡아, 카드가 올라오는 도중 자리에 남아 화면 밖에 빈 검색창이 하나 더 생겼다 (사용자 지적)
    let follow = 0;
    const sugg = () => {
      const host = newEl.querySelector<HTMLElement>(".lg-sugg-host");
      if (host && host.lgSuggPlace) host.lgSuggPlace();
    };
    // 목록이 떠 있을 때만 매 프레임 따라간다: 자리 잡기가 매 프레임 스타일을 다시 계산하게 해 넘기는 내내 프레임마다 약 15ms 를 썼다 (트레이스)
    const suggOpen = () => !!document.querySelector(".suggestion-container.mod-search-suggestion");
    const tick = () => {
      if (suggOpen()) sugg();
      follow = window.requestAnimationFrame(tick);
    };
    follow = window.requestAnimationFrame(tick);
    // 목록은 화면 맨 위 층이라 틀에 가려지지 않는다: 넘기는 동안은 숨겼다가 끝나면 보인다 (테마 body.lg-wg-flip).
    // body 클래스는 화면 전체 스타일을 다시 계산하므로(첫머리 약 25ms) 목록이 있을 때만 붙인다
    if (suggOpen()) document.body.classList.add("lg-wg-flip");
    const end = () => {
      if (ended) return;
      ended = true;
      window.cancelAnimationFrame(follow);
      anims.forEach((a) => a.cancel());
      oldEl.classList.remove("lg-wg-card", "lg-wg-old");
      newEl.classList.remove("lg-wg-card");
      // 그사이 다시 고른 탭이 되지 않았으면 Obsidian 처럼 숨긴다
      if (hidden && !(from.tabHeaderEl && from.tabHeaderEl.classList.contains("is-active"))) oldEl.setCssProps({ display: "none" });
      // 넘기는 동안(작아진 카드) 잰 파일 목록 줄 하이라이트 폭이 남아 오른쪽 끝이 잘려 보였다 (사용자 지적): 제 크기에서 다시 잰다
      newEl.querySelectorAll<HTMLElement>(".nav-files-container").forEach((list) => this.applyStripes(list));
      sugg();
      if (!document.querySelector(".lg-wg-card") && document.body.classList.contains("lg-wg-flip")) document.body.classList.remove("lg-wg-flip");
      if (tabsEl.lgWgEnd === end) tabsEl.lgWgEnd = null;
    };
    tabsEl.lgWgEnd = end;
    anims[3].onfinish = end;
    window.setTimeout(end, WG_DELAY_MS + WG_MS + 200);
  },
};
