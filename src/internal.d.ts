// 공개 API 에 없지만 플러그인이 읽는 Obsidian 내부 값과, 플러그인이 요소·보기에 붙여 두는 상태(lg 로 시작)의 타입.
// 내부 값은 읽기만 한다(가로채거나 바꾸지 않는다). Obsidian 이 바꾸면 여기와 쓰는 곳을 같이 고친다
import type { EventRef, Menu, TFile, View, WorkspaceLeaf } from "obsidian";
import type { RefractLook } from "./refract";

// 웹 뷰어 안의 Electron <webview> 요소에서 쓰는 것
export interface WebviewTag extends HTMLElement {
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  isLoading(): boolean;
  getWebContentsId(): number;
  reload(): void;
}

// Electron remote 에서 쓰는 것 (웹 화면 주 프레임에 스크립트 넣기, webEarly)
export interface ElectronRemote {
  nativeTheme?: { themeSource: "system" | "light" | "dark" };
  getCurrentWindow?(): { getBackgroundColor(): string; setBackgroundColor(color: string): void; setBackgroundMaterial?(material: "auto" | "none" | "mica" | "acrylic" | "tabbed"): void; setVibrancy?(type: string | null): void };
  webContents: { fromId(id: number): { mainFrame?: { executeJavaScript(code: string): Promise<unknown> } } | null };
}

// 화면 위 상자 (모핑 애니메이션의 시작·끝)
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  radius?: number;
}

// 마지막으로 누른 곳 (메뉴가 어디서 열렸는지 setupMenu 가 본다)
export interface PressInfo {
  x: number;
  y: number;
  t: number;
  target: EventTarget | null;
}

