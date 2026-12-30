import { Platform } from "obsidian";
import { INJECTED, SVG_NS } from "./util";

// 굴절 필터 범위를 알약보다 넓히는 폭(px). 유리 층이 테두리 칸만큼 알약 밖으로 나온 몫(--lg-ol-w 0.8px 의 두 배)을 넉넉히 덮는다
const FILTER_PAD = 4;
// 가로는 더 넉넉히: 필터는 크기가 바뀌고 0.15초 뒤에 다시 굽는데, 그동안 길어진 알약(경로 알약이 짧은 문서에서 긴 문서로 갈 때 등)의
// 늘어난 쪽이 필터 밖으로 빠져 잘린 것처럼 보였다 (사용자 지적). 늘어난 쪽은 휘지 않을 뿐 다른 필터는 그대로 걸린다
const FILTER_SLACK_W = 2000;

// 굴절을 거는 유리 요소들. [선택자, 휘는 세기(px)]
export const REFRACT_TARGETS: [string, number][] = [
  [".lg-nav-more, .lg-nav-rest > .clickable-icon, .lg-panel-toggle, .lg-tab-mode, .lg-rib-menu", 32],
  [".mod-root .workspace-tab-header-new-tab .clickable-icon, .mod-root .workspace-tab-header-tab-list .clickable-icon", 32],
  [".sidebar-toggle-button .clickable-icon, .workspace-drawer-vault-actions .clickable-icon", 32],
  [".graph-controls.is-close .graph-controls-button", 32],
  [".lg-tab-nav, .lg-nav-run, .lg-path-pill, .side-dock-actions, .workspace-drawer-vault-switcher, .status-bar, .lg-kb-group, .lg-tab-tools", 26],
  [".mod-left-split .workspace-tab-header-container-inner, .mod-right-split .workspace-tab-header-container-inner", 26],
  // 캔버스 알약: 카드 도구 막대, 오른쪽 조작 버튼 묶음, 옮겨 온 카드 추가 버튼 묶음 (사용자 요청)
  [".canvas-menu, .canvas-controls > .canvas-control-group, .canvas-controls > .canvas-card-menu", 26],
  [".mod-root .workspace-tab-header-container .workspace-tab-header.is-active", 23],
  [".titlebar-button-container.mod-right", 26],
  // Bases 툴바 버튼: 알약은 다른 알약, 기호만 있는 원은 다른 원 버튼과 같은 세기 (사용자 지적: 알약과 값이 달랐다)
  [".bases-toolbar .bases-toolbar-item:not(.bases-toolbar-search, .bases-toolbar-new-item-menu) > .text-icon-button", 26],
  // Bases 칸반 목록 아래 추가 버튼도 툴바 원형 버튼과 같다 (사용자 요청)
  [".bases-toolbar :is(.bases-toolbar-search, .bases-toolbar-new-item-menu) > .text-icon-button, .bases-kanban-column-footer > .text-icon-button", 32],
];

// 모바일(휴대폰·태블릿 앱)에서 굴절을 거는 유리 요소들. Obsidian 이 떠 있는 요소에 붙이는 .mod-raised 자리
export const REFRACT_TARGETS_MOBILE: [string, number][] = [
  [".mobile-navbar.mod-raised, .view-header .view-actions.mod-raised, .mobile-toolbar-options-list-container.mod-raised", 26],
  [".workspace-drawer-tab-options-list", 26],
  [".view-header .sidebar-toggle-button.mod-raised, .workspace-drawer-header-icon.mod-raised, .workspace-drawer-tab-menu, .modal-close-button.mod-raised, .modal-header-button.mod-raised", 32],
];

// iOS·iPadOS 앱(WebKit)은 backdrop-filter 안의 url() 필터를 못 쓴다. 넣으면 흐림까지 통째로 무시되므로 굴절을 끈다
// (최신 iPadOS 에서도 안 되는 것을 사용자가 확인)
export const CAN_REFRACT = !Platform.isIosApp;

// 굴절이 일어나는 가장자리 폭 = 반지름 × BEZEL_RATIO, 최대 BEZEL_MAX(px).
// 모바일은 버튼·알약이 커서(44~52px) 데스크톱 상한 14px 에 걸리므로 비율과 상한을 함께 키운다 (사용자 요청)
export const REFRACT_SPREAD = 0.6; // 굴절이 가장자리에서 안쪽으로 퍼지는 정도 (작을수록 안쪽까지 넓게)
// 가운데 평평한 높이가 약 7px 이 되게 (사용자 요청): 데스크톱 0.8(34px, 이전 0.55 = 약 15px), 모바일 0.84(44px, 이전 0.75 = 약 11px)
export const BEZEL_RATIO = Platform.isMobile ? 0.84 : 0.8;
export const BEZEL_MAX = Platform.isMobile ? 24 : 14;
// 호버 유리 굴절: 세기(px), 띠 폭(반지름 비율), 안쪽 퍼짐, 띠 최대 폭(px)
export const HOVER_REFRACT = { strength: 6, bezel: 0.5, spread: REFRACT_SPREAD, bezelMax: BEZEL_MAX };
// 탭 렌즈·토글 렌즈 굴절: 가운데는 평평하게 LENS_MINIFY 배 작게, 테두리 쪽 띠에서만 변해 테두리 끝에서 1 / LENS_MINIFY_EDGE 배 크게 (사용자 요청).
// 평평한 곳은 렌즈 반지름의 LENS_MINIFY_FLAT 까지. 띠는 기울기가 이어지는 곡선이라 이음매가 매끄럽다.
// 띠가 배율에 비해 얇으면(1.3배에서 약 32% 미만) 곡선만으로는 읽는 자리가 되감기므로, bakeLensMap 이 그 구간을 눌러 편다
export const LENS_MINIFY = 1.2;
export const LENS_MINIFY_FLAT = 0.7;
export const LENS_MINIFY_EDGE = 0.5;
// 렌즈 굴절 값 묶음 (bakeLensMap). reach 는 테두리 끝이 읽는 자리: 1 이면 렌즈 끝 자기 자리, 1 보다 작으면 안쪽을 읽는다
// 알약(가로 반지름 rxr × 높이, 세로 반지름 = 높이 절반) 가운데에서의 거리. 테두리 = 1, 같은 비율로 줄인 알약이 등고선
export const pillT = function (px: number, py: number, ax: number, ay: number, rxr: number) {
  const b = ay;
  const rx = Math.min(rxr * 2 * ay, ax);
  const s = b / rx; // 끝 곡선을 반원으로 펴는 가로 배율
  const X = Math.abs(px) * s;
  const C = (ax - rx) * s; // 곧은 변 절반 길이
  const Y = Math.abs(py);
  if (C <= 1e-9) return Math.hypot(px / ax, py / ay);
  const t1 = Y / b; // 곧은 변 구간
  if (X <= C * t1) return t1;
  // 끝 반원 구간: (X - C t)^2 + Y^2 = (b t)^2
  const A = C * C - b * b, B = -2 * X * C, K = X * X + Y * Y;
  if (Math.abs(A) < 1e-9) return K / (2 * X * C);
  const d = Math.sqrt(Math.max(0, B * B - 4 * A * K));
  const r = [(-B - d) / (2 * A), (-B + d) / (2 * A)].filter((v) => v > 0 && X >= C * v - 1e-9).sort((p, q) => p - q);
  return r.length ? r[0] : Math.hypot(px / ax, py / ay);
};
// 렌즈 굴절 값 묶음 (bakeLensMap)
export interface LensShape {
  minify: number;
  flat: number;
  edge: number;
  reach: number;
  shape?: number;
  // line: 렌즈 가운데에서의 비율 대신 가운데 선(양 끝 반원 중심을 잇는 선)에서의 거리로 줄인다.
  // 굴절 띠와 안에 비치는 작아진 알약의 틈이 위아래·좌우 같은 px 가 된다 (가운데 비율 방식은 긴 쪽 틈이 더 넓었다). 가로로는 줄지 않는다
  line?: boolean;
  // box: 읽는 자리를 렌즈 상자 안으로 자른다. 상자 밖을 읽으면 가장자리에서 거울로 뒤집힌 렌즈 자신이 비쳤다
  box?: boolean;
}
// 요소마다 다르게 굽는 굴절 값 (없으면 기본값)
export interface RefractLook {
  bezel?: number;
  spread?: number;
  lens?: LensShape;
}
// 창(document)마다 두는 SVG 필터 모음
interface FilterStore {
  svg: Element;
  defs: Element;
  filters: Map<string, Element>;
}

