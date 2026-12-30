import { Menu, MenuItem, Platform, type WorkspaceItem, type WorkspaceLeaf } from "obsidian";
import { MENU_DROP, PHONE_MORE } from "./constants";
import { INJECTED, isEl, unscaled } from "./util";
import type { GlassShelfPlugin } from "./host";
import type { PressInfo } from "./internal";

// 휴대폰 파일 탐색기에서 폴더·문서를 꾹 누르면 아래 시트 대신 아이폰처럼 뜬다 (사용자 요청): 누른 줄이 떠오르고 그 바로 밑에 메뉴창이 펼쳐진다.
// 드롭다운처럼 원에서 시작하지 않고 누른 자리에서 커진다 (사용자 요청). 줄과 메뉴는 한 덩어리로 같은 시간·곡선으로 움직인다: 데스크톱 메뉴 값
// (lg-menu-in, 0.28초·튕김)을 따로 쓰면 줄이 멀리 움직일 때 서로 어긋나고 급했다 (사용자 지적)
// 밑에 자리가 모자라면 필요한 만큼만 줄이 위로 올라간다. 줄 가운데가 화면 밑에서 3분의 2 지점보다 조금 위(RISE)를 넘어서는 가지 않고,
// 그래도 넘치면 메뉴 안에서 스크롤한다. 밑에 자리가 모자라고 줄이 화면 아래 절반에 있으면 거꾸로 줄이 내려가고 메뉴가 위로 열린다
// (메뉴 위 끝이 화면 밑에서 3분의 2 안에 들어올 때까지, 맨 밑까지만). 메뉴를 끌면 줄을 벽 삼아 말랑하게 늘어나고 눌린다 (사용자 요청). 시트를 끄는 것은 Obsidian 메뉴의 setSheetOnPhone (1.16.2, 공개 문서에는 없다): 없으면 지금처럼 시트로 뜬다.
// 목록은 스크롤 칸과 흐려지는 끝에 잘리므로 줄을 직접 옮기지 않고 똑같은 사본을 화면 맨 위 층에 띄운다

type PhoneMenu = Menu & { setSheetOnPhone?: (on: boolean) => unknown; dom?: HTMLElement; items?: unknown[] };

const EDGE = 8; // 창 가장자리에서 띄우는 거리
const PLATE_PAD = 4; // 떠오른 줄의 바탕이 줄보다 위아래로 넓은 만큼
const SPARE = 40; // 넘치는 양이 이보다 적으면(항목 하나 미만) 스크롤 대신 줄을 그만큼 더 옮겨 다 보이게 한다
const RISE = 32; // 줄이 올라갈 때 필요한 만큼보다 조금 더 올린다 (사용자 요청)
const SUB_SCALE = 0.94; // 하위 메뉴가 열린 동안 부모 메뉴의 크기 (테마 .lg-sub-open 과 같은 값)
const LIFT_SCALE = 1.02; // 메뉴가 떠 있는 동안 떠오른 줄의 크기. 누르는 동안 커진 크기(테마 1.04)에서 살짝 줄어든다 (사용자 요청)
const PULL_SLOP = 6;
const PULL_MAX = 24; // 아무리 끌어도 늘어나는 양은 이 값(px)에 가까워지기만 한다
// 늘어나면서 메뉴가 통째로도 조금 따라온다 (사용자 요청: 제자리에 박혀 있으면 어색하다). 늘어나는 양에 대한 몫.
// 벽 쪽으로는 덜: 떠오른 줄과의 틈(MENU_DROP 6px)을 넘지 않게 (최대 약 3px)
const PULL_MOVE = 0.35;
const PULL_MOVE_WALL = 0.13;
const GLIDE = "cubic-bezier(0.22, 1, 0.36, 1)"; // 빠르게 나가 길게 잦아든다
const CLOSE_MS = 300;
// 멀리 갈수록 조금 길게 (380 ~ 480ms)
const glideMs = (dist: number) => 380 + Math.min(100, Math.abs(dist) * 0.25);

