# Personal Home (`siyuan-personal-home`)

[简体中文](./README.zh-CN.md) | **English**

An Aurora Glassmorphism personal home tab for [SiYuan Note](https://github.com/siyuan-note/siyuan) — combining iOS-inspired soft minimalism, multi-orb aurora mesh gradients, translucent frosted glass surfaces with crisp 1px specular borders, a left-aligned frameless editorial top navigation bar (sticky frosted glass on scroll), a dual-source visual gallery, a single-screen Today overview, a flex-fill gridless glass calendar linked with habits & tasks, a full SiYuan emoji picker, Notebook Navigator-style note browsing, and 10 independent light/dark themes.

![Personal Home Preview](./preview.png)

## Features

- **Left-Aligned Frameless Editorial Top Navigation**: Aligns flush with the page shell across all 5 studio tabs (`Overview` / `Notes` / `Gallery` / `Journal & Calendar` / `Plan & Habits`) and compact utility icons (`Theme` / `Refresh` / `Settings`). Sits completely transparent on the aurora backdrop at rest and transitions smoothly into a subtle frosted-glass sticky bar on scroll — zero floating island distraction and zero conflict with SiYuan's sidebar. Opens as a single-instance custom tab (`Alt+Shift+H` or one top-bar icon).
- **Dual-Source Visual Gallery**: Fuses curated albums (`/data/public/sph-gallery`) and a read-only index of note assets inside a 3-tier sidebar (`Unified Overview` / `My Albums` / `Note Assets (Read-only)` with per-notebook colored dots and counts) plus cross-source tags. Features independent two-column scrolling with pinned dual-row toolbars, scroll-triggered progressive top-edge fade/blur, progressive 60-item auto-loading, floating Back-to-Top button, masonry (with inline timeline markers), grid, and detail list views; pane-confined opaque lightbox with keyboard wrap-around, manual video playback, EXIF viewer, and source note jump; inline crop/rotate/flip editor; duplicate image scanner; batch template renaming; and optional OpenAI-compatible AI Vision auto-tagging, descriptions, and OCR.
- **Aurora Glassmorphism & Independent Theme Studio (10 Presets)**: Completely decoupled from SiYuan host colors, featuring multi-orb aurora backdrops, frosted glass cards, pane-confined opaque modal/popover reading surfaces (never covering SiYuan's host window), and capsule controls across **5 Light** (default: **Monochrome White / 素白极简**) and **5 Dark** (including **Monochrome Ink / 玄墨极简**) built-in themes plus a custom 6-color editor and optional SiYuan editor font inheritance.
- **Single-Screen Action-First Overview**: Keeps total docs, words/blocks (hover tooltip), 7-day activity, gallery count, and annual diary days tucked into 5 clickable mini-badges in the top-right header; puts Today's Daily Note (native read-only `Protyle` preview supporting AttributeView databases, embeds, callouts, and widgets) and Today's Rhythm side by side above the clickable 53-week writing heatmap. No duplicate recent-notes clutter.
- **Flex-Fill Gridless Glass Calendar**: Adapts directly to the tab pane height to fit 5- or 6-week months on one screen without Excel gridlines, with a year/month quick-jump picker. Shows diary badges, checked habit pills/icons, and completed tasks directly inside calm rounded glass tiles with unified hover lift, plus a portaled Day Detail modal for full history & backfilling.
- **Notebook Navigator-Style Note Browser**: Independent two-column scrolling with fixed search/appearance header, scroll-triggered progressive top-edge fade/blur, seamless bottom auto-loading, floating Back-to-Top button, glass filter rail with colored notebook dots, Recently Modified & Recently Read (1.5s dwell tracking) views, List & adaptive Grid layouts, date grouping, clickable `#tag` filtering, customizable preview lines (0–5, justify, first-line indent), and multi-ID hiding (notebooks and parent document subtrees).
- **Full-Lifecycle Habits & Due-Date-Free Tasks**: Powered by SiYuan's full built-in `window.siyuan.emojis` catalog (with Chinese/English search and custom image emojis); supports daily/weekly streaks, actual checked-in day count, backfill & duration logging, color editing, note unlinking, archive/restore, mirrored card-per-task layout, collapsible creation cards, inline editing, 5-second task delete undo, and two-step delete confirmations.
- **Sync-Friendly Private Storage**: Stores data in SiYuan's plugin storage with per-record LWW merge, 30-day tombstone GC, `sync-end` hot reload, and JSON backup import/export (automatically strips AI API keys on export to prevent accidental leaks).

## Usage

1. Install **Personal Home** from the SiYuan Community Bazaar and enable it.
2. Click the home icon in the top bar or press `Alt+Shift+H` (`⌥⇧H`) to open the Personal Home tab (optional auto-open on startup in Settings).
3. Switch directly between **Overview**, **Notes**, **Gallery**, **Journal & Calendar**, and **Plan & Habits** from the left-aligned top navigation bar, or click the right-side **Theme**, **Refresh**, and **Settings** icon buttons.

## Development

```bash
pnpm install
pnpm type-check
pnpm test
pnpm build
```

## License

[MIT](./LICENSE)