// 플러그인이 요소·보기에 붙여 두는 상태
export interface LgState {
  // 탭 줄
  lgBalanceObs?: ResizeObserver | null;
  lgBalanceAt?: number;
  lgFitW?: number;
  lgActRoom?: number;
  // 탭 줄 폭이 바뀐 뒤 버튼 수를 다시 정하기까지 기다리는 타이머 (balanceTabs)
  lgFitTimer?: number;
  lgVaultObs?: MutationObserver;
  lgNnAnim?: Animation;
  // 위젯 탭 전환 (widget.ts)
  lgWgLeaf?: WorkspaceLeaf | null;
  lgWgEnd?: (() => void) | null;
  // 화살표로 옮긴 방향(1 다음, -1 이전): 끝에서 한 바퀴 돌 때도 누른 방향으로 넘긴다 (widgetStep → widgetSync)
  lgWgDir?: number;
  // 탭 줄을 접는 움직임 (다시 펼치면 멈춘다)
  lgWgCloseAnims?: Animation[] | null;
  // 조절 표시·펼친 탭 줄에서 휠로 넘기기: 모은 휠 양, 연달아 돌리는 동안 더 넘길 칸 수, 멈춤을 기다리는 타이머 (widgetWheel)
  lgWgWheel?: { acc: number; pending: number; timer: number };
  lgWgCloseTimer?: number;
  lgWgWired?: boolean;
  // 위젯 묶음 높이 감시 (낮은 틀 widgetTitle)
  lgWgRo?: ResizeObserver;
  // Sidebar Columns 접힌 칸을 펼치는 우리 버튼이 맡은 칸 (sidebar.ts scFoldSync)
  lgScFor?: HTMLElement;
  // 태블릿 서랍 아래 칸 감시를 단 서랍 (drawer-split.ts)
  lgDsplitWired?: boolean;
  // 태블릿 위젯 (widget-tablet.ts): 감시를 단 서랍, 좌우로 밀어 넘긴 방향
  lgDwgWired?: boolean;
  lgDwgDir?: number;
  // 태블릿 위젯 휠 넘기기: 모은 휠 양, 멈춤을 기다리는 타이머
  lgDwgWheel?: { acc: number; pending: number; timer: number };
  lgBandObs?: MutationObserver;
  lgMiniHold?: number;
  lgMiniLeaf?: WorkspaceLeaf;
  lgMiniReset?: boolean;
  lgView?: View | null;
  lgSlabView?: View | null;
  lgWebTab?: { leaf: WorkspaceLeaf; view: View; moved: { node: HTMLElement; parent: HTMLElement | null; next: Node | null; holder: HTMLElement }[]; hostEl: HTMLElement; pathHostEl: HTMLElement | null; off: () => void } | null;
  lgWebUrl?: { label: HTMLElement; set: () => void; off: () => void } | null;
  lgMoved?: { node: HTMLElement; parent: HTMLElement | null; next: Node | null; holder: HTMLElement }[] | null;
  // 탭 줄 축소 (편집창 스크롤 칸, 웹 뷰어 보기)
  lgMiniY?: number;
  lgMiniDir?: number;
  lgMiniFrom?: number;
  lgMiniBusy?: boolean;
  lgMiniSkip?: boolean;
  lgMini?: boolean;
  // 웹 뷰어 보기
  lgInset?: number | null;
  lgInjectTimer?: number;
  lgInjectTries?: number;
  lgTint?: string | null;
  lgTintBusy?: boolean;
  // 패널 머리 줄 (넓게 모드)
  lgSrc?: HTMLElement;
  lgArrowRo?: ResizeObserver | null;
  lgArrowSvg?: SVGSVGElement;
  lgArrowHi?: SVGSVGElement;
  lgHiRo?: ResizeObserver | null;
  lgArrowAt?: { ax: number; down: boolean } | null;
  lgHome?: HTMLElement | null;
  lgArrowMo?: MutationObserver | null;
  lgSearchRo?: ResizeObserver;
  lgIcon?: string;
  lgClickAt?: number; // 넓게 모드 버튼을 마지막으로 누른 시각 (눌러 켠 검색 칸에만 포커스)
  lgWasOpen?: boolean; // 플러그인 버튼을 누를 때 메뉴가 이미 열려 있었는지 (다시 누르면 닫기만)
  lgMeasured?: boolean;
  lgHide?: Animation | null; // 모핑한 버튼을 숨긴 애니메이션 (메뉴가 닫힐 때 취소)
  // 넓게 모드 검색 중: 넓어진 버튼, 옮겨 온 검색 칸, 원래 머리 줄, 검색 칸 감시
  lgSearchIn?: { p: HTMLElement; sc: HTMLElement; head: HTMLElement | null; mo: MutationObserver } | null;
  lgCollapseEnd?: (() => void) | null;
  lgFoldSeen?: boolean;
  lgFoldTimer?: number;
  lgNavObs?: MutationObserver | null;
  lgNavRoot?: HTMLElement;
  lgNavTimer?: number;
  lgNavKey?: string;
  lgNavLeaf?: WorkspaceLeaf;
  lgNavSnap?: boolean;
  lgNoneTimer?: number;
  lgPillAnim?: Animation | null;
  lgPillEnter?: boolean;
  lgUnpinTimer?: number;
  lgIdx?: number;
  // 메뉴
  lgBorn?: number;
  lgKey?: HTMLElement;
  lgMoveFrom?: DOMRect;
  lgSoft?: boolean; // 마우스로 끌면 말랑하게 늘어나게 해 두었는지
  lgOrigin?: { x: number; y: number }; // 닫힐 때 줄어들 화면 좌표
  lgParent?: HTMLElement; // 부모 메뉴
  lgReady?: boolean; // 준비가 끝나 닫힘 애니메이션을 해도 되는지
  lgReplaced?: boolean;
  lgRow?: HTMLElement; // 강조한 속성 칸
  lgSnap?: boolean;
  lgPickIdx?: number;
  lgSkipClick?: boolean;
  // 누름 효과·굴절
  lgFade?: Animation[];
  lgGlassAnim?: Animation | null; // 모핑한 알약 버튼의 유리 층을 좌우로 줄이고 늘이는 애니메이션
  lgLens?: { place: () => void; off?: () => void } | null;
  // 검색창 누름 효과 진행 정보 (제안 목록이 같은 시점부터 따라 한다)
  lgPress?: { t: number; k: number; opt: { duration: number; easing: string } };
  // 검색 제안 목록을 검색창 자리에 다시 놓는다 (attachSearchSuggest). 검색창이 움직이는 동안(위젯 카드 넘기기) 따라 부른다
  lgSuggPlace?: (() => void) | null;
  lgRefract?: { strength: number; chroma: boolean; w?: number; h?: number; outward: boolean; look?: RefractLook };
  lgRfTimer?: number; // 크기가 바뀐 뒤 굴절 필터를 다시 굽는 타이머
  // 굴절을 멈춘 동안 크기가 바뀌어 풀 때 다시 재야 함 (Refractor.setPaused)
  lgRfStale?: boolean;
  lgTaskAnims?: Animation[] | null;
  lgTaskDone?: boolean; // 이번 클릭에 체크 애니메이션을 이미 재생했는지
  lgWcSizes?: { W: number; H: number; w: number; h: number };
  // 아이콘 버튼 호버 유리 요소 두 개 (번갈아 쓴다, hoverGlassInto)
  lgHoverPool?: HTMLElement[];
  lgGlassMo?: MutationObserver | null;
  // 칸반
  lgKbForm?: boolean;
  // 모핑 정보: 돌진 방향, 줄어들 점, 모핑한 버튼
  lgMorph?: { ux: number; uy: number; dot: Box; src?: HTMLElement; anchor?: "left" | "right" } | null;
  lgLift?: ((ghost?: HTMLElement) => void) | null; // 닫힐 때 떠오른 줄(또는 어두워진 부모 메뉴)을 되돌린다 (phone-row-menu.ts)
  // 스크롤 중 표시
  lgScrollAt?: number; // 마지막 스크롤 시각. 0.9초 뒤 스크롤바를 숨긴다 (lgScrollTimer)
  lgScrollTimer?: number | null;
  // 폴더 줄무늬
  lgStripeLoop?: number;
  lgStripeStep?: number;
  // 시작 직후 줄무늬를 쉬는 틈에 맞추려고 기다리는 중 (stripesSoon)
  lgStripeIdle?: boolean;
  lgStripeUntil?: number;
}

