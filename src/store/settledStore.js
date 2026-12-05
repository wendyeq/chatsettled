/**
 * Layer 2: State & Storage (SettledStore)
 *
 * Persists settled chat metadata per Google account namespace in chrome.storage.local.
 * Avoids chrome.storage.sync 8KB item quota traps while keeping schema ready for
 * optional LZ-String sync later.
 */
(function () {
  'use strict';

  const NS = (globalThis.GeminiSettled = globalThis.GeminiSettled || {});

  const STORAGE_KEY_PREFIX = 'gemini_settled_v1::';
  const SORT_MODES = ['recent', 'oldest', 'settled'];

  /**
   * @typedef {'recent' | 'oldest' | 'settled'} SortMode
   *
   * @typedef {Object} SettledChatItem
   * @property {string} id
   * @property {string} title
   * @property {number} settledAt
   * @property {number} [nativeOrder]
   *
   * @typedef {Object} RestoredProxyItem
   * @property {string} id
   * @property {string} title
   * @property {number} restoredAt
   * @property {number} [nativeOrder]
   *
   * @typedef {Object} StoreState
   * @property {Record<string, SettledChatItem>} items
   * @property {Record<string, RestoredProxyItem>} restoredProxies
   * @property {{ drawerCollapsed: boolean, sortMode: SortMode }} ui
   */

  class SettledStore {
    /**
     * @param {string} accountKey
     */
    constructor(accountKey) {
      this.accountKey = accountKey;
      this.storageKey = `${STORAGE_KEY_PREFIX}${accountKey}`;
      /** @type {StoreState} */
      this.state = {
        items: {},
        restoredProxies: {},
        ui: { drawerCollapsed: true, sortMode: 'recent' },
      };
      /** @type {Set<(state: StoreState) => void>} */
      this.listeners = new Set();
      this._storageListenerBound = false;
    }

    /**
     * @param {unknown} value
     * @returns {SortMode}
     */
    _normalizeSortMode(value) {
      return typeof value === 'string' && SORT_MODES.includes(value)
        ? /** @type {SortMode} */ (value)
        : 'recent';
    }

    async init() {
      try {
        const result = await chrome.storage.local.get(this.storageKey);
        const saved = result[this.storageKey];
        if (saved && typeof saved === 'object') {
          this.state = {
            items: saved.items && typeof saved.items === 'object' ? saved.items : {},
            restoredProxies:
              saved.restoredProxies && typeof saved.restoredProxies === 'object'
                ? saved.restoredProxies
                : {},
            ui: {
              drawerCollapsed:
                typeof saved.ui?.drawerCollapsed === 'boolean' ? saved.ui.drawerCollapsed : true,
              sortMode: this._normalizeSortMode(saved.ui?.sortMode),
            },
          };
        }
      } catch (err) {
        console.warn('[ChatSettled] Storage init failed:', err);
      }
      this._bindExternalChanges();
      this._emit();
    }

    _bindExternalChanges() {
      if (this._storageListenerBound) return;
      this._storageListenerBound = true;
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local' || !changes[this.storageKey]) return;
        const next = changes[this.storageKey].newValue;
        if (next && typeof next === 'object') {
          this.state = {
            items: next.items || {},
            restoredProxies:
              next.restoredProxies && typeof next.restoredProxies === 'object'
                ? next.restoredProxies
                : {},
            ui: {
              drawerCollapsed: Boolean(next.ui?.drawerCollapsed),
              sortMode: this._normalizeSortMode(next.ui?.sortMode),
            },
          };
          this._emit();
        }
      });
    }

    /**
     * @param {(state: StoreState) => void} fn
     * @returns {() => void}
     */
    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    _emit() {
      for (const fn of this.listeners) {
        try {
          fn(this.state);
        } catch (err) {
          console.warn('[ChatSettled] Store listener error:', err);
        }
      }
    }

    async _persist() {
      try {
        await chrome.storage.local.set({ [this.storageKey]: this.state });
      } catch (err) {
        // Gracefully ignore when extension was reloaded in another tab ("Extension context invalidated")
        if (!String(err).includes('Extension context invalidated')) {
          console.warn('[ChatSettled] Storage persist failed:', err);
        }
      }
      this._emit();
    }

    /**
     * @param {string} id
     * @returns {boolean}
     */
    isSettled(id) {
      return Boolean(id && Object.prototype.hasOwnProperty.call(this.state.items, id));
    }

    /**
     * @param {string} id
     * @returns {SettledChatItem | null}
     */
    getSettledItem(id) {
      return id && this.isSettled(id) ? this.state.items[id] : null;
    }

    /**
     * @param {string} id
     * @returns {boolean}
     */
    isRestoredProxy(id) {
      return Boolean(id && Object.prototype.hasOwnProperty.call(this.state.restoredProxies, id));
    }

    /**
     * @param {string} id
     * @returns {RestoredProxyItem | null}
     */
    getRestoredProxy(id) {
      return id && this.isRestoredProxy(id) ? this.state.restoredProxies[id] : null;
    }

    /**
     * Return restored chats currently waiting for their native paginated DOM row,
     * sorted most-recently-restored first.
     * @returns {RestoredProxyItem[]}
     */
    getRestoredProxyList() {
      return Object.values(this.state.restoredProxies).sort((a, b) => b.restoredAt - a.restoredAt);
    }

    /**
     * Record a restored chat as an Active proxy row until Gemini loads its native DOM row.
     * @param {string} id
     * @param {string} title
     * @param {number} [nativeOrder]
     */
    async addRestoredProxy(id, title, nativeOrder) {
      if (!id || this.isSettled(id)) return;
      /** @type {RestoredProxyItem} */
      const entry = {
        id,
        title: title || 'Untitled chat',
        restoredAt: Date.now(),
      };
      if (typeof nativeOrder === 'number') {
        entry.nativeOrder = nativeOrder;
      }
      this.state.restoredProxies[id] = entry;
      await this._persist();
    }

    /**
     * Remove a single restored proxy entry.
     * @param {string} id
     */
    async removeRestoredProxy(id) {
      if (!id || !this.isRestoredProxy(id)) return;
      delete this.state.restoredProxies[id];
      await this._persist();
    }

    /**
     * Automatically retire any restored proxy rows whose native DOM row has now appeared
     * (via pagination or new message bumping it to top).
     * @param {Map<string, number>} liveOrderMap
     */
    async pruneRestoredProxies(liveOrderMap) {
      if (!liveOrderMap || liveOrderMap.size === 0) return;
      let changed = false;
      for (const id of Object.keys(this.state.restoredProxies)) {
        if (liveOrderMap.has(id) || this.isSettled(id)) {
          delete this.state.restoredProxies[id];
          changed = true;
        }
      }
      if (changed) {
        await this._persist();
      }
    }

    /**
     * Return settled items sorted according to current sortMode:
     * - 'recent' (default): conversation recency descending (newest chat first, via native sidebar order)
     * - 'oldest': conversation recency ascending (oldest chat first)
     * - 'settled': most recently settled first (settledAt descending)
     *
     * @param {Map<string, number>} [liveOrderMap]
     * @returns {SettledChatItem[]}
     */
    getSettledList(liveOrderMap) {
      const mode = this.getSortMode();
      const list = Object.values(this.state.items);

      const getOrder = (item) => {
        if (liveOrderMap && liveOrderMap.has(item.id)) {
          return liveOrderMap.get(item.id);
        }
        return typeof item.nativeOrder === 'number' ? item.nativeOrder : null;
      };

      if (mode === 'settled') {
        return list.sort((a, b) => b.settledAt - a.settledAt);
      }

      if (mode === 'oldest') {
        return list.sort((a, b) => {
          const oa = getOrder(a);
          const ob = getOrder(b);
          if (oa !== null && ob !== null && oa !== ob) return ob - oa;
          if (oa === null && ob !== null) return -1;
          if (oa !== null && ob === null) return 1;
          return a.settledAt - b.settledAt;
        });
      }

      // Default: 'recent' (newest conversation first)
      return list.sort((a, b) => {
        const oa = getOrder(a);
        const ob = getOrder(b);
        if (oa !== null && ob !== null && oa !== ob) return oa - ob;
        if (oa !== null && ob === null) return -1;
        if (oa === null && ob !== null) return 1;
        return b.settledAt - a.settledAt;
      });
    }

    /**
     * @param {string} id
     * @param {string} title
     * @param {number} [nativeOrder]
     */
    async settle(id, title, nativeOrder) {
      if (!id) return;
      const existing = this.state.items[id];
      const proxy = this.state.restoredProxies[id];
      const next = {
        id,
        title: title || existing?.title || proxy?.title || 'Untitled chat',
        settledAt: Date.now(),
      };
      if (typeof nativeOrder === 'number') {
        next.nativeOrder = nativeOrder;
      } else if (typeof existing?.nativeOrder === 'number') {
        next.nativeOrder = existing.nativeOrder;
      } else if (typeof proxy?.nativeOrder === 'number') {
        next.nativeOrder = proxy.nativeOrder;
      }
      this.state.items[id] = next;
      delete this.state.restoredProxies[id];
      await this._persist();
    }

    /**
     * @param {string} id
     */
    async unsettle(id) {
      if (!id || !this.isSettled(id)) return;
      delete this.state.items[id];
      await this._persist();
    }

    /**
     * Atomically settle multiple conversations in a single storage write.
     * Preserves input order and records nativeOrder so chats stay ordered by recency.
     * @param {Array<{id: string, title?: string, nativeOrder?: number}>} entries
     * @returns {Promise<string[]>} Newly settled chat IDs
     */
    async settleMany(entries) {
      if (!Array.isArray(entries) || entries.length === 0) return [];
      const now = Date.now();
      const addedIds = [];
      let idx = 0;

      for (const entry of entries) {
        if (!entry?.id || this.isSettled(entry.id)) continue;
        const proxy = this.state.restoredProxies[entry.id];
        /** @type {SettledChatItem} */
        const item = {
          id: entry.id,
          title: entry.title || proxy?.title || 'Untitled chat',
          settledAt: now - idx,
        };
        if (typeof entry.nativeOrder === 'number') {
          item.nativeOrder = entry.nativeOrder;
        } else if (typeof proxy?.nativeOrder === 'number') {
          item.nativeOrder = proxy.nativeOrder;
        }
        this.state.items[entry.id] = item;
        delete this.state.restoredProxies[entry.id];
        addedIds.push(entry.id);
        idx += 1;
      }

      if (addedIds.length > 0) {
        await this._persist();
      }
      return addedIds;
    }

    /**
     * Atomically move multiple settled conversations back to Active.
     * @param {string[]} ids
     * @returns {Promise<string[]>} Removed chat IDs
     */
    async unsettleMany(ids) {
      if (!Array.isArray(ids) || ids.length === 0) return [];
      const removedIds = [];
      for (const id of ids) {
        if (id && this.isSettled(id)) {
          delete this.state.items[id];
          removedIds.push(id);
        }
      }
      if (removedIds.length > 0) {
        await this._persist();
      }
      return removedIds;
    }

    /**
     * Move all settled conversations back to Active in a single write.
     * @returns {Promise<SettledChatItem[]>} Snapshot of removed items for Undo
     */
    async unsettleAll() {
      const previous = this.getSettledList();
      if (previous.length === 0) return [];
      this.state.items = {};
      this.state.restoredProxies = {};
      await this._persist();
      return previous;
    }

    /**
     * Restore a previous snapshot of settled items (used for Undo of Restore all).
     * @param {SettledChatItem[]} items
     */
    async restoreItems(items) {
      if (!Array.isArray(items) || items.length === 0) return;
      for (const item of items) {
        if (!item?.id) continue;
        /** @type {SettledChatItem} */
        const restored = {
          id: item.id,
          title: item.title || 'Untitled chat',
          settledAt: typeof item.settledAt === 'number' ? item.settledAt : Date.now(),
        };
        if (typeof item.nativeOrder === 'number') {
          restored.nativeOrder = item.nativeOrder;
        }
        this.state.items[item.id] = restored;
        delete this.state.restoredProxies[item.id];
      }
      await this._persist();
    }

    /**
     * Silently sync updated titles and native sidebar recency indices discovered during DOM scans.
     * @param {Array<{id: string, title: string, index?: number}>} discovered
     */
    async syncTitles(discovered) {
      let changed = false;
      for (const item of discovered) {
        const existing = this.state.items[item.id];
        if (!existing) continue;
        if (item.title && item.title !== 'Untitled chat' && existing.title !== item.title) {
          existing.title = item.title;
          changed = true;
        }
        if (typeof item.index === 'number' && existing.nativeOrder !== item.index) {
          existing.nativeOrder = item.index;
          changed = true;
        }
      }
      if (changed) {
        await this._persist();
      }
    }

    /**
     * @returns {boolean}
     */
    isDrawerCollapsed() {
      return this.state.ui.drawerCollapsed;
    }

    async toggleDrawerCollapsed() {
      this.state.ui.drawerCollapsed = !this.state.ui.drawerCollapsed;
      await this._persist();
    }

    /**
     * Explicitly set drawer collapsed state (idempotent no-op if unchanged).
     * @param {boolean} collapsed
     */
    async setDrawerCollapsed(collapsed) {
      const next = Boolean(collapsed);
      if (this.state.ui.drawerCollapsed === next) return;
      this.state.ui.drawerCollapsed = next;
      await this._persist();
    }

    /**
     * @returns {SortMode}
     */
    getSortMode() {
      return this._normalizeSortMode(this.state.ui.sortMode);
    }

    async cycleSortMode() {
      const current = this.getSortMode();
      const next = SORT_MODES[(SORT_MODES.indexOf(current) + 1) % SORT_MODES.length];
      this.state.ui.sortMode = next;
      await this._persist();
    }
  }

  NS.SettledStore = SettledStore;
})();
