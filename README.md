# ChatSettled

A lightweight Manifest V3 Chrome extension that brings inbox-style triage (**Settled** archiving) to AI chat sidebars — currently supporting **Gemini Web** (`https://gemini.google.com/*`).

## Quick Start (Zero Build)

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder.
4. Open or refresh `https://gemini.google.com`.

## Features (v1.0.0)

- **Floating Bottom Settled Drawer**: Docked cleanly above the sidebar footer and opens upwards so your active chats stay clutter-free without scrolling to the bottom of long histories.
- **One-Click & Keyboard Triage (`Alt + S` / `Option + S`)**: Hover any chat to click the checkmark, or press `Alt + S` (`Option + S` on macOS) to settle the current chat and jump to the next active one.
- **One-Click `Settle all` (Keeps Pinned Chats)**: Sweep all non-pinned visible chats in one click with instant batch **Undo**, while keeping pinned chats untouched.
- **Search, Sort & Safe Restore**: Filter settled chats by keyword, switch between `Recent`, `Oldest`, and `Settled` sort orders, restore individual chats in one click, or two-step `Restore all` for large archives.
- **Pagination-Aware Loading**: Scroll down or click `Load older chats` to continue loading older pages even when the active list is empty.
- **Auto-Restore on New Activity**: Sending a new message in a settled chat automatically moves it back to Active.
- **Multi-Account Isolation & 100% Local Privacy**: Isolated per account (`/u/0`, `/u/1`, etc.) in local browser storage with zero network requests and zero tracking.

## Architecture

```text
.
├── manifest.json                   # Manifest V3, minimal permission: ["storage"]
├── icons/                          # Anti-aliased 16 / 48 / 128 PNG icons
├── popup/                          # Toolbar popup: local stats & quick guide
├── src/
│   ├── adapters/geminiDom.js       # Layer 1: Site-specific DOM adapter
│   ├── store/settledStore.js       # Layer 2: Local storage state & multi-account namespace
│   ├── engine/triageController.js  # Layer 3: Triage engine, shortcuts, pagination & auto-restore
│   ├── ui/
│   │   ├── actionButton.js         # Layer 4a: Inline hover settle button
│   │   ├── settledDrawer.js        # Layer 4b: Floating drawer, search, sort & toast
│   │   └── styles.css              # Namespaced styles inheriting Light/Dark themes
│   └── content/main.js             # Entrypoint: self-shielded observer & fail-safe bootstrap
├── scripts/package-cws.sh          # Clean ZIP packaging script for Chrome Web Store
├── CHROMEWEBSTORE.md               # Chrome Web Store listing copy & review checklist
└── PRIVACY.md                      # Public privacy policy
```

## Packaging for Chrome Web Store

```bash
bash scripts/package-cws.sh
```

> Not affiliated with Google.
