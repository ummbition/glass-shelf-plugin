import { Platform } from "obsidian";
import { INJECTED } from "./util";
import { STARTUP_QUIET_MS } from "./constants";
import { LENS_TAB, LENS_TAB_PC, LENS_TAB_TEXT } from "./refract";
import type { GlassShelfPlugin } from "./host";

// 패널 탭 렌즈: 평평한 곳을 넓힌다 (refractor.attach 의 look 으로 넘긴다)
// 슬라이더 렌즈: 바깥 그림자 진하기 배율, 움직이는 동안의 찌부 정도 (속도와 상관없이 일정, 사용자 요청)
export const SL_SHADOW_A = 0.45;
export const SL_SQUASH = 0.2; // 0.3 에서 사용자 요청으로 약하게
export const SL_STOP_MS = 50; // 마지막 움직임에서 이만큼(ms) 지나면 멈춘 것으로 본다
export const SL_SQUASH_MOVING = 0.02; // 이 속도(px/ms)보다 빠르면 움직이는 중으로 본다
export const SL_SQUASH_Y = 0.35; // 가로로 늘어난 만큼의 이 배율로 세로가 눌린다
export const SL_SQUASH_Y_STOP = 1.3; // 멈출 때 가로로 줄어든 만큼의 이 배율로 세로가 늘어난다 (사용자 요청)
export const SL_STOP_MIN = 0.12; // 멈출 때 가로로 가장 많이 줄어드는 정도
export const SL_STOP_IN_S = 0.14; // 멈춘 순간부터 가장 줄어들 때까지(초). 이 구간은 일정한 속도로 (사용자 요청: 부드러움은 마지막 복귀에만)
export const SL_SETTLE_S = 0.115; // 가장 줄어든 지점부터 제자리로 천천히 출발해 감속하며 돌아가는 시간 상수(초)
// 렌즈 움직임 (탭 렌즈·토글 공통). u: 0~1 진행도, reach: 0~1 이동 거리 비율
// ease: 위치 (천천히 출발·천천히 도착), g: 렌즈 정도 (시작·끝 0, 가운데 1),
// d: 가로로 늘고 세로로 눌리는 정도 (속도에 비례, 시작·끝 0)
export const lensMotion = function (u: number, reach: number) {
  const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  const vel = u < 0.5 ? 12 * u * u : 3 * Math.pow(-2 * u + 2, 2); // 0~3
  const g = Math.pow(Math.sin(Math.PI * u), 0.6);
  const d = 0.5 * reach * (vel / 3);
  return { ease, g, d };
};

export const LENS_CLEAR_K = 2.2; // 토글 손잡이가 투명해지는 속도 배율 (렌즈 정도 대비)
export const LENS_TG_TALL = 3; // 토글 렌즈가 되었을 때 실제 높이가 더 커지는 양(px)

// 사이드바 탭 렌즈 움직임 (사용자 설명, 26.10.06). 오른쪽 → 왼쪽 이동이면 왼쪽 끝이 "도착 쪽 끝".
// "작아짐·커짐"은 곡률을 지킨 채 실제 폭·높이가 바뀌는 것, "찌그러짐"은 잡고 늘리거나 누른 것처럼 변형(scale)되는 것.
// 1) 이동: TAB_LENS_MS 만에 선택 알약이 렌즈로 바뀐다 (높이 = 컨테이너 알약, 폭 = 선택 알약 + 기본 탭 폭 × (TAB_LENS_W − 1)). 도착 근처까지 유지
// 2) 커짐: 도착 전 TAB_GROW_MS 동안 더 커진다 (높이 = 컨테이너 알약 × TAB_LENS_H2, 폭 = 기본 탭이 그만큼 커질 때와 같은 px 만큼 더)
// 3) 작아짐: 도착 쪽 끝은 그대로, 반대쪽 끝이 관성처럼 밀려와 찌그러지고(TAB_SQUASH), 이어 폭이 늘어나게 찌그러지며
//    높이는 조금 낮아진다(TAB_STRETCH·TAB_STRETCH_H). 그동안 렌즈가 선택 알약 크기로 작아지며 유리가 빠지고, 가장 길 때 끝난다
// 4) 원상복구: 길고 조금 낮은 찌그러짐이 선택 알약 비율로 돌아온다
let shadeSeq = 0;
// 요소의 화면 배율 (화면 폭 ÷ 레이아웃 폭 offsetWidth). 1px 안쪽 차이는 정수로 잘린 offsetWidth 탓이라 1로 본다
const scaleOf = (ow: number, r: DOMRect): number => (ow && Math.abs(r.width - ow) >= 1 ? r.width / ow : 1);

// 한 프레임의 탭 줄 측정값. 읽기(getBoundingClientRect·offsetWidth)를 프레임 앞에 한 번에 모아, 스타일을 쓴 뒤 다시 읽어
// 매 프레임 강제 스타일 계산이 두세 번 생기던 것을 없앤다 (폰 측정: 전환 1초에 스타일 계산 145번 166ms)
interface TabMeasure {
  tab: HTMLElement;
  ti: HTMLElement | null;
  tr: DOMRect;
  tir: DOMRect | null;
  ow: number;
  tiow: number;
}
interface LensMeasure {
  hr: DOMRect;
  innerH: number;
  ir: DOMRect;
  tabs: TabMeasure[];
}

