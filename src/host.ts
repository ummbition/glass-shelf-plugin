import type { Component, Plugin } from "obsidian";
import type { Settings } from "./settings";
import type { Refractor } from "./refract";
import type { WebCard } from "./web";
import type { NnBg } from "./folders";
import type { coreMethods } from "./core";
import type { eventsMethods } from "./events";
import type { eventsPressMethods } from "./events-press";
import type { eventsMenusMethods } from "./events-menus";
import type { pressMethods } from "./press";
import type { kanbanMethods } from "./kanban";
import type { menusMethods } from "./menus";
import type { morphMethods } from "./morph";
import type { foldersMethods } from "./folders";
import type { sidebarMethods } from "./sidebar";
import type { tabsMethods } from "./tabs";
import type { webMethods } from "./web";
import type { vaultClearMethods } from "./vault-clear";
import type { widgetMethods } from "./widget";
import type { drawerSplitMethods } from "./drawer-split";
import type { phoneRowMenuMethods } from "./phone-row-menu";
import type { widgetTabletMethods } from "./widget-tablet";

// 플러그인 인스턴스의 모양: Obsidian 플러그인 + 기능별 메서드 묶음 + 상태.
// 메서드는 각 파일의 묶음 객체에 있고 main.ts 가 prototype 에 붙인다 (메서드의 this 가 이 모양이다)
type CoreMethods = typeof coreMethods;
type EventsMethods = typeof eventsMethods;
type EventsPressMethods = typeof eventsPressMethods;
type EventsMenusMethods = typeof eventsMenusMethods;
type PressMethods = typeof pressMethods;
type KanbanMethods = typeof kanbanMethods;
type MenusMethods = typeof menusMethods;
type MorphMethods = typeof morphMethods;
type FoldersMethods = typeof foldersMethods;
type SidebarMethods = typeof sidebarMethods;
type TabsMethods = typeof tabsMethods;
type WebMethods = typeof webMethods;
type VaultClearMethods = typeof vaultClearMethods;
type WidgetMethods = typeof widgetMethods;
type DrawerSplitMethods = typeof drawerSplitMethods;
type PhoneRowMenuMethods = typeof phoneRowMenuMethods;
type WidgetTabletMethods = typeof widgetTabletMethods;

export interface GlassShelfPlugin
  extends Plugin,
    CoreMethods,
    EventsMethods,
    EventsPressMethods,
    EventsMenusMethods,
    PressMethods,
    KanbanMethods,
    MenusMethods,
    MorphMethods,
    FoldersMethods,
    SidebarMethods,
    TabsMethods,
    WebMethods,
    VaultClearMethods,
    WidgetMethods,
    DrawerSplitMethods,
    PhoneRowMenuMethods,
    WidgetTabletMethods {
  settings: Settings;
  acrylicPrev: string | null;
  acrylicThemeOff: (() => void) | null;
  translucentObs: MutationObserver | null;
  holesOff: (() => void) | null;
  folderLine: string;
  addrWired: WeakSet<HTMLElement>;
  bareWatched: WeakSet<HTMLElement>;
  core: Component | null;
  coreKeys: Set<string>;
  coreQueue: Promise<void>;
  ddWatch: WeakMap<Node, MutationObserver>;
  docs: Set<Document>;
  fcAll: boolean;
  fcFrame: number;
  fcWatched: WeakSet<HTMLElement>;
  glyphUrls: Map<string, Map<string, string>> | null;
  glyphDocs: WeakMap<Document, string>;
  foldWatched: WeakSet<HTMLElement>;
  frame: number;
  // 테마와 함께 시작한 때 (시작 직후 미룰 일, STARTUP_QUIET_MS)
  coreStartAt: number;
  // 좌우 패널이 여닫히는 동안(이 때까지)은 화면 새로 맞추기를 미룬다 (requestRefresh)
  panelBusyUntil: number;
  panelBusyTimer: number;
  webMiniTimer: number;
  // 꾹 누름 (events-press, press.ts holdable): 누르고 있는지, 이번 누름에 알린 누름 효과
  pressHolding: boolean;
  pressHoldItems: { a: Animation; span: [number, number]; resume: boolean; out?: { target: Element; frames: Keyframe[]; dur: number; stay: number; pseudo?: string } }[];
  kbWatched: WeakSet<HTMLElement>;
  lastShut: { key: HTMLElement; rect: DOMRect; t: number; ghost: HTMLElement } | null;
  markWatched: WeakMap<HTMLElement, MutationObserver>;
  menuButtons: Set<string>;
  miniWired: WeakSet<HTMLElement>;
  observers: (MutationObserver | ResizeObserver)[];
  bmWatched?: WeakSet<HTMLElement>;
  // 지금 누름에 줄인 효과를 쓸지 (설정 컴팩트 모드, pressFx 가 누를 때마다 정한다)
  pressClick?: boolean;
  // 마지막으로 마우스를 올린 링크 (링크 미리보기 팝오버의 화살표가 가리킬 곳)
  lastHoverLink?: { el: HTMLElement; t: number } | null;
  // 마지막으로 누른 칸반 카드 버튼·날짜 (칸반 날짜 고르기 팝오버의 화살표가 가리킬 곳)
  lastKbAnchor?: { el: HTMLElement; t: number } | null;
  pendingRelease: Set<() => void>;
  refractor: Refractor;
  saveTimer: number;
  applyWait?: Promise<void> | null; // 다음 프레임에 설정을 적용할 차례 (applySoon)
  segWatched: WeakSet<HTMLElement>;
  rowMenu?: object | null; // 휴대폰 파일 탐색기에서 꾹 눌러 연 메뉴 (phone-row-menu.ts)
  shared: Settings;
  stripeBars: WeakMap<HTMLElement, HTMLElement>;
  tabsWatched: WeakSet<HTMLElement>;
  titleWatched: WeakSet<HTMLElement>;
  toggleLabels: Set<string>;
  unloaded: boolean;
  webCard: WebCard | null;
  webTintPoll: number;
  wgToolbarRo: ResizeObserver | null;
  wgAllFull: boolean;
  nnWasShown: boolean;
  wgDragWired: boolean;
  wgDragging: boolean;
  scObs: MutationObserver | null;
  nnBg: NnBg | null;
  nnBgAt: number;
  wvMouse: WeakSet<HTMLElement>;
  wvNavWired: WeakSet<HTMLElement>;
  wvWired: WeakSet<HTMLElement>;
}
