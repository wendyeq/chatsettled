/**
 * Layer 1: DOM Adapter (GeminiDomAdapter)
 *
 * The ONLY module allowed to contain Gemini-specific DOM selectors and URL parsing.
 * Anchors strictly on semantic attributes (href, role, aria-label, structure) rather
 * than obfuscated CSS class names.
 */
(function () {
  'use strict';

  const NS = (globalThis.GeminiSettled = globalThis.GeminiSettled || {});

  const CHAT_PATH_REGEX = /^(?:\/u\/(\d+))?\/app\/([a-zA-Z0-9_-]+)\/?$/;
  const ACCOUNT_PATH_REGEX = /^\/u\/(\d+)/;
  const NON_CHAT_SLUGS = new Set([
    'download',
    'extensions',
    'gems',
    'mystuff',
    'my-stuff',
    'scheduled',
    'settings',
    'student',
    'updates',
  ]);

  const CONVERSATIONS_CONTAINER_SELECTORS = [
    '[data-test-id="all-conversations"]',
    'conversations-list',
    '.conversations-container',
    '[aria-label="近期对话"]',
    '[aria-label="Recent"]',
  ];

  const GeminiDomAdapter = {
    /**
     * Extract multi-account namespace key from current URL (e.g. "u/0", "u/1").
     * @returns {string}
     */
    getAccountKey() {
      const match = window.location.pathname.match(ACCOUNT_PATH_REGEX);
      return match ? `u/${match[1]}` : 'u/0';
    },

    /**
     * Extract active chatId from current URL, or null if on /app home.
     * @returns {string | null}
     */
    getCurrentChatId() {
      return this.parseChatIdFromHref(window.location.pathname);
    },

    /**
     * Build a direct URL for a chatId respecting current account slot.
     * @param {string} chatId
     * @returns {string}
     */
    buildChatUrl(chatId) {
      const match = window.location.pathname.match(ACCOUNT_PATH_REGEX);
      const prefix = match ? `/u/${match[1]}` : '';
      return `${window.location.origin}${prefix}/app/${chatId}`;
    },

    /**
     * Parse chatId from a same-origin Gemini conversation URL or path.
     * Strictly validates origin and pathname so external links carrying
     * `?continue=https://gemini.google.com/app/<id>` (e.g. top-right Google Account bar)
     * are NEVER misidentified as conversation links.
     * @param {string} href
     * @returns {string | null}
     */
    parseChatIdFromHref(href) {
      if (!href) return null;
      let pathname = '';
      try {
        const parsed = new URL(href, window.location.origin);
        if (parsed.origin !== window.location.origin) return null;
        pathname = parsed.pathname;
      } catch (_) {
        return null;
      }
      const match = pathname.match(CHAT_PATH_REGEX);
      if (!match) return null;
      const id = match[2];
      if (!id || NON_CHAT_SLUGS.has(id.toLowerCase())) return null;
      return id;
    },

    /**
     * Check whether an anchor element is a valid native sidebar conversation link.
     * @param {Element} link
     * @returns {boolean}
     */
    _isConversationLink(link) {
      if (!(link instanceof HTMLAnchorElement)) return false;
      if (link.closest('[data-gs-ui]')) return false;
      const href = link.getAttribute('href') || '';
      if (!this.parseChatIdFromHref(href)) return false;
      // Exclude primary nav, headers, and the top-right OneGoogle account bar
      if (
        link.closest(
          'header, .boqOnegoogleliteOgbOneGoogleBar, [data-test-id="new-chat-button"], [aria-label="主要操作菜单"]'
        )
      ) {
        return false;
      }
      return true;
    },

    /**
     * Find the primary sidebar navigation container.
     * Prefers inner side-navigation-content over outer bard-sidenav so collapsed-rail
     * or header links outside the sidebar are excluded.
     * Never falls back to arbitrary non-sidebar containers (e.g. top-right Google bar).
     * Returns null if not yet mounted or if Google changed layout (fail-safe).
     * @returns {HTMLElement | null}
     */
    findSidebarContainer() {
      const priorityGroups = [
        'side-navigation-content',
        'nav, [role="navigation"]',
        'bard-sidenav',
      ];

      for (const selector of priorityGroups) {
        const candidates = Array.from(document.querySelectorAll(selector));
        for (const el of candidates) {
          if (this._hasConversationLinks(el)) {
            return /** @type {HTMLElement} */ (el);
          }
        }
      }

      // Safe fallback: only accept a known conversation list / scroller container
      const links = Array.from(document.querySelectorAll('a[href*="/app/"]'));
      const firstLink = links.find((el) => this._isConversationLink(el));
      if (!firstLink) return null;
      const listContainer = firstLink.closest(
        'side-navigation-content, bard-sidenav, conversations-list, .conversations-container, infinite-scroller, nav, [role="navigation"]'
      );
      return /** @type {HTMLElement | null} */ (listContainer || null);
    },

    /**
     * @param {Element} root
     * @returns {boolean}
     */
    _hasConversationLinks(root) {
      const links = root.querySelectorAll('a[href*="/app/"]');
      for (const link of links) {
        if (this._isConversationLink(link)) return true;
      }
      return false;
    },

    /**
     * Find the dedicated conversations section inside the sidebar so non-chat nav
     * items (New Chat, Notebooks, Gems, etc.) are never touched.
     * @returns {HTMLElement | null}
     */
    findConversationsContainer() {
      const sidebar = this.findSidebarContainer();
      if (!sidebar) return null;

      for (const selector of CONVERSATIONS_CONTAINER_SELECTORS) {
        const candidate = sidebar.querySelector(selector);
        if (candidate && this._hasConversationLinks(candidate)) {
          return /** @type {HTMLElement} */ (candidate);
        }
      }

      return sidebar;
    },

    /**
     * Find the nearest opaque background color walking up from an element.
     * Used so the floating overlay drawer matches Gemini's exact Light/Dark surface.
     * @param {HTMLElement} startEl
     * @returns {string | null}
     */
    _resolveSurfaceBackground(startEl) {
      let el = /** @type {HTMLElement | null} */ (startEl);
      for (let depth = 0; el && depth < 10; depth += 1) {
        const bg = getComputedStyle(el).backgroundColor;
        if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
          return bg;
        }
        el = el.parentElement;
      }
      return null;
    },

    /**
     * Find the best mount point for the Settled drawer:
     * Priority 1: Floating overlay anchored inside Gemini's sidebar container
     *             ([data-test-id="overflow-container"] / .sidenav-with-history-container),
     *             positioned right above the bottom profile/settings footer using exact
     *             hostRect.bottom - scrollerRect.bottom measurement (zero CSS Grid disruption).
     * Priority 2: Fallback inline right above the conversation list if no scroller is detected.
     *
     * @returns {{
     *   parent: HTMLElement,
     *   beforeNode: Node | null,
     *   mode: 'float-bottom' | 'inline-top',
     *   scrollerEl?: HTMLElement | null,
     *   bottomOffsetPx?: number,
     *   surfaceBg?: string | null
     * } | null}
     */
    findDrawerMountPoint() {
      const sidebar = this.findSidebarContainer();
      if (!sidebar) return null;

      // Priority 1: Float-bottom overlay anchored on the sidebar's vertical shell
      const scroller = /** @type {HTMLElement | null} */ (
        sidebar.querySelector('infinite-scroller') ||
        this.findConversationsContainer()?.closest('infinite-scroller, [role="list"]')
      );

      const host = /** @type {HTMLElement | null} */ (
        sidebar.querySelector('[data-test-id="overflow-container"], .sidenav-with-history-container') ||
        scroller?.parentElement
      );

      if (host && scroller && host !== scroller && host.contains(scroller)) {
        const hostRect = host.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        // Distance from bottom of sidebar shell to bottom of scroll area = exact footer height
        const footerHeight =
          hostRect.height > 0 && scrollerRect.height > 0
            ? Math.max(0, Math.round(hostRect.bottom - scrollerRect.bottom))
            : 0;

        return {
          parent: host,
          beforeNode: null,
          mode: 'float-bottom',
          scrollerEl: scroller,
          bottomOffsetPx: footerHeight,
          surfaceBg: this._resolveSurfaceBackground(host),
        };
      }

      // Priority 2: Fallback directly above .conversations-container
      const wrapperSelectors = [
        '.conversations-container',
        '[data-test-id="all-conversations"]',
        '.conversation-items-container',
      ];
      for (const selector of wrapperSelectors) {
        const wrapper = sidebar.querySelector(selector);
        if (!wrapper || !this._hasConversationLinks(wrapper)) continue;
        if (wrapper.parentElement && sidebar.contains(wrapper.parentElement)) {
          return {
            parent: wrapper.parentElement,
            beforeNode: wrapper,
            mode: 'inline-top',
          };
        }
      }

      // Priority 3: Fallback to sidebar bottom
      return { parent: sidebar, beforeNode: null, mode: 'inline-top' };
    },

    /**
     * Find the sidebar's scrollable infinite-scroller element.
     * @returns {HTMLElement | null}
     */
    findScrollerElement() {
      const sidebar = this.findSidebarContainer();
      if (!sidebar) return null;
      return /** @type {HTMLElement | null} */ (
        sidebar.querySelector('infinite-scroller') ||
        this.findConversationsContainer()?.closest('infinite-scroller, [role="list"]') ||
        null
      );
    },

    /**
     * Return true if the sidebar scroller currently has enough overflow to scroll natively.
     * When false (e.g. after settling most/all loaded chats), native scroll pagination stalls.
     * @returns {boolean}
     */
    canScrollMore() {
      const scroller = this.findScrollerElement();
      if (!scroller) return true;
      return scroller.scrollHeight > scroller.clientHeight + 80;
    },

    /**
     * Trigger Gemini's native infinite-scroller pagination check without any RPC scraping.
     * @returns {boolean}
     */
    triggerNativeLoadMore() {
      const scroller = this.findScrollerElement();
      if (!scroller) return false;
      if (scroller.scrollHeight > scroller.clientHeight) {
        scroller.scrollTop = scroller.scrollHeight;
      }
      scroller.dispatchEvent(new Event('scroll'));
      return true;
    },

    /**
     * Find the container directly beneath the conversation list for the "Load older chats" control.
     * Placed outside the framework's chat-row list element when possible.
     * @returns {HTMLElement | null}
     */
    findLoadMoreMountTarget() {
      const conv = this.findConversationsContainer();
      if (!conv) return null;
      const sidebar = this.findSidebarContainer();
      if (conv.parentElement && sidebar && sidebar.contains(conv.parentElement)) {
        return conv.parentElement;
      }
      return conv;
    },

    /**
     * Backwards-compatible helper returning the drawer parent container.
     * @returns {HTMLElement | null}
     */
    findDrawerMountTarget() {
      return this.findDrawerMountPoint()?.parent || null;
    },

    /**
     * Detect whether a native conversation row is pinned in Gemini.
     * Anchors on semantic Material push_pin icon + localized aria-labels.
     * @param {HTMLElement} rowEl
     * @returns {boolean}
     */
    isRowPinned(rowEl) {
      if (!rowEl) return false;
      return Boolean(
        rowEl.querySelector(
          '[fonticon="push_pin"], [data-mat-icon-name="push_pin"], [aria-label="固定的对话"], [aria-label*="Pinned" i]'
        )
      );
    },

    /**
     * Query all rendered native conversation items inside the conversations list.
     * Preserves Gemini's exact top-to-bottom recency order via `index` and flags pinned rows.
     * Never returns nodes owned by this extension ([data-gs-ui]).
     *
     * @returns {Array<{id: string, title: string, linkEl: HTMLAnchorElement, rowEl: HTMLElement, index: number, isPinned: boolean}>}
     */
    getNativeChatItems() {
      const container = this.findConversationsContainer();
      if (!container) return [];

      const links = Array.from(container.querySelectorAll('a[href*="/app/"]'));
      const seen = new Set();
      const items = [];

      for (const link of links) {
        if (!this._isConversationLink(link)) continue;
        const href = link.getAttribute('href') || '';
        const id = this.parseChatIdFromHref(href);
        if (!id || seen.has(id)) continue;

        // Resolve the full visual row wrapper (so hiding hides the actions menu too)
        const rowEl = this.resolveRowElement(/** @type {HTMLAnchorElement} */ (link));
        if (!rowEl) continue;

        seen.add(id);
        items.push({
          id,
          title: this.extractTitle(/** @type {HTMLAnchorElement} */ (link), rowEl),
          linkEl: /** @type {HTMLAnchorElement} */ (link),
          rowEl,
          index: items.length,
          isPinned: this.isRowPinned(rowEl),
        });
      }

      return items;
    },

    /**
     * Resolve the enclosing list-item container for a conversation anchor.
     * @param {HTMLAnchorElement} linkEl
     * @returns {HTMLElement}
     */
    resolveRowElement(linkEl) {
      const candidate = linkEl.closest(
        '[role="listitem"], [data-test-id="conversation"], .conversation-items-container > div, li'
      );
      if (candidate && candidate.querySelectorAll('a[href*="/app/"]').length === 1) {
        return /** @type {HTMLElement} */ (candidate);
      }
      // Fallback: walk up while parent still wraps only this single chat link
      let current = /** @type {HTMLElement} */ (linkEl);
      for (let depth = 0; depth < 3; depth++) {
        const parent = current.parentElement;
        if (!parent || parent.tagName === 'NAV' || parent.getAttribute('role') === 'list') {
          break;
        }
        const linksInParent = parent.querySelectorAll('a[href*="/app/"]').length;
        if (linksInParent === 1) {
          current = parent;
        } else {
          break;
        }
      }
      return current;
    },

    /**
     * Extract clean display title from a native conversation link/row.
     * @param {HTMLAnchorElement} linkEl
     * @param {HTMLElement} rowEl
     * @returns {string}
     */
    extractTitle(linkEl, rowEl) {
      // Clone text excluding our own injected button if present
      const titleNode =
        linkEl.querySelector('.conversation-title, [data-test-id="conversation-title"]') || linkEl;
      const aria = linkEl.getAttribute('aria-label');
      const raw = (titleNode.textContent || aria || '').replace(/\s+/g, ' ').trim();
      return raw || 'Untitled chat';
    },

    /**
     * Check if a DOM event target is inside Gemini's prompt input editor.
     * @param {EventTarget | null} target
     * @returns {boolean}
     */
    isPromptInputTarget(target) {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(
        target.closest(
          'rich-textarea, [contenteditable="true"][role="textbox"], textarea[aria-label], .ql-editor'
        )
      );
    },

    /**
     * Check if a DOM event target is Gemini's send button.
     * @param {EventTarget | null} target
     * @returns {boolean}
     */
    isSendButtonTarget(target) {
      if (!(target instanceof HTMLElement)) return false;
      const btn = target.closest('button');
      if (!btn || btn.closest('[data-gs-ui]')) return false;
      const label = (btn.getAttribute('aria-label') || btn.textContent || '').toLowerCase();
      return (
        label.includes('send') ||
        label.includes('发送') ||
        btn.classList.contains('send-button') ||
        Boolean(btn.querySelector('[data-mat-icon-name="send"], mat-icon[fonticon="send"]'))
      );
    },

    /**
     * Check if the user is currently typing in any editable field (to guard global shortcuts).
     * @param {EventTarget | null} target
     * @returns {boolean}
     */
    isTypingInInput(target) {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    },
  };

  NS.GeminiDomAdapter = GeminiDomAdapter;
})();