// 글자 렌즈 복사본에 옮기는 계산된 배치 값 (탭 목록 자식 선택자 규칙을 대신한다)
const ROLES = [".workspace-tab-header-inner-icon", ".workspace-tab-header-inner-icon > svg", ".workspace-tab-header-inner-title"];
const CLONE_BOX = ["display", "flex-direction", "flex-wrap", "align-items", "justify-content", "gap", "padding", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "white-space"];
const CLONE_SIZE = ["width", "height", "min-width", "margin", "flex-grow", "flex-shrink", "flex-basis", "align-self", "order"];
export const TAB_LENS_MS = 80; // 선택 알약 → 렌즈
export const TAB_PRESS_K = 0.5; // 패널 탭을 누를 때 탭 줄 알약이 커지는 정도 (다른 알약 대비)
export const TAB_LENS_W = 1.8; // 이동 중 렌즈 폭 (기본 탭 폭 대비, 더하는 양은 절대값). 1.2 에서 사용자 요청으로 넓게
export const TAB_GROW_MS = 90; // 도착 전 커지는 시간
export const TAB_GROW_FWD = 9; // 도착 전 커질 때 폭에 더하는 px. 도착 쪽(앞)으로 늘었다가 작아지는 동안 선택 알약 끝으로 돌아온다 (조율기 값)
export const MOBILE_TAB_GROW_FWD = 0; // 모바일 서랍은 도착 쪽으로 튀어나가지 않는다 (사용자 요청)
export const TAB_LENS_H2 = 1.2; // 커졌을 때 높이 (컨테이너 알약 높이 대비)
export const TAB_SHRINK_MS = 280; // 작아짐 (렌즈 → 선택 알약). 200 으로 줄였다가 되돌림 (사용자 지적: 늘리라고 한 건 원상복구 구간만)
export const TAB_SQUASH = 0.5; // 기본 탭(33.8px) 기준 약 17px (0.414 에서 사용자 요청으로 조금 더).  반대쪽 끝이 밀려와 폭이 눌리는 정도
export const TAB_SQUASH_AT = 0.25; // 작아짐 구간에서 가장 눌리는 지점 (0~1)
export const TAB_SQUASH_HOLD = 0; // 가장 눌린 채 머무는 길이 (작아짐 구간 대비). 0.25 → 0 (사용자 요청: 머무름 없이 바로 펴진다)
export const TAB_STRETCH = 0.08; // 작아짐이 끝날 때 폭이 늘어난 정도
export const TAB_STRETCH_H = 0.08; // 그때 높이가 낮아진 정도
export const TAB_SQUASH_SMALL = 0.7; // 탭 줄 넓게·이름 표시를 둘 다 끈 탭 줄의 찌그러짐 배율 (사용자 요청으로 줄임)
// 모바일 서랍 보기 전환: 이동 중 높이는 선택 알약 그대로, 도착 전 선택 알약의 이 배율로 커지고, 눌림은 이만큼 (사용자 요청)
export const MOBILE_TAB_GROW = 1.1;
export const MOBILE_TAB_SQUASH = 0.1;
export const TAB_RESTORE_MS = 300; // 원상복구: 찌그러짐이 다 끝난 뒤 원래 모양으로 돌아오는 시간 (고르게 바뀜, 데스크톱·모바일 같다). 800 → 600 → 400 → 350 → 320 → 300 (사용자 요청)
// 폭 쪽 변화(렌즈 폭·커짐·눌림·늘어남)는 탭 폭의 비율이 아니라 기본 탭(높이 × 이 비율, 이름 없는 34px 탭) 기준의 절대값(px)이다.
// 이름·넓게로 탭이 길어져도 같은 만큼만 변한다 (사용자 요청: 비율이면 긴 탭에서 너무 튄다)
export const TAB_REF_RATIO = 1.3;
// 꾹 눌러 끌기 (휴대폰 서랍, tab-hold.ts)
export const HOLD_IN_MS = 110; // 선택 알약 → 렌즈 (사용자 요청: 누르자마자 커지게)
export const HOLD_H = 1.3; // 휴대폰 렌즈 높이 (선택 알약 대비). 탭 줄 알약 위아래로 조금 나온다. 눌러 끌 때와 보기를 눌러 바꿀 때 같다 (사용자 요청)
export const HOLD_W = 0.35; // 렌즈 폭: 선택 알약 + 기본 탭 폭 × 이 값
export const HOLD_FOLLOW_MS = 22; // 끄는 손가락을 따라가는 용수철의 시간 상수 (클수록 늦게 따라온다)
export const GLIDE_MS = 55; // 누른 탭으로 옮겨 가는 용수철의 시간 상수. 도착까지 이 값의 약 5배
export const GLIDE_SIZE_MS = 38; // 그동안 렌즈가 커지고 줄어드는 용수철의 시간 상수
const JELLY_MS = 420; // 도착하며 찌그러졌다(좁아짐) 늘어났다 돌아오는 출렁임의 주기 (290 에서 사용자 요청으로 길게)
const JELLY_DAMP = 0.3; // 찌그러짐 → 늘어남까지의 감쇠. 클수록 덜 늘어난다 (0.13 에서 사용자 요청으로 늘어남을 줄임)
const JELLY_REST = 0.65; // 늘어난 뒤 복구할 때의 감쇠: 한 번 더 출렁이지 않게
const JELLY_PUSH = 10; // 렌즈가 줄어드는 빠르기(1/ms)가 폭을 미는 세기. 폭이 선택 알약보다 약 5% 좁아졌다 약 3% 넓어진다 (사용자 요청으로 13 에서 줄임)
const GLIDE_SWAP = 0.2; // 남은 거리가 탭 폭의 이 배율 안이면 보기를 바꾼다 (whenNear)
export const GLIDE_NEAR = 0.7; // 도착까지 남은 거리가 탭 폭의 이 배율 안이면 줄어들기 시작한다
export const HOLD_EDGE = 3; // 탭 줄 끝을 넘어 끌 때 렌즈가 가장 많이 밀려나는 px
export const DROP_MS = 200; // 놓은 렌즈가 탭 가운데로 가며 선택 알약으로 줄어드는 시간
export const HOLD_STRETCH = 0.16; // 빠르게 끌 때 가로로 늘어나는 최대 정도. 세로는 그 절반만큼 눌린다
// 이동 시간(ms): 거리에 따라 늘되 상한이 있다
// 지나치지 않는 용수철 한 걸음: 자리 x 와 속도 v 를 목표 to 로 (시간 상수 tau). 목표나 tau 가 도중에 바뀌어도 속도가 이어진다
const springTo = (x: number, v: number, to: number, tau: number, dt: number): [number, number] => {
  const d = x - to, c = (v + d / tau) * dt, e = Math.exp(-dt / tau);
  return [to + (d + c) * e, (v - c / tau) * e];
};
// 빠를수록 가로로 늘어나는 정도 (HOLD_STRETCH 에 부드럽게 다가간다)
const stretchOf = (v: number) => HOLD_STRETCH * (1 - Math.exp((-Math.abs(v) * 0.12) / HOLD_STRETCH));
export const tabTravelMs = (dist: number) => Math.min(220, 130 + dist * 0.6);
// 이동 곡선: 완만한 가속·감속 (2차)
export const tabTravelEase = (u: number) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

// =========================================================
// 사이드바 탭 렌즈.
// 회색 선택 알약이 출발하며 유리 렌즈로 부풀어 옮겨 가고, 도착하면 회색 알약으로 줄어든다 (움직임은 위 TAB_* 상수)
// =========================================================
// 렌즈 자리: 가운데(헤더 기준)와 크기
interface LensRect {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

// 렌즈의 한 장면: 가운데, 찌그러뜨리기 전 크기, 찌그러짐, 렌즈 정도
interface LensShot {
  cx: number;
  cy: number;
  bw: number;
  bh: number;
  sx: number;
  sy: number;
  g: number;
}

export class SegmentLens {
  // 미리 구운 크기들 (prebake)
  declare baked: Set<string>;
  declare cur: LensRect | null;
  declare dur: number;
  // 지금 렌즈 정도와, 움직이던 중에 새로 출발할 때의 렌즈 정도
  declare g: number;
  declare g0: number;
  // 꾹 눌러 끄는 중 (finger: 손가락의 화면 x, cx·v: 렌즈 자리와 속도)
  // 끌다가 놓은 렌즈: 놓은 순간의 모습(shape), 갈 탭, 시작 시각(첫 장면에서 정한다)
  declare dropped: { from: LensShot; to: HTMLElement; t0: number } | null;
  declare shape: LensShot | null;
  declare hold: { finger: number; cx: number; v: number; t0: number; last: number; from: LensRect; near: HTMLElement | null; tau: number; free: boolean } | null;
  // 휴대폰: 누른 탭으로 옮겨 가는 중 (cx·v: 자리와 속도, k·kv: 렌즈 정도와 그 속도, q·qv: 가로로 늘어난 정도(좁아지면 -)와 그 속도, dir: 가는 방향, off: 한쪽 끝을 두느라 가운데가 밀린 양)
  declare near: (() => void) | null; // 도착할 때 할 일 (whenNear)
  declare glide: { to: HTMLElement; cx: number; cy: number; v: number; k: number; kv: number; q: number; qv: number; dir: number; off: number; last: number } | null;
  // 렌즈 안 글자색: 렌즈가 지나는 탭은 모두 고른 탭처럼 보인다
  declare lensInk: { icon: string; title: string };
  declare el: HTMLElement | null;
  declare from: LensRect;
  declare header: HTMLElement;
  declare inner: HTMLElement;
  // 모바일 서랍 탭: 높이는 탭 높이 그대로
  declare keepH: boolean;
  declare lensEl: HTMLElement;
  declare plugin: GlassShelfPlugin;
  declare raf: number | null;
  declare refract: boolean;
  declare rx: number;
  declare t0: number;
  declare to: LensRect;
  declare toTab: HTMLElement;
  // 글자 전용 렌즈: 렌즈 자리의 탭 복사본 층과 그 안쪽 (복사한 때의 선택 탭)
  declare textEl: HTMLElement | null;
  declare textInner: HTMLElement;
  declare textSig: string;
  declare textAct: string;
  // 렌즈 밖 탭의 복사본 층 (outside)
  declare outEl: HTMLElement | null;
  declare outSig: string;
  // 그늘 필터를 렌즈마다 따로 두는 표 (좌우 패널 렌즈가 같은 크기 필터를 함께 쓰면 알약 그림 자리가 서로 덮였다)
  declare shadeTag: string;

  constructor(header: HTMLElement, inner: HTMLElement, plugin: GlassShelfPlugin) {
    this.header = header;
    this.inner = inner;
    this.plugin = plugin;
    this.el = null;
    this.raf = null;
    this.cur = null; // 지금 보이는 위치 {cx, cy, w, h}
    this.g = 0;
    this.g0 = 0;
    this.hold = null;
    this.dropped = null;
    this.glide = null;
    this.near = null;
    this.shape = null;
    this.outEl = null;
    this.outSig = "";
    this.lensInk = { icon: "", title: "" };
  }

  // 렌즈를 띄우지 않는 방식(효과 없음·목록·위젯)
  off() {
    return this.plugin.tabPlain(this.header) || !!this.header.closest(".lg-tab-list, .lg-tab-widget");
  }