declare global {
  interface EventTarget extends LgState {
    // 비어 있으면 상위 타입과 같다는 린트 경고를 피한다 (쓰지 않는다)
    lgNever?: never;
  }
  interface Window {
    // Obsidian 데스크톱이 창에 두는 require (모바일에는 없다)
    require?: (id: "electron") => { remote?: ElectronRemote };
  }
}

declare module "obsidian" {
  interface App {
    setting: { open(): void; close(): void; openTabById(id: string): void; containerEl?: HTMLElement; popout?: { win?: Window } | null };
    customCss: { theme: string; enabledSnippets: Set<string> };
    isMobile: boolean;
    saveLocalStorage(key: string, value: unknown): void;
    loadLocalStorage(key: string): unknown;
  }
  interface View extends LgState {
    // 웹 뷰어 (코어 플러그인)
    webview?: WebviewTag;
    webviewMounted?: boolean;
    mode?: string;
    url?: string;
    addressBar?: { addrInputEl: HTMLInputElement };
    reloadButtonEl?: HTMLElement;
    toggleReaderMode?: () => void;
    modeButtonEl?: HTMLElement;
    headerEl?: HTMLElement;
    // 보기 머리 줄 (제목·더 보기 메뉴)
    titleEl?: HTMLElement;
    titleParentEl?: HTMLElement;
    titleContainerEl?: HTMLElement;
    moreOptionsButtonEl?: HTMLElement;
    onMoreOptions?: (e: { preventDefault(): void; target: HTMLElement }) => void;
    backButtonEl?: HTMLElement;
    forwardButtonEl?: HTMLElement;
    // 파일 탐색기 등
    tree?: { infinityScroll?: { invalidateAll?: () => void } };
    file?: TFile | null;
  }
  interface MarkdownView {
    onSwitchView?: (...args: unknown[]) => unknown;
  }
  interface WorkspaceLeaf {
    tabHeaderEl?: HTMLElement;
    onOpenMoreOptionsMenu?(el: HTMLElement): void;
    history?: { back(): void; forward(): void; backHistory?: unknown[]; forwardHistory?: unknown[] };
    containerEl: HTMLElement;
    parent: WorkspaceTabs | WorkspaceMobileDrawer | null;
  }
  interface Workspace {
    // 보기의 추가 옵션·탭 메뉴를 열 때 (공개 문서에는 없다)
    on(name: "leaf-menu", callback: (menu: Menu, leaf: WorkspaceLeaf) => unknown): EventRef;
  }
  interface WorkspaceItem {
    containerEl: HTMLElement;
    // 휴대폰 서랍: 추가 옵션에 항목이 있는 것을 확인한 보기 (phone-row-menu.ts phoneMoreSync)
    lgMoreView?: View | null;
  }
  interface WorkspaceTabs {
    tabsInnerEl?: HTMLElement;
    tabHeaderEls?: HTMLElement[];
    children: WorkspaceLeaf[];
  }
  interface WorkspaceMobileDrawer {
    tabsInnerEl?: HTMLElement;
  }
  interface MenuItem {
    setSubmenu(): Menu;
  }
  interface WorkspaceRibbon {
    items?: { id: string; icon: string; title: string; hidden?: boolean; callback: () => unknown; buttonEl?: HTMLElement }[];
  }
}
