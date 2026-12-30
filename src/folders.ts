import type { Palette, RawSettings } from "./settings";
import { Notice, TFolder, Platform, FileView, getIcon } from "obsidian";
import type { View, WorkspaceLeaf } from "obsidian";
import { tr, INJECTED, els, isEl, laidOut, unscaled } from "./util";
import { resolveRgb, folderIconUrl, FOLDER_PALETTE, hexToRgb, fileIconUrl, contrastFix } from "./color";
import { FolderColorModal } from "./folder-modal";
import { STRIPE_FOLLOW_MS, STARTUP_QUIET_MS } from "./constants";
import type { GlassShelfPlugin } from "./host";

// 편집창 탭 Iconic 기호와 탭 줄 판의 최소 대비 (WCAG 아이콘 기준 3:1). 못 미치면 기호 명도를 옮긴다 (사용자 요청)
const TAB_ICON_CONTRAST = 3;
// Notebook Navigator 설정 파일을 다시 확인하는 간격(ms). 그 플러그인에서 색을 바꾸면 이만큼 뒤 다음 갱신 때 반영된다
const NN_BG_CHECK_MS = 2000;

// Notebook Navigator(사용자 설치)의 색: 폴더 경로별 배경색(colors)·글자색(text), 문서 경로별 배경색(fileColors)·글자색(fileText),
// 하위 폴더가 물려받는지, 읽은 파일 시각
export interface NnBg { colors: Record<string, string>; text: Record<string, string>; fileColors: Record<string, string>; fileText: Record<string, string>; inherit: boolean; mtime: number }

// 보기 이름을 CSS 변수 이름에 쓸 수 있게 (영문 소문자·숫자·- 만)
const glyphKey = (type: string) => type.toLowerCase().replace(/[^a-z0-9-]/g, "_");

