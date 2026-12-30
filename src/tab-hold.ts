import type { SegmentLens } from "./lens";

// 휴대폰 서랍 탭 줄을 누르면 곧바로 선택 표시가 렌즈인 채로 떠서 손가락을 따라오고, 떼면 가장 가까운 보기로 바뀐다
// (사용자 요청: 리퀴드 글래스 탭 바처럼). 끄는 동안에는 보기를 바꾸지 않는다.
// 끌지 않고 떼면 Obsidian 의 탭 메뉴(보기 닫기 등)를 그때 연다: 원래는 누르고 있는 중에 떠서 끌 수 없었다

const FLICK_MS = 100; // 누른 지 이 안에 움직이면 렌즈를 거두고 서랍 밀기에 맡긴다 (탭 줄에서 휙 밀어 닫기)
const TAP_MS = 200; // 끌지 않고 이 안에 떼면 보통 누름과 같은 움직임
const MENU_MS = 500; // 끌지 않고 이보다 오래 눌렀다 떼면 메뉴, 짧으면 보통 누름
const SLOP = 10;

// 탭 줄에 터치를 단다. 반환값은 떼어 내는 함수
export const holdTabs = (list: HTMLElement, lens: SegmentLens): (() => void) => {
  const win = list.ownerDocument.defaultView || window;
  let press: { x: number; y: number; t: number; tab: HTMLElement; on: boolean; moved: boolean } | null = null;
  let replay = false;
  const active = () => list.querySelector<HTMLElement>(":scope > .workspace-tab-header.is-active");

  const start = (e: TouchEvent) => {
    cancel();
    lens.flush(); // 앞서 누른 보기로 아직 바뀌지 않았으면 지금 바꾼다
    const t = e.touches[0];
    const tab = (e.target as HTMLElement).closest<HTMLElement>(".workspace-tab-header");
    if (e.touches.length !== 1 || !tab) return;
    const from = active();
    // 끌기 전에는 손가락 자리가 아니라 누른 탭 가운데로 간다
    const r = tab.getBoundingClientRect();
    press = { x: t.clientX, y: t.clientY, t: e.timeStamp, tab, on: !!from && lens.holdStart(from, r.left + r.width / 2), moved: false };
  };
  const move = (e: TouchEvent) => {
    if (!press || !press.on) return;
    const t = e.touches[0];
    if (!press.moved && Math.hypot(t.clientX - press.x, t.clientY - press.y) > SLOP) {
      if (e.timeStamp - press.t < FLICK_MS) return cancel();
      press.moved = true;
    }
    if (!press.moved && e.timeStamp - press.t < FLICK_MS) return;
    // 스크롤을 막고, 창에서 듣는 Obsidian 의 서랍 밀기까지 가지 않게 한다
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    if (press.moved) lens.holdMove(t.clientX);
  };
  const end = (e: TouchEvent) => {
    const p = press;
    press = null;
    if (!p || !p.on) return;
    if (e.cancelable) e.preventDefault(); // 뒤이은 click 대신 아래에서 직접 고른다
    const from = active();
    const held = e.timeStamp - p.t;
    const menu = !p.moved && held >= MENU_MS;
    const to = menu ? from : p.moved ? lens.holdTab() : p.tab;
    const tap = !p.moved && held < TAP_MS;
    lens.holdEnd(to, tap);
    if (menu) {
      replay = true;
      p.tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: win, clientX: p.x, clientY: p.y }));
      replay = false;
    } else if (to && to !== from) {
      if (tap) lens.whenNear(() => to.click());
      else to.click();
    }
  };
  const cancel = () => {
    if (press && press.on) lens.holdEnd(active());
    press = null;
  };
  const context = (e: MouseEvent) => {
    if (replay || !press || !press.on) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  list.addEventListener("touchstart", start, { passive: true });
  list.addEventListener("touchmove", move, { passive: false });
  list.addEventListener("touchend", end, { passive: false });
  list.addEventListener("touchcancel", cancel, { passive: true });
  list.addEventListener("contextmenu", context, { capture: true });
  return () => {
    cancel();
    list.removeEventListener("touchstart", start);
    list.removeEventListener("touchmove", move);
    list.removeEventListener("touchend", end);
    list.removeEventListener("touchcancel", cancel);
    list.removeEventListener("contextmenu", context, { capture: true });
  };
};