export const LENS_DEFAULT: LensShape = { minify: LENS_MINIFY, flat: LENS_MINIFY_FLAT, edge: LENS_MINIFY_EDGE, reach: 1, shape: 1 };
// 토글·슬라이더 렌즈는 따로 (렌즈 조율기에서 사용자가 고른 값, 26.10.02)
// 토글: 평평한 곳을 넓힌다. 슬라이더: 가운데는 그대로(1), 바깥 5% 띠에서 테두리 끝이 안쪽(0.5)을 읽는다
// shape: 굴절 띠가 따라가는 모양. 1 = 알약(렌즈 모양 그대로), 2 = 타원, 클수록 둥근 사각형(초타원 지수)
export const LENS_TOGGLE: LensShape = { minify: 1.2, flat: 0.9, edge: 0.1, reach: 0.86, shape: 1 };
// 평평한 영역이 테두리 끝까지(0.95) 가면 읽는 자리가 0.95 → 0.5 로 되접혀, 되접힘 방지로 바깥 절반이 한 자리만 읽는 판판한 띠(사다리꼴 단면)가 됐다.
// 띠를 넓게(0.3) 시작해 테두리에서 완만해지게(edge 0.2) 해 볼록 렌즈처럼 휘게 한다
export const LENS_SLIDER: LensShape = { minify: 1, flat: 0.9, edge: 0.2, reach: 0.55, shape: 1 };
// 굴절 변위 지도 캐시 개수 (Refractor.filterFor)
export const MAP_CACHE = 200;
// 모바일 미리 굽기로 기억해 둘 지도 수 (Refractor.warmUp)
export const WARM_MAX = 40;
// 탭 렌즈 굴절은 탭 렌즈 끝 조율기에서 사용자가 고른 값 (26.10.13)
// 탭 렌즈 안에서 탭 줄 알약 밖(패널 바탕)에서 끌려온 픽셀을 어둡게 하는 정도 (0 = 그대로, 사용자 요청)
const SHADE_SLACK = 12; // 알약의 곧은 부분인지 볼 때 렌즈 양옆에 두는 여유(px): 렌즈가 제 밖에서 끌어오는 거리
const SHADE_PAD = 40; // 휴대폰 그늘 그림이 탭 줄 알약 밖으로 나가는 폭(px). 렌즈가 끌어오는 거리보다 넉넉하게
export const LENS_SHADE = 0.04; // 0.2 에서 사용자 요청으로 옅게
export const LENS_TAB: LensShape = { minify: 1.2, flat: 0.94, edge: 2, reach: 1.1, shape: 1, line: true, box: true };
// 데스크톱(모바일 서랍이 아닌 패널) 탭 렌즈: 안쪽을 1.25 배 작게 (사용자 요청). 나머지는 LENS_TAB 과 같다
export const LENS_TAB_PC: LensShape = { ...LENS_TAB, minify: 1.25 };
// 탭 렌즈 안 글자 전용 굴절 (조율기 값, 26.10.13). 렌즈 유리는 탭 줄 알약만 굴절하고, 렌즈 안 글자는 복사본에 이 굴절을 따로 건다
export const LENS_TAB_TEXT: LensShape = { minify: 1, flat: 0.6, edge: 0.2, reach: 0.9, shape: 1 };

// 누를 때 알약이 되는 흰색. 알약 채움(테마 --lg-glass-fill)이 color-mix 라 color(srgb …) 로 계산되는데,
// Chromium 은 옛 rgb() 와 color(srgb …) 사이를 보간할 때 0~255 값을 색 성분에 섞어 노랑·빨강(또는 검정)으로 튄다 (측정 확인).
// 같은 표기(color(srgb …))끼리는 바르게 보간된다
// 누를 때 부푸는 채움: 테마의 --lg-press (회색, 사용자 요청: 흰색 대신 톤다운)
export const PRESS_WHITE = "var(--lg-press)";
// 누를 때 하얘지는 동안의 배경 그림: 광택·틴트 층(두 번째 층)만 빼고 테두리 칸의 외곽선·양옆 선(--lg-cres-img)은 그대로 둔다
// (사용자 요청: 하얘질 때 외곽선까지 하얘질 필요 없다. 예전엔 none 이라 테두리 칸까지 흰 채움에 덮였다)
const FILTER_CACHE = Platform.isMobile ? 80 : 160; // 문서마다 남겨 두는 필터 수. PC 는 폭이 다른 패널 둘의 탭 렌즈 크기만으로 80개를 넘긴다
export const PRESS_IMG = "var(--lg-cres-img), none";