// 문서 종류 기호 색: 색 없는 폴더는 반투명 검정, 색 지정 폴더는 그 색을 어둡게 한 색 (사용자 요청: 반투명만으로는 폴더 색으로 안 보였다)
const GLYPH_INK = "rgb(0 0 0 / 0.4)";
const glyphInk = (rgb: number[]) => `rgb(${rgb.map((v) => Math.round(v * 0.72)).join(" ")} / 0.92)`;
const glyphUrl = (body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='-0.3 -0.3 14.6 17.6'>${body}</svg>`)}")`;
// 테마의 기본 기호(theme.css --lg-glyph-*)와 같은 그림. 색 지정 폴더 안에서 그 색으로 다시 그린다
const GLYPH_FALLBACK: Record<string, (ink: string) => string> = {
  base: (c) => `<rect x='2.8' y='7.3' width='8.4' height='6.9' rx='1.3' fill='none' stroke='${c}' stroke-width='1.3'/><path d='M2.8 10.1h8.4M6.3 10.1v4.1' fill='none' stroke='${c}' stroke-width='1.3' stroke-linecap='round'/>`,
  canvas: (c) => [[2.8, 7.3, 3.5, 6.9], [7.7, 7.3, 3.5, 2.8], [7.7, 11.5, 3.5, 2.7]].map(([x, y, w, h]) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='0.9' fill='none' stroke='${c}' stroke-width='1.3'/>`).join(""),
  kanban: (c) => [[2.6, 7.2], [5.75, 4.6], [8.9, 5.9]].map(([x, h]) => `<rect x='${x}' y='7.2' width='2.5' height='${h}' rx='0.8' fill='${c}'/>`).join(""),
  draw: (c) => `<path d='M3.4 14l.6-2.6 5.6-5.6 2 2-5.6 5.6z M8.3 7.1l2 2' fill='none' stroke='${c}' stroke-width='1.3' stroke-linejoin='round' stroke-linecap='round'/>`,
};

export const foldersMethods = {
  // 폴더 기호 색 (CSS: --lg-folder-icon). 파랑은 테마의 기호를 그대로 쓴다.
  // 그 밖의 색은 테마 파랑 폴더와 같은 짜임으로 다시 그린다: 앞판 아래 = 고른 색, 앞판 위 = 흰색 22%, 뒤판 = 검정 15%, 빛 선 = 흰색 55%
  applyFolderColor(this: GlassShelfPlugin, doc: Document) {
    const b = doc.body;
    if (!b) return;
    const s = this.settings;
    // Obsidian 기호(선 하나)는 그림 대신 색만 쓴다 (CSS: --lg-folder-tint)
    if (s.folderColor === "accent" || s.folderColor === "custom") b.setCssProps({ "--lg-folder-tint": s.folderColor === "accent" ? "var(--interactive-accent)" : s.folderColorCustom });
    else b.style.removeProperty("--lg-folder-tint");
    if (s.folderColor !== "accent" && s.folderColor !== "custom") return b.style.removeProperty("--lg-folder-icon");
    const rgb = resolveRgb(doc, s.folderColor === "accent" ? "var(--interactive-accent)" : s.folderColorCustom);
    if (!rgb) return b.style.removeProperty("--lg-folder-icon");
    b.style.setProperty("--lg-folder-icon", folderIconUrl(rgb));
  },

  // ---------- 폴더 색 ----------
  // 색은 폴더 이름 기준: 공유 설정(data.json)의 folderColorsByName { 폴더 이름: "#hex" }. 이름이 같은 폴더는 어디에 있든
  // (최상위 포함) 같은 색이고, 같은 이름으로 새로 만든 폴더도 바로 그 색이 된다 (사용자 요청. PARA 범주마다 같은 분야 폴더가 생긴다).
  // 예전 경로 기준(folderColors)은 한 번 이름 기준으로 옮긴다.
  // 파일 탐색기의 색 지정 폴더(.nav-folder)에 lg-fc 클래스와 변수(--lg-fc 색, --lg-folder-icon 그 색 기호)를 붙이면
  // 하위 폴더는 변수를 물려받아 같은 색이 된다 (하위에 따로 지정한 색이 있으면 그 색). 글자·화살표·세로줄은 CSS(styles.css)가 칠한다.
  // :has() 로 경로를 찾지 않으려고 플러그인이 요소에 직접 붙인다 (넓은 범위 :has 는 끌기 렉)
  async setupFolderColors(this: GlassShelfPlugin, raw: RawSettings) {
    if (!raw.folderColorsByName || typeof raw.folderColorsByName !== "object") {
      const byPath: Record<string, string> | null = raw.folderColors && typeof raw.folderColors === "object" ? raw.folderColors : null;
      const byName: Record<string, string> = {};
      for (const [path, hex] of Object.entries(byPath || {})) if (hexToRgb(hex)) byName[path.split("/").pop() || path] = hex;
      this.shared.folderColorsByName = byName;
      delete this.shared.folderColors;
      await this.saveData(this.shared);
    }

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFolder) || file.isRoot()) return;
        menu.addItem((item) => item.setTitle(tr("폴더 색", "Folder color")).setIcon("palette").onClick(() => this.pickFolderColor(file)));
      })
    );
    // 폴더 이름을 바꾸면: 옛 이름을 쓰는 폴더가 더는 없으면 색을 새 이름으로 옮긴다 (새 이름에 이미 색이 있으면 그 색을 둔다).
    // 같은 이름 폴더가 남아 있으면 옛 이름의 색은 그대로 두고, 바뀐 폴더는 새 이름의 색(없으면 기본)을 따른다.
    // 옮기기만 하면(이름 그대로) 할 일이 없다. 지운 폴더의 이름은 같은 이름이 하나도 안 남았을 때 색을 지운다
    const nameUsed = (name: string) => this.app.vault.getAllFolders().some((f) => f.name === name);
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFolder)) return;
        const map = this.shared.folderColorsByName;
        const oldName = oldPath.split("/").pop();
        if (oldName === file.name || !map[oldName] || nameUsed(oldName)) return;
        if (!map[file.name]) map[file.name] = map[oldName];
        delete map[oldName];
        void this.saveFolderColors();
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (!(file instanceof TFolder)) return;
        const map = this.shared.folderColorsByName;
        if (!map[file.name] || nameUsed(file.name)) return;
        delete map[file.name];
        void this.saveFolderColors();
      })
    );
    this.app.workspace.onLayoutReady(() => this.requestFolderColors());
  },

  async saveFolderColors(this: GlassShelfPlugin) {
    await this.saveData(this.shared);
    this.requestFolderColors(true);
    // 편집창 탭 기호 색(tabFolderColor)도 다시
    this.requestRefresh();
  },

  // 문서가 든 폴더의 색: 가장 가까운 색 지정 폴더(이름 기준)의 색. 파일 탐색기에서 하위 폴더·문서가 물려받는 색과 같다. 없으면 빈 문자열
  folderColorOf(this: GlassShelfPlugin, path: string): string {
    const map = (this.shared && this.shared.folderColorsByName) || {};
    const parts = path.split("/");
    parts.pop();
    for (let i = parts.length - 1; i >= 0; i--) if (map[parts[i]]) return map[parts[i]];
    return "";
  },

  // 폴더 색 탭 줄의 색: 문서가 든 폴더의 색 그대로 (사용자 요청: 바탕색을 섞지 않는다). 사이드바에 Notebook Navigator 가 보이면
  // 그 플러그인에서 정한 폴더 배경색을 쓴다 (사용자 요청). 끄거나 휴대폰이거나 색이 없으면 빈 문자열
  folderTintOf(this: GlassShelfPlugin, view: View | null): string {
    if (!this.settings.folderTint || Platform.isPhone || !(view instanceof FileView) || !view.file) return "";
    const path = view.file.path;
    if (this.nnShown()) {
      const nn = this.nnBg;
      return nn ? nn.fileColors[path] || this.nnColorOf(nn.colors, path) : "";
    }
    return this.folderColorOf(path);
  },

  // 폴더 색 탭 줄의 알약 색: Notebook Navigator 가 보이고 그 플러그인에서 폴더 글자색(색상)을 정했으면 그 색 (사용자 요청).
  // 배경색·글자색 모두 문서에 따로 정한 색이 폴더 색보다 앞선다 (사용자 요청)
  // 알약은 이 색을 기준으로 칠하고, 유리판은 배경색(folderTintOf)을 따른다. 없으면 빈 문자열
  folderPillOf(this: GlassShelfPlugin, view: View | null): string {
    if (!this.settings.folderTint || Platform.isPhone || !(view instanceof FileView) || !view.file || !this.nnShown()) return "";
    const nn = this.nnBg;
    return nn ? nn.fileText[view.file.path] || this.nnColorOf(nn.text, view.file.path) : "";
  },

  // 사이드바에 Notebook Navigator 가 보이는지. 보이면 그 플러그인의 폴더 색을 읽어 둔다(loadNnBg)
  nnShown(this: GlassShelfPlugin): boolean {
    // 고른 탭인지로 본다: 화면에 보이는지로 보면 위젯 넘기기 동안 잠깐 다시 보이는 옛 보기도 보이는 것으로 쳐, 다른 탭으로 옮겨도
    // 툴바 색이 그대로였다가 탭을 한 번 더 눌러야 바뀌었다 (사용자 지적)
    const shown = this.app.workspace
      .getLeavesOfType("notebook-navigator")
      .some((l) => !!l.tabHeaderEl && l.tabHeaderEl.classList.contains("is-active") && l.view.containerEl.closest(".is-sidedock-collapsed") === null && l.view.containerEl.isConnected);
    if (shown) this.loadNnBg();
    return shown;
  },

  // Notebook Navigator 경로별 색에서 문서가 든 폴더의 색: 가장 가까운 폴더부터, 물려받기를 끈 경우 바로 위 폴더만
  nnColorOf(this: GlassShelfPlugin, map: Record<string, string>, path: string): string {
    const parts = path.split("/");
    parts.pop();
    for (let i = parts.length; i > 0; i--) {
      const hex = map[parts.slice(0, i).join("/")];
      if (hex) return hex;
      if (this.nnBg && !this.nnBg.inherit) break;
    }
    return "";
  },

  // Notebook Navigator 설정 파일(data.json)에서 폴더 배경색을 읽어 둔다. 파일이 바뀌었을 때만 다시 읽고, 읽으면 탭 줄을 다시 칠한다
  loadNnBg(this: GlassShelfPlugin) {
    const now = Date.now();
    if (now - (this.nnBgAt || 0) < NN_BG_CHECK_MS) return;
    this.nnBgAt = now;
    const adapter = this.app.vault.adapter;
    const file = `${this.app.vault.configDir}/plugins/notebook-navigator/data.json`;
    void (async () => {
      try {
        const st = await adapter.stat(file);
        if (!st || (this.nnBg && this.nnBg.mtime === st.mtime)) return;
        type NnData = { folderBackgroundColors?: Record<string, string>; folderColors?: Record<string, string>; fileBackgroundColors?: Record<string, string>; fileColors?: Record<string, string>; inheritFolderColors?: boolean };
        const d = JSON.parse(await adapter.read(file)) as NnData;
        this.nnBg = {
          colors: d.folderBackgroundColors || {},
          text: d.folderColors || {},
          fileColors: d.fileBackgroundColors || {},
          fileText: d.fileColors || {},
          inherit: d.inheritFolderColors !== false,
          mtime: st.mtime,
        };
        if (!this.unloaded) this.requestRefresh();
      } catch {
        /* 읽을 수 없으면 색을 쓰지 않는다 */
      }
    })();
  },

  // 편집창 탭·문서 제목의 기호(Iconic 플러그인이 넣은 것)도 파일 탐색기처럼 폴더 색을 물려받는다 (사용자 요청). 탭과 보기 칸에 .lg-tab-fc 와 --lg-tab-fc 를 단다.
  // Iconic 에서 색을 고르면 기호에 직접 칠해져 그 색이 우선이다
  tabFolderColor(this: GlassShelfPlugin, leaf: WorkspaceLeaf) {
    const head = leaf.tabHeaderEl;
    if (!head) return;
    const v = leaf.view;
    // 재시작 직후 뒤에 있는 탭은 아직 불러오지 않은 보기(DeferredView)라 문서가 없다: 탭 상태의 경로를 읽는다.
    // 문서만 보면 색을 지워, 재시작하면 탭 기호 색이 빠졌다가 탭을 눌러야 돌아왔다 (사용자 지적)
    let path = v instanceof FileView && v.file ? v.file.path : "";
    if (!path) {
      const st = leaf.getViewState();
      const f = st && st.state ? (st.state as { file?: unknown }).file : null;
      if (typeof f === "string") path = f;
    }
    const hex = path ? this.folderColorOf(path) : "";
    // 보기 칸에도 단다: Iconic 은 문서 제목(인라인 제목) 앞에도 같은 기호를 둔다
    for (const el of [head, v && v.containerEl]) {
      if (!el) continue;
      el.classList.toggle("lg-tab-fc", !!hex);
      if (hex) {
        if (el.style.getPropertyValue("--lg-tab-fc") !== hex) el.style.setProperty("--lg-tab-fc", hex);
      } else el.style.removeProperty("--lg-tab-fc");
    }
    this.tabIconFix(head);
  },

  // 편집창 탭의 Iconic 기호가 폴더 색을 물려받아 탭 줄 판과 색이 비슷하면(대비 TAB_ICON_CONTRAST 미만) 색상·채도는 두고 명도만 옮긴 색을
  // --lg-tab-ic 로 단다 (사용자 요청: 그림자·바탕 사각형 대신, 어느 판 색·모드에서도). 판은 칠한 탭 줄이면 그 색, 아니면 편집창 바탕색.
  // Iconic 에서 직접 고른 색(기호에 바로 칠한 색)은 건드리지 않는다
  tabIconFix(this: GlassShelfPlugin, head: HTMLElement) {
    const fc = head.style.getPropertyValue("--lg-tab-fc");
    const icon = head.querySelector<HTMLElement>(".workspace-tab-header-inner-icon.iconic-icon");
    const tabs = head.closest<HTMLElement>(".workspace-tabs");
    let fix: string | null = null;
    if (fc && icon && tabs && tabs.closest(".mod-root")) {
      const doc = head.ownerDocument;
      const tint = tabs.classList.contains("lg-web-tinted") ? tabs.style.getPropertyValue("--lg-web-tint") : "";
      const fg = resolveRgb(doc, fc);
      const bg = resolveRgb(doc, tint || "var(--background-primary)");
      if (fg && bg) fix = contrastFix(fg, bg, TAB_ICON_CONTRAST);
    }
    if (fix) {
      if (head.style.getPropertyValue("--lg-tab-ic") !== fix) head.style.setProperty("--lg-tab-ic", fix);
    } else head.style.removeProperty("--lg-tab-ic");
  },

  // 색 고르기: 그 이름에 색을 정한다 (같은 이름 폴더 모두)
  pickFolderColor(this: GlassShelfPlugin, folder: TFolder) {
    const map = this.shared.folderColorsByName;
    new FolderColorModal(this.app, folder, map[folder.name], (hex) => {
      if (hex) map[folder.name] = hex;
      else delete map[folder.name];
      const n = this.app.vault.getAllFolders().filter((f) => f.name === folder.name).length;
      if (n > 1) new Notice(tr(`'${folder.name}' 이름의 폴더 ${n}개에 ${hex ? "색을 적용했습니다." : "지정한 색을 지웠습니다."}`, `${hex ? "Applied the color to" : "Cleared the color of"} ${n} folders named '${folder.name}'.`));
      void this.saveFolderColors();
    }, this.folderPalette()).open();
  },

  // 색 고르기 창의 팔레트: 설정에서 고친 것(공유 data.json 의 folderPalette [[이름, "#hex"], …]), 없으면 기본(FOLDER_PALETTE)
  folderPalette(this: GlassShelfPlugin): Palette {
    const p = this.shared && this.shared.folderPalette;
    return Array.isArray(p) ? p : FOLDER_PALETTE;
  },

  // 아직 폴더 색·줄무늬 감시를 달지 않은 파일 탐색기 목록이 있는지
  hasNewExplorer(this: GlassShelfPlugin) {
    if (!this.fcWatched) return true;
    for (const doc of this.docs) {
      for (const list of doc.querySelectorAll<HTMLElement>('.workspace-leaf-content[data-type="file-explorer"] .nav-files-container:not(.lg-lift-shell)')) if (!this.fcWatched.has(list)) return true;
    }
    return false;
  },

  // 이 이름을 쓰는 폴더 수
  folderCount(this: GlassShelfPlugin, name: string) {
    return this.app.vault.getAllFolders().filter((f) => f.name === name).length;
  },

  // 폴더가 새로 그려질 때(펼치기·새 폴더) 다시 칠한다. 파일 탐색기 목록마다 한 번 감시를 단다
  requestFolderColors(this: GlassShelfPlugin, all?: boolean) {
    if (this.unloaded) return;
    if (all) this.fcAll = true;
    if (this.fcFrame) return;
    this.fcFrame = window.requestAnimationFrame(() => {
      this.fcFrame = 0;
      const full = !!this.fcAll;
      this.fcAll = false;
      this.applyFolderColors(full);
    });
  },

  // Iconic 플러그인(사용자 설치)이 기호를 넣은 줄에 lg-iconic 을 단다. Iconic 은 줄 바로 아래의 .tree-item-icon(폴더는 Obsidian 펼침 화살표,
  // 문서는 새로 만든 칸)에 기호를 넣고 iconic-icon 을 붙인다. 테마는 이 표시로 문서 줄의 종이 아이콘을 빼고 Iconic 기호를 폴더 화살표처럼
  // 폴더 색으로 칠한다 (사용자 요청). 요소는 옮기지 않는다: Iconic 이 다시 그릴 때 그 자리에서 찾는다. :has() 대신 표시를 단다(목록 렉)
  markIconicRow(this: GlassShelfPlugin, icon: Element) {
    const row = icon.parentElement;
    if (!row || !row.classList.contains("tree-item-self")) return;
    const on = icon.classList.contains("iconic-icon");
    if (row.classList.contains("lg-iconic") !== on) row.classList.toggle("lg-iconic", on);
  },

  markIconic(this: GlassShelfPlugin, records: MutationRecord[]) {
    for (const r of records) {
      const t = r.target as Element;
      if (r.type === "attributes") {
        if (t.classList && t.classList.contains("tree-item-icon")) this.markIconicRow(t);
        continue;
      }
      for (const nd of els(r.addedNodes).filter(isEl)) {
        if (nd.classList.contains("tree-item-icon")) this.markIconicRow(nd);
        else nd.querySelectorAll(".tree-item-self > .tree-item-icon").forEach((ic) => this.markIconicRow(ic));
      }
      // 칸이 빠지면(Iconic 이 문서 기호를 지움) 표시도 뗀다
      if (els(r.removedNodes).some((nd) => isEl(nd) && nd.classList.contains("tree-item-icon")) && t.classList && t.classList.contains("lg-iconic")) t.classList.remove("lg-iconic");
    }
  },

  applyFolderColors(this: GlassShelfPlugin, full: boolean) {
    const map = (this.shared && this.shared.folderColorsByName) || {};
    if (!this.fcWatched) {
      this.fcWatched = new WeakSet();
      this.register(() => {
        for (const doc of this.docs) doc.querySelectorAll<HTMLElement>(".nav-folder.lg-fc").forEach((f) => delete f.dataset.lgFc);
      });
    }
    for (const doc of this.docs) {
      for (const list of doc.querySelectorAll<HTMLElement>('.workspace-leaf-content[data-type="file-explorer"] .nav-files-container:not(.lg-lift-shell)')) {
        if (!this.fcWatched.has(list)) {
          this.fcWatched.add(list);
          const win = doc.defaultView || window;
          const obs = new win.MutationObserver((records) => {
            this.markIconic(records);
            for (const r of records) {
              // 줄무늬 층 안의 변화(막대 더하기·빼기)는 무시한다
              if ((r.target as Element).closest && (r.target as Element).closest<HTMLElement>(".lg-stripes")) continue;
              if (r.type === "childList") {
                if (els(r.addedNodes).concat(els(r.removedNodes)).every((nd) => nd.classList && nd.classList.contains("lg-stripes"))) continue;
                // 줄이 생기고 사라지는 것만으로는 따라가지 않는다: 탐색기는 스크롤할 때도 보이는 줄만 다시 그려, 스크롤마다 0.4초씩
                // 매 프레임 모든 줄을 다시 쟀다 (검토 지적). 폴더 여닫기 애니메이션은 아래 접힘(is-collapsed) 변화가 따라가고, 여기는 한 번 맞춘다
                return this.requestFolderColors();
              }
              // 줄의 선택·끌기 상태가 바뀌면 그 줄의 줄무늬 막대를 숨기거나 보인다
              if ((r.target as HTMLElement).classList.contains("tree-item-self")) this.stripeUnder(list);
              const now = (r.target as HTMLElement).classList.contains("is-collapsed");
              const was = (r.oldValue || "").split(/\s+/).includes("is-collapsed");
              if (now !== was) {
                this.followStripes(list);
                return this.requestFolderColors();
              }
            }
          });
          obs.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
          list.querySelectorAll<HTMLElement>(".tree-item-self > .tree-item-icon").forEach((ic) => this.markIconicRow(ic));
          // 호버는 클래스가 바뀌지 않아 커서가 줄을 오갈 때 다시 본다
          const hover = () => this.stripeUnder(list);
          list.addEventListener("pointerover", hover, { passive: true });
          list.addEventListener("pointerleave", hover, { passive: true });
          this.register(() => {
            list.removeEventListener("pointerover", hover);
            list.removeEventListener("pointerleave", hover);
          });
          this.observers.push(obs);
          // 패널 폭이 바뀌면 줄무늬 막대 폭도 다시 맞춘다
          const ro = new win.ResizeObserver(() => this.requestFolderColors());
          ro.observe(list);
          this.observers.push(ro);
        }
        for (const title of list.querySelectorAll<HTMLElement>(".nav-folder-title[data-path]")) {
          const f = title.parentElement;
          if (!f) continue;
          const hex = map[title.dataset.path.split("/").pop()];
          const was = f.dataset.lgFc || "";
          if ((hex || "") === was && !full) continue;
          if (hex) {
            const rgb = hexToRgb(hex);
            f.dataset.lgFc = hex;
            f.classList.add("lg-fc");
            f.style.setProperty("--lg-fc", hex);
            if (rgb) {
              f.style.setProperty("--lg-folder-icon", folderIconUrl(rgb));
              f.style.setProperty("--lg-file-icon", fileIconUrl(rgb));
              // 안의 문서 종류 기호도 폴더 색으로 (기본 기호 + 배운 보기 아이콘)
              f.setCssProps(this.glyphProps(glyphInk(rgb)));
            }
          } else if (was) {
            delete f.dataset.lgFc;
            f.classList.remove("lg-fc");
            f.style.removeProperty("--lg-fc");
            f.style.removeProperty("--lg-folder-icon");
            f.style.removeProperty("--lg-file-icon");
            for (const p of [...f.style].filter((n) => n.startsWith("--lg-glyph-"))) f.style.removeProperty(p);
          }
        }
        this.applyGlyphs(doc, list);
        this.stripesSoon(list);
      }
    }
  },

  // 파일 탐색기 줄무늬 (사용자 요청, macOS Finder 목록 보기 참고): 한 줄 건너 한 줄에 흰 줄 (CSS: .lg-stripes, 줄 곡률 그대로).
  // 줄 자체 배경으로 칠하면 들여쓰기 세로선을 덮어서, 목록 맨 뒤 층(.lg-stripes, z-index -1)에 막대를 따로 그린다.
  // 몇째 줄인지는 Finder 처럼 보이는 줄의 순서로 센다: 처음 그려진 줄의 번호만 위치(목록 위 여백을 뺀 거리 / 줄 높이)로 정하고
  // (Obsidian 은 보이는 부분만 그린다), 그다음은 DOM 순서대로 하나씩 더한다. 예전엔 줄마다 위치로 셌는데, 열고 닫는
  // 애니메이션 중에 움직이는 줄은 위치가 줄 높이의 배수가 아니라 줄무늬가 켜졌다 꺼졌다 깜빡였다(사용자 지적).
  // 막대는 줄마다 하나씩 붙여 두고(stripeBars) 그 줄을 따라 움직인다. 열리고 닫히는 폴더 안쪽 줄은 그 폴더의 보이는 영역으로 자른다.
  // 폭은 목록 안쪽 폭에서 맨 위 단계 줄의 좌우 여백을 뺀 값 (스크롤바가 생겨도 무늬 폭이 줄 폭을 따라 들쭉날쭉하지 않게).
  // 설정에서 끄면(fileStripes) 층을 비운다
  // 문서 종류 기호 (사용자 요청): 문서마다 어느 보기가 여는지 알아내 그 보기의 아이콘을 종이 기호 안에 그린다 (테마 .lg-glyph).
  // 종류는 Obsidian 의 확장자 → 보기 목록으로 알고, md 문서는 '<보기 이름>-plugin' 속성으로 안다 (Kanban 의 kanban-plugin 처럼 플러그인들이 쓰는 관례).
  // 아이콘은 그 보기가 열릴 때 배운 것(learnViewIcons)을 쓴다. 아직 모르는 종류는 data-lg-type 만 달아 테마의 기본 기호(베이스·캔버스·칸반·Excalidraw)가 대신한다
  applyGlyphs(this: GlassShelfPlugin, doc: Document, list: HTMLElement) {
    const reg = (this.app as unknown as { viewRegistry?: { typeByExtension?: Record<string, string>; viewByType?: Record<string, unknown> } }).viewRegistry;
    const byExt = (reg && reg.typeByExtension) || {};
    const byType = (reg && reg.viewByType) || {};
    const urls = this.glyphUrlMap();
    this.glyphBodyVars(doc, urls);
    for (const title of list.querySelectorAll<HTMLElement>(".nav-file-title[data-path]")) {
      const path = title.dataset.path;
      const dot = path.lastIndexOf(".");
      let type = dot > path.lastIndexOf("/") ? byExt[path.slice(dot + 1).toLowerCase()] : undefined;
      if (type === "markdown") {
        type = undefined;
        const fm = this.app.metadataCache.getCache(path)?.frontmatter;
        if (fm) {
          for (const key of Object.keys(fm)) {
            const t = key.endsWith("-plugin") ? key.slice(0, -7) : "";
            if (t && t !== "markdown" && t in byType) {
              type = t;
              break;
            }
          }
        }
      }
      // 같은 값은 다시 쓰지 않는다: 목록이 스크롤될 때마다(줄이 바뀔 때마다) 보이는 줄 전부를 다시 도는데,
      // 속성·인라인 스타일을 같은 값으로 다시 쓰면 그 줄의 스타일이 더러워져 다음 읽기에서 다시 계산했다
      if (type) {
        if (title.dataset.lgType !== type) title.dataset.lgType = type;
      } else if (title.dataset.lgType) delete title.dataset.lgType;
      const has = !!type && urls.has(type);
      title.classList.toggle("lg-glyph", has);
      const glyph = has ? `var(--lg-glyph-v-${glyphKey(type)})` : "";
      if (title.style.getPropertyValue("--lg-glyph") !== glyph) {
        if (glyph) title.style.setProperty("--lg-glyph", glyph);
        else title.style.removeProperty("--lg-glyph");
      }
    }
  },

  // 배운 아이콘마다 종이 안에 그릴 그림(data URL). 아이콘은 Obsidian 아이콘(getIcon)을 받아 반투명 검정으로 칠한다:
  // 폴더 색으로 물든 종이 위에서는 그 색의 진한 쪽으로 보인다 (사용자 요청)
  glyphUrlMap(this: GlassShelfPlugin, ink = GLYPH_INK): Map<string, string> {
    if (!this.glyphUrls) this.glyphUrls = new Map();
    const have = this.glyphUrls.get(ink);
    if (have) return have;
    const map = new Map<string, string>();
    for (const [type, name] of Object.entries(this.settings.viewIcons || {})) {
      const svg = getIcon(name);
      if (!svg) continue;
      const inner = svg.innerHTML.replace(/currentColor/g, ink);
      // 아이콘의 자기 좌표(viewBox)를 그대로 쓴다: 플러그인 아이콘은 24 가 아닐 수 있다(Excalidraw 는 100). 예전엔 늘 24 로 잘라
      // 아이콘 한쪽 귀퉁이만 보였다 (사용자 지적). 선으로 그린 아이콘(Lucide 처럼 stroke 가 있는 것)은 선 굵기를 좌표에 맞춰 늘리고,
      // 채워 그린 아이콘은 선 없이 채움색으로 칠한다
      const vb = svg.getAttribute("viewBox") || "0 0 24 24";
      const vw = parseFloat(vb.split(/[\s,]+/)[2]) || 24;
      const stroked = svg.hasAttribute("stroke");
      const paint = stroked
        ? `fill='none' stroke='${ink}' stroke-width='${+((2.6 * vw) / 24).toFixed(2)}' stroke-linecap='round' stroke-linejoin='round'`
        : `fill='${ink}'`;
      map.set(type, glyphUrl(`<svg x='2.5' y='6.6' width='9' height='9' viewBox='${vb}' ${paint}>${inner}</svg>`));
    }
    this.glyphUrls.set(ink, map);
    return map;
  },

  // 색 지정 폴더에 다는 기호 변수: 그 색으로 그린 기본 기호(--lg-glyph-*)와 배운 보기 아이콘(--lg-glyph-v-*)
  glyphProps(this: GlassShelfPlugin, ink: string): Record<string, string> {
    const props: Record<string, string> = {};
    for (const [name, draw] of Object.entries(GLYPH_FALLBACK)) props[`--lg-glyph-${name}`] = glyphUrl(draw(ink));
    for (const [type, url] of this.glyphUrlMap(ink)) props[`--lg-glyph-v-${glyphKey(type)}`] = url;
    return props;
  },

  // 문서(창)마다 body 에 종류별 그림 변수를 단다. 바뀐 게 없으면 다시 달지 않는다 (줄이 바뀔 때마다 불린다)
  glyphBodyVars(this: GlassShelfPlugin, doc: Document, urls: Map<string, string>) {
    if (!this.glyphDocs) this.glyphDocs = new WeakMap();
    const sig = [...urls.keys()].join(",");
    if (!doc.body || this.glyphDocs.get(doc) === sig) return;
    this.glyphDocs.set(doc, sig);
    const props: Record<string, string> = {};
    for (const [type, url] of urls) props[`--lg-glyph-v-${glyphKey(type)}`] = url;
    doc.body.setCssProps(props);
  },

  // 열린 보기의 아이콘을 배운다: 문서를 여는 보기(마크다운 제외)의 아이콘 이름을 기억해 두고, 바뀌면 기호를 다시 그린다.
  // 문서를 여는 보기만 친다: 그 확장자를 맡은 보기이거나, md 문서의 '<보기 이름>-plugin' 속성이 가리키는 보기.
  // 개요·백링크처럼 문서에 딸린 옆 패널 보기도 FileView 라 예전엔 같이 배웠다 (측정). 그런 것은 지운다
  learnViewIcons(this: GlassShelfPlugin) {
    const known = this.settings.viewIcons || {};
    const next = { ...known };
    const reg = (this.app as unknown as { viewRegistry?: { typeByExtension?: Record<string, string> } }).viewRegistry;
    const byExt = (reg && reg.typeByExtension) || {};
    let changed = false;
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!(v instanceof FileView) || !v.file) return;
      const type = v.getViewType();
      if (type === "markdown") return;
      const ext = v.file.extension.toLowerCase();
      const fm = ext === "md" ? this.app.metadataCache.getFileCache(v.file)?.frontmatter : undefined;
      const opens = byExt[ext] === type || (!!fm && `${type}-plugin` in fm);
      if (!opens) {
        if (type in next) {
          delete next[type];
          changed = true;
        }
        return;
      }
      const icon = v.getIcon();
      if (!icon || next[type] === icon) return;
      next[type] = icon;
      changed = true;
    });
    if (!changed) return;
    this.settings.viewIcons = next;
    this.glyphUrls = null;
    void this.saveSettings();
    this.requestFolderColors(true);
  },

  applyStripes(this: GlassShelfPlugin, list: HTMLElement) {
    // 숨은 목록(다른 탭을 보는 동안)은 재지 않는다: 줄이 하나도 안 잡혀 막대를 다 지웠다가, 다시 보일 때(위젯 카드 넘기기 첫 프레임) 줄무늬 없이 나타났다
    if (this.settings.fileStripes && !Platform.isMobile && !laidOut(list)) return;
    // 줄 자리는 rowExtent 가 잰 것을 그대로 쓴다 (줄마다 두 번 재던 것을 한 번으로. 스크롤 중 보이는 줄이 바뀔 때마다 돈다)
    const m = this.rowExtent(list);
    let layer = list.querySelector<HTMLElement>(":scope > .lg-stripes");
    // 모바일에서는 줄무늬를 쓰지 않는다 (사용자 요청, 설정에서도 숨긴다)
    if (!this.settings.fileStripes || Platform.isMobile) {
      if (layer) layer.remove();
      list.classList.remove("lg-has-stripes");
      return;
    }
    if (!layer) {
      layer = createDiv({ cls: ["lg-stripes", INJECTED] });
      list.appendChild(layer); // 맨 끝에 둔다: Obsidian 가상 스크롤이 쓰는 첫 자식을 건드리지 않게
    }
    list.classList.add("lg-has-stripes");
    if (!this.stripeBars) this.stripeBars = new WeakMap();
    const rows = m.rows, rects = m.rects, lr = m.lr;
    const scrolled = list.scrollTop;
    const top = (rc: DOMRect) => rc.top - lr.top + scrolled;
    let step = list.lgStripeStep || 0;
    if (!step) {
      step = Infinity;
      for (let i = 1; i < rects.length; i++) {
        const d = rects[i].top - rects[i - 1].top;
        if (d > 4 && d < step) step = d;
      }
      if (!isFinite(step)) step = (rows[0] && rows[0].offsetHeight) || 28;
      else list.lgStripeStep = step;
    }
    const pad = parseFloat(getComputedStyle(list).paddingTop) || 0;
    const left = `${m.gl + list.scrollLeft}px`;
    const width = `${list.clientWidth - m.gl}px`;
    const k0 = rows.length ? Math.round((top(rects[0]) - pad) / step) : 0;
    // 폭: 왼쪽은 목록 왼쪽 끝에서 알약 간격(--lg-gap)만큼 띄운 자리(줄 하이라이트와 같은 자리), 오른쪽은 목록 안쪽 끝(스크롤바 칸 왼쪽 끝)까지.
    // 막대와의 거리가 막대 둘레 테두리(창 가장자리와의 거리와 같다)가 된다 (사용자 요청)
    // 왼쪽 끝은 줄마다 같다: 반복문 밖에서 한 번만 읽는다 (막대를 쓰는 사이에 스타일을 읽으면 줄마다 다시 계산했다, 검토 지적)
    // 자리는 모두 먼저 재고 막대는 그다음에 쓴다: 번갈아 하면 막대마다 배치를 다시 계산했다 (폴더를 여닫는 동안 매 프레임)
    const ends = new Map<Element, number>(); // 하위 목록마다 보이는 아래 끝 (형제 줄이 같은 것을 쓴다)
    const endOf = (c: Element) => {
      let v = ends.get(c);
      if (v === undefined) ends.set(c, (v = lr.top + (c.getBoundingClientRect().bottom - lr.top) * m.k));
      return v;
    };
    const put: { r: HTMLElement; top: string; height: string }[] = [];
    rows.forEach((r, i) => {
      if ((k0 + i) % 2 !== 1) return;
      const rc = rects[i];
      // 열리고 닫히는 폴더 안쪽: 감싼 하위 목록들의 보이는 아래 끝으로 자른다
      let bottom = rc.bottom;
      for (let c = r.parentElement && r.parentElement.closest<HTMLElement>(".tree-item-children"); c && list.contains(c); c = c.parentElement && c.parentElement.closest<HTMLElement>(".tree-item-children")) {
        bottom = Math.min(bottom, endOf(c));
      }
      const h = bottom - rc.top;
      if (h > 0.5) put.push({ r, top: `${top(rc)}px`, height: `${h}px` });
    });
    const keep = new Set();
    for (const { r, ...at } of put) {
      let bar = this.stripeBars.get(r);
      if (!bar || bar.parentElement !== layer) {
        bar = layer.createDiv("lg-stripe-bar");
        this.stripeBars.set(r, bar);
      }
      keep.add(bar);
      // 왼쪽은 목록 왼쪽 끝에서 알약 간격(--lg-gap)만큼 (줄 하이라이트와 같은 자리, 사용자 요청)
      bar.setCssStyles({ ...at, left, width });
    }
    for (const bar of els(layer.children)) if (!keep.has(bar)) bar.remove();
    this.stripeUnder(list);
  },

  // 하이라이트(호버·선택·끌기)가 깔린 줄의 줄무늬 막대를 숨긴다 (CSS: .lg-stripe-bar.lg-stripe-hide, 사용자 요청).
  // 하이라이트가 반투명이라 줄무늬 위에서만 옅어 보였다
  stripeUnder(this: GlassShelfPlugin, list: HTMLElement) {
    if (!this.stripeBars) return;
    for (const r of list.querySelectorAll<HTMLElement>(".tree-item-self")) {
      const bar = this.stripeBars.get(r);
      if (!bar || !bar.isConnected) continue;
      const on = r.matches(".is-active, .is-selected, .is-being-dragged-over, .is-being-dragged, .is-clickable:hover");
      if (bar.classList.contains("lg-stripe-hide") !== on) bar.classList.toggle("lg-stripe-hide", on);
    }
  },

  // 줄 하이라이트(CSS: 파일 탐색기 .tree-item-self::before)를 줄무늬와 같은 폭으로: 왼쪽은 목록 왼쪽 끝에서 알약 간격(--lg-gap),
  // 오른쪽은 목록 안쪽 끝(스크롤바 칸 왼쪽 끝)까지. 맨 위 단계 줄(가장 넓은 줄)로 잰다 (사용자 요청)
  // 보이는 줄과 그 자리를 돌려준다 (applyStripes 가 같은 측정을 쓴다)
  // 폴더 색을 칠한 뒤 줄무늬·줄 하이라이트 폭을 맞춘다. 시작한 뒤 STARTUP_QUIET_MS 동안은 쉬는 틈에: 줄 자리를 재느라 화면 전체 스타일을
  // 한 번 더 계산했다 (사용자 결정, 재시작 측정: 약 66ms). 그동안 줄무늬·줄 하이라이트 폭이 잠깐 늦게 맞는다
  stripesSoon(this: GlassShelfPlugin, list: HTMLElement) {
    if (window.performance.now() >= (this.coreStartAt || 0) + STARTUP_QUIET_MS) return this.applyStripes(list);
    if (list.lgStripeIdle) return;
    const win = list.ownerDocument.defaultView || window;
    const run = () => {
      list.lgStripeIdle = false;
      if (!this.unloaded && list.isConnected) this.applyStripes(list);
    };
    list.lgStripeIdle = true;
    if (win.requestIdleCallback) win.requestIdleCallback(run, { timeout: 500 });
    else win.setTimeout(run, 50);
  },

  rowExtent(this: GlassShelfPlugin, list: HTMLElement): { rows: HTMLElement[]; rects: DOMRect[]; lr: DOMRect; gl: number; k: number } {
    const lr = list.getBoundingClientRect();
    const gl = this.rowGapLeft(list);
    // 목록이 크기 변형 안에 있으면(위젯 카드 넘기기의 작은 카드) 화면 자리는 줄어 있다. 배치 크기 / 화면 크기로 되돌려 잰다
    // (사용자 지적: 넘기는 동안 그려진 줄무늬가 어긋났다가 끝나고 다시 맞았다)
    const k = lr.width > 0.5 && list.offsetWidth ? list.offsetWidth / lr.width : 1;
    const un = (rc: DOMRect) => (Math.abs(k - 1) < 0.001 ? rc : new DOMRect(lr.left + (rc.left - lr.left) * k, lr.top + (rc.top - lr.top) * k, rc.width * k, rc.height * k));
    // 줄마다 왼쪽 끝이 1px 씩 다를 수 있어, 왼쪽 늘림은 줄마다 정한다 (보이는 줄만. 새로 그려지는 줄은 감시가 다시 부른다)
    let wide: DOMRect | null = null;
    const rows: HTMLElement[] = [];
    const rects: DOMRect[] = [];
    // 읽기(자리)를 먼저 모두 하고 쓰기(--lg-row-ext-l)는 그다음에: 번갈아 하면 줄마다 스타일을 다시 계산한다
    for (const r of list.querySelectorAll<HTMLElement>(".tree-item-self")) {
      let rc = un(r.getBoundingClientRect());
      if (!rc.width) continue;
      // 모바일에서 누르는 동안 커진 줄(테마)은 원래 크기로 되돌려 잰다
      if (Platform.isMobile && rc.width > r.offsetWidth + 0.6) rc = unscaled(rc, parseFloat(getComputedStyle(r).scale) || 1);
      rows.push(r);
      rects.push(rc);
      if (!wide || rc.width > wide.width) wide = rc;
    }
    const inner = list.clientLeft + list.clientWidth;
    rows.forEach((r, i) => {
      const l = `${Math.round((rects[i].left - lr.left - gl) * 10) / 10}px`;
      if (r.style.getPropertyValue("--lg-row-ext-l") !== l) r.style.setProperty("--lg-row-ext-l", l);
    });
    const out = { rows, rects, lr, gl, k };
    if (!wide) return out;
    // 모바일은 스크롤바가 자리를 차지하지 않아 목록 안쪽 끝이 패널 끝이다. 왼쪽처럼 알약 간격만큼 띄운다 (사용자 요청, 태블릿)
    const right = Math.max(0, lr.left + inner - wide.right - (Platform.isMobile ? gl : 0));
    const rr = `${Math.round(right * 10) / 10}px`;
    if (list.style.getPropertyValue("--lg-row-ext-r") !== rr) list.style.setProperty("--lg-row-ext-r", rr);
    return out;
  },

  // 줄무늬·줄 하이라이트의 왼쪽 끝: 목록 왼쪽 끝에서 알약 간격(--lg-gap) (사용자 요청)
  rowGapLeft(this: GlassShelfPlugin, list: HTMLElement) {
    return parseFloat(getComputedStyle(list).getPropertyValue("--lg-gap")) || 10;
  },

  // 폴더를 열고 닫으면 Obsidian 애니메이션(약 0.2초) 동안 줄이 움직이므로, 그동안 매 프레임 막대를 줄 위치에 다시 맞춘다
  followStripes(this: GlassShelfPlugin, list: HTMLElement) {
    // 줄무늬를 그리지 않으면(모바일·설정에서 끔) 따라갈 막대가 없다. 매 프레임 줄마다 위치를 재던 것을 건너뛴다
    // (휴대폰에서 서랍을 열 때마다 목록이 다시 그려져 0.2초 동안 돌았다, 프로파일로 확인). 줄 하이라이트 폭은 폴더 색 갱신이 한 번 맞춘다
    if (!this.settings.fileStripes || Platform.isMobile) return;
    const win = list.ownerDocument.defaultView || window;
    list.lgStripeUntil = win.performance.now() + STRIPE_FOLLOW_MS;
    if (list.lgStripeLoop) return;
    const step = () => {
      if (!list.isConnected) return (list.lgStripeLoop = 0);
      this.applyStripes(list);
      if (win.performance.now() < list.lgStripeUntil) list.lgStripeLoop = win.requestAnimationFrame(step);
      else list.lgStripeLoop = 0;
    };
    list.lgStripeLoop = win.requestAnimationFrame(step);
  },

  // 파일 탐색기 줄 높이를 다시 재게 한다: 탐색기는 보이는 줄만 그리고 나머지는 처음 잰 줄 높이로 자리를 잡는데,
  // 줄 간격을 바꿔도 예전 높이를 그대로 써서 스크롤할 때 화면과 스크롤바가 한쪽으로 튀었다 (사용자 지적, 앱을 다시 켜면 괜찮았다).
  // 탐색기가 폭이 바뀔 때 스스로 부르는 다시 재기(invalidateAll)를 부른다. 새 간격이 그려진 뒤에 한다
  remeasureExplorers(this: GlassShelfPlugin) {
    window.requestAnimationFrame(() => {
      this.app.workspace.getLeavesOfType("file-explorer").forEach((leaf) => {
        const scroll = leaf.view && leaf.view.tree && leaf.view.tree.infinityScroll;
        if (scroll && typeof scroll.invalidateAll === "function") scroll.invalidateAll();
      });
    });
  },
};