// 기준점(transform-origin)에서 커지며 나타난다. dy: 처음에 제자리보다 이만큼 떨어져 있다 (줄과 함께 움직이게)
const unfold = (el: HTMLElement, dy: number) =>
  el.animate(
    [
      { opacity: 0, transform: `translateY(${dy.toFixed(1)}px) scale(0.3)` },
      { offset: 0.35, opacity: 1 },
      { opacity: 1, transform: "translateY(0) scale(1)" },
    ],
    { duration: glideMs(dy), easing: GLIDE, fill: "backwards" }
  );

// 끌수록 덜 따라오는 고무줄 (iOS 스크롤 끝과 같은 꼴)
const rubber = (d: number) => Math.sign(d) * PULL_MAX * (1 - 1 / (1 + (Math.abs(d) * 0.4) / PULL_MAX));

const popup = (menu: PhoneMenu, cls: string) => {
  if (typeof menu.setSheetOnPhone !== "function" || !menu.dom) return false;
  menu.setSheetOnPhone(false);
  menu.dom.setAttribute("role", "menu"); // 테마가 떠 있는 메뉴로 꾸미는 표시
  menu.dom.classList.add(cls);
  return true;
};

const subMenus = (menu: PhoneMenu) =>
  (menu.items || []).map((it) => (it instanceof MenuItem ? (it as MenuItem & { submenu?: PhoneMenu | null }).submenu : null)).filter((s): s is PhoneMenu => !!s);