// =========================================================
// 굴절: kube.io 방식.
// 볼록 스퀘어클 곡면의 가장자리(베젤)에서 스넬 법칙으로 빛이 꺾이는 양을 계산해
// 변위맵(R = x, G = y)으로 굽고, SVG feDisplacementMap을 backdrop-filter로 건다.
// 색수차(RGB 채널마다 다르게 휘어 생기는 무지개 번짐)는 필터 비용이 세 배라 모든 곳에서 끈다 (chroma 인자는 남겨 둠)
// =========================================================
export class Refractor {
  declare enabled: boolean;
  // 변위 지도 캐시 (지도 키 → 그림 주소, 렌즈 지도는 세기도)
  declare maps: Map<string, { url: string; scale?: number }>;
  declare shadeImg: Map<string, string> | null; // 휴대폰 렌즈 그늘 그림 (shadePic). 좌우 서랍의 알약 크기가 달라 몇 장을 남긴다
  declare resizeObs: ResizeObserver;
  declare stores: Map<Document, FilterStore>;
  declare rxr: number | undefined;
  declare tracked: Set<HTMLElement>;
  // 잠시 멈춤: 걸어 둔 필터를 떼어 두고(설정은 그대로) 풀 때 다시 건다 (휴대폰 메뉴 시트가 열린 동안)
  declare paused: boolean;
  declare held: Map<HTMLElement, string> | null;
  // 미리 굽기 (모바일): 최근에 구운 가장자리 굴절 지도의 크기·값을 이 기기 저장소에 적어 두고, 다음에 켤 때 쉬는 틈에 미리 굽는다
  declare warm: string[];
  declare warmIO: { load(): unknown; save(v: string[]): void } | null;
  declare warmTimer: number;
  // 쉬는 틈에 지도를 구워 걸 요소들 (update)
  declare bakeQueue: Set<HTMLElement>;
  declare bakeIdle: number;

