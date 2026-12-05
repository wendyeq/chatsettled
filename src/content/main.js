/**
 * Entrypoint: Bootstrap, Self-Shielded MutationObserver, and Fail-Safe Degradation.
 */
(function () {
  'use strict';

  const NS = (globalThis.GeminiSettled = globalThis.GeminiSettled || {});

  const MAX_INIT_RETRIES = 40;
  const RETRY_INTERVAL_MS = 500;

  let rafScheduled = false;
  let retryCount = 0;

  /**
   * Check whether a MutationRecord was caused solely by our own [data-gs-ui] elements.
   * Prevents idle re-render loops.
   * @param {MutationRecord} record
   * @returns {boolean}
   */
  function isOwnUiMutation(record) {
    if (record.target instanceof HTMLElement && record.target.closest('[data-gs-ui]')) {
      return true;
    }
    const touched = [...record.addedNodes, ...record.removedNodes];
    if (touched.length > 0) {
      return touched.every(
        (node) => node instanceof HTMLElement && (node.hasAttribute('data-gs-ui') || node.closest('[data-gs-ui]'))
      );
    }
    return false;
  }

  async function bootstrap() {
    const adapter = NS.GeminiDomAdapter;
    const sidebar = adapter.findSidebarContainer();

    if (!sidebar) {
      retryCount += 1;
      if (retryCount <= MAX_INIT_RETRIES) {
        setTimeout(bootstrap, RETRY_INTERVAL_MS);
      } else {
        // Fail-safe: leave native Gemini 100% untouched
        console.warn('[ChatSettled] Sidebar container not found. Running in passive fail-safe mode.');
      }
      return;
    }

    const store = new NS.SettledStore(adapter.getAccountKey());
    const drawer = new NS.SettledDrawer({
      onOpenChat: (id) => controller.openSettledChat(id),
      onUnsettle: (id) => controller.unsettle(id),
      onSettleProxy: (id, title) => controller.settleAndAdvance(id, title),
      onToggleCollapse: () => store.toggleDrawerCollapsed(),
      onCollapse: () => store.setDrawerCollapsed(true),
      onSettleAll: () => controller.settleAllActive(),
      onRestoreAll: () => controller.restoreAllSettled(),
      onLoadMore: () => controller.loadOlderChats(),
      onCycleSort: () => store.cycleSortMode(),
    });
    const controller = new NS.TriageController(adapter, store, drawer);

    let observedSidebar = null;

    // Scoped, self-shielded MutationObserver on the sidebar only (auto-reattaches if SPA recreates sidebar)
    const observer = new MutationObserver((mutations) => {
      const hasExternalChange = mutations.some((m) => !isOwnUiMutation(m));
      if (hasExternalChange) {
        scheduleReconcile();
      }
    });

    const ensureSidebarObserver = () => {
      const currentSidebar = adapter.findSidebarContainer();
      if (!currentSidebar || currentSidebar === observedSidebar) return;
      observer.disconnect();
      observedSidebar = currentSidebar;
      observer.observe(currentSidebar, {
        childList: true,
        subtree: true,
      });
    };

    const scheduleReconcile = () => {
      if (rafScheduled) return;
      rafScheduled = true;
      requestAnimationFrame(() => {
        rafScheduled = false;
        ensureSidebarObserver();
        controller.reconcile();
      });
    };

    store.subscribe(() => scheduleReconcile());
    await store.init();
    controller.init();
    ensureSidebarObserver();
    controller.reconcile();

    // Refresh surface background & footer offset on theme switches or viewport resizes
    if (document.body) {
      const themeObserver = new MutationObserver(() => scheduleReconcile());
      themeObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'style'],
      });
    }
    window.addEventListener('resize', () => scheduleReconcile(), { passive: true });
    if (typeof window.matchMedia === 'function') {
      const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof darkMedia.addEventListener === 'function') {
        darkMedia.addEventListener('change', () => scheduleReconcile());
      }
    }
  }

  bootstrap();
})();