export const phoneRowMenuMethods = {
  phoneRowMenus(this: GlassShelfPlugin) {
    if (!Platform.isPhone) return;
    const mark = (menu: Menu, source: string) => {
      // 네이티브 인터페이스를 켜면 메뉴를 앱이 직접 그린다
      if (source !== "file-explorer-context-menu" || document.body.classList.contains("has-native-chrome")) return;
      if (popup(menu, "lg-row-menu")) this.rowMenu = menu;
    };
    this.registerEvent(this.app.workspace.on("file-menu", (menu, _file, source) => mark(menu, source)));
    this.registerEvent(this.app.workspace.on("files-menu", (menu, _files, source) => mark(menu, source)));
    // 서랍 ··· 버튼의 메뉴도 시트 대신 버튼에서 펼쳐지는 드롭다운으로 (사용자 요청, 자리와 움직임은 menus.ts phonePop).
    // 보기 탭을 꾹 눌러 연 메뉴도 이 이벤트를 부르는데, 그쪽은 맨 위에 제목 항목(title)이 있어 가려낸다
    this.registerEvent(this.app.workspace.on("leaf-menu", (menu: PhoneMenu, leaf) => {
      if (document.body.classList.contains("has-native-chrome") || !leaf.view.containerEl.closest(".workspace-drawer")) return;
      const section = (it: unknown) => (it as { section?: string }).section;
      if ((menu.items || []).some((it) => section(it) === "title")) return;
      if (!popup(menu, "lg-more-menu")) return;
      this.rowMenu = menu;
      // "닫기"(이 보기를 패널에서 없애기)는 뺀다: 메뉴를 닫는 항목으로 읽힌다 (사용자 요청). 보기 탭을 꾹 누르면 같은 항목이 있다.
      // 다른 항목이 없는 보기에서는 버튼을 숨긴다 (phoneMoreSync)
      menu.items = (menu.items || []).filter((it) => section(it) !== "close");
    }));
  },

  // 지금 보기의 추가 옵션이 비어 있으면(나가는 링크 등) 서랍 ··· 버튼을 숨긴다 (사용자 요청, 테마 .lg-no-more).
  // Obsidian 이 메뉴를 열 때와 같은 순서로 화면에 띄우지 않는 메뉴를 채워 세어 본다. 항목이 있던 보기는 다시 세지 않는다
  // (빈 보기는 늦게 채워질 수 있어 서랍 내용이 바뀔 때마다 다시 센다. 측정: 빈 보기 약 0.1ms)
  phoneMoreSync(this: GlassShelfPlugin, drawer: WorkspaceItem) {
    const d = drawer as WorkspaceItem & { children: WorkspaceLeaf[]; currentTab?: number };
    if (!Platform.isPhone || !d.containerEl.querySelector(PHONE_MORE)) return;
    const leaf = d.children[d.currentTab || 0];
    if (!leaf || leaf.isDeferred || d.lgMoreView === leaf.view) return; // 아직 불러오지 않은 보기는 늘 비어 있다: 불러오면 다시 온다
    const open = this.rowMenu;
    const probe: PhoneMenu = new Menu();
    try {
      leaf.view.onPaneMenu(probe, "more-options");
      this.app.workspace.trigger("leaf-menu", probe, leaf);
    } catch (err) {
      console.error("[glass-shelf] more", err);
      return;
    } finally {
      this.rowMenu = open;
    }
    const some = !probe.items || probe.items.length > 0;
    d.lgMoreView = some ? leaf.view : null;
    d.containerEl.classList.toggle("lg-no-more", !some);
  },

  // 하위 메뉴도 시트가 아니라 떠 있는 메뉴로
  phoneSubs(this: GlassShelfPlugin, el: HTMLElement) {
    const owner = this.rowMenu as PhoneMenu | null;
    if (owner && owner.dom === el) for (const sub of subMenus(owner)) popup(sub, "lg-row-submenu");
  },

  // 메뉴가 붙은 직후(그리기 전) 줄을 띄우고 메뉴를 그 밑에 편다
  phoneRowMenu(this: GlassShelfPlugin, el: HTMLElement, press: PressInfo | null) {
    const doc = el.ownerDocument;
    const win = doc.defaultView || window;
    this.phoneSubs(el);
    const row = doc.querySelector<HTMLElement>(".nav-files-container .tree-item-self.has-active-menu");
    if (!row) return;
    // 줄은 누르는 동안 커져 있다(테마): 자리는 원래 크기로 되돌려 재고, 커진 만큼은 떠오른 사본이 이어받는다
    const grown = parseFloat(win.getComputedStyle(row).scale) || 1;
    const r = unscaled(row.getBoundingClientRect(), grown);
    const plateH = r.height + PLATE_PAD * 2;
    const bodyCs = win.getComputedStyle(doc.body);
    const inset = (side: string) => Math.max(EDGE, parseFloat(bodyCs.getPropertyValue(`--safe-area-inset-${side}`)) || 0);
    const floor = win.innerHeight - inset("bottom");
    const ceil = inset("top");
    el.style.removeProperty("max-height");
    const W = el.offsetWidth;
    const want = el.offsetHeight + 1; // 소수 높이가 잘려 1px 넘치지 않게
    const left = (win.innerWidth - W) / 2; // 화면 가운데 (사용자 요청)
    // 줄이 가야 할 자리 (바탕 위 끝). need: 메뉴가 다 들어가는 자리
    const from = r.top - PLATE_PAD;
    const down = floor - want - MENU_DROP - plateH - RISE;
    const up = from > down + RISE && from + plateH / 2 > win.innerHeight / 2;
    let to = from;
    if (up) {
      // 엄지가 편하게 닿는 곳은 화면 밑에서 3분의 2까지다: 메뉴 위 끝이 그 안에 들어올 때까지 줄을 내린다 (맨 밑까지만)
      to = Math.max(from, Math.min(floor - plateH, win.innerHeight / 3 + want + MENU_DROP));
    } else if (from > down + RISE) {
      to = Math.min(from, Math.max(win.innerHeight / 3 - plateH / 2 - RISE, down));
      // 넘치는 양 (더 올린 만큼은 빼고 센다)
      const over = to - down - RISE;
      if (over > 0 && over < SPARE) to = down + RISE;
    }
    const room = up ? to - MENU_DROP - ceil : floor - to - plateH - MENU_DROP;
    const top = up ? to - MENU_DROP - Math.min(want, room) : to + plateH + MENU_DROP;
    el.setCssStyles({ left: `${left}px`, top: `${top}px`, maxHeight: `${room}px`, width: `${W}px` });
    el.classList.add("lg-morph-w", "lg-bottom-auto");

    this.liftRow(el, row, r, from, to, plateH, grown);
    this.softMenu(el, up);

    // 기준점: 누른 자리의 가로, 떠오른 줄의 세로 가운데
    const ox = Math.max(0, Math.min(W, (press ? press.x : r.left + r.width / 2) - left));
    const oy = to + plateH / 2 - top;
    el.setCssStyles({ transformOrigin: `${ox.toFixed(1)}px ${oy.toFixed(1)}px` });
    el.lgOrigin = { x: left + ox, y: top + oy };
    unfold(el, from - to);
    el.classList.add("lg-menu-ready");
    this.menuHi(el);
    this.layerStill(el);
    el.lgReady = true;
  },

  // 누른 줄의 사본과 그 바탕을 띄워 from 에서 to 로 올린다. 메뉴가 닫히면(closeMenu) 원래 크기로 작아지며 제자리로 내려놓는다. grown: 누르는 동안 커진 배율
  liftRow(this: GlassShelfPlugin, menu: HTMLElement, row: HTMLElement, r: DOMRect, from: number, to: number, plateH: number, grown: number) {
    const body = row.ownerDocument.body;
    const lift = body.createDiv({ cls: [INJECTED, "lg-lift"], attr: { "aria-hidden": "true" } });
    const dim = lift.createDiv("lg-lift-dim");
    const plate = lift.createDiv("lg-lift-plate");
    plate.setCssStyles({ left: `${EDGE}px`, right: `${EDGE}px`, top: `${from}px`, height: `${plateH}px` });
    // 줄의 색·기호는 조상(폴더 색, 파일 탐색기)이 정하므로 조상의 껍데기(클래스·변수만, 상자 없음)를 차례로 감싼다
    const copy = row.cloneNode(true) as HTMLElement;
    copy.classList.remove("has-active-menu", "has-focus", "is-active", "is-selected", "mobile-tap");
    copy.classList.add("lg-lift-row");
    // 하위 줄에는 Obsidian 이 단계만큼 왼쪽으로 당기는 여백을 인라인으로 둔다. 화면 자리로 직접 놓는 사본에서는 한 번 더 밀려 왼쪽으로 튀었다 (사용자 지적)
    copy.style.removeProperty("margin-inline-start");
    copy.setCssStyles({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    let shell = copy;
    for (let up = row.parentElement; up && up !== body; up = up.parentElement) {
      const s = up.cloneNode(false) as HTMLElement;
      s.classList.add("lg-lift-shell");
      s.setCssStyles({ display: "contents" });
      s.append(shell);
      shell = s;
    }
    lift.append(shell);
    // 투명도로 감춘다: visibility 로 감추면 이름 변경이 줄에 커서를 두지 못한다
    row.classList.add("lg-lifted");

    const move = [copy, plate];
    const y = to - from;
    const rise: KeyframeAnimationOptions = { duration: glideMs(y), easing: GLIDE, fill: "both" };
    for (const m of move) m.animate([{ translate: "0 0", scale: grown }, { translate: `0 ${y}px`, scale: LIFT_SCALE }], rise);
    plate.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: "both" });
    dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: glideMs(y), easing: "ease-out", fill: "both" });

    menu.lgLift = (ghost) => {
      menu.lgLift = null;
      const back: KeyframeAnimationOptions = { duration: CLOSE_MS, easing: GLIDE, fill: "forwards" };
      // 닫힐 때도 메뉴 사본이 줄과 함께 내려오며 줄어든다
      if (ghost) {
        ghost.animate([{ opacity: 1, transform: "none" }, { offset: 0.75, opacity: 0 }, { opacity: 0, transform: `translateY(${(-y).toFixed(1)}px) scale(0.3)` }], back).onfinish = () => ghost.remove();
      }
      for (const m of move) m.animate([{ translate: `0 ${y}px`, scale: LIFT_SCALE }, { translate: "0 0", scale: 1 }], back);
      plate.animate([{ opacity: 1 }, { offset: 0.6, opacity: 1 }, { opacity: 0 }], back);
      dim.classList.add("lg-lift-off");
      const end = dim.animate([{ opacity: 1 }, { opacity: 0 }], back);
      end.onfinish = end.oncancel = () => {
        row.classList.remove("lg-lifted");
        lift.remove();
      };
    };
  },

  // 말랑한 몸: 벽(up: 메뉴가 위로 열려 벽이 아래인지)을 두고 끈 만큼 눌리고 늘어나며 조금 따라온다. 휴대폰 터치(softMenu)와 PC 마우스(softMouse)가 같이 쓴다
  softBody(this: GlassShelfPlugin, el: HTMLElement, up: () => boolean) {
    let now = { sx: 1, sy: 1, x: 0, y: 0 };
    let spring: Animation | null = null;
    const pull = (dx: number, dy: number) => {
      const W = el.offsetWidth;
      const H = Math.max(el.offsetHeight, 160);
      const rx = rubber(dx);
      const ry = rubber(dy);
      const away = up() ? -ry : ry; // 벽에서 멀어지는 쪽이 +
      const wide = Math.abs(rx) * 0.6;
      now = {
        sx: 1 - (away * 0.4) / W + wide / W,
        sy: 1 + away / H - (Math.abs(rx) * 0.5) / H,
        x: (Math.sign(rx) * wide) / 2 + rx * PULL_MOVE,
        y: ry * (away < 0 ? PULL_MOVE_WALL : PULL_MOVE),
      };
      // 하위 메뉴용 크기 전환(테마)이 손가락을 늦게 따라오게 하지 않도록 끈다
      el.setCssStyles({ transition: "none", transformOrigin: up() ? "50% 100%" : "50% 0", scale: `${now.sx.toFixed(4)} ${now.sy.toFixed(4)}`, translate: `${now.x.toFixed(2)}px ${now.y.toFixed(2)}px` });
    };
    const release = () => {
      const f = now;
      now = { sx: 1, sy: 1, x: 0, y: 0 };
      el.style.removeProperty("scale");
      el.style.removeProperty("translate");
      el.style.removeProperty("transition");
      if (f.sx === 1 && f.sy === 1 && !f.x && !f.y) return null;
      const N = 24;
      const frames = Array.from({ length: N + 1 }, (_, i): Keyframe => {
        const t = i / N;
        const k = i === N ? 0 : Math.exp(-5.5 * t) * Math.cos(13 * t);
        return { scale: `${(1 + (f.sx - 1) * k).toFixed(4)} ${(1 + (f.sy - 1) * k).toFixed(4)}`, translate: `${(f.x * k).toFixed(2)}px ${(f.y * k).toFixed(2)}px` };
      });
      spring = el.animate(frames, { duration: 650, easing: "linear" });
      return spring;
    };
    const stop = () => {
      if (spring) spring.cancel();
      spring = null;
    };
    return { pull, release, stop };
  },

  // PC: 컴팩트 모드를 끈 메뉴를 마우스로 누른 채 끌면 휴대폰처럼 말랑하게 (사용자 요청). 벽은 메뉴가 열린 쪽(누른 자리·버튼).
  // 끌고 놓은 것은 항목 누름이 아니다. 입력 칸·끌어 옮기는 손잡이와 스크롤바에서는 하지 않는다
  softMouse(this: GlassShelfPlugin, el: HTMLElement) {
    if (el.lgSoft) return; // Bases 메뉴는 같은 요소를 다시 쓴다
    el.lgSoft = true;
    let up = false;
    const { pull, release, stop } = this.softBody(el, () => up);
    el.addEventListener("mousedown", (e) => {
      const t = e.target;
      if (e.button !== 0 || !isEl(t) || this.reduceMotion() || t.closest("input, textarea, select, button, [contenteditable='true'], [draggable='true'], .slider, .checkbox-container, .bases-toolbar-menu")) return;
      const list = el.querySelector<HTMLElement>(".menu-scroll");
      if (list && t === list && e.offsetX >= list.clientWidth) return; // 스크롤바
      stop();
      const win = el.ownerDocument.defaultView || window;
      const r = el.getBoundingClientRect();
      up = !!el.lgOrigin && el.lgOrigin.y > r.top + r.height / 2;
      const origin = el.style.transformOrigin;
      let on = false;
      const move = (m: MouseEvent) => {
        const dx = m.clientX - e.clientX;
        const dy = m.clientY - e.clientY;
        if (!(m.buttons & 1) || !el.isConnected) return end();
        if (!on && Math.hypot(dx, dy) < PULL_SLOP) return;
        on = true;
        pull(dx, dy);
      };
      // 끄는 동안 지나가는 항목의 하위 메뉴가 열리지 않게
      const hush = (m: Event) => {
        if (on) m.stopPropagation();
      };
      const end = () => {
        win.removeEventListener("mousemove", move, true);
        win.removeEventListener("mouseup", end, true);
        win.removeEventListener("pointerover", hush, true);
        if (!on) return;
        const spring = release();
        if (spring) spring.onfinish = () => el.setCssStyles({ transformOrigin: origin });
        const eat = (c: Event) => {
          c.preventDefault();
          c.stopImmediatePropagation();
        };
        win.addEventListener("click", eat, { capture: true });
        win.setTimeout(() => win.removeEventListener("click", eat, { capture: true }), 0);
      };
      win.addEventListener("mousemove", move, true);
      win.addEventListener("mouseup", end, true);
      win.addEventListener("pointerover", hush, true);
    });
  },

  // 말랑한 메뉴: 떠오른 줄을 벽이라 치고, 줄 쪽으로 밀면 위아래로 눌리며 옆으로 퍼지고, 반대로 당기면 길어지며 좁아진다.
  // 옆으로 끌면 그쪽으로 넓어지며 위아래가 줄어든다. 놓으면 출렁이며 돌아온다. 스크롤할 게 남은 방향이면 스크롤이 먼저고, 끝에 닿은 뒤부터 늘어난다.
  // 여는 애니메이션이 transform 을 쥐고 있어 scale·translate 속성으로 따로 건다
  // up: 메뉴가 줄 위로 열렸는지 (벽이 아래)
  softMenu(this: GlassShelfPlugin, el: HTMLElement, up: boolean) {
    const list = el.querySelector<HTMLElement>(".menu-scroll");
    if (!list) return;
    let start: { x: number; y: number; mode: "" | "pull" | "scroll" } | null = null;
    let edge: number | null = null; // 스크롤이 끝에 닿은 순간의 손가락 세로 자리
    const { pull, release: letGo, stop } = this.softBody(el, () => up);
    const more = (dy: number) => (dy < 0 ? list.scrollTop + list.clientHeight < list.scrollHeight - 1 : list.scrollTop > 1);
    const release = () => {
      start = null;
      edge = null;
      letGo();
    };
    el.addEventListener("touchstart", (e) => {
      stop();
      const t = e.touches[0];
      start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, mode: "" } : null;
      edge = null;
    }, { passive: true });
    el.addEventListener("touchmove", (e) => {
      if (!start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!start.mode) {
        if (Math.hypot(dx, dy) < PULL_SLOP) return;
        start.mode = Math.abs(dy) > Math.abs(dx) && more(dy) ? "scroll" : "pull";
      }
      if (start.mode === "pull") {
        if (e.cancelable) e.preventDefault();
        pull(dx, dy);
        return;
      }
      if (edge === null) {
        if (more(dy)) return;
        edge = t.clientY;
      }
      // 끝에서 되돌아오면 다시 스크롤에 맡긴다
      const past = t.clientY - edge;
      if (Math.sign(past) === -Math.sign(dy)) edge = t.clientY;
      pull(0, Math.sign(past) === -Math.sign(dy) ? 0 : past);
    }, { passive: false });
    el.addEventListener("touchend", release, { passive: true });
    el.addEventListener("touchcancel", release, { passive: true });
  },

  // 하위 메뉴: 좁은 화면이라 옆에 둘 자리가 없어, 부모 메뉴 위에 좌우 가운데로 겹쳐 연다. 그동안 부모는 살짝 작아지고 어두워지며,
  // 하위 메뉴 바깥을 누르면 하위 메뉴만 닫히고 부모로 돌아온다 (사용자 요청)
  phoneRowSubmenu(this: GlassShelfPlugin, el: HTMLElement) {
    const doc = el.ownerDocument;
    const win = doc.defaultView || window;
    const parent = doc.querySelector<HTMLElement>("body > :is(.lg-row-menu, .lg-more-menu):not(.lg-menu-ghost)");
    const owner = this.rowMenu as PhoneMenu | null;
    if (!parent || !owner) return;
    const p = parent.getBoundingClientRect();
    const it = parent.querySelector<HTMLElement>(".menu-item.selected");
    const ir = (it || parent).getBoundingClientRect();
    const mid = it ? ir.top + ir.height / 2 : p.top + p.height / 2;
    el.style.removeProperty("max-height");
    const W = el.offsetWidth;
    const H = el.offsetHeight;
    // 부모 메뉴의 좌우 가운데 (꾹 눌러 연 메뉴는 화면 가운데와 같다). 서랍 ··· 메뉴는 오른쪽 끝을 두고 작아지므로 작아진 뒤의 가운데에 맞춘다
    const corner = parent.matches(".lg-more-menu");
    const mx = corner ? p.right - (p.width * SUB_SCALE) / 2 : p.left + p.width / 2;
    const left = Math.max(EDGE, Math.min(mx - W / 2, win.innerWidth - W - EDGE));
    const top = Math.max(EDGE, Math.min(mid - H / 2, p.bottom - H));
    el.setCssStyles({ left: `${left}px`, top: `${top}px`, transformOrigin: `50% ${(mid - top).toFixed(1)}px` });
    el.lgOrigin = { x: left + W / 2, y: mid };
    el.classList.add("lg-bottom-auto", "lg-menu-ready");
    unfold(el, 0);
    this.menuHi(el);
    this.layerStill(el);
    el.lgReady = true;

    // 하위 메뉴 밖을 덮는 투명한 막: 누르면 하위 메뉴만 닫는다. Obsidian 은 창에서 바깥 누름을 듣고 메뉴를 모두 닫으므로 거기까지 가지 않게 한다
    const sub = subMenus(owner).find((s) => s.dom === el);
    const shield = createDiv({ cls: [INJECTED, "lg-sub-shield"] });
    shield.addEventListener("mousedown", (e) => e.stopPropagation());
    shield.addEventListener("click", (e) => {
      e.stopPropagation();
      if (sub) sub.hide();
    });
    doc.body.insertBefore(shield, el);
    const shade = parent.createDiv({ cls: [INJECTED, "lg-sub-shade"] });
    // 서랍 ··· 메뉴는 덮은 버튼이 드러나지 않게 오른쪽 아래 꼭짓점을 두고 작아진다
    parent.setCssStyles({ transformOrigin: corner ? "100% 100%" : "50% 50%" });
    parent.classList.add("lg-sub-open");
    shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out", fill: "both" });
    el.lgLift = () => {
      el.lgLift = null;
      shield.remove();
      parent.classList.remove("lg-sub-open");
      const off = shade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-out", fill: "forwards" });
      off.onfinish = off.oncancel = () => shade.remove();
    };
  },
};
