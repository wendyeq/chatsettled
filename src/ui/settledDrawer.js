/**
 * Layer 4b: Proxy Settled Drawer & One-Click Triage Bar
 *
 * Renders a compact, always-visible Settled bar + collapsible proxy drawer
 * directly above the conversation list without moving any native Gemini DOM nodes.
 */
(function () {
  'use strict';

  const NS = (globalThis.GeminiSettled = globalThis.GeminiSettled || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /**
   * Build an SVG element purely via DOM APIs (zero innerHTML, TrustedHTML-safe).
   * @param {number} size
   * @param {number} strokeWidth
   * @param {Array<[string, Record<string, string>]>} shapes
   * @returns {SVGSVGElement}
   */
  function createSvgIcon(size, strokeWidth, shapes) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', String(strokeWidth));
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    for (const [tag, attrs] of shapes) {
      const node = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, v);
      }
      svg.appendChild(node);
    }
    return svg;
  }

  function createUndoIcon() {
    return createSvgIcon(14, 2, [
      ['polyline', { points: '9 14 4 9 9 4' }],
      ['path', { d: 'M20 20v-7a4 4 0 0 0-4-4H4' }],
    ]);
  }

  function createChevronIcon() {
    return createSvgIcon(14, 2.2, [['polyline', { points: '6 9 12 15 18 9' }]]);
  }

  function createCheckIcon() {
    return createSvgIcon(15, 2.1, [['polyline', { points: '20 6 9 17 4 12' }]]);
  }

  function createCheckAllIcon() {
    return createSvgIcon(14, 2.1, [
      ['path', { d: 'M18 6 7 17l-5-5' }],
      ['path', { d: 'm22 10-7.5 7.5L13 16' }],
    ]);
  }

  function createSortIcon() {
    return createSvgIcon(12, 2, [
      ['path', { d: 'm7 15 5 5 5-5' }],
      ['path', { d: 'm7 9 5-5 5 5' }],
    ]);
  }

  const SORT_META = {
    recent: {
      label: 'Recent',
      title: 'Sorted by conversation time (newest first) — click to switch',
    },
    oldest: {
      label: 'Oldest',
      title: 'Sorted by conversation time (oldest first) — click to switch',
    },
    settled: {
      label: 'Settled',
      title: 'Sorted by settled time (most recently settled first) — click to switch',
    },
  };

  class SettledDrawer {
    /**
     * @param {{
     *   onOpenChat: (id: string) => void,
     *   onUnsettle: (id: string) => void,
     *   onToggleCollapse: () => void,
     *   onSettleAll?: () => void,
     *   onRestoreAll?: () => void
     * }} handlers
     */
    constructor(handlers) {
      this.handlers = handlers;
      /** @type {HTMLElement | null} */
      this.rootEl = null;
      /** @type {HTMLElement | null} */
      this.toastEl = null;
      this._toastTimer = null;
      this._filterText = '';
      this._lastItems = [];
      this._lastCollapsed = true;
      this._lastActiveChatId = null;
      this._lastActiveCount = 0;
      this._lastListSignature = '';

      /** @type {HTMLButtonElement | null} */
      this._headerBtn = null;
      /** @type {HTMLElement | null} */
      this._countEl = null;
      /** @type {HTMLButtonElement | null} */
      this._settleAllBtn = null;
      /** @type {HTMLElement | null} */
      this._bodyEl = null;
      /** @type {HTMLElement | null} */
      this._toolsEl = null;
      /** @type {HTMLInputElement | null} */
      this._searchInput = null;
      /** @type {HTMLElement | null} */
      this._actionsRowEl = null;
      /** @type {HTMLButtonElement | null} */
      this._sortBtn = null;
      /** @type {HTMLElement | null} */
      this._sortLabelEl = null;
      /** @type {HTMLButtonElement | null} */
      this._restoreAllBtn = null;
      /** @type {HTMLUListElement | null} */
      this._listEl = null;
      /** @type {HTMLElement | null} */
      this._emptyHintEl = null;
      /** @type {ResizeObserver | null} */
      this._hostResizeObserver = null;
      /** @type {HTMLElement | null} */
      this._observedHost = null;
      /** @type {HTMLElement | null} */
      this._loadMoreWrap = null;
      /** @type {HTMLButtonElement | null} */
      this._loadMoreBtn = null;
      /** @type {HTMLElement | null} */
      this._loadMoreLabel = null;
      /** @type {HTMLElement | null} */
      this._restoredSectionEl = null;
      /** @type {HTMLUListElement | null} */
      this._restoredListEl = null;
      this._lastRestoredSignature = '';
      this._restoreArmed = false;
      this._restoreArmTimer = null;
      this._dismissBound = false;
    }

    _bindOutsideDismiss() {
      if (this._dismissBound) return;
      this._dismissBound = true;

      // Collapse floating drawer when clicking anywhere outside the drawer (without swallowing the click)
      document.addEventListener(
        'pointerdown',
        (e) => {
          if (this._lastCollapsed || !this.rootEl) return;
          if (!(e.target instanceof Node)) return;
          if (this.rootEl.contains(e.target)) return;
          if (e.target instanceof HTMLElement && e.target.closest('.gs-toast')) return;

          if (this.handlers.onCollapse) {
            this.handlers.onCollapse();
          } else if (this.handlers.onToggleCollapse) {
            this.handlers.onToggleCollapse();
          }
        },
        true
      );

      // Collapse on Escape when drawer is open (if search has text, first Escape clears filter)
      document.addEventListener(
        'keydown',
        (e) => {
          if (e.key !== 'Escape' || this._lastCollapsed) return;
          if (document.activeElement === this._searchInput && this._filterText) return;
          if (this.handlers.onCollapse) {
            this.handlers.onCollapse();
          } else if (this.handlers.onToggleCollapse) {
            this.handlers.onToggleCollapse();
          }
        },
        true
      );
    }

    _armRestoreAll() {
      this._restoreArmed = true;
      if (this._restoreAllBtn) {
        this._restoreAllBtn.textContent = 'Confirm?';
        this._restoreAllBtn.classList.add('gs-restore-all-armed');
      }
      clearTimeout(this._restoreArmTimer);
      this._restoreArmTimer = setTimeout(() => this._disarmRestoreAll(), 3500);
    }

    _disarmRestoreAll() {
      this._restoreArmed = false;
      clearTimeout(this._restoreArmTimer);
      if (this._restoreAllBtn) {
        this._restoreAllBtn.textContent = 'Restore all';
        this._restoreAllBtn.classList.remove('gs-restore-all-armed');
      }
    }

    _createSkeleton() {
      const root = document.createElement('section');
      root.className = 'gs-drawer gs-drawer-collapsed';
      root.setAttribute('data-gs-ui', '1');
      root.setAttribute('aria-label', 'Settled conversations');

      // Top bar: collapsible Settled header + one-click Settle all button
      const bar = document.createElement('div');
      bar.className = 'gs-drawer-bar';
      bar.setAttribute('data-gs-ui', '1');

      const header = document.createElement('button');
      header.type = 'button';
      header.className = 'gs-drawer-header';
      header.setAttribute('data-gs-ui', '1');
      header.setAttribute('aria-expanded', 'false');

      const chevron = document.createElement('span');
      chevron.className = 'gs-drawer-chevron';
      chevron.appendChild(createChevronIcon());

      const label = document.createElement('span');
      label.className = 'gs-drawer-title';
      label.textContent = 'Settled';

      const count = document.createElement('span');
      count.className = 'gs-drawer-count';
      count.textContent = '0';

      header.append(chevron, label, count);
      header.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.handlers.onToggleCollapse();
      });

      const settleAllBtn = document.createElement('button');
      settleAllBtn.type = 'button';
      settleAllBtn.className = 'gs-settle-all-btn';
      settleAllBtn.setAttribute('data-gs-ui', '1');
      settleAllBtn.setAttribute('aria-label', 'Settle all active chats');
      const settleAllText = document.createElement('span');
      settleAllText.textContent = 'Settle all';
      settleAllBtn.append(createCheckAllIcon(), settleAllText);
      settleAllBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.handlers.onSettleAll) {
          this.handlers.onSettleAll();
        }
      });

      bar.append(header, settleAllBtn);

      // Expandable body
      const body = document.createElement('div');
      body.className = 'gs-drawer-body';
      body.setAttribute('data-gs-ui', '1');

      const tools = document.createElement('div');
      tools.className = 'gs-drawer-tools';
      tools.setAttribute('data-gs-ui', '1');

      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'gs-drawer-search';
      searchInput.placeholder = 'Filter settled...';
      searchInput.setAttribute('aria-label', 'Filter settled chats');
      searchInput.setAttribute('data-gs-ui', '1');
      searchInput.addEventListener('input', () => {
        this._filterText = searchInput.value;
        this._renderListOnly();
      });
      searchInput.addEventListener('keydown', (e) => {
        // Keep typing inside filter box from bubbling to host shortcuts
        e.stopPropagation();
        if (e.key === 'Escape' && this._filterText) {
          this._filterText = '';
          searchInput.value = '';
          this._renderListOnly();
        }
      });

      const actionsRow = document.createElement('div');
      actionsRow.className = 'gs-drawer-actions';
      actionsRow.setAttribute('data-gs-ui', '1');

      const sortBtn = document.createElement('button');
      sortBtn.type = 'button';
      sortBtn.className = 'gs-sort-btn';
      sortBtn.setAttribute('data-gs-ui', '1');
      const sortLabel = document.createElement('span');
      sortLabel.textContent = SORT_META.recent.label;
      sortBtn.append(createSortIcon(), sortLabel);
      sortBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.handlers.onCycleSort) {
          this.handlers.onCycleSort();
        }
      });

      const restoreAllBtn = document.createElement('button');
      restoreAllBtn.type = 'button';
      restoreAllBtn.className = 'gs-restore-all-btn';
      restoreAllBtn.textContent = 'Restore all';
      restoreAllBtn.title = 'Move all settled chats back to Active';
      restoreAllBtn.setAttribute('data-gs-ui', '1');
      restoreAllBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Guard large settled lists (>= 10) with an inline two-click confirm to prevent misclicks
        if (this._lastItems.length >= 10 && !this._restoreArmed) {
          this._armRestoreAll();
          return;
        }
        this._disarmRestoreAll();
        if (this.handlers.onRestoreAll) {
          this.handlers.onRestoreAll();
        }
      });

      actionsRow.append(sortBtn, restoreAllBtn);
      tools.append(searchInput, actionsRow);

      const list = document.createElement('ul');
      list.className = 'gs-drawer-list';
      list.setAttribute('data-gs-ui', '1');

      const emptyHint = document.createElement('div');
      emptyHint.className = 'gs-drawer-empty-hint';
      emptyHint.setAttribute('data-gs-ui', '1');

      body.append(tools, list, emptyHint);
      root.append(bar, body);

      this.rootEl = root;
      this._headerBtn = header;
      this._countEl = count;
      this._settleAllBtn = settleAllBtn;
      this._bodyEl = body;
      this._toolsEl = tools;
      this._searchInput = searchInput;
      this._actionsRowEl = actionsRow;
      this._sortBtn = sortBtn;
      this._sortLabelEl = sortLabel;
      this._restoreAllBtn = restoreAllBtn;
      this._listEl = list;
      this._emptyHintEl = emptyHint;
    }

    /**
     * Ensure drawer root is mounted at the target anchor.
     * Supports float-bottom overlay pinned right above the sidebar footer, or inline-top fallback.
     * @param {{
     *   parent: HTMLElement,
     *   beforeNode: Node | null,
     *   mode?: 'float-bottom' | 'inline-top',
     *   scrollerEl?: HTMLElement | null,
     *   bottomOffsetPx?: number,
     *   surfaceBg?: string | null
     * } | HTMLElement} mountPoint
     */
    ensureMounted(mountPoint) {
      const parent = mountPoint instanceof HTMLElement ? mountPoint : mountPoint?.parent;
      const beforeNode = mountPoint instanceof HTMLElement ? null : mountPoint?.beforeNode || null;
      const mode = mountPoint instanceof HTMLElement ? 'inline-top' : mountPoint?.mode || 'inline-top';
      if (!parent) return;

      if (!this.rootEl) {
        this._createSkeleton();
        this._bindOutsideDismiss();
      }
      if (!this.rootEl) return;

      const isFloatBottom = mode === 'float-bottom';
      this.rootEl.classList.toggle('gs-drawer-docked', isFloatBottom);

      if (isFloatBottom && !(mountPoint instanceof HTMLElement)) {
        parent.classList.add('gs-dock-host');
        if (mountPoint.scrollerEl) {
          mountPoint.scrollerEl.classList.add('gs-scroller-pad');
        }
        if (typeof mountPoint.bottomOffsetPx === 'number') {
          this.rootEl.style.bottom = `${mountPoint.bottomOffsetPx}px`;
        }
        this._observeHostWidth(parent);
      } else {
        this.rootEl.style.bottom = '';
        this.rootEl.classList.remove('gs-drawer-narrow-hidden');
      }

      if (beforeNode && beforeNode.parentElement === parent) {
        if (this.rootEl.parentElement === parent && this.rootEl.nextSibling === beforeNode) {
          return;
        }
        parent.insertBefore(this.rootEl, beforeNode);
      } else {
        if (this.rootEl.parentElement === parent) {
          return;
        }
        parent.appendChild(this.rootEl);
      }
    }

    /**
     * Hide floating drawer cleanly when Gemini's sidebar is collapsed to its narrow icon rail.
     * @param {HTMLElement} host
     */
    _observeHostWidth(host) {
      const updateWidthState = () => {
        if (!this.rootEl) return;
        const width = host.getBoundingClientRect().width;
        this.rootEl.classList.toggle('gs-drawer-narrow-hidden', width > 0 && width < 170);
      };

      updateWidthState();

      if (this._observedHost === host) return;
      if (this._hostResizeObserver) {
        this._hostResizeObserver.disconnect();
      }
      this._observedHost = host;
      if (typeof ResizeObserver !== 'undefined') {
        this._hostResizeObserver = new ResizeObserver(updateWidthState);
        this._hostResizeObserver.observe(host);
      }
    }

    /**
     * Re-render drawer contents from current store state without disrupting search focus.
     * @param {Array<{id: string, title: string, settledAt: number}>} items
     * @param {boolean} collapsed
     * @param {string | null} activeChatId
     * @param {number | { activeCount: number, pinnedActiveCount?: number, sortMode?: 'recent' | 'oldest' | 'settled' }} [meta]
     */
    render(items, collapsed, activeChatId, meta = 0) {
      if (!this.rootEl) return;

      const activeCount = typeof meta === 'number' ? meta : meta?.activeCount || 0;
      const pinnedActiveCount = typeof meta === 'number' ? 0 : meta?.pinnedActiveCount || 0;
      const sortMode = typeof meta === 'number' ? 'recent' : meta?.sortMode || 'recent';

      this._lastItems = items;
      this._lastCollapsed = collapsed;
      this._lastActiveChatId = activeChatId;
      this._lastActiveCount = activeCount;

      this.rootEl.classList.toggle('gs-drawer-collapsed', collapsed);
      this.rootEl.classList.toggle('gs-drawer-has-items', items.length > 0);

      if (this._headerBtn) {
        this._headerBtn.setAttribute('aria-expanded', String(!collapsed));
      }
      if (this._countEl) {
        this._countEl.textContent = String(items.length);
      }
      if (this._settleAllBtn) {
        const hasSettleable = activeCount > 0;
        this._settleAllBtn.disabled = !hasSettleable;
        if (hasSettleable && pinnedActiveCount > 0) {
          this._settleAllBtn.title = `Settle ${activeCount} active chat${activeCount === 1 ? '' : 's'} (${pinnedActiveCount} pinned kept)`;
        } else if (hasSettleable) {
          this._settleAllBtn.title = `Settle all ${activeCount} visible active chat${activeCount === 1 ? '' : 's'}`;
        } else if (pinnedActiveCount > 0) {
          this._settleAllBtn.title = 'Only pinned chats remain (hover or press Alt+S to settle individually)';
        } else {
          this._settleAllBtn.title = 'All visible chats are settled';
        }
      }

      if (this._sortBtn && this._sortLabelEl) {
        const sortMeta = SORT_META[sortMode] || SORT_META.recent;
        this._sortLabelEl.textContent = sortMeta.label;
        this._sortBtn.title = sortMeta.title;
      }

      // Reset stale filter & restore-confirm arm when drawer collapses or empties
      if (collapsed && this._restoreArmed) {
        this._disarmRestoreAll();
      }
      if (items.length === 0 && this._filterText) {
        this._filterText = '';
        if (this._searchInput) this._searchInput.value = '';
      }

      if (this._toolsEl) {
        const showSearch = items.length > 5;
        const showActions = items.length > 1;
        this._toolsEl.hidden = collapsed || (!showSearch && !showActions);
        if (this._searchInput) this._searchInput.hidden = !showSearch;
        if (this._actionsRowEl) this._actionsRowEl.hidden = !showActions;
      }

      this._renderListOnly();
    }

    _renderListOnly() {
      if (!this._listEl || !this._emptyHintEl) return;

      const items = this._lastItems;
      const collapsed = this._lastCollapsed;
      const activeChatId = this._lastActiveChatId;

      if (collapsed) {
        if (this._lastListSignature !== '__collapsed__') {
          this._listEl.replaceChildren();
          this._emptyHintEl.hidden = true;
          this._lastListSignature = '__collapsed__';
        }
        return;
      }

      const query = this._filterText.trim().toLowerCase();
      const filtered = query
        ? items.filter((item) => item.title.toLowerCase().includes(query))
        : items;

      const signature =
        `${activeChatId || ''}|${query}|` +
        filtered.map((it) => `${it.id}:${it.title}`).join('\n');

      if (signature === this._lastListSignature) {
        return;
      }
      this._lastListSignature = signature;

      if (items.length === 0) {
        this._listEl.replaceChildren();
        this._emptyHintEl.textContent = 'No settled chats yet. Hover a chat, press Alt+S, or click Settle all.';
        this._emptyHintEl.hidden = false;
        return;
      }

      if (filtered.length === 0) {
        this._listEl.replaceChildren();
        this._emptyHintEl.textContent = 'No matching settled chats.';
        this._emptyHintEl.hidden = false;
        return;
      }

      this._emptyHintEl.hidden = true;

      const frag = document.createDocumentFragment();
      for (const item of filtered) {
        const li = document.createElement('li');
        li.className = 'gs-drawer-item';
        if (item.id === activeChatId) {
          li.classList.add('gs-drawer-item-active');
        }
        li.setAttribute('data-gs-ui', '1');

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'gs-drawer-open-btn';
        openBtn.textContent = item.title;
        openBtn.title = item.title;
        openBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.handlers.onOpenChat(item.id);
        });

        const unsettleBtn = document.createElement('button');
        unsettleBtn.type = 'button';
        unsettleBtn.className = 'gs-drawer-unsettle-btn';
        unsettleBtn.title = 'Move back to Active';
        unsettleBtn.setAttribute('aria-label', `Un-settle ${item.title}`);
        unsettleBtn.appendChild(createUndoIcon());
        unsettleBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.handlers.onUnsettle(item.id);
        });

        li.append(openBtn, unsettleBtn);
        frag.appendChild(li);
      }

      this._listEl.replaceChildren(frag);
    }

    /**
     * Render or hide the minimal "Load older chats" text link beneath the active list
     * when settled items collapse the native scrollbar.
     * @param {HTMLElement} mountTarget
     * @param {{ visible: boolean, loading: boolean }} state
     */
    renderLoadMoreControl(mountTarget, state) {
      if (!mountTarget) return;

      if (!this._loadMoreWrap) {
        const wrap = document.createElement('div');
        wrap.className = 'gs-load-more-wrap';
        wrap.setAttribute('data-gs-ui', '1');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gs-load-more-btn';
        btn.setAttribute('data-gs-ui', '1');

        const label = document.createElement('span');
        label.textContent = 'Load older chats';
        btn.appendChild(label);

        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (this.handlers.onLoadMore) {
            this.handlers.onLoadMore();
          }
        });

        wrap.appendChild(btn);
        this._loadMoreWrap = wrap;
        this._loadMoreBtn = btn;
        this._loadMoreLabel = label;
      }

      if (this._loadMoreWrap.parentElement !== mountTarget) {
        mountTarget.appendChild(this._loadMoreWrap);
      }

      this._loadMoreWrap.hidden = !state.visible;
      if (!state.visible || !this._loadMoreBtn || !this._loadMoreLabel) return;

      this._loadMoreBtn.disabled = Boolean(state.loading);
      this._loadMoreLabel.textContent = state.loading ? 'Loading...' : 'Load older chats';
    }

    /**
     * Render restored chats that live in unloaded older Gemini pages directly at the top
     * of the Active sidebar list so restoring old history provides 0ms immediate feedback.
     * Automatically hides when empty (or once Gemini loads their native DOM rows).
     *
     * @param {{ parent: HTMLElement, beforeNode: Node | null }} mountPoint
     * @param {Array<{id: string, title: string, restoredAt: number}>} items
     * @param {string | null} activeChatId
     */
    renderRestoredProxies(mountPoint, items, activeChatId) {
      if (!mountPoint?.parent) return;

      if (!this._restoredSectionEl) {
        const section = document.createElement('section');
        section.className = 'gs-restored-section';
        section.setAttribute('data-gs-ui', '1');
        section.setAttribute('aria-label', 'Restored conversations');

        const heading = document.createElement('div');
        heading.className = 'gs-restored-label';
        heading.textContent = 'Restored';
        heading.setAttribute('data-gs-ui', '1');

        const list = document.createElement('ul');
        list.className = 'gs-restored-list';
        list.setAttribute('data-gs-ui', '1');

        section.append(heading, list);
        this._restoredSectionEl = section;
        this._restoredListEl = list;
      }

      if (
        mountPoint.beforeNode &&
        mountPoint.beforeNode.parentElement === mountPoint.parent
      ) {
        if (
          this._restoredSectionEl.parentElement !== mountPoint.parent ||
          this._restoredSectionEl.nextSibling !== mountPoint.beforeNode
        ) {
          mountPoint.parent.insertBefore(this._restoredSectionEl, mountPoint.beforeNode);
        }
      } else if (this._restoredSectionEl.parentElement !== mountPoint.parent) {
        mountPoint.parent.prepend(this._restoredSectionEl);
      }

      const list = Array.isArray(items) ? items : [];
      this._restoredSectionEl.hidden = list.length === 0;
      if (list.length === 0) {
        if (this._lastRestoredSignature !== '') {
          this._restoredListEl?.replaceChildren();
          this._lastRestoredSignature = '';
        }
        return;
      }

      const signature =
        `${activeChatId || ''}|` + list.map((it) => `${it.id}:${it.title}`).join('\n');
      if (signature === this._lastRestoredSignature) return;
      this._lastRestoredSignature = signature;

      const frag = document.createDocumentFragment();
      for (const item of list) {
        const li = document.createElement('li');
        li.className = 'gs-restored-row';
        if (item.id === activeChatId) {
          li.classList.add('gs-restored-row-active');
        }
        li.setAttribute('data-gs-ui', '1');

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'gs-restored-open-btn';
        openBtn.textContent = item.title;
        openBtn.title = `${item.title} (restored from older history)`;
        openBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.handlers.onOpenChat(item.id);
        });

        const settleBtn = document.createElement('button');
        settleBtn.type = 'button';
        settleBtn.className = 'gs-restored-settle-btn';
        settleBtn.title = 'Move to Settled (Alt+S)';
        settleBtn.setAttribute('aria-label', `Move ${item.title} to Settled`);
        settleBtn.appendChild(createCheckIcon());
        settleBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (this.handlers.onSettleProxy) {
            this.handlers.onSettleProxy(item.id, item.title);
          }
        });

        li.append(openBtn, settleBtn);
        frag.appendChild(li);
      }

      this._restoredListEl?.replaceChildren(frag);
    }

    /**
     * Show a brief non-intrusive toast notification (e.g. settled / batch undo / stale chat removed).
     * @param {string} message
     * @param {{ label: string, onClick: () => void }} [action]
     */
    showToast(message, action) {
      if (!this.toastEl) {
        this.toastEl = document.createElement('div');
        this.toastEl.className = 'gs-toast';
        this.toastEl.setAttribute('data-gs-ui', '1');
        document.body.appendChild(this.toastEl);
      }

      this.toastEl.replaceChildren();
      const text = document.createElement('span');
      text.textContent = message;
      this.toastEl.appendChild(text);

      if (action) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gs-toast-action';
        btn.textContent = action.label;
        btn.addEventListener('click', () => {
          action.onClick();
          this.hideToast();
        });
        this.toastEl.appendChild(btn);
      }

      this.toastEl.classList.add('gs-toast-visible');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => this.hideToast(), 5000);
    }

    hideToast() {
      if (this.toastEl) {
        this.toastEl.classList.remove('gs-toast-visible');
      }
    }
  }

  NS.SettledDrawer = SettledDrawer;
})();