  ensureEl(): HTMLElement {
    if (this.el && this.el.isConnected) return this.el;
    // 헤더에 렌즈는 하나만
    this.header.querySelectorAll<HTMLElement>(":scope > .lg-seg-indicator").forEach((old: HTMLElement) => old.remove());
    this.el = createDiv({ cls: ["lg-seg-indicator", INJECTED] });
    this.el.createDiv("lg-seg-flat");
    this.lensEl = this.el.createDiv("lg-seg-lens");
    this.header.appendChild(this.el);
    return this.el;
  }

  rectOf(tab: HTMLElement): LensRect {
    const hr = this.header.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    return { cx: r.left - hr.left + r.width / 2, cy: r.top - hr.top + r.height / 2, w: r.width, h: r.height };
  }

  measure(): LensMeasure {
    const hr = this.header.getBoundingClientRect();
    const ir = this.inner.getBoundingClientRect();
    const innerH = ir.height;
    const tabs: TabMeasure[] = [];
    for (const tab of Array.from(this.inner.querySelectorAll<HTMLElement>(":scope > .workspace-tab-header"))) {
      const tr = tab.getBoundingClientRect();
      if (!tr.width) continue;
      const ti = tab.querySelector<HTMLElement>(":scope > .workspace-tab-header-inner");
      tabs.push({ tab, ti, tr, tir: ti ? ti.getBoundingClientRect() : null, ow: tab.offsetWidth, tiow: ti ? ti.offsetWidth : 0 });
    }
    return { hr, innerH, ir, tabs };
  }

  moveTo(fromTab: HTMLElement, toTab: HTMLElement) {
    // 효과 없음 설정이면 렌즈를 띄우지 않는다
    // 목록 방식 패널도 움직임이 없다
    // 위젯 방식은 탭 줄이 세로라 가로 렌즈가 어긋난다: 고른 탭 하이라이트로 대신한다 (테마)
    if (this.off()) return this.stop();
    if (this.hold) return;
    // 놓으며 보기가 바뀌어도 불린다: 놓은 렌즈가 이미 그 탭으로 가고 있다
    if (this.dropped && this.dropped.to === toTab) return this.inkFrom(toTab);
    this.dropped = null;
    if (!fromTab.getBoundingClientRect().width || !toTab.getBoundingClientRect().width) return;
    if (this.tall()) {
      if (toTab.hasClass("is-active")) this.inkFrom(toTab);
      return this.glideTo(toTab, this.rectOf(fromTab));
    }
    // 움직이는 중에 다시 누르면 지금 보이는 자리에서 새로 출발한다
    const from = this.raf && this.cur ? Object.assign({}, this.cur) : this.rectOf(fromTab);
    this.g0 = this.raf && this.cur ? this.g : 0;
    const to = this.rectOf(toTab);
    const dist = Math.abs(to.cx - from.cx);

    this.from = from;
    this.to = to;
    this.toTab = toTab;
    if (toTab.hasClass("is-active")) this.inkFrom(toTab);
    this.t0 = performance.now();
    this.dur = tabTravelMs(dist);

    this.ensureEl();
    const el = this.el;
    el.style.left = `${to.cx - to.w / 2}px`;
    el.style.top = `${to.cy - to.h / 2}px`;
    el.style.width = `${to.w}px`;
    el.style.height = `${to.h}px`;
    el.style.removeProperty("border-radius");
    this.arm();
  }

  // 그리기 시작
  arm() {
    // 알약 가로 반지름 비율 (테마 --lg-pill-rx)
    this.rx = parseFloat(getComputedStyle(this.header).getPropertyValue("--lg-pill-rx")) || 0.5;
    this.header.addClass("lg-seg-moving");
    // 굴절은 기본 탭 렌즈 값 하나 (LENS_TAB). 렌즈의 실제 크기가 바뀌므로 매 프레임 2px 단위 크기의 지도를 골라 건다
    this.refract = this.plugin.refractOn();
    if (!this.refract) this.lensEl.style.removeProperty("--lg-refract");
    if (!this.raf) this.raf = window.requestAnimationFrame((t) => this.step(t));
  }

  // 고른 탭의 글자색을 렌즈 안 글자색으로 기억한다
  inkFrom(tab: HTMLElement) {
    const ink = (cls: string) => {
      const n = tab.querySelector<HTMLElement>(cls);
      return n ? getComputedStyle(n).color : "";
    };
    this.lensInk = { icon: ink(".workspace-tab-header-inner-icon"), title: ink(".workspace-tab-header-inner-title") };
  }

  // 꾹 누름: 선택 알약이 렌즈로 바뀌며 손가락 자리로 간다. 띄웠으면 true
  holdStart(tab: HTMLElement, x: number): boolean {
    if (this.off() || this.inner.childElementCount < 2 || !tab.getBoundingClientRect().width) return false;
    const from = this.raf && this.cur ? Object.assign({}, this.cur) : this.rectOf(tab);
    this.g0 = this.raf && this.cur ? this.g : 0;
    this.inkFrom(tab);
    this.dropped = null;
    const now = performance.now();
    this.hold = { finger: x, cx: from.cx, v: this.glide ? this.glide.v : 0, t0: now, last: now, from, near: tab, tau: GLIDE_MS, free: false };
    this.glide = null;
    this.ensureEl();
    this.header.addClass("lg-seg-held");
    this.arm();
    return true;
  }

  holdMove(x: number) {
    if (!this.hold) return;
    this.hold.finger = x;
    this.hold.free = true;
  }

  // 손가락에 가장 가까운 탭
  holdTab(): HTMLElement | null {
    const h = this.hold;
    if (!h) return null;
    const off = (t: TabMeasure) => Math.abs(t.tr.left + t.tr.width / 2 - h.finger);
    const best = this.measure().tabs.reduce<TabMeasure | null>((a, t) => (!a || off(t) < off(a) ? t : a), null);
    return best && best.tab;
  }

  // 놓음: 지금 자리에서 to 탭의 선택 알약으로 줄어든다
  // tap: 짧은 누름. 누를 때 출발한 속도 그대로 누른 탭까지 간다 (glideTo)
  holdEnd(to: HTMLElement | null, tap = false) {
    const h = this.hold;
    if (!h) return;
    this.hold = null;
    this.header.removeClass("lg-seg-held");
    if (!to || !to.isConnected) return this.stop();
    // 보통 누름의 움직임은 한쪽 끝에 맞춰 갔다가 줄어든다. 끌다 놓을 때는 제자리에서 탭 가운데로 가며 바로 줄어든다 (사용자 지적)
    if (this.shape && !tap) this.dropped = { from: this.shape, to, t0: 0 };
    else {
      const u = Math.min(1, (performance.now() - h.t0) / HOLD_IN_MS);
      this.glideTo(to, h.from, h.v, ((1 - this.g0) * 6 * u * (1 - u)) / HOLD_IN_MS);
    }
  }

  // 휴대폰: 누른 탭으로 한 번에 옮겨 간다. 자리와 크기가 저마다 용수철이라 도중에 멈추는 단계가 없다. 도착하며 찌그러졌다 늘어났다
  // 복구하는 것도(사용자 요청) 단계가 아니라, 렌즈가 줄어드는 힘에 밀린 용수철의 출렁임으로 이어진다.
  // 데스크톱의 단계별 움직임(커짐 → 이동 → 찌그러짐 → 늘어남 → 원상복구)을 쓰면, 누르는 순간 출발한 렌즈가 떼는 순간 멈췄다 다시 출발하고
  // 폭·높이가 줄었다 늘었다 해 툭툭 끊겨 보였다 (사용자 지적)
  glideTo(to: HTMLElement, from: LensRect, v = 0, kv = 0) {
    const old = this.glide;
    if (old) {
      old.to = to; // 자리와 속도를 그대로 이어 간다
      return;
    }
    const at = this.raf && this.cur ? this.cur : from;
    this.glide = { to, cx: at.cx, cy: at.cy, v, k: this.raf && this.cur ? this.g : 0, kv, q: stretchOf(v), qv: 0, dir: 0, off: 0, last: 0 };
    this.ensureEl();
    this.arm();
  }

  // 보기 바꾸기를 렌즈가 거의 도착한 때로 미룬다: 내용을 새로 그리느라 화면이 잠깐(휴대폰 측정 25~65ms) 멈추는데,
  // 떼자마자 바꾸면 렌즈가 가장 빠를 때 걸려 중간에 멈칫했다 (사용자 지적). 옮겨 가는 중이 아니면 바로 한다
  whenNear(fn: () => void) {
    this.near = fn;
    if (!this.glide) this.flush();
  }

