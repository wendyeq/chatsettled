/**
 * Layer 3: Triage Engine (TriageController)
 *
 * Implements the ChatSettled inbox triage loop:
 * 1. Settle + auto-jump to next visible Active conversation
 * 2. Alt+S keyboard shortcut (macOS Option+S safe via e.code === 'KeyS')
 * 3. Auto Un-settle when sending a new message in a settled conversation
 * 4. Missing/deleted chat detection on fallback URL navigation
 */
(function () {
  'use strict';

  const NS = (globalThis.GeminiSettled = globalThis.GeminiSettled || {});

  const PENDING_NAV_KEY = 'gs_pending_settled_nav';

  class TriageController {
    /**
     * @param {typeof NS.GeminiDomAdapter} adapter
     * @param {InstanceType<typeof NS.SettledStore>} store
     * @param {InstanceType<typeof NS.SettledDrawer>} drawer
     */
    constructor(adapter, store, drawer) {
      this.adapter = adapter;
      this.store = store;
      this.drawer = drawer;
      this._bound = false;
      this._loadingMore = false;
      this._reachedEnd = false;
      this._lastNativeCount = 0;
      this._lastWheelTriggerTs = 0;
    }

    init() {
      if (this._bound) return;
      this._bound = true;

      this._bindKeyboardShortcut();
      this._bindAutoUnsettleSignals();
      this._bindNavigationTracking();
      this._bindScrollLoadMoreFallback();
      this._checkPendingMissingChat();
    }

    /**
     * Reconcile sidebar DOM visibility, inline buttons, title cache, and proxy drawer.
     */
    reconcile() {
      const mountPoint = this.adapter.findDrawerMountPoint();
      if (!mountPoint) return;

      const nativeItems = this.adapter.getNativeChatItems();
      if (nativeItems.length > this._lastNativeCount) {
        this._reachedEnd = false;
      }
      this._lastNativeCount = nativeItems.length;

      // 1. Auto-sync latest titles & native recency indices for settled items
      this.store.syncTitles(nativeItems);

      // 2. Non-invasively toggle visibility & inject inline Settle buttons
      const liveOrderMap = new Map();
      let settleableActiveCount = 0;
      let pinnedActiveCount = 0;
      for (const item of nativeItems) {
        liveOrderMap.set(item.id, item.index);
        const isSettled = this.store.isSettled(item.id);
        item.rowEl.classList.toggle('gs-native-hidden', isSettled);
        if (!isSettled) {
          if (item.isPinned) {
            pinnedActiveCount += 1;
          } else {
            settleableActiveCount += 1;
          }
          NS.ActionButton.ensure(item, (id, title) => this.settleAndAdvance(id, title));
        }
      }

      // 3. Render proxy Settled drawer
      const settledList = this.store.getSettledList(liveOrderMap);
      this.drawer.ensureMounted(mountPoint);
      this.drawer.render(
        settledList,
        this.store.isDrawerCollapsed(),
        this.adapter.getCurrentChatId(),
        {
          activeCount: settleableActiveCount,
          pinnedActiveCount,
          sortMode: this.store.getSortMode(),
        }
      );

      // 4. Show minimal "Load older chats" text link only when:
      //    - settled chats collapsed the native scrollbar,
      //    - history hasn't reached the end, and
      //    - the Settled drawer is collapsed (so nothing peeks behind the open drawer).
      const loadMoreTarget = this.adapter.findLoadMoreMountTarget();
      const needsLoadMore =
        settledList.length > 0 &&
        !this._reachedEnd &&
        this.store.isDrawerCollapsed() &&
        (!this.adapter.canScrollMore() || this._loadingMore);
      if (loadMoreTarget && typeof this.drawer.renderLoadMoreControl === 'function') {
        this.drawer.renderLoadMoreControl(loadMoreTarget, {
          visible: needsLoadMore,
          loading: this._loadingMore,
        });
      }
    }

    /**
     * Settle a chat. If it is the currently active chat, automatically jump to the
     * next visible active chat (or previous if it was the last one).
     *
     * @param {string} chatId
     * @param {string} [title]
     */
    async settleAndAdvance(chatId, title) {
      if (!chatId) return;

      const currentId = this.adapter.getCurrentChatId();
      const nativeItems = this.adapter.getNativeChatItems();

      let nextTargetLink = null;
      if (currentId === chatId) {
        const visibleActive = nativeItems.filter((it) => !this.store.isSettled(it.id));
        const idx = visibleActive.findIndex((it) => it.id === chatId);
        if (idx !== -1) {
          const nextItem = visibleActive[idx + 1] || visibleActive[idx - 1] || null;
          nextTargetLink = nextItem ? nextItem.linkEl : null;
        }
      }

      const matched = nativeItems.find((it) => it.id === chatId);
      const resolvedTitle = title || matched?.title || 'Untitled chat';

      await this.store.settle(chatId, resolvedTitle, matched?.index);
      this.reconcile();

      if (nextTargetLink) {
        nextTargetLink.click();
      }

      this.drawer.showToast('Moved to Settled', {
        label: 'Undo',
        onClick: () => this.unsettle(chatId),
      });
    }

    /**
     * Move a chat back to Active.
     * @param {string} chatId
     */
    async unsettle(chatId) {
      if (!chatId) return;
      await this.store.unsettle(chatId);
      this.reconcile();
    }

    /**
     * One-click sweep (Option A): settle all currently loaded non-pinned active chats
     * in the sidebar, preserving pinned chats, with a single-click batch Undo toast.
     */
    async settleAllActive() {
      const nativeItems = this.adapter.getNativeChatItems();
      const activeItems = nativeItems.filter((it) => !this.store.isSettled(it.id));
      const toSettle = activeItems.filter((it) => !it.isPinned);
      const pinnedKept = activeItems.length - toSettle.length;

      if (toSettle.length === 0) return;

      const addedIds = await this.store.settleMany(
        toSettle.map((it) => ({ id: it.id, title: it.title, nativeOrder: it.index }))
      );
      if (addedIds.length === 0) return;

      this.reconcile();

      const baseLabel =
        addedIds.length === 1
          ? 'Moved 1 chat to Settled'
          : `Moved ${addedIds.length} chats to Settled`;
      const suffix = pinnedKept > 0 ? ` (${pinnedKept} pinned kept)` : '';

      this.drawer.showToast(`${baseLabel}${suffix}`, {
        label: 'Undo',
        onClick: () => this.unsettleMany(addedIds),
      });
    }

    /**
     * Batch move chats back to Active.
     * @param {string[]} ids
     */
    async unsettleMany(ids) {
      if (!Array.isArray(ids) || ids.length === 0) return;
      await this.store.unsettleMany(ids);
      this.reconcile();
    }

    /**
     * Restore all settled chats back to Active, with Undo support.
     */
    async restoreAllSettled() {
      const previous = await this.store.unsettleAll();
      if (previous.length === 0) return;

      this.reconcile();

      const label = previous.length === 1 ? 'Restored 1 chat' : `Restored ${previous.length} chats`;
      this.drawer.showToast(label, {
        label: 'Undo',
        onClick: () => this._reapplySettledItems(previous),
      });
    }

    /**
     * @param {Array<{id: string, title: string, settledAt: number}>} items
     */
    async _reapplySettledItems(items) {
      await this.store.restoreItems(items);
      this.reconcile();
    }

    /**
     * Open a settled chat from the proxy drawer.
     * Uses native SPA click if rendered in DOM; falls back to URL navigation otherwise.
     *
     * @param {string} chatId
     */
    openSettledChat(chatId) {
      const nativeItems = this.adapter.getNativeChatItems();
      const found = nativeItems.find((it) => it.id === chatId);
      if (found) {
        found.linkEl.click();
        return;
      }

      // Fallback full navigation + record pending check for deleted chat detection
      try {
        sessionStorage.setItem(
          PENDING_NAV_KEY,
          JSON.stringify({ id: chatId, ts: Date.now() })
        );
      } catch (_) {
        // Ignore sessionStorage restrictions
      }
      window.location.href = this.adapter.buildChatUrl(chatId);
    }

    /**
     * Detect if a fallback navigation to an old settled chat redirected back to /app
     * (meaning the chat was deleted on another device).
     */
    _checkPendingMissingChat() {
      let raw = null;
      try {
        raw = sessionStorage.getItem(PENDING_NAV_KEY);
      } catch (_) {
        return;
      }
      if (!raw) return;

      try {
        const pending = JSON.parse(raw);
        sessionStorage.removeItem(PENDING_NAV_KEY);

        if (!pending?.id || Date.now() - pending.ts > 15000) return;

        // Give SPA router a moment to settle redirects
        setTimeout(() => {
          const currentId = this.adapter.getCurrentChatId();
          if (currentId !== pending.id && this.store.isSettled(pending.id)) {
            this.drawer.showToast('This chat appears to have been deleted.', {
              label: 'Remove from Settled',
              onClick: () => this.unsettle(pending.id),
            });
          }
        }, 1800);
      } catch (_) {
        // Ignore malformed payload
      }
    }

    _bindKeyboardShortcut() {
      window.addEventListener(
        'keydown',
        (e) => {
          // Alt + S (uses e.code for macOS Option+S compatibility)
          if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyS') {
            // Do not hijack typing in <input>/<textarea> (e.g. Filter box or chat rename dialog),
            // while still allowing Alt+S when focus sits in Gemini's main prompt box.
            if (
              e.target instanceof HTMLElement &&
              (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') &&
              !this.adapter.isPromptInputTarget(e.target)
            ) {
              return;
            }

            const currentId = this.adapter.getCurrentChatId();
            if (!currentId) return;

            e.preventDefault();
            e.stopPropagation();

            if (this.store.isSettled(currentId)) {
              this.unsettle(currentId);
              this.drawer.showToast('Moved back to Active');
            } else {
              this.settleAndAdvance(currentId);
            }
          }
        },
        true
      );
    }

    _bindAutoUnsettleSignals() {
      // Signal 1: Pressing Enter to submit inside Gemini's prompt editor
      document.addEventListener(
        'keydown',
        (e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
          if (!this.adapter.isPromptInputTarget(e.target)) return;
          this._autoUnsettleCurrentIfNeeded();
        },
        true
      );

      // Signal 2: Clicking the Send button
      document.addEventListener(
        'click',
        (e) => {
          if (!this.adapter.isSendButtonTarget(e.target)) return;
          this._autoUnsettleCurrentIfNeeded();
        },
        true
      );
    }

    _autoUnsettleCurrentIfNeeded() {
      const currentId = this.adapter.getCurrentChatId();
      if (currentId && this.store.isSettled(currentId)) {
        this.unsettle(currentId);
        this.drawer.showToast('New activity — moved back to Active');
      }
    }

    /**
     * Trigger Gemini's native infinite-scroller pagination to load older chats when
     * settled rows have collapsed the sidebar scrollbar.
     * Chains at most 3 pages per user click if a freshly loaded page is already 100% settled.
     */
    async loadOlderChats() {
      if (this._loadingMore || this._reachedEnd) return;
      this._loadingMore = true;
      this.reconcile();

      const MAX_PAGES_PER_ACTION = 3;
      const PAGE_WAIT_TIMEOUT_MS = 2400;
      const POLL_MS = 150;

      try {
        for (let pageAttempt = 0; pageAttempt < MAX_PAGES_PER_ACTION; pageAttempt += 1) {
          const beforeItems = this.adapter.getNativeChatItems();
          const beforeCount = beforeItems.length;
          const beforeActive = beforeItems.filter((it) => !this.store.isSettled(it.id)).length;

          if (!this.adapter.triggerNativeLoadMore()) break;

          let loadedMore = false;
          const deadline = Date.now() + PAGE_WAIT_TIMEOUT_MS;
          while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, POLL_MS));
            if (this.adapter.getNativeChatItems().length > beforeCount) {
              loadedMore = true;
              break;
            }
          }

          if (!loadedMore) {
            this._reachedEnd = true;
            this.drawer.showToast('All older chats loaded');
            break;
          }

          this.reconcile();

          const afterItems = this.adapter.getNativeChatItems();
          const afterActive = afterItems.filter((it) => !this.store.isSettled(it.id)).length;
          // Stop as soon as at least one unsettled chat became visible or scrollbar returned
          if (afterActive > beforeActive || this.adapter.canScrollMore()) {
            break;
          }
        }
      } finally {
        this._loadingMore = false;
        this.reconcile();
      }
    }

    _bindScrollLoadMoreFallback() {
      document.addEventListener(
        'wheel',
        (e) => {
          if (e.deltaY <= 0) return;
          if (!(e.target instanceof HTMLElement)) return;
          if (e.target.closest('[data-gs-ui]')) return;

          const scroller = this.adapter.findScrollerElement();
          if (!scroller || !scroller.contains(e.target)) return;
          if (this.adapter.canScrollMore()) return;
          if (this.store.getSettledList().length === 0) return;

          const now = Date.now();
          if (now - this._lastWheelTriggerTs < 900) return;
          this._lastWheelTriggerTs = now;
          this.loadOlderChats();
        },
        { passive: true }
      );
    }

    _bindNavigationTracking() {
      // Modern Chrome Navigation API for instant SPA route awareness
      if ('navigation' in window && window.navigation) {
        window.navigation.addEventListener('navigatesuccess', () => {
          requestAnimationFrame(() => this.reconcile());
        });
      }
      window.addEventListener('popstate', () => {
        requestAnimationFrame(() => this.reconcile());
      });
    }
  }

  NS.TriageController = TriageController;
})();
