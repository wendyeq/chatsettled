# Chrome Web Store Listing — ChatSettled

> Last Updated: 2026-12-03

## Store Listing

**Extension Name** [REQUIRED]
ChatSettled

**Short Description** [REQUIRED]
Archive finished chats into a collapsible drawer with one-click sweep, Alt+S shortcut, search, and auto-restore on new messages.

**Detailed Description** [REQUIRED]
Keep your Gemini Web sidebar clean by archiving finished conversations into a collapsible Settled drawer — without deleting a single chat.

KEY FEATURES
• Floating Settled Drawer — Sits neatly at the bottom of the sidebar and expands upwards so your active conversations stay front and center.
• One-Click & Keyboard Triage — Hover any conversation and click the checkmark, or press Alt+S (Option+S on macOS) to settle the current chat and automatically jump to the next active one.
• One-Click Sweep (Pinned Safe) — Click "Settle all" to archive all non-pinned visible chats at once with instant Undo, while keeping your pinned chats right where they belong.
• Search, Sort & Easy Restore — Filter settled chats by title, switch between Recent, Oldest, and Settled order, or click the restore icon to move any chat back to your active list.
• Seamless History Loading — Continue scrolling down or click "Load older chats" to load older conversation pages even after clearing your active list.
• Auto-Restore on New Activity — Send a new message in any settled conversation and it automatically returns to your active list.
• Multi-Account Support & Theme Matching — Keeps separate settled lists per Google account slot and automatically matches Light and Dark mode.

HOW TO USE
1. Install ChatSettled and open or refresh Gemini Web (https://gemini.google.com).
2. Hover any conversation and click the checkmark, press Alt+S (Option+S on macOS), or click "Settle all" in the bottom Settled bar.
3. Click the Settled bar anytime to expand your archive, search or sort past chats, open a chat, or move it back to Active.
4. Click the ChatSettled toolbar icon anytime to view your local archive count and keyboard shortcuts.

PRIVACY
ChatSettled does not collect, track, or transmit any personal data. Your archived chat titles, IDs, and display preferences are stored exclusively in your browser on your own device and never sent to any external server.

PERMISSIONS
• Storage — Used solely to save your settled chat list, sort order, and drawer state locally in Chrome.
• Access to gemini.google.com — Required to display the Settle button and collapsible Settled drawer inside the Gemini Web sidebar.

DISCLAIMER
ChatSettled is an independent productivity tool and is not affiliated with, endorsed by, or sponsored by Google.

Version 1.0.0 — Initial public release supporting Gemini Web with floating bottom Settled drawer, one-click sweep preserving pinned chats, pagination loading, search, sorting, and toolbar help popup.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Archive completed conversations on Gemini Web into a local collapsible drawer without deleting them.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `icons/icon128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | ⬜ Not created | _(Capture collapsed floating Settled bar on Gemini Web with demo chats)_ |
| Screenshot 2 [RECOMMENDED] | 1280×800 | ⬜ Not created | _(Capture expanded Settled drawer with Search + Sort + Restore buttons)_ |
| Screenshot 3 [RECOMMENDED] | 1280×800 | ⬜ Not created | _(Capture after "Settle all" showing pinned chats preserved + Undo toast)_ |
| Small Promo Tile [RECOMMENDED] | 440×280 | ⬜ Not created | _(Optional teal-blue banner with ChatSettled icon + tagline)_ |

### Screenshot Notes
- Blur or replace personal email, profile avatar, and private conversation titles before uploading screenshots.
- Capture at exact `1280×800` (or `640×400`) PNG/JPEG without browser bookmarks bar clutter.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Stores the user's settled conversation IDs, cached titles, display order, sort mode, and drawer collapsed state locally on the user's device via `chrome.storage.local`. No data is synced or transmitted off-device. |
| `https://gemini.google.com/*` | content_scripts | Injects the hover Settle button, floating Settled drawer, keyboard shortcut (`Alt+S`), and auto-restore behavior strictly on Gemini Web pages. The extension does not run on any other websites and makes zero network requests. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

All state (settled chat IDs, cached titles, sort preference, and drawer state) stays strictly in `chrome.storage.local` on the user's own browser. No data is transmitted to any server, developer backend, analytics service, or third party.

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://github.com/wendyeq/chatsettled/blob/main/PRIVACY.md`

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
<!-- Fill in your Chrome Web Store developer / publisher name -->

**Contact Email** [REQUIRED]
<!-- Fill in your monitored developer contact email -->

**Support URL / Email** [RECOMMENDED]
`https://github.com/wendyeq/chatsettled/issues`

**Homepage URL** [RECOMMENDED]
`https://github.com/wendyeq/chatsettled`

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.0 | 2026-12-03 | Initial release as ChatSettled: floating bottom Settled drawer, one-click Settle all (preserves pinned chats), search & Recent/Oldest/Settled sorting, pagination-aware Load older chats, Alt+S shortcut, auto-restore on send, toolbar help popup. | Draft |

## Review Notes

### Known Issues / Limitations
- Currently supports Gemini Web (`https://gemini.google.com/*`) only. Future support for additional AI chat websites will be added in later releases with dedicated site adapters and permissions.
- Uses `chrome.storage.local` only (no cross-device sync in v1.0.0), so zero data leaves the user's device.

### Rejection History
_(None)_