  constructor() {
    this.enabled = false;
    this.paused = false;
    this.held = null;
    this.warm = [];
    this.warmIO = null;
    this.warmTimer = 0;
    this.bakeQueue = new Set();
    this.bakeIdle = 0;
    // 창(document)마다 SVG 필터 모음이 따로 있어야 url(#id)가 그 창에서 보인다
    this.stores = new Map();
    this.maps = new Map();
    // 크기가 바뀌는 동안(애니메이션·창 크기 조절)은 기존 필터를 두고, 멈춘 뒤 한 번만 새 크기로 굽는다
    this.resizeObs = new ResizeObserver((entries) => {
      for (const e of entries) {
        const el = e.target as HTMLElement;
        if (!el.lgRefract) continue;
        window.clearTimeout(el.lgRfTimer);
        el.lgRfTimer = window.setTimeout(() => el.lgRefract && this.update(el), 150);
      }
    });
    this.tracked = new Set();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) {
      this.tracked.forEach((el: HTMLElement) => {
        el.style.removeProperty("--lg-refract");
        this.resizeObs.unobserve(el);
        delete el.lgRefract;
      });
      this.tracked.clear();
    }
  }

  // 휴대폰 메뉴 시트·서랍이 보이는 동안 굴절을 멈춘다: 시트·서랍이 움직이는 동안 그 위아래 유리의 굴절 필터(SVG 변위)가
  // 매 프레임 다시 계산돼 끊겼다 (사용자 지적, 휴대폰 녹화 측정: 움직이는 동안 프레임 간격 평균 약 32ms → 굴절을 끄면 약 21ms,
  // 같은 크기의 빈 시트를 올릴 때와 같다). 시트와 어둡게 덮는 층 아래라 굴절이 빠져도 거의 보이지 않는다.
  // 뗀 값은 그대로 들고 있다가 되붙인다: 되붙일 때 다시 재면(update) 요소마다 폭을 읽고 쓰기를 번갈아 해 레이아웃을 여러 번 다시 했다.
  // 값이 없는 요소는 건드리지 않는다(걸 때마다 그 아래 요소 전체의 스타일을 다시 계산한다)
  setPaused(on: boolean) {
    if (this.paused === on) return;
    this.paused = on;
    if (on) {
      this.held = new Map();
      this.tracked.forEach((el: HTMLElement) => {
        const v = el.style.getPropertyValue("--lg-refract");
        if (!v) return;
        this.held.set(el, v);
        el.style.removeProperty("--lg-refract");
      });
    } else {
      const held = this.held || new Map<HTMLElement, string>();
      this.held = null;
      this.tracked.forEach((el: HTMLElement) => {
        if (!el.isConnected || !el.lgRefract) return;
        const v = held.get(el);
        // 멈춘 동안 새로 붙었거나 크기가 바뀐 요소는 다시 잰다
        const stale = el.lgRfStale;
        el.lgRfStale = false;
        if (v && !stale && el.ownerDocument.getElementById(v.slice(5, -1))) el.style.setProperty("--lg-refract", v);
        else this.update(el);
      });
    }
  }

  // 휴대폰에서 서랍을 처음 열 때 서랍 안 유리의 지도를 그 자리에서 굽느라 끊겼다 (사용자 지적, 휴대폰을 새로 켠 뒤 측정: 첫 열기에 지도 굽기 약 45ms).
  // 그 지도들의 크기·값을 기억해 두었다가(최근 WARM_MAX 개) 다음에 켤 때 화면이 준비된 뒤 쉬는 틈에 굽는다. 쓰는 곳은 그대로 filterFor 가 캐시에서 찾는다
  noteWarm(sig: string) {
    if (!this.warmIO) return;
    const i = this.warm.indexOf(sig);
    if (i >= 0) this.warm.splice(i, 1);
    this.warm.push(sig);
    if (this.warm.length > WARM_MAX) this.warm.shift();
    window.clearTimeout(this.warmTimer);
    this.warmTimer = window.setTimeout(() => this.warmIO && this.warmIO.save(this.warm), 2000);
  }

  warmUp() {
    if (!this.warmIO || !this.enabled) return;
    const v = this.warmIO.load();
    const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    this.warm = list.slice(-WARM_MAX);
    const todo = [...this.warm];
    const idle = (fn: (dl?: IdleDeadline) => void) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 3000 }) : window.setTimeout(fn, 50));
    const next = () =>
      idle((dl?: IdleDeadline) => {
        while (todo.length && (!dl || dl.timeRemaining() > 8)) {
          const [w, h, bezel, spread, bezelMax] = todo.shift().split("|").map(Number);
          if (!(w >= 4 && h >= 4)) continue;
          const mapKey = `${w}x${h}-b${Math.round(bezel * 100)}-s${Math.round(spread * 100)}-m${Math.round(bezelMax * 10)}`;
          if (this.maps.has(mapKey)) continue;
          try {
            this.maps.set(mapKey, { url: this.bakeMap(w, h, false, bezel, spread, bezelMax) });
          } catch (err) {
            console.error("[glass-shelf] warm", err);
            return;
          }
          if (this.maps.size > MAP_CACHE) this.maps.delete(this.maps.keys().next().value as string);
        }
        if (todo.length && this.enabled) next();
      });
    next();
  }

  // 문서에서 떨어진 요소는 감시를 끊고 목록에서 뺀다 (닫힌 탭 헤더 등)
  prune() {
    for (const el of this.tracked) {
      if (el.isConnected) continue;
      window.clearTimeout(el.lgRfTimer);
      this.resizeObs.unobserve(el);
      this.tracked.delete(el);
    }
  }

  destroy() {
    this.setEnabled(false);
    this.resizeObs.disconnect();
    this.stores.forEach((st) => st.svg.remove());
    this.stores.clear();
  }

  store(doc: Document) {
    let st = this.stores.get(doc);
    if (st && st.svg.isConnected) return st;
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "lg-svg-defs " + INJECTED);
    svg.setAttribute("color-interpolation-filters", "sRGB");
    const defs = doc.createElementNS(SVG_NS, "defs");
    svg.appendChild(defs);
    doc.body.appendChild(svg);
    st = { svg, defs, filters: new Map() };
    this.stores.set(doc, st);
    return st;
  }

  // strength: 휘는 세기(px), chroma: 색수차 여부, w/h를 주면 그 크기로 고정
  // outward: true면 탭 렌즈·토글 렌즈용 축소 렌즈(가운데는 작게, 테두리로 갈수록 크게, bakeLensMap),
  // false면 가장자리에서 안쪽 내용을 끌어와 가장자리가 부풀어 보인다(bakeMap)
  attach(el: HTMLElement, strength: number, chroma: boolean, w?: number, h?: number, outward?: boolean, look?: RefractLook) {
    if (!this.enabled) return;
    // 이미 같은 설정으로 붙어 있으면 다시 재지 않는다. refresh()가 파일을 바꿀 때마다 불러
    // 매번 offsetWidth 를 읽으면 강제 레이아웃이 생긴다. 크기 변화는 ResizeObserver 가 따로 본다
    // (걸어 둔 필터가 문서에서 사라졌으면 다시 굽는다)
    const o = el.lgRefract;
    const cur = el.style.getPropertyValue("--lg-refract").match(/url\(#([^)]+)\)/);
    if (o && cur && this.tracked.has(el) && o.strength === strength && o.chroma === chroma && o.w === w && o.h === h &&
      o.outward === !!outward && o.look === look && el.ownerDocument.getElementById(cur[1])) return;
    el.lgRefract = { strength, chroma, w, h, outward: !!outward, look };
    if (!this.tracked.has(el)) {
      this.tracked.add(el);
      if (!w) this.resizeObs.observe(el);
    }
    this.update(el);
  }

  // now 가 아니면 아직 없는 지도는 그 자리에서 굽지 않고 쉬는 틈에 굽는다(그동안은 굴절 없이 또는 예전 크기 지도로 둔다).
  // 시작할 때 화면을 처음 맞추며 모든 유리 버튼의 지도를 한꺼번에 굽느라 첫 화면이 늦었다 (사용자 지적, 측정: 한 번에 약 290ms 중 대부분)
  update(el: HTMLElement, now = false) {
    // 멈춘 동안은 다시 재지 않고 표시만 해 둔다 (풀 때 다시 잰다)
    if (this.paused) {
      el.lgRfStale = true;
      return;
    }
    if (!el.isConnected) {
      this.tracked.delete(el);
      this.resizeObs.unobserve(el);
      return;
    }
    const o = el.lgRefract;
    const w = o.w || Math.round(el.offsetWidth);
    const h = o.h || Math.round(el.offsetHeight);
    if (w < 4 || h < 4) return;
    if (!now && !this.maps.has(this.mapKeyOf(w, h, o.outward, o.look ? o.look.bezel : BEZEL_RATIO, o.look ? o.look.spread : REFRACT_SPREAD, (o.look && o.look.lens) || LENS_DEFAULT, BEZEL_MAX))) {
      this.queueBake(el);
      return;
    }
    const id = this.filterFor(w, h, o.strength, o.chroma, o.outward, el.ownerDocument, o.look ? o.look.bezel : BEZEL_RATIO, o.look ? o.look.spread : REFRACT_SPREAD, o.look && o.look.lens);
    const v = `url(#${id})`;
    if (el.style.getPropertyValue("--lg-refract") !== v) el.style.setProperty("--lg-refract", v);
  }

  // 쉬는 틈에 구워 건다 (한 번에 쉬는 시간 안에서만, 남으면 다음 쉬는 틈에)
  queueBake(el: HTMLElement) {
    this.bakeQueue.add(el);
    if (this.bakeIdle) return;
    const win = el.ownerDocument.defaultView || window;
    const idle = (fn: (dl?: IdleDeadline) => void) => (win.requestIdleCallback ? win.requestIdleCallback(fn, { timeout: 1000 }) : win.setTimeout(fn, 50));
    const run = (dl?: IdleDeadline) => {
      this.bakeIdle = 0;
      if (!this.enabled) return this.bakeQueue.clear();
      const t0 = performance.now();
      for (const e of this.bakeQueue) {
        // 쉬는 틈이 없어 시간이 다 돼 불렸으면 조금만 굽고 다시 기다린다: 가장 바쁠 때 줄 선 것을 한꺼번에 구웠다
        if (dl && (dl.didTimeout ? performance.now() - t0 > 6 : dl.timeRemaining() < 4)) break;
        this.bakeQueue.delete(e);
        if (e.lgRefract && this.tracked.has(e)) this.update(e, true);
      }
      if (this.bakeQueue.size) this.bakeIdle = 1;
      if (this.bakeQueue.size) idle(run);
    };
    this.bakeIdle = 1;
    idle(run);
  }

  // 지도 캐시 키 (filterFor 와 같은 규칙)
  mapKeyOf(w: number, h: number, outward: boolean, bezel: number, spread: number, lens: LensShape, bezelMax: number) {
    if (outward) {
      const lensTag = lens === LENS_DEFAULT ? "lens" : `lens-${[lens.minify, lens.flat, lens.edge, lens.reach, lens.shape || 2].join("-").replace(/\./g, "p")}${lens.line ? "-ln" : ""}${lens.box ? "-bx" : ""}`;
      return `${w}x${h}-${lensTag}`;
    }
    return `${w}x${h}-b${Math.round(bezel * 100)}-s${Math.round(spread * 100)}-m${Math.round(bezelMax * 10)}`;
  }

  // bezel: 굴절이 일어나는 가장자리 폭 (반지름 대비 비율)
  // 지도가 없는 곳은 무변위(회색 128) 바탕으로 채워, 필터 결과에 투명한 곳이 생기지 않게 한다 (안전장치)
  // bezel 을 주지 않으면 기본 비율 (데스크톱 0.6, 모바일은 버튼이 커서 가장자리를 더 넓게 0.75)
  // shadeTag: 탭 렌즈만. 주면 렌즈 안에서 탭 줄 알약 밖(패널 바탕)에서 끌려온 픽셀만 LENS_SHADE 만큼 어둡게 하는 필터를 렌즈마다 따로 만든다.
  // 알약 모양 그림(feImage, 자리는 shadeAt 이 매 프레임 옮긴다)을 렌즈와 같은 지도로 휘게 해, 굴절된 픽셀이 어디서 왔는지 안다
  filterFor(w: number, h: number, strength: number, chroma: boolean, outward: boolean, doc = document, bezel = BEZEL_RATIO, spread = REFRACT_SPREAD, lens = LENS_DEFAULT, bezelMax = BEZEL_MAX, shadeTag = "") {
    // 렌즈(outward)는 가장자리 굴절 대신 축소 렌즈 지도(bakeLensMap)를 쓴다. 세기는 지도가 정한다.
    // lens 는 렌즈 굴절 값 묶음. 기본값이 아니면 id 에 값을 붙여 따로 굽는다
    const bz = Math.round(bezel * 100);
    const sp = Math.round(spread * 100);
    const lensTag = lens === LENS_DEFAULT ? "lens" : `lens-${[lens.minify, lens.flat, lens.edge, lens.reach, lens.shape || 2].join("-").replace(/\./g, "p")}${lens.line ? "-ln" : ""}${lens.box ? "-bx" : ""}`;
    const bm = Math.round(bezelMax * 10);
    const shade = outward && !chroma && shadeTag ? shadeTag : "";
    const mapKey = this.mapKeyOf(w, h, outward, bezel, spread, lens, bezelMax);
    // 변위 맵 캐시는 최근에 쓴 MAP_CACHE 개만 남긴다. 쓸 때마다 맨 뒤로 옮겨, 오래 안 쓴 것부터 버린다
    // (예전엔 들어온 순서대로 버려 자주 쓰는 지도부터 밀려났고, 애니메이션 중에 다시 굽느라 끊겼다, 검토 지적.
    // 탭 렌즈 하나가 미리 굽는 크기만 60개 남짓이라 개수도 늘렸다)
    let baked = this.maps.get(mapKey);
    if (baked) this.maps.delete(mapKey);
    else {
      baked = outward ? this.bakeLensMap(w, h, lens) : { url: this.bakeMap(w, h, false, bezel, spread, bezelMax) };
      if (!outward) this.noteWarm(`${w}|${h}|${bezel}|${spread}|${bezelMax}`);
    }
    this.maps.set(mapKey, baked);
    if (this.maps.size > MAP_CACHE) this.maps.delete(this.maps.keys().next().value as string);
    const map = baked.url;
    if (outward) strength = baked.scale;
    const key = outward ? `lg-rf-${w}x${h}-${lensTag}${shade ? `-sh${shade}` : ""}` : `lg-rf-${w}x${h}-${String(strength).replace(/\./g, "p")}${chroma ? "c" : ""}-b${bz}-s${sp}-m${bm}`;
    const st = this.store(doc);
    const kept = st.filters.get(key);
    if (kept) {
      // 최근에 쓴 것을 뒤로: 넘칠 때 앞(오래 안 쓴 것)부터 지운다
      st.filters.delete(key);
      st.filters.set(key, kept);
      return key;
    }
    const f = doc.createElementNS(SVG_NS, "filter");
    f.setAttribute("id", key);
    f.setAttribute("x", "0");
    f.setAttribute("y", "0");
    // 필터 범위는 알약보다 FILTER_PAD 만큼 넉넉히: 유리 층(::after)은 테두리 칸만큼 사방으로 커서(inset -0.8px) 알약 크기로 맞추면
    // 오른쪽·아래 끝이 필터 밖으로 빠져 뒤가 그대로 비쳤다. 회색 위에선 안 보이고 폴더 색 탭 줄 위에서 외곽선이 잘린 것처럼 보였다 (사용자 지적).
    // 늘어난 곳은 아래 무변위 바탕이 채운다
    f.setAttribute("width", String(w + FILTER_PAD + FILTER_SLACK_W));
    f.setAttribute("height", String(h + FILTER_PAD));
    f.setAttribute("filterUnits", "userSpaceOnUse");
    f.setAttribute("color-interpolation-filters", "sRGB");

    // 무변위 바탕: 지도 밖은 R·G = 128 (움직이지 않음)
    const flood = doc.createElementNS(SVG_NS, "feFlood");
    flood.setAttribute("flood-color", "rgb(128,128,128)");
    flood.setAttribute("flood-opacity", "1");
    flood.setAttribute("result", "neutral");
    f.appendChild(flood);

    const img = doc.createElementNS(SVG_NS, "feImage");
    img.setAttribute("href", map);
    img.setAttribute("x", "0");
    img.setAttribute("y", "0");
    img.setAttribute("width", String(w));
    img.setAttribute("height", String(h));
    img.setAttribute("preserveAspectRatio", "none");
    img.setAttribute("result", "mapimg");
    f.appendChild(img);

    const comp = doc.createElementNS(SVG_NS, "feComposite");
    comp.setAttribute("in", "mapimg");
    comp.setAttribute("in2", "neutral");
    comp.setAttribute("operator", "over");
    comp.setAttribute("result", "map");
    f.appendChild(comp);

    const disp = (scale: number, result: string, input = "SourceGraphic") => {
      const d = doc.createElementNS(SVG_NS, "feDisplacementMap");
      d.setAttribute("in", input);
      d.setAttribute("in2", "map");
      d.setAttribute("scale", String(scale));
      d.setAttribute("xChannelSelector", "R");
      d.setAttribute("yChannelSelector", "G");
      d.setAttribute("result", result);
      f.appendChild(d);
    };
    const keep = (input: string, row: number, result: string) => {
      const m = doc.createElementNS(SVG_NS, "feColorMatrix");
      m.setAttribute("in", input);
      m.setAttribute("type", "matrix");
      const rows = ["0 0 0 0 0", "0 0 0 0 0", "0 0 0 0 0"];
      rows[row] = ["1 0 0 0 0", "0 1 0 0 0", "0 0 1 0 0"][row];
      m.setAttribute("values", `${rows.join(" ")} 0 0 0 1 0`);
      m.setAttribute("result", result);
      f.appendChild(m);
    };
    const blend = (a: string, b: string, result?: string) => {
      const bl = doc.createElementNS(SVG_NS, "feBlend");
      bl.setAttribute("in", a);
      bl.setAttribute("in2", b);
      bl.setAttribute("mode", "screen");
      if (result) bl.setAttribute("result", result);
      f.appendChild(bl);
    };

    if (chroma) {
      disp(strength, "dr");
      // 색수차: 채널마다 2%씩만 다르게 휜다
      disp(strength * 1.02, "dg");
      disp(strength * 1.04, "db");
      keep("dr", 0, "r");
      keep("dg", 1, "g");
      keep("db", 2, "b");
      blend("r", "g", "rg");
      blend("rg", "b");
    } else if (shade && Platform.isPhone) {
      // 휴대폰: 뒤 화면에 그늘 그림(알약 자리만 비운 옅은 검정)을 먼저 얹고 한 번만 휜다. 아래 데스크톱 방식은 그림도 따로 휘고 흐리고 섞느라
      // 렌즈가 움직이는 동안 끊겼다 (사용자 지적, 휴대폰 측정: 프레임 간격 평균 약 23ms, 그늘을 빼면 약 16ms).
      // 렌즈 뒤에 그늘 요소를 까는 방법은 렌즈가 제 모양 밖에서 끌어오는 끝부분이 밝게 남아 쓰지 않는다
      const ci = doc.createElementNS(SVG_NS, "feImage");
      ci.setAttribute("preserveAspectRatio", "none");
      ci.setAttribute("result", "cimg");
      ci.setAttribute("data-lg-shade", "1");
      f.setAttribute("data-lg-w", String(w));
      f.setAttribute("data-lg-h", String(h));
      f.appendChild(ci);
      const c = doc.createElementNS(SVG_NS, "feComposite");
      c.setAttribute("in", "cimg");
      c.setAttribute("in2", "SourceGraphic");
      c.setAttribute("operator", "over");
      c.setAttribute("result", "dark");
      f.appendChild(c);
      disp(strength, "out", "dark");
    } else if (shade) {
      disp(strength, "out");
      // 알약 모양 그림 (렌즈 좌표, 자리·크기·그림은 렌즈가 매 프레임 shadeAt 으로 넣는다)
      const ci = doc.createElementNS(SVG_NS, "feImage");
      ci.setAttribute("x", "0");
      ci.setAttribute("y", "0");
      ci.setAttribute("width", String(w));
      ci.setAttribute("height", String(h));
      ci.setAttribute("preserveAspectRatio", "none");
      ci.setAttribute("result", "cimg");
      ci.setAttribute("data-lg-shade", "1");
      f.appendChild(ci);
      // 렌즈와 같은 지도로 휜다: 굴절된 픽셀이 알약 안에서 왔으면 불투명, 밖에서 왔으면 투명
      const cd = doc.createElementNS(SVG_NS, "feDisplacementMap");
      cd.setAttribute("in", "cimg");
      cd.setAttribute("in2", "map");
      cd.setAttribute("scale", String(strength));
      cd.setAttribute("xChannelSelector", "R");
      cd.setAttribute("yChannelSelector", "G");
      cd.setAttribute("result", "cmask0");
      f.appendChild(cd);
      // 변위는 가장 가까운 픽셀을 읽어 경계가 계단처럼 보였다 (사용자 지적). 휜 뒤 살짝 흐려 경계를 부드럽게 한다 (렌즈 크기만 한 작은 영역이라 가볍다)
      const cb = doc.createElementNS(SVG_NS, "feGaussianBlur");
      cb.setAttribute("in", "cmask0");
      cb.setAttribute("stdDeviation", "0.7");
      cb.setAttribute("result", "cmask");
      f.appendChild(cb);
      // 불투명도를 회색으로 펴서(안 1, 밖 0), 굴절된 결과에 곱한다: 결과 = out × (1 − d + d × 안)
      const m = doc.createElementNS(SVG_NS, "feColorMatrix");
      m.setAttribute("in", "cmask");
      m.setAttribute("type", "matrix");
      m.setAttribute("values", "0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 1");
      m.setAttribute("result", "shade");
      f.appendChild(m);
      const c = doc.createElementNS(SVG_NS, "feComposite");
      c.setAttribute("in", "out");
      c.setAttribute("in2", "shade");
      c.setAttribute("operator", "arithmetic");
      c.setAttribute("k1", String(LENS_SHADE));
      c.setAttribute("k2", String(1 - LENS_SHADE));
      c.setAttribute("k3", "0");
      c.setAttribute("k4", "0");
      f.appendChild(c);
    } else {
      disp(strength, "out");
    }

    st.defs.appendChild(f);
    st.filters.set(key, f);
    if (st.filters.size > FILTER_CACHE) this.pruneFilters(doc, st, key);
    return key;
  }

  // 렌즈 그늘 필터의 알약 모양 그림을 지금 자리로 (렌즈 좌표). 같은 값이면 쓰지 않는다 (쓰면 필터를 다시 계산한다)
  // bar: 찌그러뜨리기 전 알약 크기 (휴대폰은 이 크기의 그림 하나를 늘려 쓴다: 그림이 바뀌지 않아 다시 읽지 않는다)
  shadeAt(doc: Document, id: string, x: number, y: number, w: number, h: number, rx: number, bar: { width: number; height: number }) {
    const f = this.store(doc).filters.get(id);
    const ci = f && f.querySelector('[data-lg-shade="1"]');
    if (!ci) return;
    if (Platform.isPhone) {
      const M = SHADE_PAD, bw = bar.width, bh = bar.height, n = (v: number) => v.toFixed(2);
      const r = Math.min(bw / 2, (rx * bw) / w);
      // 필터 값이 바뀌면 필터를 통째로 다시 만든다: 위아래 자리는 0.5px 단위로 묶고, 렌즈가 알약의 곧은 부분에 있는 동안은
      // 가로 자리가 그림에 영향을 주지 않으므로 가운데에 고정해 값이 그대로 있게 한다
      const lw = parseFloat(f.getAttribute("data-lg-w")), lh = parseFloat(f.getAttribute("data-lg-h"));
      const top = Math.round(((lh - h) / 2) * 2) / 2;
      const ky = (lh - top * 2) / bh;
      const mid = x + rx < -SHADE_SLACK && x + w - rx > lw + SHADE_SLACK;
      const kx = mid ? 1 : w / bw;
      const left = mid ? (lw - bw) / 2 : x;
      const at: Record<string, string> = { href: this.shadePic(bw, bh, r), x: n(left - M * kx), y: n(top - M * ky), width: n((bw + M * 2) * kx), height: n((bh + M * 2) * ky) };
      for (const [k, v] of Object.entries(at)) if (ci.getAttribute(k) !== v) ci.setAttribute(k, v);
      return;
    }
    const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
    const R = Math.min(W / 2, Math.round(rx)), Ry = H / 2;
    const href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" rx="${R}" ry="${Ry}" fill="#fff"/></svg>`)}`;
    const set = (k: string, v: string) => {
      if (ci.getAttribute(k) !== v) ci.setAttribute(k, v);
    };
    set("href", href);
    set("x", x.toFixed(1));
    set("y", y.toFixed(1));
    set("width", String(W));
    set("height", String(H));
  }

  // 휴대폰 그늘 그림: 알약 자리만 비운 옅은 검정. 벡터(SVG)로 두면 필터 값이 바뀌는 프레임마다 다시 그려 느려서, 한 번 그린 PNG 로 둔다
  shadePic(w: number, h: number, r: number) {
    const key = [w, h, r].map((v) => v.toFixed(1)).join("x");
    const pics = (this.shadeImg = this.shadeImg || new Map<string, string>());
    const had = pics.get(key);
    if (had) return had;
    const M = SHADE_PAD, k = 2; // 1px 보다 곱게
    const cv = createEl("canvas");
    cv.width = Math.round((w + M * 2) * k);
    cv.height = Math.round((h + M * 2) * k);
    const ctx = cv.getContext("2d");
    ctx.scale(cv.width / (w + M * 2), cv.height / (h + M * 2));
    ctx.fillStyle = `rgb(0 0 0 / ${LENS_SHADE})`;
    ctx.beginPath();
    ctx.rect(0, 0, w + M * 2, h + M * 2);
    ctx.moveTo(M + w - r, M);
    ctx.ellipse(M + w - r, M + h / 2, r, h / 2, 0, -Math.PI / 2, Math.PI / 2);
    ctx.ellipse(M + r, M + h / 2, r, h / 2, 0, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.closePath();
    ctx.fill("evenodd");
    const url = cv.toDataURL();
    if (pics.size >= 4) pics.delete(pics.keys().next().value as string);
    pics.set(key, url);
    return url;
  }

  // 필터가 많이 쌓이면 지금 어떤 요소도 쓰지 않는 것을 오래된 것부터 지운다 (예전엔 안 쓰는 것을 모두 지워, 미리 만들어 둔 탭 렌즈 필터를
  // 전환 중에 다시 만들었다)
  pruneFilters(doc: Document, st: FilterStore, keep: string) {
    const inUse = new Set([keep]);
    doc.querySelectorAll<HTMLElement>('[style*="lg-rf-"]').forEach((el: HTMLElement) => {
      const m = (el.getAttribute("style") || "").match(/lg-rf-[^)\s;]+/g);
      if (m) m.forEach((id: string) => inUse.add(id));
    });
    // 멈춰 둔 동안(setPaused) 요소에서 떼어 둔 필터도 곧 다시 쓴다
    if (this.held) for (const v of this.held.values()) (v.match(/lg-rf-[^)\s;]+/g) || []).forEach((id) => inUse.add(id));
    for (const [id, node] of st.filters) {
      if (st.filters.size <= FILTER_CACHE * 0.75) break;
      if (inUse.has(id)) continue;
      node.remove();
      st.filters.delete(id);
    }
  }

  bakeMap(w: number, h: number, outward: boolean, bezelRatio = BEZEL_RATIO, spread = REFRACT_SPREAD, bezelMax = BEZEL_MAX) {
    const cv = createEl("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true }); // 점을 써 넣고 바로 그림으로 읽는다: GPU 에 두면 되읽는 값이 더 든다 (그림은 같다)
    const img = ctx.createImageData(w, h);
    const d = img.data;

    const r = Math.min(w, h) / 2; // 알약·원 모양
    // 굴절이 일어나는 가장자리 폭: 반지름 × 비율 (최대 BEZEL_MAX px)
    const bezel = Math.max(3, Math.min(r * bezelRatio, bezelMax));
    const n = 1.5; // 유리 굴절률

    // 스퀘어클 곡면 y = (1 - (1 - t)^4)^(1/4) 의 기울기로 꺾임 양 계산, 최댓값으로 정규화
    const bend = (t: number) => {
      const u = 1 - t;
      const slope = Math.pow(u, 3) / Math.pow(Math.max(1e-4, 1 - Math.pow(u, 4)), 0.75);
      const th1 = Math.atan(slope);
      const th2 = Math.asin(Math.sin(th1) / n);
      return Math.tan(th1 - th2);
    };
    let maxBend = 0;
    for (let i = 1; i <= 64; i++) maxBend = Math.max(maxBend, bend(i / 64));

    const hx = w / 2 - r;
    const hy = h / 2 - r;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - w / 2;
        const py = y + 0.5 - h / 2;
        const qx = Math.abs(px) - hx;
        const qy = Math.abs(py) - hy;
        const ox = Math.max(qx, 0);
        const oy = Math.max(qy, 0);
        const dist = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r; // 안쪽이 음수
        const inside = -dist;

        let dx = 0, dy = 0;
        if (inside > 0 && inside < bezel) {
          // 바깥 방향 법선
          let nx, ny;
          if (qx > 0 && qy > 0) {
            const l = Math.hypot(ox, oy) || 1;
            nx = (ox / l) * Math.sign(px);
            ny = (oy / l) * Math.sign(py);
          } else if (qx > qy) {
            nx = Math.sign(px);
            ny = 0;
          } else {
            nx = 0;
            ny = Math.sign(py);
          }
          // 가장자리에 몰린 꺾임을 안쪽까지 넓게 퍼뜨린다
          const mag = Math.pow(Math.min(1, bend(Math.max(0.02, inside / bezel)) / maxBend), spread);
          const dir = outward ? 1 : -1;
          // 양옆은 아래 배경이 단조로워 휘는 게 잘 안 보이므로 가로 성분을 더 키운다
          dx = Math.max(-1, Math.min(1, dir * nx * mag * 1.5));
          dy = dir * ny * mag;
        }
        const i = (y * w + x) * 4;
        d[i] = Math.round(128 + dx * 127);
        d[i + 1] = Math.round(128 + dy * 127);
        d[i + 2] = 128;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL();
  }

  // 축소 렌즈 지도 (탭 렌즈·토글 렌즈). 렌즈 크기의 타원 좌표로 중심에서의 거리 t(0 = 중심, 1 = 테두리)를 잰다.
  // 읽어 오는 자리를 중심 반대쪽으로 (중심에서의 위치) × f(t)/t 만큼 민다:
  // - t ≤ T(LENS_MINIFY_FLAT): f = (M − 1)·t → 평평하게 M 배 작게
  // - T < t ≤ 1: 에르미트 곡선으로 f 가 0 이 된다. T 에서 기울기가 이어지고, 테두리 끝 기울기는 E − 1 → 1/E 배 크게.
  // 띠가 얇아 읽는 자리(t + f)가 뒤로 되돌아가는 곳이 생기면, 테두리 쪽부터 거꾸로 훑으며 그 자리를 뒤쪽 값으로 눌러
  // 늘 앞으로만 가게 한다 (되감기 대신 아주 좁게 늘어나는 곳이 생긴다. 같은 그림이 여러 번 보이지 않는다).
  // 타원 밖(알약 모서리)은 밀지 않는다
  // 반환: { url: 지도, scale: feDisplacementMap 세기(최대 밀림 × 2) }
  bakeLensMap(w: number, h: number, lens: LensShape = LENS_DEFAULT) {
    const M = lens.minify;
    const T = lens.flat;
    const E = lens.edge;
    const R = lens.reach;
    const S = lens.shape || 2;
    // 알약 곡률 비율은 한 번만 읽는다 (지도마다 계산된 스타일을 읽으면 그때마다 스타일 재계산을 강제했다)
    if (this.rxr == null) this.rxr = parseFloat(getComputedStyle(document.body).getPropertyValue("--lg-pill-rx")) || 0.5;
    const RXR = this.rxr;
    const L = 1 - T;
    // f(t) = 읽는 자리 - t. 가운데(t <= T)는 기울기 M-1, 바깥 띠는 (T, (M-1)T, 기울기 M-1) 에서
    // (1, R-1, 기울기 E-1) 로 이어지는 3차 곡선. 가운데 배율이 1이어도 테두리 값만으로 띠가 휜다
    const f = (t: number) => {
      if (t <= T) return (M - 1) * t;
      const s = (t - T) / L;
      return (2 * s ** 3 - 3 * s ** 2 + 1) * (M - 1) * T + (s ** 3 - 2 * s ** 2 + s) * L * (M - 1) + (-2 * s ** 3 + 3 * s ** 2) * (R - 1) + (s ** 3 - s ** 2) * L * (E - 1);
    };
    // 읽는 자리 t + f(t) 표 (테두리에서 1), 뒤에서부터 앞 값이 뒤 값을 넘지 않게
    const N = 1024;
    const pos = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) pos[i] = i / N + f(i / N);
    for (let i = N - 1; i >= 0; i--) pos[i] = Math.min(pos[i], pos[i + 1]);
    // f(t)/t
    const ratio = (t: number) => {
      if (t <= T) return M - 1;
      const u = t * N;
      const i = Math.min(N - 1, Math.floor(u));
      const p = pos[i] + (pos[i + 1] - pos[i]) * (u - i);
      return (p - t) / t;
    };
    const ax = w / 2;
    const ay = h / 2;
    const ox = new Float32Array(w * h);
    const oy = new Float32Array(w * h);
    let max = 0;
    const C = Math.max(0, ax - ay);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - ax;
        const py = y + 0.5 - ay;
        const j = y * w + x;
        // line: 가운데 선(-C ~ C)에서 가장 가까운 점 qx 기준의 거리 (테두리 = 1)
        const qx = lens.line ? Math.max(-C, Math.min(C, px)) : 0;
        // 렌즈 가운데에서의 거리 (테두리 = 1). S 가 1 이하면 알약, 2면 타원, 클수록 둥근 사각형을 따라간다
        const t = lens.line ? Math.hypot(px - qx, py) / ay : S <= 1 ? pillT(px, py, ax, ay, RXR) : S === 2 ? Math.hypot(px / ax, py / ay) : (Math.abs(px / ax) ** S + Math.abs(py / ay) ** S) ** (1 / S);
        if (t >= 1 || t < 1e-6) continue;
        const k = ratio(t);
        ox[j] = (px - qx) * k;
        oy[j] = py * k;
        if (lens.box) {
          ox[j] = Math.max(0.5 - ax, Math.min(ax - 0.5, px + ox[j])) - px;
          oy[j] = Math.max(0.5 - ay, Math.min(ay - 0.5, py + oy[j])) - py;
        }
        max = Math.max(max, Math.abs(ox[j]), Math.abs(oy[j]));
      }
    }
    max = Math.max(max, 0.5);
    const cv = createEl("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true }); // 점을 써 넣고 바로 그림으로 읽는다: GPU 에 두면 되읽는 값이 더 든다 (그림은 같다)
    const img = ctx.createImageData(w, h);
    const d = img.data;
    for (let j = 0; j < w * h; j++) {
      const i = j * 4;
      d[i] = Math.round(128 + (ox[j] / max) * 127);
      d[i + 1] = Math.round(128 + (oy[j] / max) * 127);
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return { url: cv.toDataURL(), scale: +(max * 2).toFixed(2) };
  }
}