  flush() {
    const fn = this.near;
    this.near = null;
    if (fn) fn();
  }

  advanceGlide(now: number, s: NonNullable<SegmentLens["glide"]>) {
    const m = this.measure();
    const x = m.tabs.find((t) => t.tab === s.to);
    if (!x) return this.stop();
    // 보기를 바꾸느라 장면이 늦어도 움직임을 건너뛰지 않는다
    const dt = s.last ? Math.min(34, Math.max(1, now - s.last)) : 8;
    s.last = now;
    const b = x.tr;
    const cx = b.left - m.hr.left + b.width / 2;
    [s.cx, s.v] = springTo(s.cx, s.v, cx, GLIDE_MS, dt);
    const far = Math.min(1, Math.abs(s.cx - cx) / (b.width * GLIDE_NEAR));
    [s.k, s.kv] = springTo(s.k, s.kv, far * far * (3 - 2 * far), GLIDE_SIZE_MS, dt);
    s.k = Math.min(1, Math.max(0, s.k));
    // 빠를수록 늘어나고, 줄어드는 동안은 눌린다
    const want = stretchOf(s.v) - JELLY_PUSH * Math.max(0, -s.kv);
    const wv = (2 * Math.PI) / JELLY_MS;
    const damp = s.k < 0.05 && s.q > 0 && s.qv < 0 ? JELLY_REST : JELLY_DAMP;
    for (let left = dt; left > 0; left -= 4) {
      const h = Math.min(4, left);
      s.qv += (wv * wv * (want - s.q) - 2 * damp * wv * s.qv) * h;
      s.q += s.qv * h;
    }
    if (Math.abs(s.cx - cx) < 0.2 && s.k < 0.004 && Math.abs(s.q) < 0.003 && Math.abs(s.qv) < 0.00005) return this.stop();
    if (Math.abs(s.cx - cx) > 1) s.dir = Math.sign(cx - s.cx);
    if (this.near && Math.abs(s.cx - cx) < b.width * GLIDE_SWAP) window.setTimeout(() => this.flush());
    // 도착하면 가던 쪽 끝을 두고 반대쪽 끝이 밀려왔다 물러난다
    const bw = b.width + b.height * TAB_REF_RATIO * HOLD_W * s.k;
    s.off += ((-s.dir * b.width * s.q * (1 - far)) / 2 - s.off) * (1 - Math.exp(-dt / 25)); // 도중에 다른 탭을 눌러도 튀지 않게
    const at = { cx: s.cx + s.off, cy: b.top - m.hr.top + b.height / 2 };
    // 늘어난 만큼 낮아진다. 렌즈일 때는 그 절반 (끌 때와 같다)
    const flat = 1 - 0.5 * Math.min(1, s.k * 4);
    this.paint(m, at, at.cx, at.cy, bw, b.height * (1 + (HOLD_H - 1) * s.k), 1 + s.q, 1 - s.q * flat, s.k);
  }

  advanceDrop(now: number, d: NonNullable<SegmentLens["dropped"]>) {
    // 보기를 바꾸느라 첫 장면이 늦어도 움직임을 건너뛰지 않게 첫 장면부터 센다
    if (!d.t0) d.t0 = now;
    const u = (now - d.t0) / DROP_MS;
    const m = this.measure();
    const x = m.tabs.find((v) => v.tab === d.to);
    if (u >= 1 || !x) return this.stop();
    const k = 1 - Math.pow(1 - u, 3);
    const lerp = (p: number, q: number) => p + (q - p) * k;
    const f = d.from;
    const cx = lerp(f.cx, x.tr.left - m.hr.left + x.tr.width / 2);
    const cy = lerp(f.cy, x.tr.top - m.hr.top + x.tr.height / 2);
    this.paint(m, { cx, cy }, cx, cy, lerp(f.bw, x.tr.width), lerp(f.bh, x.tr.height), lerp(f.sx, 1), lerp(f.sy, 1), lerp(f.g, 0));
  }

  advanceHold(now: number, h: NonNullable<SegmentLens["hold"]>) {
    const m = this.measure();
    if (!m.tabs.length) return this.stop();
    const mid = (t: TabMeasure) => t.tr.left - m.hr.left + t.tr.width / 2;
    // 렌즈가 탭 줄 알약 안에 머무는 범위
    const ref = m.tabs[0].tr;
    const half = (ref.width + ref.height * TAB_REF_RATIO * HOLD_W) / 2;
    const lo = m.ir.left - m.hr.left + half;
    const hi = m.ir.right - m.hr.left - half;
    const x = h.finger - m.hr.left;
    const rubber = (d: number) => HOLD_EDGE * (1 - 1 / (1 + (d * 0.4) / HOLD_EDGE));
    const want = x < lo ? lo - rubber(lo - x) : x > hi ? hi + rubber(x - hi) : x;
    const dt = Math.min(40, Math.max(1, now - h.last));
    h.last = now;
    // 누른 탭까지는 짧은 누름과 같은 빠르기로 가고, 끌기 시작하면 손가락에 바짝 붙는다
    h.tau += ((h.free ? HOLD_FOLLOW_MS : GLIDE_MS) - h.tau) * (1 - Math.exp(-dt / 60));
    [h.cx, h.v] = springTo(h.cx, h.v, want, h.tau, dt);
    const cx = h.cx;
    const b = m.tabs.reduce((a, t) => (Math.abs(mid(t) - cx) < Math.abs(mid(a) - cx) ? t : a)).tr;
    const u = Math.min(1, (now - h.t0) / HOLD_IN_MS);
    const k = u * u * (3 - 2 * u);
    const lerp = (p: number, q: number) => p + (q - p) * k;
    const d = stretchOf(h.v);
    const cy = lerp(h.from.cy, b.top - m.hr.top + b.height / 2);
    this.paint(m, { cx, cy }, cx, cy, lerp(h.from.w, b.width + b.height * TAB_REF_RATIO * HOLD_W), lerp(h.from.h, b.height * HOLD_H), 1 + d, 1 - d / 2, lerp(Math.max(this.g0, 0.02), 1)); // 0 이면 첫 장면에 렌즈 글자가 없어 고른 탭이 한 번 검게 깜빡였다
  }

  // 휴대폰 서랍의 렌즈: 탭 줄보다 높다
  tall() {
    return this.keepH && Platform.isPhone;
  }

  // 휴대폰에서 꾹 눌러 끄는 중이거나, 놓은 렌즈가 줄어드는 중
  dragged() {
    return Platform.isPhone && this.keepH && (!!this.hold || !!this.dropped);
  }

  // 렌즈 크기에 맞는 굴절 필터 (2px 단위로 묶어 지도 수를 줄인다)
  // shade: 렌즈 안 탭 줄 알약 밖(패널 바탕)이 어둡게 비치는 필터 (렌즈마다 따로, Refractor.filterFor 의 shadeTag)
  filterAt(w: number, h: number, look = LENS_TAB, shade = false) {
    const q = (v: number) => Math.max(4, Math.round(v / 2) * 2);
    // 데스크톱 패널 렌즈는 안쪽을 더 작게 (LENS_TAB_PC)
    if (look === LENS_TAB && !this.keepH) look = LENS_TAB_PC;
    if (shade && !this.shadeTag) this.shadeTag = String(++shadeSeq);
    return this.plugin.refractor.filterFor(q(w), q(h), 42, false, true, this.header.ownerDocument, undefined, undefined, look, undefined, shade ? this.shadeTag : "");
  }

