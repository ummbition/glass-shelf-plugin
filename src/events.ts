import { Platform } from "obsidian";
import { INJECTED, els, isEl, tgPad } from "./util";
import { HOVER_GLASS, MAGNET_COMPACT, EASE, DRAG_SCROLL_ZONE, DRAG_SCROLL_MAX, TASK_PRESS_MS } from "./constants";
import { LENS_TOGGLE } from "./refract";
import type { GlassShelfPlugin } from "./host";

// 스크롤바 자리에 마우스를 이만큼(ms) 멈춰 두면 스크롤바를 보인다. 이만큼(px) 넘게 움직이면 다시 센다 (attachScrollWatch)
const SB_DWELL_MS = 350;
const SB_DWELL_MOVE = 8;

export const eventsMethods = {
  // 별도 창(설정·커뮤니티)의 창 제목을 왼쪽 요소 끝과 창 제어 알약 사이 가운데에 둔다
  placeTitle(this: GlassShelfPlugin, doc: Document) {
    try {
      const t = doc.querySelector<HTMLElement>(".titlebar-text");
      const ctr = doc.querySelector<HTMLElement>(".titlebar-button-container.mod-right");
      if (!t || !ctr) return;
      let leftEdge: number | null = null;
      const search = doc.querySelector<HTMLElement>(".mod-community-modal .community-modal-search");
      if (search) {
        const last = search.lastElementChild || search;
        leftEdge = last.getBoundingClientRect().right;
      } else {
        const side = doc.querySelector<HTMLElement>(".modal.mod-settings .vertical-tab-header");
        if (side) leftEdge = side.getBoundingClientRect().right;
      }
      if (leftEdge == null) {
        t.style.removeProperty("--lg-tt-s");
        t.style.removeProperty("--lg-tt-e");
        return;
      }
      const W = doc.documentElement.clientWidth;
      const sPx = `${Math.round(leftEdge + 12)}px`;
      const ePx = `${Math.round(W - ctr.getBoundingClientRect().left + 12)}px`;
      if (t.style.getPropertyValue("--lg-tt-s") !== sPx) t.style.setProperty("--lg-tt-s", sPx);
      if (t.style.getPropertyValue("--lg-tt-e") !== ePx) t.style.setProperty("--lg-tt-e", ePx);
    } catch {
      /* 창이 닫히는 중이면 무시 */
    }
  },

  // 한 창(document)에 호버 자석·스크롤바·토글 애니메이션을 붙인다
  // 끌기 중 자동 스크롤 (패널 목록). 테마는 목록을 떠 있는 탭 줄·보관함 줄 밑까지 늘려 두므로, 목록의 실제 위·아래 끝이
  // 그 줄들에 가려 Obsidian(브라우저)의 끝 근처 자동 스크롤이 걸리지 않았다. 보이는 위·아래 끝에서 DRAG_SCROLL_ZONE 안에 두면
  // 가까울수록 빠르게 스크롤한다
  attachDragScroll(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    let pos: { x: number; y: number } | null = null;
    let frame = 0;
    const visibleEdges = (sc: HTMLElement) => {
      const r = sc.getBoundingClientRect();
      let top = r.top;
      let bottom = r.bottom;
      const tabs = sc.closest<HTMLElement>(".workspace-tabs");
      const head = tabs && tabs.querySelector<HTMLElement>(":scope > .workspace-tab-header-container");
      if (head && head.getClientRects().length) top = Math.max(top, head.getBoundingClientRect().bottom);
      const split = sc.closest<HTMLElement>(".mod-left-split");
      const vault = split && split.querySelector<HTMLElement>(".workspace-sidedock-vault-profile");
      if (vault && vault.getClientRects().length) {
        const vr = vault.getBoundingClientRect();
        if (vr.top < bottom && vr.bottom > top) bottom = Math.min(bottom, vr.top);
      }
      return { top, bottom, left: r.left, right: r.right };
    };
    // 커서 아래의 패널 스크롤 영역
    const scrollerAt = (x: number, y: number) => {
      for (const sc of doc.querySelectorAll<HTMLElement>(":is(.mod-left-split, .mod-right-split) :is(.nav-files-container, .workspace-leaf-content > .view-content, .search-result-container)")) {
        if (!sc.getClientRects().length || sc.scrollHeight <= sc.clientHeight + 1) continue;
        const r = sc.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return sc;
      }
      return null;
    };
    const tick = () => {
      frame = 0;
      if (!pos) return;
      const sc = scrollerAt(pos.x, pos.y);
      if (!sc) return;
      const e = visibleEdges(sc);
      let v = 0;
      if (pos.y < e.top + DRAG_SCROLL_ZONE) v = -DRAG_SCROLL_MAX * Math.min(1, (e.top + DRAG_SCROLL_ZONE - pos.y) / DRAG_SCROLL_ZONE);
      else if (pos.y > e.bottom - DRAG_SCROLL_ZONE) v = DRAG_SCROLL_MAX * Math.min(1, (pos.y - (e.bottom - DRAG_SCROLL_ZONE)) / DRAG_SCROLL_ZONE);
      if (!v) return;
      const before = sc.scrollTop;
      sc.scrollTop += v;
      if (sc.scrollTop !== before) frame = win.requestAnimationFrame(tick);
    };
    this.registerDomEvent(doc, "dragover", (e) => {
      pos = { x: e.clientX, y: e.clientY };
      if (!frame) frame = win.requestAnimationFrame(tick);
    }, { passive: true });
    const end = () => {
      pos = null;
      if (frame) win.cancelAnimationFrame(frame);
      frame = 0;
    };
    this.registerDomEvent(doc, "dragend", end);
    this.registerDomEvent(doc, "drop", end);
    this.registerDomEvent(doc, "dragleave", (e) => {
      if (!e.relatedTarget) end(); // 창 밖으로
    });
  },

  attachDoc(this: GlassShelfPlugin, doc: Document) {
    if (this.unloaded) return;
    if (this.docs.has(doc)) return;
    this.docs.add(doc);
    try {
      this.attachDocInner(doc);
    } catch (err) {
      console.error("[glass-shelf] attach-fail", err);
    }
  },

  attachDocInner(this: GlassShelfPlugin, doc: Document) {
    const win = doc.defaultView || window;
    if (!Platform.isMobile) this.attachDragScroll(doc, win);
    this.applyBodyState(doc);
    this.attachModalWatch(doc, win);
    this.attachExplorerFocus(doc, win);
    this.attachScrollWatch(doc, win);
    this.attachStatusHeight(doc, win);
    this.attachWcHover(doc, win);
    this.attachMagnet(doc, win);
    this.attachPressFx(doc, win);
    this.attachKanbanEvents(doc, win);
    this.attachMenuEvents(doc, win);
    this.attachCanvasEvents(doc, win);
    this.attachTabUnlock(doc, win);
    this.attachHeadSearch(doc, win);
    this.attachGraphEvents(doc, win);
    this.attachToggleSlider(doc, win);
    this.attachPanelTabScroll(doc, win);
    this.attachTaskEvents(doc, win);
    this.attachTitleWatch(doc, win);
  },

  // 설정 창 등 창과 Bases 툴바 메뉴의 드롭다운 줄 표시
  attachModalWatch(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 설정 창 등 창(.modal-container)과 Bases 툴바 메뉴(뷰 설정 등)의 드롭다운 줄 표시 (markDropdownRows).
    // body 의 직속 자식만 보고, 창·메뉴가 붙으면 그 안을 지켜본다
    const watchModal = (m: HTMLElement) => {
      if (!m.classList || !(m.classList.contains("modal-container") || m.classList.contains("bases-toolbar-menu"))) return;
      if (!this.ddWatch) this.ddWatch = new WeakMap();
      if (this.ddWatch.has(m)) return;
      this.markDropdownRows(m);
      // 창 안이 여러 번 바뀌어도 한 프레임에 한 번만 다시 표시한다 (검토 지적: 바뀔 때마다 동기로 다시 훑었다)
      let pend = 0;
      const o = new win.MutationObserver(() => {
        if (pend) return;
        pend = win.requestAnimationFrame(() => {
          pend = 0;
          if (m.isConnected) this.markDropdownRows(m);
        });
      });
      o.observe(m, { childList: true, subtree: true });
      this.observers.push(o);
      this.ddWatch.set(m, o);
    };
    // 닫힌 창은 감시를 풀고 놓아준다: 목록에 남아 닫힌 창이 메모리에 쌓였다. 같은 요소가 다시 붙으면(Bases 메뉴) 위에서 새로 건다
    const unwatch = (m: Node) => {
      const o = this.ddWatch && this.ddWatch.get(m);
      if (!o || m.isConnected) return;
      o.disconnect();
      this.ddWatch.delete(m);
      this.observers = this.observers.filter((x) => x !== o);
    };
    els(doc.body.children).forEach(watchModal);
    const bodyObs = new win.MutationObserver((recs) => recs.forEach((r) => {
      r.addedNodes.forEach(watchModal);
      r.removedNodes.forEach(unwatch);
    }));
    bodyObs.observe(doc.body, { childList: true });
    this.observers.push(bodyObs);
  },

  // 마지막으로 누른 곳(파일 탐색기·좌우 패널) 표시
  attachExplorerFocus(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 파일 탐색기를 마지막으로 눌렀으면 body 에 lg-explorer-on 을 붙인다 (CSS: 선택한 문서가 강조색으로 빛난다).
    // 편집창이나 다른 패널을 누르면 뗀다. 메뉴·창(모달)·알림을 누를 때는 그대로 둔다 (우클릭 메뉴 등).
    // 모바일은 터치로 다른 곳을 눌러도 떼지 않는다: 늘 강조색 (사용자 요청)
    // 파일을 누르면 Obsidian 이 편집창을 활성 칸으로 바꾸므로 활성 칸(.mod-active)이 아니라 마지막으로 누른 곳을 본다
    if (Platform.isMobile) doc.body.classList.add("lg-explorer-on");
    this.registerDomEvent(
      doc,
      "pointerdown",
      (e) => {
        const t = e.target as HTMLElement;
        if (!isEl(t) || t.closest<HTMLElement>(".menu, .modal-container, .notice-container, .tooltip")) return;
        doc.body.classList.toggle("lg-explorer-on", (Platform.isMobile && e.pointerType === "touch") || !!t.closest<HTMLElement>('.workspace-leaf-content[data-type="file-explorer"]'));
        // 마지막으로 누른 좌우 패널에 lg-split-on (CSS: 목록 방식 탭 줄의 선택 탭이 그 패널을 눌렀을 때만 강조색, 아니면 회색. 사용자 요청)
        const sp = t.closest<HTMLElement>(".workspace-split.mod-sidedock");
        doc.querySelectorAll<HTMLElement>(".workspace-split.mod-sidedock").forEach((s) => s.classList.toggle("lg-split-on", s === sp));
      },
      true
    );
    this.register(() => {
      doc.body.classList.remove("lg-explorer-on");
      doc.querySelectorAll(".lg-split-on").forEach((s) => s.classList.remove("lg-split-on"));
    });
  },

  // 스크롤: 탭 줄 접기, 메뉴 밖 휠로 메뉴 닫기, 스크롤하는 동안만 스크롤바
  attachScrollWatch(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 편집창 스크롤로 탭 줄 접기·펴기 (데스크톱·태블릿)
    if (!Platform.isPhone) this.registerDomEvent(doc, "scroll", (e) => this.onMiniScroll(e.target), { capture: true, passive: true });

    // 메뉴를 연 채 메뉴 밖에서 휠을 굴리면 메뉴를 닫는다 (사용자 요청). Obsidian 은 메뉴 밖을 누를 때만 닫는다.
    // Esc 를 한 번 보내 Obsidian 이 스스로 닫게 한다. 여러 번 보내면 닫히는 애니메이션 중인 메뉴 때문에 남은 Esc 가
    // 뒤의 설정 창까지 닫는다. 메뉴 안의 휠(긴 메뉴 스크롤)은 그대로 둔다
    if (!Platform.isPhone)
      this.registerDomEvent(
        doc,
        "wheel",
        (e) => {
          const t = e.target;
          // 메뉴에서 연 고르기 창(Bases 그룹 기준·정렬의 속성 고르기 등, .suggestion-container)도 메뉴 안으로 본다:
          // 그 안에서 휠을 굴리면 메뉴를 닫아 목록이 스크롤되지 않았다 (사용자 지적)
          if (isEl(t) && t.closest(".menu, .suggestion-container")) return;
          if (doc.body.querySelector(":scope > .menu:not(.lg-menu-ghost)"))
            doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
        },
        { capture: true, passive: true }
      );
    // 스크롤하는 동안만 스크롤바를 보인다
    this.registerDomEvent(
      doc,
      "scroll",
      (e) => {
        const t = e.target;
        if (!isEl(t)) return;
        t.lgScrollAt = win.performance.now();
        if (t.lgScrollTimer) return;
        t.classList.add("lg-scrolling");
        const check = () => {
          const left = 900 - (win.performance.now() - t.lgScrollAt);
          if (left > 0) {
            t.lgScrollTimer = win.setTimeout(check, left);
          } else {
            t.lgScrollTimer = null;
            t.classList.remove("lg-scrolling");
          }
        };
        t.lgScrollTimer = win.setTimeout(check, 900);
      },
      { capture: true, passive: true }
    );
    // 스크롤바 자리에 마우스를 잠깐 멈춰 두어야 스크롤바를 보인다(CSS .lg-sb-hover). 지나가기만 하면 보이지 않는다
    // (사용자 요청: 오른쪽 위젯 조절 표시로 가는 길에 편집창 스크롤바가 나타났다 사라졌다). 누르면(막대 끌기) 바로 보인다
    if (!Platform.isMobile) {
      let el: HTMLElement | null = null;
      let timer = 0;
      let ax = 0;
      let ay = 0;
      const off = () => {
        win.clearTimeout(timer);
        timer = 0;
        if (el) el.classList.remove("lg-sb-hover");
        el = null;
      };
      // 마우스가 그 요소의 세로 스크롤바 자리 위인지 (스크롤할 게 있을 때만)
      const gutterOf = (e: PointerEvent): HTMLElement | null => {
        const t = e.target;
        if (!isEl(t) || t.scrollHeight <= t.clientHeight + 1) return null;
        const r = t.getBoundingClientRect();
        return e.clientX > r.left + t.clientLeft + t.clientWidth && e.clientX <= r.right ? t : null;
      };
      this.registerDomEvent(
        doc,
        "pointermove",
        (e: PointerEvent) => {
          const t = gutterOf(e);
          if (t !== el) {
            off();
            if (!t) return;
            el = t;
          }
          if (!el || el.classList.contains("lg-sb-hover")) return;
          // 멈춘 자리에서 SB_DWELL_MOVE 넘게 움직이면 다시 센다
          if (timer && Math.hypot(e.clientX - ax, e.clientY - ay) <= SB_DWELL_MOVE) return;
          ax = e.clientX;
          ay = e.clientY;
          win.clearTimeout(timer);
          const target = el;
          timer = win.setTimeout(() => {
            timer = 0;
            if (el === target) target.classList.add("lg-sb-hover");
          }, SB_DWELL_MS);
        },
        { passive: true }
      );
      this.registerDomEvent(doc, "pointerdown", (e: PointerEvent) => {
        const t = gutterOf(e);
        if (t) {
          if (t !== el) off();
          el = t;
          win.clearTimeout(timer);
          timer = 0;
          t.classList.add("lg-sb-hover");
        }
      }, { capture: true, passive: true });
      this.registerDomEvent(doc.documentElement, "mouseleave", off);
      this.register(() => {
        off();
        doc.querySelectorAll(".lg-sb-hover").forEach((x) => x.classList.remove("lg-sb-hover"));
      });
    }
  },

  // 상태 표시줄 높이를 body 에 알린다
  attachStatusHeight(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 상태 표시줄(오른쪽 아래에 떠 있는 동기화·백링크·글자 수 알약)이 창 아래에서 차지하는 높이를 body 에 알린다
    // (CSS: --lg-status-h, 오른쪽 패널의 그래프 설정 창이 그 밑으로 내려가지 않게). 비어 있으면 0
    if (!Platform.isMobile) {
      const sb = doc.querySelector<HTMLElement>(".status-bar");
      if (sb) {
        const syncStatus = () => {
          const r = sb.getBoundingClientRect();
          const h = r.height > 0 ? Math.max(0, doc.documentElement.clientHeight - r.top) : 0;
          doc.body.style.setProperty("--lg-status-h", `${Math.round(h)}px`);
        };
        const ro = new win.ResizeObserver(syncStatus);
        ro.observe(sb);
        ro.observe(doc.body);
        this.observers.push(ro);
        syncStatus();
      }
    }
  },

  // 창 제어 알약 호버
  attachWcHover(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 창 제어 알약 위에 커서가 있는 동안 body 에 lg-wc-hover 를 붙인다 (밑에 겹친 오른쪽 패널 토글을 꺼 두는 데 쓴다).
    // 알약에서 벗어난 뒤 0.15초 늦게 뗀다: 호버가 잠깐 끊겨도 밑 버튼이 커서를 가로채지 못하게 하는 여유다
    let wcTimer = 0;
    const inWc = (t: EventTarget | null) => t instanceof win.Element && !!t.closest<HTMLElement>(".titlebar-button-container.mod-right");
    this.registerDomEvent(doc, "pointerover", (e) => {
      if (!inWc(e.target)) return;
      win.clearTimeout(wcTimer);
      if (!doc.body.classList.contains("lg-wc-hover")) this.wcRefract(doc, true);
      doc.body.classList.add("lg-wc-hover");
    }, { passive: true });
    this.registerDomEvent(doc, "pointerout", (e) => {
      if (!inWc(e.target) || inWc(e.relatedTarget)) return;
      win.clearTimeout(wcTimer);
      wcTimer = win.setTimeout(() => {
        doc.body.classList.remove("lg-wc-hover");
        // 다 줄어든 뒤(테마 전환 260ms) 작은 크기 굴절로 바꾼다. 줄어드는 동안은 큰 지도를 그대로 둔다
        wcTimer = win.setTimeout(() => this.wcRefract(doc, false), 160);
      }, 150);
    }, { passive: true });
  },

  // 호버 유리 자석
  attachMagnet(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 호버 유리가 커서 쪽으로 끌려가게: 요소 중심에서 커서까지의 거리 일부를 넘겨준다.
    // 실제 움직임은 테마의 튕기는 곡선(transition)이 맡는다
    let magnetEl: HTMLElement | null = null;
    let magnetFrame: number | null = null;
    let lastMove: PointerEvent | null = null;
    // 버튼 자리는 올라갈 때 한 번 재 두고 커서가 움직이는 동안 다시 쓴다.
    // (움직일 때마다 재면 그때마다 브라우저가 밀린 스타일 계산을 먼저 치러야 한다)
    // 스크롤·창 크기 변화가 있거나 0.5초가 지나면 다시 잰다
    let magnetRect: { left: number; top: number; width: number; height: number; near?: boolean } | null = null;
    let magnetAt = 0;
    const dropRect = () => {
      magnetRect = null;
    };
    this.registerDomEvent(doc, "scroll", dropRect, { capture: true, passive: true });
    this.registerDomEvent(win, "resize", dropRect, { passive: true });
    // 창을 배율이 다른 모니터로 옮기거나 확대·축소하면 화면 한 픽셀 길이를 다시 준다 (배율이 바뀌면 resize 가 온다)
    this.registerDomEvent(win, "resize", () => this.applyDevicePx(doc), { passive: true });
    // 끌림 기준 자리. 넓어진 칸반·패널 검색 버튼은 왼쪽 돋보기 자리(정사각형)를 기준으로 끈다 (호버 유리도 그 자리에 뜬다, 테마).
    // 이때는 커서가 그 정사각형 안에 있을 때만 끌린다(near): 검색 칸 위에서도 끌리면 칸 전체를 기준으로 돋보기가 끌려갔다 (사용자 요청)
    const magnetBox = (el: HTMLElement): { left: number; top: number; width: number; height: number; near?: boolean } => {
      const q = el.getBoundingClientRect();
      if (!el.matches(".lg-kb-searching .lg-kb-search-btn, .lg-nav-search")) return q;
      return { left: q.left, top: q.top, width: q.height, height: q.height, near: true };
    };
    const resetMagnet = (el: HTMLElement) => {
      if (!el) return;
      el.style.removeProperty("--lg-mx");
      el.style.removeProperty("--lg-my");
      // 좌우 패널 투명 위 버튼은 호버 유리가 흐려지는 동안(테마 180ms)에도 굴절 필터를 남겨 둔다(테마: .lg-holes 의 호버 유리 필터는 늘 단다).
      // 벗어나는 순간 필터를 떼면 흐려지는 동안 잠깐 까맣게 보였다 (사용자 지적, 원인은 추정). 다시 올라오면 refractHover 가 새로 건다
      if (el.closest(".lg-holes")) win.setTimeout(() => el !== magnetEl && el.style.removeProperty("--lg-refract-h"), 260);
      else el.style.removeProperty("--lg-refract-h");
    };
    // 터치에서는 손가락을 떼면 pointermove 가 더 오지 않아 끌려간 자리에 멈춘다. 모바일에서는 달지 않는다 (사용자 요청)
    if (!Platform.isMobile) this.registerDomEvent(
      doc,
      "pointermove",
      (e) => {
        lastMove = e;
        if (magnetFrame) return;
        magnetFrame = win.requestAnimationFrame(() => {
          magnetFrame = null;
          const ev = lastMove;
          // 목록 방식 패널의 탭은 호버 유리 대신 평평한 회색이다
          const hit = isEl(ev.target) ? ev.target.closest<HTMLElement>(HOVER_GLASS) : null;
          const el = hit && hit.matches(".workspace-tab-header") && hit.closest(".lg-tab-list") ? null : hit;
          if (el !== magnetEl) {
            resetMagnet(magnetEl);
            magnetEl = el;
            magnetRect = null;
            if (el) {
              // 먼저 자리를 재고(읽기) 그다음 굴절을 건다(쓰기): 읽기·쓰기가 번갈지 않게
              magnetRect = magnetBox(el);
              magnetAt = win.performance.now();
              // 아이콘 버튼은 호버 유리 요소를 그 버튼에 넣는다 (굴절이 꺼져 있어도)
              this.hoverGlassInto(el);
              this.refractHover(el);
            }
          }
          if (!el) return;
          const now = win.performance.now();
          if (!magnetRect || now - magnetAt > 500) {
            magnetRect = magnetBox(el);
            magnetAt = now;
          }
          const r = magnetRect;
          const rx = (ev.clientX - (r.left + r.width / 2)) / (r.width / 2);
          const ry = (ev.clientY - (r.top + r.height / 2)) / (r.height / 2);
          const away = r.near && (Math.abs(rx) > 1 || Math.abs(ry) > 1);
          const nx = away ? 0 : Math.max(-1, Math.min(1, rx));
          const ny = away ? 0 : Math.max(-1, Math.min(1, ry));
          // 컴팩트 모드면 끌리는 거리를 MAGNET_COMPACT 배로 줄인다 (사용자 요청: 없애지 말고 덜 움직이게)
          const k = this.reduceMotion() ? MAGNET_COMPACT : 1;
          const mx = nx * Math.min(7, r.width * 0.12) * k;
          const my = ny * Math.min(4, r.height * 0.14) * k;
          el.style.setProperty("--lg-mx", `${mx.toFixed(1)}px`);
          el.style.setProperty("--lg-my", `${my.toFixed(1)}px`);
        });
      },
      { passive: true }
    );
    this.register(() => resetMagnet(magnetEl));
  },

  // 칸반: 목록 접기·펴기, 날짜 고르기가 가리킬 곳
  attachKanbanEvents(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 칸반 목록 접기·펴기 (테마 Kanban 연동)
    this.registerDomEvent(
      doc,
      "click",
      (e) => {
        if (!isEl(e.target)) return;
        const col = (e.target as HTMLElement).closest<HTMLElement>(".kanban-plugin__lane-collapse");
        if (col) this.animateLaneCollapse(col);
      },
      { capture: true }
    );
    // 칸반 날짜 고르기가 가리킬 곳: 카드의 ⋮ 버튼이나 날짜를 누르면 기억해 둔다
    this.registerDomEvent(
      doc,
      "pointerdown",
      (e) => {
        const t = e.target;
        if (!isEl(t)) return;
        const a = t.closest<HTMLElement>(".kanban-plugin__item-postfix-button, .kanban-plugin__item-metadata-date, .kanban-plugin__item-metadata-time");
        if (a) this.lastKbAnchor = { el: a, t: win.performance.now() };
      },
      { capture: true, passive: true }
    );
  },

  // 캔버스: 카드 추가 버튼 옮기기, 도구 막대 화살표
  attachCanvasEvents(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 캔버스 카드 추가 버튼을 오른쪽 묶음으로: 캔버스가 열리거나 화면이 다시 짜일 때
    if (!Platform.isPhone) {
      const cardsAll = () => this.app.workspace.getLeavesOfType("canvas").forEach((l) => this.canvasCards(l.view.containerEl));
      this.registerEvent(this.app.workspace.on("layout-change", cardsAll));
      this.registerEvent(this.app.workspace.on("active-leaf-change", () => win.requestAnimationFrame(cardsAll)));
      this.app.workspace.onLayoutReady(cardsAll);
      this.register(() =>
        doc.querySelectorAll<HTMLElement>(".lg-canvas-cards").forEach((c) => {
          c.classList.remove("lg-canvas-cards");
          if (c.lgHome && c.lgHome.isConnected) c.lgHome.appendChild(c);
        })
      );
    }
    // 캔버스 도구 막대·색 고르기: 캔버스 안에서 누름이 끝나면(카드 고름, 색상 버튼) 다음 그림에서 화살표를 붙인다
    if (!Platform.isPhone) {
      this.registerDomEvent(
        doc,
        "pointerup",
        (e) => {
          const t = e.target;
          const wrap = isEl(t) ? t.closest<HTMLElement>(".canvas-wrapper") : null;
          if (!wrap) return;
          win.requestAnimationFrame(() => win.requestAnimationFrame(() => this.canvasArrows(wrap)));
        },
        { capture: true, passive: true }
      );
    }
  },

  // 편집창 탭을 닫은 뒤 탭 폭 고정 풀기
  attachTabUnlock(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 편집창 탭을 마우스로 닫으면 Obsidian 은 커서가 탭 줄을 벗어날 때까지 탭 폭을 고정해 둔다(lockTabWidths).
    // 사용자 요청으로 닫은 뒤 바로 풀리게, 닫는 전환(240ms)이 끝나면 탭 줄에 mouseleave 를 보내 Obsidian 이 스스로 풀게 한다
    const unlockTabs = (e: MouseEvent) => {
      if (!isEl(e.target)) return;
      const close = (e.target as HTMLElement).closest<HTMLElement>(".mod-root .workspace-tab-header-inner-close-button");
      const middle = e.type === "auxclick" && e.button === 1 && (e.target as HTMLElement).closest<HTMLElement>(".mod-root .workspace-tab-header");
      if (!close && !middle) return;
      const bar = (close || middle).closest<HTMLElement>(".workspace-tab-header-container");
      if (!bar) return;
      // 닫는 탭이 줄어드는 동안 남은 탭이 같이 넓어지게 바로 푼다 (Obsidian 이 고정한 직후). 닫는 전환이 끝난 뒤 풀면
      // 닫힌 탭 폭만큼 탭 줄이 줄었다가 다시 늘어났다
      win.setTimeout(() => bar.isConnected && bar.dispatchEvent(new win.MouseEvent("mouseleave")), 0);
    };
    // 캡처 단계로 듣는다: Obsidian 의 닫기 버튼 처리가 이벤트 전파를 막으면 문서까지 올라오지 않는다
    this.registerDomEvent(doc, "click", unlockTabs, { capture: true, passive: true });
    this.registerDomEvent(doc, "auxclick", unlockTabs, { capture: true, passive: true });
  },

  // 패널 머리 줄 검색창 켜고 끄는 움직임
  attachHeadSearch(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 패널 머리 줄 검색창(개요·북마크 등)을 켜고 끌 때 (사용자 요청). 버튼을 누른 때만 움직인다(패널 탭 전환·앱 시작 때는 그대로).
    // 움직임은 편집창·패널 버튼이 나타나고 사라지는 것과 같은 결: 켜면 0.4배에서 살짝 넘치며 커지고(EASE.pop), 끄면 0.4배로 줄며 흐려진다(EASE.exit).
    // Obsidian 은 검색창을 바로 보이고 숨기므로, 그 아래 목록은 바뀌기 전 자리에서 새 자리로 미끄러지게 하고(FLIP),
    // 끌 때는 누르기 전(캡처 단계)에 검색창을 복사해 두었다가 그 복사본이 제자리에서 사라진다.
    // 바뀐 직후(그리기 전) 재려고 검색창의 style 변화를 MutationObserver 로 기다린다 (머리 줄 판정 lg-bare-head 가 먼저 돈다)
    this.registerDomEvent(
      doc,
      "click",
      (e) => {
        if (this.unloaded || doc.body.classList.contains("is-mobile") || !isEl(e.target)) return;
        const btn = (e.target as HTMLElement).closest<HTMLElement>(".nav-action-button");
        const leafEl = btn && btn.closest<HTMLElement>(".workspace-split:not(.mod-root) .workspace-leaf-content");
        const sc = leafEl && leafEl.querySelector<HTMLElement>(":scope > .nav-header > .search-input-container");
        if (!sc) return;
        const head = sc.parentElement;
        // 넓게 모드의 버튼은 원래 버튼을 대신 누르기 직전에 머리 줄을 보이지 않게 띄워 둔다(.lg-nav-proxy, clickOriginal).
        // 그 상태로 재면 검색창·목록 자리가 틀리므로(사라질 때 엉뚱한 곳으로 갔다, 사용자 지적) 잠시 풀고 잰다
        const proxy = head.classList.contains("lg-nav-proxy");
        if (proxy) head.classList.remove("lg-nav-proxy");
        const shown = !!sc.getClientRects().length;
        const below = this.headBelow(head);
        const lr = leafEl.getBoundingClientRect();
        const r = sc.getBoundingClientRect();
        let ghost: HTMLElement | null = null;
        if (shown) {
          ghost = sc.cloneNode(true) as HTMLElement;
          const input = sc.querySelector("input");
          const gInput = ghost.querySelector("input");
          if (input && gInput) gInput.value = input.value;
        }
        if (proxy) head.classList.add("lg-nav-proxy");
        const run = () => {
          if (this.unloaded || !leafEl.isConnected) return;
          const tabsEl = leafEl.closest<HTMLElement>(".workspace-tabs");
          if (tabsEl && this.navSearchSync(tabsEl)) return;
          const now = !!(sc.isConnected && sc.getClientRects().length);
          if (now === shown) return;
          if (!shown) return this.headSearchIn(sc, below);
          const opt = { duration: 130, easing: EASE.exit };
          this.headSlide(below, opt.duration);
          ghost.classList.add("lg-search-ghost", INJECTED);
          ghost.setCssProps({ "--lg-gx": `${r.left - lr.left}px`, "--lg-gy": `${r.top - lr.top}px`, "--lg-gw": `${r.width}px` });
          leafEl.appendChild(ghost);
          const anim = ghost.animate(
            [
              { transform: "scale(1)", opacity: 1 },
              { transform: "scale(0.4)", opacity: 0 },
            ],
            { ...opt, fill: "forwards" }
          );
          anim.onfinish = anim.oncancel = () => ghost.remove();
          win.setTimeout(() => ghost.remove(), 450);
        };
        const mo = new win.MutationObserver(() => {
          mo.disconnect();
          run();
        });
        mo.observe(sc, { attributes: true, attributeFilter: ["style", "class"] });
        win.setTimeout(() => mo.disconnect(), 300);
      },
      { capture: true, passive: true }
    );
  },

  // 그래프 설정 창 열기·닫기
  attachGraphEvents(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 그래프 설정 창 열기·닫기: Obsidian 이 바꾸기 전에(캡처 단계) 지금 모습을 떠 둔다.
    // 창이 퍼져 나오는 애니메이션은 테마(CSS)가 맡는다
    this.registerDomEvent(
      doc,
      "click",
      (e) => {
        if (!isEl(e.target)) return;
        const close = (e.target as HTMLElement).closest<HTMLElement>(".graph-controls-button.mod-close");
        if (close) return this.graphClose(close.closest<HTMLElement>(".graph-controls"));
        const open = (e.target as HTMLElement).closest<HTMLElement>(".graph-controls.is-close .graph-controls-button.mod-open");
        if (open) this.graphOpen(open.closest<HTMLElement>(".graph-controls"));
      },
      { capture: true }
    );
  },

  // 토글·슬라이더
  attachToggleSlider(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 토글: Obsidian 토글은 클릭 시 change, 키보드(스페이스·엔터) 시 keydown 으로 바뀐다.
    // 둘 다 문서까지 올라왔을 때는 이미 켜짐 상태가 바뀐 뒤라, 그 자리에서 렌즈 애니메이션을 건다.
    // 페이지를 열 때 값이 채워지는 경우는 이벤트가 없어 애니메이션도 없다
    const onToggle = (c: HTMLElement | null) => {
      if (!c || c.classList.contains("is-disabled") || !c.isConnected) return;
      try {
        c.classList.add("lg-tg-anim");
        this.animateToggle(c);
      } catch (err) {
        c.classList.remove("lg-tg-anim");
        console.error("[glass-shelf] toggle", err);
      }
    };
    this.registerDomEvent(doc, "change", (e) => {
      if (isEl(e.target)) onToggle((e.target as HTMLElement).closest<HTMLElement>(".checkbox-container"));
    });
    // 안에 체크박스가 없는 토글(Kanban 목록 추가 창·보드 설정 등): 누르면 표시(is-enabled)만 바꿔 change 가 없다.
    // 그래서 꾹 누를 때(테마 :active)만 렌즈가 보였다 (사용자 지적). 누른 뒤 표시가 바뀌는 것을 잠깐(0.5초) 지켜보다 그때 애니메이션을 건다
    this.registerDomEvent(
      doc,
      "click",
      (e) => {
        if (!isEl(e.target)) return;
        const c = (e.target as HTMLElement).closest<HTMLElement>(".checkbox-container");
        if (!c || c.querySelector("input")) return;
        const was = c.classList.contains("is-enabled");
        const mo = new win.MutationObserver(() => {
          if (c.classList.contains("is-enabled") === was) return;
          mo.disconnect();
          onToggle(c);
        });
        mo.observe(c, { attributes: true, attributeFilter: ["class"] });
        win.setTimeout(() => mo.disconnect(), 500);
      },
      { capture: true, passive: true }
    );

    // 슬라이더: CSS 는 값을 읽지 못하므로 채움 비율(--lg-sl-n, 0~1)을 넣어 준다.
    // 끌 때는 input, 새로 그려질 때는 테마가 거는 짧은 애니메이션(lg-sl-born)의 시작으로 안다
    const syncSlider = (el: HTMLElement) => {
      if (!isEl(el) || el.type !== "range") return;
      const min = parseFloat(el.min) || 0;
      const max = el.max === "" ? 100 : parseFloat(el.max);
      const n = max > min ? (parseFloat(el.value) - min) / (max - min) : 0;
      el.style.setProperty("--lg-sl-n", Math.max(0, Math.min(1, n || 0)).toFixed(4));
      if (el.lgLens) el.lgLens.place();
    };
    // 누르는 동안 손잡이 자리에 렌즈를 띄운다 (손잡이에는 굴절이 먹지 않는다)
    this.registerDomEvent(
      doc,
      "pointerdown",
      (e) => {
        const el = e.target;
        if (e.button !== 0 || !isEl(el)) return;
        // 토글: 누르고 있는 동안의 렌즈(테마 :active)에도 굴절을 건다. 손잡이 상자 크기로 지도를 구워 변수로 넘긴다
        const tg = el.closest<HTMLElement>(".checkbox-container");
        if (tg && this.refractOn() && !tg.style.getPropertyValue("--lg-tg-refract")) {
          const cs = win.getComputedStyle(tg);
          const KX = parseFloat(cs.getPropertyValue("--lg-tg-kx")) || 1;
          const KY = parseFloat(cs.getPropertyValue("--lg-tg-ky")) || 1;
          const pad = tgPad(cs, win);
          const tw = parseFloat(cs.getPropertyValue("--lg-tg-thumb")) || 32;
          const th = tg.getBoundingClientRect().height - pad * 2;
          tg.style.setProperty("--lg-tg-refract", `url(#${this.refractor.filterFor(Math.round(tw * KX), Math.round(th * KY), 42, false, true, doc, undefined, undefined, LENS_TOGGLE)})`);
        }
        if (el.type !== "range" || el.disabled) return;
        try {
          this.sliderLens(el);
        } catch (err) {
          console.error("[glass-shelf] slider", err);
        }
      },
      { capture: true, passive: true }
    );
    this.registerDomEvent(doc, "input", (e) => syncSlider(e.target as HTMLElement), { capture: true, passive: true });
    this.registerDomEvent(doc, "change", (e) => syncSlider(e.target as HTMLElement), { capture: true, passive: true });
    this.registerDomEvent(doc, "animationstart", (e) => {
      if (e.animationName === "lg-sl-born") syncSlider(e.target as HTMLElement);
    });
    for (const el of doc.querySelectorAll<HTMLElement>('input[type="range"]')) syncSlider(el);
    this.registerDomEvent(doc, "keydown", (e) => {
      if ((e.key === " " || e.key === "Enter") && isEl(e.target) && e.target.classList.contains("checkbox-container")) {
        onToggle(e.target);
      }
    });
  },

  // 패널 탭을 누를 때 탭 줄 스크롤 맞추기 (태블릿 서랍 보기 전환 알약도)
  attachPanelTabScroll(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 패널 탭을 누르면 Obsidian 이 고른 탭을 탭 줄 맨 앞으로 스크롤하고, ··· 가 접히거나 펴지며 알약 폭이 바뀌어도
    // 스크롤이 밀린다. 누른 탭이 다 보이던 중이면 화면에서 그 자리에 그대로 두고,
    // 반쯤 가려져 있었으면 다 보이는 만큼만 스크롤한다. ··· 전환이 끝날 때까지(0.4초) 매 프레임 맞춘다
    this.registerDomEvent(
      doc,
      "pointerdown",
      (e) => {
        if (e.button !== 0 || !isEl(e.target)) return;
        // 태블릿 서랍의 보기 전환 알약(.workspace-drawer-tab-options-list)도 같다: 반쯤 가려진 탭을 누르면 스크롤하지 않아
        // 렌즈가 가려진 탭 자리까지 알약 밖으로 나갔다 (사용자 지적)
        const tab = (e.target as HTMLElement).closest<HTMLElement>(".mod-left-split .workspace-tab-header, .mod-right-split .workspace-tab-header, .workspace-drawer-tab-options-list > .workspace-tab-header");
        const inner = tab && tab.parentElement;
        if (!inner || !inner.matches(".workspace-tab-header-container-inner, .workspace-drawer-tab-options-list")) return;
        if (inner.scrollWidth <= inner.clientWidth + 1) return;
        const ir = inner.getBoundingClientRect();
        const tr = tab.getBoundingClientRect();
        const pad = parseFloat(win.getComputedStyle(inner).paddingLeft) || 0;
        // 다 보이던 탭은 지금 화면 x 에 둔다. 가려진 쪽(side)이 있으면 그쪽 알약 가장자리 안쪽에 맞춘다
        const screenX = tr.left;
        let side = 0;
        if (tr.left < ir.left + pad - 0.5) side = -1;
        else if (tr.right > ir.right - pad + 0.5) side = 1;
        const t0 = win.performance.now();
        const tick = () => {
          if (!tab.isConnected) return;
          const r = tab.getBoundingClientRect();
          const box = inner.getBoundingClientRect();
          const want = side < 0 ? box.left + pad : side > 0 ? box.right - pad - r.width : screenX;
          const d = r.left - want;
          if (Math.abs(d) > 0.5) inner.scrollLeft += d;
          if (win.performance.now() - t0 < 400) win.requestAnimationFrame(tick);
        };
        win.requestAnimationFrame(tick);
      },
      { capture: true, passive: true }
    );
  },

  // 할 일 체크박스 애니메이션
  attachTaskEvents(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 할 일 체크박스: 켜질 때·꺼질 때 애니메이션. 편집기·읽기 보기가 체크박스를 새로 그려 바꿔 끼우기도 하므로
    // 잠깐(0.6초) 누른 자리의 체크박스를 지켜보다가 새것이 나타나면 거기서 이어서 재생한다
    let taskMo: MutationObserver | null = null;
    this.registerDomEvent(
      doc,
      "click",
      (e) => {
        const cb = isEl(e.target) && (e.target as HTMLElement).closest<HTMLInputElement>("input.task-list-item-checkbox");
        if (!cb) return;
        // 앞 클릭의 감시는 끝낸다: 1.6초 안에 다시 누르면 앞 클릭의 감시가 문서 변화를 보고 앞 상태(끄기) 애니메이션을 다시 걸어
        // 새 애니메이션을 덮었다 (사용자 지적: 체크된 채 호버해 끄고 그대로 다시 켜면 애니메이션이 안 나왔다. 편집 모드 콜아웃 밖)
        if (taskMo) taskMo.disconnect();
        const x = e.clientX;
        const y = e.clientY;
        const t0 = win.performance.now();
        let cur = cb;
        cb.lgTaskDone = false;
        // 누름: 작아졌다가 되돌아온다. 편집기가 체크박스를 바꿔 끼우면 새것에서 이어서 (아래 step).
        // transform 으로 걸어 CSS 의 커짐(scale)·끌림(translate)과 곱해진다
        const press = (el: HTMLElement, at: number) => {
          const p = el.animate([{ transform: "scale(1)" }, { transform: "scale(0.82)", offset: 0.35 }, { transform: "scale(1)" }], { duration: TASK_PRESS_MS, easing: "cubic-bezier(0.3, 0, 0.3, 1)" });
          if (at > 0) p.currentTime = at;
        };
        press(cb, 0);
        // 마우스로 눌렀으면 커서가 위에 있다 (편집기가 체크박스를 새로 그려 바꾸면 새것은 커서가 움직이기 전까지 :hover 가 아니다)
        const hov = e.detail > 0 && (!e.pointerType || e.pointerType === "mouse");
        // 바뀔 상태는 누른 순간(클릭 처리 앞)의 값으로 정한다. 편집 모드 콜아웃 등은 Obsidian 이 클릭을 막아 체크박스를 원래대로 되돌리고
        // 문서를 고쳐 다시 그리는데, 다음 프레임에 체크 상태를 읽으면 되돌려진 값이라 끌 때 켜는 애니메이션이 나왔다 (사용자 지적)
        const want = cb.checked;
        // 끌 때는 누른 순간부터 호버 유리를 숨긴다 (애니메이션은 다음 프레임에 시작해, 그 사이 호버가 먼저 나타났다)
        if (!want && hov) cb.classList.add("lg-task-hold");
        // 눌린 체크박스에서 숨김을 반드시 걷어 낸다: 편집기·읽기 보기가 체크박스를 바꿔 끼우면 애니메이션은 새것에서 돌고 이것은 숨긴 채 남는데,
        // 같은 것이 다시 쓰이면(콜아웃 등) 그 뒤로 호버 유리가 영영 안 보였다 (사용자 지적, 원인은 추정)
        if (!want && hov) win.setTimeout(() => cb.classList.remove("lg-task-hold"), 600);
        // 바꿔 끼워진 체크박스 찾기: 문서가 바뀌는 즉시(MutationObserver, 그리는 것보다 먼저) 찾는다.
        // 프레임으로만 찾으면 새것이 아무 효과 없는 모습으로 한 번 그려진 뒤에 애니메이션이 붙어, 읽기 모드에서 끌 때
        // 링이 사라졌다 다시 나타나 두 번 재생되는 것처럼 보였다 (사용자 영상). 편집 모드 콜아웃은 한참 뒤에 다시 그려지기도 해
        // 최대 1.6초 지켜본다. 0.6초가 지난 뒤 나타난 것은 애니메이션 없이 호버 모양만 붙인다.
        // 예전엔 1.5초 동안 매 프레임도 확인했는데, 문서 감시는 문서가 바뀔 때만 깨어나므로 그것만 둔다 (사용자 요청: 더 가볍게).
        // 누른 것의 애니메이션은 다음 프레임에 한 번 시작하고, 새것을 처리하면 감시를 바로 끝낸다
        const step = () => {
          const elapsed = win.performance.now() - t0;
          if (!cur.isConnected) {
            const hit = doc.elementFromPoint(x, y);
            const next = hit && hit.closest && hit.closest<HTMLInputElement>("input.task-list-item-checkbox");
            if (next) {
              cur = next;
              if (elapsed < TASK_PRESS_MS) press(cur, elapsed);
            }
          }
          // 누른 것은 되돌려졌어도 바뀔 상태로 재생하고, 새로 그려진 것은 바뀐 상태로 그려졌을 때만 이어서 재생한다
          // (아직 예전 상태로 그려진 것이면 다음 것을 기다린다)
          if (cur.isConnected && !cur.lgTaskDone && (cur === cb || cur.checked === want)) {
            cur.lgTaskDone = true;
            if (cur !== cb) mo.disconnect();
            if (cur === cb || elapsed < 600) this.animateTask(cur, want, elapsed, hov);
            // 새로 그려진 체크박스는 커서가 위에 있어도 마우스가 움직이기 전까지 :hover 가 아니라, 끈 뒤 한동안 아무것도 없다가
            // 호버 유리가 나타났다 (사용자 지적). 마우스가 움직일 때까지 호버 모양을 붙여 둔다 (CSS: .lg-task-hov)
            if (cur !== cb && hov) {
              const el = cur;
              el.classList.add("lg-task-hov");
              const off = () => {
                el.classList.remove("lg-task-hov");
                doc.removeEventListener("pointermove", off, true);
              };
              doc.addEventListener("pointermove", off, true);
              win.setTimeout(off, 3000);
            }
          }
        };
        const mo = new win.MutationObserver(step);
        taskMo = mo;
        // 문서 전체 대신 그 체크박스가 든 보기 칸만 본다 (검토 지적). 칸 밖(칸반 끌기 등)이면 문서 전체
        mo.observe(cb.closest<HTMLElement>(".workspace-leaf-content") || doc.body, { childList: true, subtree: true });
        win.setTimeout(() => mo.disconnect(), 1600);
        win.requestAnimationFrame(step);
      },
      true
    );
  },

  // 별도 창 제목 위치
  attachTitleWatch(this: GlassShelfPlugin, doc: Document, win: typeof window) {
    // 별도 창: 창이나 왼쪽 요소의 크기가 바뀔 때만 창 제목 위치를 다시 잰다
    if (doc !== document) {
      const ro = new win.ResizeObserver(() => this.placeTitle(doc));
      ro.observe(doc.body);
      const left = doc.querySelector<HTMLElement>(".mod-community-modal .community-modal-search, .modal.mod-settings .vertical-tab-header");
      if (left) ro.observe(left);
      this.register(() => ro.disconnect());
    }
  },

};
