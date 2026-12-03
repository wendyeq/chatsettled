/**
 * Layer 4a: Inline Settle Action Button
 *
 * Injects a minimal hover-revealed "Settle" icon button onto native active chat rows.
 * Uses pure createElementNS (zero innerHTML) for strict Trusted Types / CSP compliance.
 * All injected elements carry [data-gs-ui="1"] for MutationObserver self-shielding.
 */
(function () {
  'use strict';

  const NS = (globalThis.GeminiSettled = globalThis.GeminiSettled || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /**
   * Build the check SVG icon without innerHTML (TrustedHTML-safe).
   * @returns {SVGSVGElement}
   */
  function createCheckIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const poly = document.createElementNS(SVG_NS, 'polyline');
    poly.setAttribute('points', '20 6 9 17 4 12');
    svg.appendChild(poly);
    return svg;
  }

  const ActionButton = {
    /**
     * Ensure an inline Settle button exists on a native chat row.
     * Idempotent via data-gs-bound attribute.
     *
     * @param {{id: string, title: string, rowEl: HTMLElement}} item
     * @param {(id: string, title: string) => void} onSettle
     */
    ensure(item, onSettle) {
      const { rowEl, id } = item;
      if (rowEl.dataset.gsBound === id) return;

      // Remove stale button if row was recycled by SPA framework for a different chat
      const oldBtn = rowEl.querySelector('[data-gs-action-btn="1"]');
      if (oldBtn) oldBtn.remove();

      rowEl.classList.add('gs-native-row');
      rowEl.dataset.gsBound = id;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gs-inline-settle-btn';
      btn.setAttribute('data-gs-ui', '1');
      btn.setAttribute('data-gs-action-btn', '1');
      btn.setAttribute('title', 'Settle chat (Alt+S)');
      btn.setAttribute('aria-label', 'Settle chat');
      btn.appendChild(createCheckIcon());

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Pass only id so controller reads the freshest live DOM title (handles post-creation/rename updates)
        onSettle(id);
      });

      rowEl.appendChild(btn);
    },
  };

  NS.ActionButton = ActionButton;
})();