  // 렌즈 안 글자는 탭 줄과 따로 굴절한다 (사용자 요청: 한 굴절로 같이 휘면 가운데 선 방식에서 글자가 옆으로 늘어진다).
  // 원래 탭 글자(.workspace-tab-header-inner)는 숨겨 렌즈 유리가 탭 줄만 떠 오게 하고(렌즈 밖은 outside 가 그린다),
  // 렌즈 자리에 탭 복사본을 렌즈 모양으로 잘라 올려 글자 전용 굴절(LENS_TAB_TEXT)을 건다. 굴절 세기는 렌즈 정도 g 를 따른다
  // 모바일은 글자에 굴절을 걸지 않는다 (사용자 결정): 복사본은 렌즈 위에 그대로 올려 글자가 휘지 않고 또렷하게 보인다.
  // 탭 줄 굴절과 글자 굴절 두 필터가 매 프레임 돌아 보기 전환이 끊겼고, 둘 중 글자 쪽이 더 무거웠다
  // (휴대폰 녹화 측정, 움직이는 동안 프레임 간격 평균: 둘 다 약 19.5ms, 글자 굴절 끔 약 16.8ms, 둘 다 끔 약 15.5ms).
  // 복사본을 아예 빼면 원래 글자가 렌즈(탭 목록 위 층) 아래에 깔려 렌즈 굴절에 같이 휜다
  // bw·bh: 찌그러뜨리기 전 크기 (끄는 동안의 굴절 지도는 이 크기로 고른다)
  textLens(x0: number, y0: number, vw: number, vh: number, g: number, m: LensMeasure, bw: number, bh: number) {
    const tabs = m.tabs.map((x) => x.tab);
    if (!this.refract || g <= 0 || !tabs.length) return this.textOff();
    const hr = m.hr;
    // 휴대폰은 꾹 눌러 끌 때(놓고 줄어드는 동안까지)만 렌즈 안 글자도 굴절한다 (사용자 요청). 데스크톱은 늘 굴절한다
    const bend = this.dragged();
    const n = (v: number) => v.toFixed(2);
    // 같은 값은 다시 쓰지 않는다 (쓰면 그 요소의 스타일이 더러워져 다음 읽기에서 다시 계산한다)
    const put = (el: HTMLElement, k: string, v: string) => {
      if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v);
    };
    if (!this.textEl || !this.textEl.isConnected) {
      this.textEl = this.header.createDiv({ cls: ["lg-seg-text", INJECTED] });
      this.textInner = this.textEl.createDiv();
      this.textSig = "";
    }
    // 탭 수·이름이 바뀌면 다시 복사하고(배치 값까지), 고른 탭 글자색만 바뀌면 복사본에 색만 다시 입힌다.
    // 전환마다 통째로 다시 복사하면 요소 300개의 계산된 스타일을 읽느라 첫 프레임이 45ms 끊겼다 (폰 측정).
    // 복사본은 계산된 배치(display 등)를 인라인으로 굳혀 두므로, 이름 표시·탭 줄 넓게 설정이 바뀌면 다시 만든다:
    // 켠 채 시작한 뒤 끄면 이름이 남고, 끈 채 시작한 뒤 켜면 이름이 없었다 (사용자 지적)
    const bc = this.header.ownerDocument.body.classList;
    const sig =
      tabs.map((t) => t.getAttribute("aria-label") || t.textContent || "").join("\u0001") +
      `|${bc.contains("lg-tab-names") ? 1 : 0}${bc.contains("lg-tab-noicon") ? 1 : 0}${bc.contains("lg-tab-wide") ? 1 : 0}`;
    this.outside(x0, y0, vw, vh, m, sig);
    const actSig = `lens ${this.lensInk.icon} ${this.lensInk.title}`;
    const pairs = (tab: HTMLElement, c: HTMLElement) => {
      const src = [tab, ...Array.from(tab.querySelectorAll<HTMLElement>("*"))];
      const dst = [c, ...Array.from(c.querySelectorAll<HTMLElement>("*"))];
      return src.map((s, i) => [s, dst[i]] as const).filter(([, d]) => !!d);
    };
    // 원래 탭은 투명하게 숨겨져 있다(outside): 그 투명도는 옮기지 않는다
    const opacityOf = (s: HTMLElement, cs: CSSStyleDeclaration) => (s.matches(".workspace-tab-header-inner") ? "1" : cs.opacity);
    const copyInk = (tab: HTMLElement, c: HTMLElement) => {
      c.classList.toggle("is-active", tab.hasClass("is-active"));
      c.classList.remove("mobile-tap");
      for (const [s, d] of pairs(tab, c)) {
        if (s.closest("svg") && s.tagName.toLowerCase() !== "svg") continue;
        const cs = getComputedStyle(s);
        const ink = s.closest(".workspace-tab-header-inner-icon") ? this.lensInk.icon : s.closest(".workspace-tab-header-inner-title") ? this.lensInk.title : "";
        d.style.color = ink || cs.color;
        d.style.opacity = opacityOf(s, cs);
      }
    };
    if (sig !== this.textSig) {
      this.textSig = sig;
      this.textAct = ""; // 새로 복사한 뒤 바로 아래에서 렌즈 글자색을 입힌다
      this.textInner.empty();
      for (const tab of tabs) {
        const c = tab.cloneNode(true) as HTMLElement;
        // 누르는 동안 Obsidian 이 잠깐 붙이는 터치 표시(회색 바탕)는 옮기지 않는다: 복사할 때 눌려 있던 탭의 복사본에 남아,
        // 렌즈가 그 탭을 지날 때마다 선택 하이라이트처럼 보였다 (사용자 지적: 휴대폰 오른쪽 서랍에서 한 번 누른 가운데 탭)
        c.classList.remove("mobile-tap");
        pairs(tab, c).forEach(([s, d], i) => {
          d.style.removeProperty("clip-path");
          // 배치도 계산된 값으로 옮긴다: 복사본은 탭 목록 밖(.lg-seg-text)이라 탭 목록 자식 선택자로 거는 규칙(모바일 서랍의 기호 밑 작은 이름 등)을
          // 받지 못해, 렌즈가 지나는 동안 이름이 기호만큼 커져 기호 오른쪽에 그려졌다 (사용자 지적). 탭 자체의 크기·자리는 매 프레임 따로 맞춘다
          if (s.closest("svg") && s.tagName.toLowerCase() !== "svg") return;
          const cs = getComputedStyle(s);
          d.style.color = cs.color;
          d.style.opacity = opacityOf(s, cs);
          for (const k of i === 0 ? CLONE_BOX : [...CLONE_BOX, ...CLONE_SIZE]) d.style.setProperty(k, cs.getPropertyValue(k));
        });
        this.textInner.appendChild(c);
      }
    }
    if (actSig !== this.textAct) {
      this.textAct = actSig;
      const cl = Array.from(this.textInner.children) as HTMLElement[];
      tabs.forEach((tab, i) => cl[i] && copyInk(tab, cl[i]));
    }
    // 복사본 자리는 매 프레임 원래 탭을 따른다. 누름 효과로 탭 줄이 커졌다 돌아오는 동안 처음 복사한 자리에 머물면
    // 끝나고 원래 글자로 바뀔 때 글자가 툭 움직였다
    const clones = Array.from(this.textInner.children) as HTMLElement[];
    m.tabs.forEach((x, i) => clones[i] && this.placeClone(clones[i], x, hr));
    const s = this.textEl.style;
    this.textEl.classList.toggle("lg-seg-text-off", false);
    // 필터를 건 층은 화면 픽셀 격자에 맞춰 그려져, 시작점이 픽셀 사이에 있으면 안의 글자가 최대 반 픽셀 밀려
    // 끝나고 원래 글자로 바뀔 때 위아래로 툭 움직였다. 층의 시작점만 화면 픽셀에 맞추고 글자 자리는 그만큼 되돌린다
    const dpr = this.header.win.devicePixelRatio || 1;
    const px0 = Math.round(x0 * dpr) / dpr, py0 = Math.round(y0 * dpr) / dpr;
    put(this.textEl, "left", `${n(px0)}px`);
    put(this.textEl, "top", `${n(py0)}px`);
    put(this.textEl, "width", `${n(vw)}px`);
    put(this.textEl, "height", `${n(vh)}px`);
    put(this.textEl, "border-radius", `${n(vh * this.rx)}px / ${n(vh / 2)}px`);
    put(this.textInner, "left", `${(-px0).toFixed(3)}px`);
    put(this.textInner, "top", `${(-py0).toFixed(3)}px`);
    if (bend) {
      // 빠르게 끌 때 늘어나는 만큼은 층에 배율로 걸고 안의 글자에는 반대로 건다: 폭이 바뀔 때마다 새 지도를 굽지 않게
      const kx = vw / bw, ky = vh / bh;
      put(this.textEl, "left", `${n(x0)}px`);
      put(this.textEl, "top", `${n(y0)}px`);
      put(this.textEl, "width", `${n(bw)}px`);
      put(this.textEl, "height", `${n(bh)}px`);
      put(this.textEl, "border-radius", `${n(bh * this.rx)}px / ${n(bh / 2)}px`);
      put(this.textEl, "transform", `scale(${kx.toFixed(4)}, ${ky.toFixed(4)})`);
      put(this.textInner, "left", "0px");
      put(this.textInner, "top", "0px");
      put(this.textInner, "transform", `scale(${(1 / kx).toFixed(4)}, ${(1 / ky).toFixed(4)}) translate(${(-x0).toFixed(3)}px, ${(-y0).toFixed(3)}px)`);
    } else if (Platform.isMobile) {
      if (s.filter) s.removeProperty("filter");
      if (s.transform) {
        s.removeProperty("transform");
        this.textInner.style.removeProperty("transform");
      }
      return;
    }
    const id = bend ? this.filterAt(bw, bh, LENS_TAB_TEXT) : this.filterAt(vw, vh, LENS_TAB_TEXT);
    const f = this.header.ownerDocument.getElementById(id);
    const dm = f && f.querySelector("feDisplacementMap");
    if (dm) {
      // 지도마다 처음 세기를 적어 두고 렌즈 정도만큼 줄여 건다
      if (!dm.getAttribute("data-base")) dm.setAttribute("data-base", dm.getAttribute("scale") || "0");
      const sc = (parseFloat(dm.getAttribute("data-base")) * g).toFixed(2);
      if (dm.getAttribute("scale") !== sc) dm.setAttribute("scale", sc);
    }
    const v = `url(#${id})`;
    if (s.filter !== v) s.filter = v;
  }

  // 탭 복사본 하나를 원래 탭 자리에 맞춘다
  placeClone(c: HTMLElement, x: TabMeasure, hr: DOMRect) {
    const put = (el: HTMLElement, k: string, v: string) => {
      if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v);
    };
    const tab = x.tab, tr = x.tr;
    put(c, "left", `${(tr.left - hr.left).toFixed(3)}px`);
    put(c, "top", `${(tr.top - hr.top).toFixed(3)}px`);
    // offsetWidth 는 정수로 잘려 좁은 패널에서 이름이 말줄임(…)으로 잘렸다. 소수 폭을 그대로 쓴다
    // 배율은 탭마다 잰다(화면 폭 ÷ 레이아웃 폭): 탭 줄 알약의 누름 배율에 더해, 모바일은 누른 탭 자체가 커진다.
    // 탭 줄 배율만 쓰면 커진 탭의 복사본이 큰 상자에 위로 붙어 그려져, 선택 탭 기호·이름이 위로 올라갔다 내려왔다 (사용자 지적)
    const k = scaleOf(x.ow, tr);
    put(c, "width", `${(tr.width / k).toFixed(3)}px`);
    put(c, "height", `${(tr.height / k).toFixed(3)}px`);
    put(c, "transform", k !== 1 ? `scale(${k.toFixed(4)})` : "");
    // 안쪽 칸의 폭도 매번 원래 탭을 따른다. 복사할 때의 폭이 굳어 있어, 그 뒤 탭 폭이 바뀌면(화면 돌리기, 패널 폭) 가운데 놓인 기호가
    // 폭 차이의 절반만큼 옆에 그려졌다가 끝나면 제자리로 돌아왔다 (사용자 지적, 폰 측정 6px)
    const ci = x.tir && c.querySelector<HTMLElement>(":scope > .workspace-tab-header-inner");
    if (ci) put(ci, "width", `${(x.tir.width / scaleOf(x.tiow, x.tir)).toFixed(3)}px`);
    // 호버 끌림(--lg-mx/--lg-my)도 매 프레임 원래 탭 값을 따른다. 복사할 때 값이 그대로 박혀, 커서가 떠난 뒤에도 복사본 글자가
    // 끌린 자리에 머물다가 끝날 때 원래 글자로 바뀌며 순간이동했다 (사용자 지적)
    for (const v of ["--lg-mx", "--lg-my"]) {
      const val = tab.style.getPropertyValue(v);
      if (val) put(c, v, val);
      else if (c.style.getPropertyValue(v)) c.style.removeProperty(v);
    }
  }

  // 렌즈 유리는 가장자리에서 렌즈 밖 화면을 안으로 끌어와 비춘다. 원래 탭이 뒤에 있으면 고르지 않은 색의 기호가 렌즈 테두리에 비쳤다 (사용자 지적).
  // 렌즈가 떠 있는 동안 원래 탭은 숨기고(styles.css .lg-seg-out-on), 렌즈 밖에 보이는 부분은 렌즈보다 위 층의 복사본으로 그린다:
  // 바깥 틀은 탭 줄 알약 모양으로 자르고(스크롤된 탭이 밖으로 나오지 않게), 안쪽 층은 렌즈 자리만 비운다.
  // 복사본은 탭 이름·글자색이 바뀔 때만 다시 만든다 (매번 만들면 계산된 스타일을 읽느라 첫 프레임이 끊긴다)
  outside(x0: number, y0: number, vw: number, vh: number, m: LensMeasure, sig: string) {
    const n = (v: number) => v.toFixed(2);
    const pill = (x: number, y: number, w: number, h: number) => {
      const ry = h / 2;
      const rx = Math.min(h * this.rx, w / 2);
      const arc = (ax: number, ay: number) => `A${n(rx)} ${n(ry)} 0 0 1 ${n(ax)} ${n(ay)}`;
      return `M${n(x + rx)} ${n(y)}H${n(x + w - rx)}${arc(x + w, y + ry)}${arc(x + w - rx, y + h)}H${n(x + rx)}${arc(x, y + ry)}${arc(x + rx, y)}Z`;
    };
    if (!this.outEl || !this.outEl.isConnected) {
      this.outEl = this.header.createDiv({ cls: ["lg-seg-text", "lg-seg-out", INJECTED] });
      this.outEl.createDiv();
      this.outSig = "";
    }
    const box = this.outEl.firstElementChild as HTMLElement;
    const on = this.header.hasClass("lg-seg-out-on");
    if (!on) {
      // 고르지 않은 탭의 글자색으로 통일한다: 강조색은 렌즈 안에만 있다
      const plain = m.tabs.find((x) => !x.tab.hasClass("is-active"));
      const ink = (cls: string) => {
        const e = plain && plain.tab.querySelector<HTMLElement>(cls);
        return e ? getComputedStyle(e).color : "";
      };
      const inks = [ink(".workspace-tab-header-inner-icon"), ink(".workspace-tab-header-inner-title")];
      const key = `${sig} ${inks.join(" ")}`;
      if (key !== this.outSig) {
        this.outSig = key;
        box.empty();
        for (const x of m.tabs) {
          const c = x.tab.cloneNode(true) as HTMLElement;
          c.classList.remove("mobile-tap", "is-active");
          const src = [x.tab, ...Array.from(x.tab.querySelectorAll<HTMLElement>("*"))];
          [c, ...Array.from(c.querySelectorAll<HTMLElement>("*"))].forEach((d, i) => {
            const s = src[i];
            if (!s || (s.closest("svg") && s.tagName.toLowerCase() !== "svg")) return;
            const cs = getComputedStyle(s);
            d.style.color = (s.closest(".workspace-tab-header-inner-icon") ? inks[0] : s.closest(".workspace-tab-header-inner-title") ? inks[1] : "") || cs.color;
            // 고른 탭은 기호가 더 진하다: 진하기도 고르지 않은 탭을 따른다
            const same = plain && x.tab.hasClass("is-active") && ROLES.find((q) => s.matches(q));
            const twin = same && plain.tab.querySelector<HTMLElement>(same);
            d.style.opacity = twin ? getComputedStyle(twin).opacity : cs.opacity;
            for (const k of i === 0 ? CLONE_BOX : [...CLONE_BOX, ...CLONE_SIZE]) d.style.setProperty(k, cs.getPropertyValue(k));
          });
          box.appendChild(c);
        }
      }
      this.outEl.classList.toggle("lg-seg-text-off", false);
      this.header.addClass("lg-seg-out-on");
    }
    const kids = Array.from(box.children) as HTMLElement[];
    m.tabs.forEach((x, i) => kids[i] && this.placeClone(kids[i], x, m.hr));
    const clip = (el: HTMLElement, v: string) => {
      if (el.style.getPropertyValue("clip-path") !== v) el.style.setProperty("clip-path", v);
    };
    clip(this.outEl, `path("${pill(m.ir.left - m.hr.left, m.ir.top - m.hr.top, m.ir.width, m.ir.height)}")`);
    clip(box, `path(evenodd, "M-999 -999H9999V9999H-999Z ${pill(x0, y0, vw, vh)}")`);
  }

  outOff() {
    this.header.removeClass("lg-seg-out-on");
    if (this.outEl) this.outEl.classList.toggle("lg-seg-text-off", true);
  }

  textOff() {
    this.outOff();
    if (this.textEl) this.textEl.classList.toggle("lg-seg-text-off", true);
  }

  // 탭 하나가 지나는 렌즈 크기들의 지도를 쉬는 틈에 미리 굽는다. 처음 탭을 바꿀 때 매 프레임 새 지도를 굽느라 끊기던 것 (측정 확인)
  prebake(tab: HTMLElement) {
    if (!this.plugin.refractOn() || !tab || this.plugin.tabPlain(this.header) || this.header.closest(".lg-tab-list, .lg-tab-widget")) return;
    // 시작 직후에는 굽지 않고 STARTUP_QUIET_MS 뒤에: 쉬는 틈에 굽더라도 시작 중인 Obsidian 과 다른 플러그인과 같은 때 일해 시작이 늦었다
    // (사용자 지적, 재시작 측정: 시작 중 플러그인 일 675ms 중 이 굽기가 341ms)
    const wait = (this.plugin.coreStartAt || 0) + STARTUP_QUIET_MS - window.performance.now();
    if (wait > 0) {
      window.setTimeout(() => !this.plugin.unloaded && this.prebake(tab), wait);
      return;
    }
    const r = tab.getBoundingClientRect();
    const Hc = this.inner.getBoundingClientRect().height || r.height;
    if (!r.width || !r.height) return;
    const key = `${Math.round(r.width)}x${Math.round(r.height)}x${Math.round(Hc)}`;
    this.baked = this.baked || new Set();
    if (this.baked.has(key)) return;
    this.baked.add(key);
    const R = r.height * TAB_REF_RATIO;
    const w1 = r.width + R * (TAB_LENS_W - 1);
    const h1 = this.keepH ? r.height : Hc;
    // 컴팩트 모드면 도착 전에 위아래로 커지지 않는다 (아래 tick 과 같게). 폭은 그대로 커진다
    const hGrow = this.keepH ? r.height * MOBILE_TAB_GROW : Hc * TAB_LENS_H2;
    const h2 = !this.keepH && this.plugin.reduceMotion() ? h1 : hGrow;
    const w2 = r.width + hGrow * TAB_REF_RATIO - R + (this.keepH ? MOBILE_TAB_GROW_FWD : TAB_GROW_FWD);
    // 출발 알약 → 렌즈 → 커진 렌즈 → 선택 알약
    // 휴대폰은 누를 때도 끌 때도 선택 알약과 렌즈 사이만 오간다
    const legs = this.tall()
      ? [[r.width, r.height, r.width + R * HOLD_W, r.height * HOLD_H]]
      : [[r.width, r.height, w1, h1], [w1, h1, w2, h2], [w2, h2, r.width, r.height]];
    const sizes: [number, number][] = [];
    for (const [w0, h0, wa, ha] of legs) for (let k = 0; k <= 1.0001; k += 0.05) sizes.push([w0 + (wa - w0) * k, h0 + (ha - h0) * k]);
    // 글자 전용 굴절 지도도 같은 크기들로 굽는다 (뒤에 붙여 탭 줄 지도가 먼저 구워진다)
    const bent = !Platform.isMobile || this.tall() ? sizes : [];
    const texts = bent.map(([w, h]) => [w, h, 1] as [number, number, number]);
    const bar = this.tall() ? this.inner.getBoundingClientRect() : null;
    const win = this.header.ownerDocument.defaultView || window;
    // 굽는 도중 테마를 끄거나 플러그인을 끄면 멈춘다 (굴절 도구가 바뀌었거나 없어졌다)
    const ref = this.plugin.refractor;
    const idle = (fn: (dl?: IdleDeadline) => void) => (win.requestIdleCallback ? win.requestIdleCallback(fn, { timeout: 2000 }) : win.setTimeout(fn, 50));
    const next = () =>
      idle((dl?: IdleDeadline) => {
        if (this.plugin.unloaded || this.plugin.refractor !== ref) return;
        while ((sizes.length || texts.length) && (!dl || dl.timeRemaining() > 4)) {
          const sz = sizes.shift();
          const [w, h, txt] = sz ? [sz[0], sz[1], 0] : texts.shift();
          try {
            this.filterAt(w, h, txt ? LENS_TAB_TEXT : LENS_TAB, !txt && (!this.keepH || this.tall()));
          } catch (err) {
            console.error("[glass-shelf] prebake", err);
            return;
          }
        }
        if (sizes.length || texts.length) next();
        // 휴대폰 렌즈 그늘 그림도 미리 (예전엔 처음 누르는 순간에 그렸다)
        else if (bar) this.shadeWarm(bar);
      });
    next();
  }

  // 휴대폰 렌즈 그늘 그림(refract.ts shadePic)을 이 탭 줄 크기로 그려 둔다
  shadeWarm(bar: DOMRect) {
    const rx = parseFloat(getComputedStyle(this.header).getPropertyValue("--lg-pill-rx")) || 0.5;
    this.plugin.refractor.shadePic(bar.width, bar.height, Math.min(bar.width / 2, bar.height * rx));
  }

  // 묶음의 탭을 모두 미리 굽는다 (같은 크기는 한 번). 탭이 늘거나 폭이 바뀌면 다시 불러도 된다
  prebakeAll() {
    for (const tab of Array.from(this.inner.querySelectorAll<HTMLElement>(":scope > .workspace-tab-header"))) this.prebake(tab);
  }

  // 멈추면 원래 선택 표시로 돌린다
  stop() {
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = null;
    this.cur = null;
    if (this.hold) this.header.removeClass("lg-seg-held");
    this.hold = null;
    this.dropped = null;
    this.glide = null;
    this.shape = null;
    if (this.el) {
      // 매 프레임 불리므로 바뀔 때만 클래스를 고친다 (toggle 은 같은 상태면 속성을 건드리지 않는다)
      this.el.classList.toggle("lg-seg-on", false);
      this.el.classList.toggle("lg-seg-off", true);
      // --lg-g 는 styles.css 기본값 0 으로 돌아간다
      this.el.style.removeProperty("--lg-g");
    }
    this.header.removeClass("lg-seg-moving");
    this.textOff();
    this.flush();
  }

  step(now: number) {
    try {
      this.advance(now);
    } catch (err) {
      console.error("[glass-shelf] lens", err);
      this.stop();
    }
  }

  advance(now: number) {
    if (this.hold && this.el && this.el.isConnected) return this.advanceHold(now, this.hold);
    if (this.dropped && this.el && this.el.isConnected) return this.advanceDrop(now, this.dropped);
    if (this.glide && this.el && this.el.isConnected) return this.advanceGlide(now, this.glide);
    if (!this.el || !this.el.isConnected || !this.from || !this.to) return this.stop();
    const t = now - this.t0;
    const D = this.dur;

    // 도착할 탭의 지금 자리 (··· 이 접히거나 펼쳐져 탭 줄이 밀리면 따라간다).
    // 출발점도 같은 만큼 옮긴다 (탭 줄 전체가 함께 밀리므로)
    // 읽기는 여기서 한 번에 (아래 쓰기 뒤에 다시 읽지 않는다)
    const m = this.measure();
    const tm = this.toTab ? m.tabs.find((x) => x.tab === this.toTab) : undefined;
    const live: LensRect = tm ? { cx: tm.tr.left - m.hr.left + tm.tr.width / 2, cy: tm.tr.top - m.hr.top + tm.tr.height / 2, w: tm.tr.width, h: tm.tr.height } : this.to;
    const a = Object.assign({}, this.from, { cx: this.from.cx + live.cx - this.to.cx, cy: this.from.cy + live.cy - this.to.cy });
    const b = live;
    const dir = Math.sign(b.cx - a.cx) || 1;
    const lerp = (p: number, q: number, k: number) => p + (q - p) * k;
    const smooth = (x: number) => x * x * (3 - 2 * x);
    const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

    const Hc = m.innerH || b.h;
    // 기본 탭 폭 R 기준의 절대값: 렌즈 폭은 R × 0.15 만큼 넓고, 커진 렌즈는 기본 탭이 커질 때와 같은 px 만큼 넓다
    const R = b.h * TAB_REF_RATIO;
    const w1 = b.w + R * (TAB_LENS_W - 1);
    const h1 = this.keepH ? b.h : Hc;
    // 컴팩트 모드(설정)면 도착 직전에 위아래로 커지지 않는다 (사용자 요청). 양옆으로 커지는 것은 그대로 (사용자 요청으로 되돌림)
    const hGrow = this.keepH ? b.h * MOBILE_TAB_GROW : Hc * TAB_LENS_H2;
    const h2 = !this.keepH && this.plugin.reduceMotion() ? h1 : hGrow;
    // 탭 줄 넓게와 이름 표시를 둘 다 끈 작은 탭 줄에서는 찌그러짐(눌림·늘어남)을 TAB_SQUASH_SMALL 배로 줄인다 (사용자 요청).
    // 크기 변화와 이동은 그대로
    const tabsEl = this.header.closest<HTMLElement>(".workspace-tabs");
    const small = !this.keepH && !!tabsEl && !this.plugin.tabWideOf(tabsEl) && this.plugin.settings.tabLabel === "icon";
    const f = small ? TAB_SQUASH_SMALL : 1;
    const SQ = (this.keepH ? MOBILE_TAB_SQUASH : TAB_SQUASH) * f;
    const ST = TAB_STRETCH * f;
    const STH = TAB_STRETCH_H * f;
    const FWD = this.keepH ? MOBILE_TAB_GROW_FWD : TAB_GROW_FWD;
    const w2 = b.w + hGrow * TAB_REF_RATIO - R + FWD;
    // 도착 쪽 끝: 선택 알약의 그쪽 끝. 도착하는 순간부터 끝까지 여기 선다
    // 앞으로 더한 폭(TAB_GROW_FWD)만큼 나갔다가 작아지는 동안 돌아온다
    const lead = b.cx + (dir * b.w) / 2 + dir * FWD * (1 - smooth(clamp01((t - D) / TAB_SHRINK_MS)));

    // bw·bh: 실제 크기(곡률 유지), sx·sy: 찌그러짐, cx: 보이는 가운데, g: 렌즈 정도
    let bw: number;
    let bh: number;
    let sx = 1;
    let sy = 1;
    let cx: number;
    let cy: number;
    let g: number;
    const growFrom = Math.max(TAB_LENS_MS, D - TAB_GROW_MS);
    if (t < D) {
      // 1) 이동 + 렌즈로 바뀜, 2) 도착 전 커짐. 가운데는 도착 때 도착 쪽 끝이 lead 에 오는 자리로 간다
      const e = tabTravelEase(clamp01(t / D));
      if (t < TAB_LENS_MS) {
        const k = smooth(t / TAB_LENS_MS);
        bw = lerp(a.w, w1, k);
        bh = lerp(a.h, h1, k);
        g = lerp(this.g0, 1, k);
      } else if (t < growFrom) {
        bw = w1;
        bh = h1;
        g = 1;
      } else {
        const k = smooth((t - growFrom) / Math.max(1, D - growFrom));
        bw = lerp(w1, w2, k);
        bh = lerp(h1, h2, k);
        g = 1;
      }
      cx = lerp(a.cx, lead - (dir * w2) / 2, e);
      cy = lerp(a.cy, b.cy, e);
    } else if (t < D + TAB_SHRINK_MS) {
      // 3) 작아짐: 렌즈 → 선택 알약, 유리가 빠진다. 폭은 눌렸다가(관성) 늘어나게 찌그러진다
      const x = (t - D) / TAB_SHRINK_MS;
      const k = smooth(x);
      bw = lerp(w2, b.w, k);
      bh = lerp(h2, b.h, k);
      g = 1 - k;
      // 눌림·늘어남도 R 기준 px 를 지금 폭에 대한 배율로 바꿔 쓴다
      const sq = (SQ * R) / bw;
      const st = (ST * R) / bw;
      if (x < TAB_SQUASH_AT) {
        const q = x / TAB_SQUASH_AT;
        sx = 1 - sq * (1 - Math.pow(1 - q, 2)); // 밀려오며 감속
      } else if (x < TAB_SQUASH_AT + TAB_SQUASH_HOLD) {
        // 눌린 채 잠깐 머문다
        sx = 1 - sq;
      } else {
        const q = smooth((x - TAB_SQUASH_AT - TAB_SQUASH_HOLD) / (1 - TAB_SQUASH_AT - TAB_SQUASH_HOLD));
        sx = lerp(1 - sq, 1 + st, q);
        sy = 1 - STH * q;
      }
      cx = lead - (dir * bw * sx) / 2;
      cy = b.cy;
    } else if (t < D + TAB_SHRINK_MS + TAB_RESTORE_MS) {
      // 4) 원상복구: 길고 낮은 찌그러짐이 선택 알약 비율로
      const x = (t - D - TAB_SHRINK_MS) / TAB_RESTORE_MS;
      // 앞부분에 몰아 바뀌던 감속 곡선(1 - (1 - x)^3) 대신 고르게 바뀌어 구간 끝까지 천천히 돌아온다 (사용자 요청)
      const k = smooth(x);
      bw = b.w;
      bh = b.h;
      g = 0;
      sx = lerp(1 + (ST * R) / b.w, 1, k);
      sy = lerp(1 - STH, 1, k);
      cx = lead - (dir * bw * sx) / 2;
      cy = b.cy;
    } else {
      return this.stop();
    }
    this.paint(m, b, cx, cy, bw, bh, sx, sy, g);
  }

  // 한 장면을 그리고 다음 장면을 부른다. b: 기준 자리(여기서 cx·cy 까지는 transform 으로 옮긴다)
  paint(m: LensMeasure, b: { cx: number; cy: number }, cx: number, cy: number, bw: number, bh: number, sx: number, sy: number, g: number) {
    this.cur = { cx, cy, w: bw * sx, h: bh * sy };
    this.g = g;
    this.shape = { cx, cy, bw, bh, sx, sy, g };

    const el = this.el;
    el.style.left = `${(b.cx - bw / 2).toFixed(2)}px`;
    el.style.top = `${(b.cy - bh / 2).toFixed(2)}px`;
    el.style.width = `${bw.toFixed(2)}px`;
    el.style.height = `${bh.toFixed(2)}px`;
    el.style.borderRadius = `${(bh * this.rx).toFixed(2)}px / ${(bh / 2).toFixed(2)}px`;
    el.style.transform = `translate(${(cx - b.cx).toFixed(2)}px, ${(cy - b.cy).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    el.classList.toggle("lg-seg-off", false);
    el.classList.toggle("lg-seg-on", true);
    if (el.style.getPropertyValue("--lg-g") !== g.toFixed(3)) el.style.setProperty("--lg-g", g.toFixed(3));
    if (this.refract && g > 0) {
      // 태블릿 서랍의 렌즈는 탭 줄 알약 밖으로 나가지 않아 그늘이 필요 없다 (사용자 요청으로 뺌). 휴대폰은 위아래로 나와 건다 (사용자 요청)
      const shade = !this.keepH || this.tall();
      const id = this.filterAt(bw, bh, LENS_TAB, shade);
      const v = `url(#${id})`;
      if (this.lensEl.style.getPropertyValue("--lg-refract") !== v) this.lensEl.style.setProperty("--lg-refract", v);
      // 그늘 필터의 알약 그림을 탭 줄 알약 자리로 (렌즈 좌표: 배율을 걸기 전, 렌즈 왼쪽 위 기준)
      const ir = m.ir, x0 = cx - (bw * sx) / 2 - (ir.left - m.hr.left), y0 = cy - (bh * sy) / 2 - (ir.top - m.hr.top);
      if (shade) this.plugin.refractor.shadeAt(this.header.ownerDocument, id, -x0 / sx, -y0 / sy, ir.width / sx, ir.height / sy, (ir.height * this.rx) / sx, ir);
    }
    this.textLens(cx - (bw * sx) / 2, cy - (bh * sy) / 2, bw * sx, bh * sy, g, m, bw, bh);
    this.raf = window.requestAnimationFrame((tt) => this.step(tt));
  }
}
