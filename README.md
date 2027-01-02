# Personal Home (`siyuan-personal-home`)

[简体中文](./README.zh-CN.md) | **English**

An Aurora Glassmorphism personal home tab for [SiYuan Note](https://github.com/siyuan-note/siyuan) — combining iOS-inspired soft minimalism, multi-orb aurora mesh gradients, translucent frosted glass surfaces with crisp 1px specular borders, high-contrast foreground anchors, an auto-collapsing top-center floating capsule, a single-screen Today overview, a flex-fill gridless glass calendar linked with habits & tasks, a full SiYuan emoji picker, Notebook Navigator-style note browsing, and 10 independent light/dark themes.

![Personal Home Preview](./preview.png)

## Features

- **Top-Center Auto-Collapsing Floating Glass Capsule**: Unites all 4 studio tabs (`Overview` / `Notes` / `Journal & Calendar` / `Plan & Habits`) and quick tools (`Theme` / `Refresh` / `Settings`) into one Dynamic Island-style capsule that folds to the active tab pill when idle and expands on hover or keyboard focus — zero bottom occlusion and zero conflict with SiYuan's sidebar. Opens as a single-instance custom tab (`Alt+Shift+H` or one top-bar icon).
- **Aurora Glassmorphism & Independent Theme Studio (10 Presets)**: Completely decoupled from SiYuan host colors, featuring multi-orb aurora backdrops, frosted glass cards, capsule controls, and high-contrast anchor highlights across **5 Light** (default: **Monochrome White / 素白极简**) and **5 Dark** (including **Monochrome Ink / 玄墨极简**) built-in themes plus a custom 6-color editor and optional SiYuan editor font inheritance.
- **Single-Screen Action-First Overview**: Keeps total docs, words/blocks (hover tooltip), 7-day activity, and annual diary days tucked into 4 clickable mini-badges in the top-right header; puts Today's Daily Note (native read-only `Protyle` preview supporting AttributeView databases, embeds, callouts, and widgets) and Today's Rhythm side by side above the clickable 53-week writing heatmap. No duplicate recent-notes clutter.
- **Flex-Fill Gridless Glass Calendar**: Adapts directly to the tab pane height to fit 5- or 6-week months on one screen without Excel gridlines. Shows diary badges, checked habit pills/icons, and completed tasks directly inside calm rounded glass tiles with unified hover lift, plus a portaled Day Detail modal for full history & backfilling.
- **Notebook Navigator-Style Note Browser**: Sticky glass filter rail with colored notebook dots, Recently Modified & Recently Read (1.5s dwell tracking) views, List & adaptive Grid layouts, date grouping, clickable `#tag` filtering, customizable preview lines (0–5, justify, first-line indent), and multi-ID hiding (notebooks and parent document subtrees).
- **Full-Lifecycle Habits & Due-Date-Free Tasks**: Powered by SiYuan's full built-in `window.siyuan.emojis` catalog (with Chinese/English search and custom image emojis); supports daily/weekly streaks, actual checked-in day count, backfill & duration logging, color editing, note unlinking, archive/restore, mirrored card-per-task layout, collapsible creation cards, inline editing, and two-step delete confirmations.
- **Sync-Friendly Private Storage**: Stores data in SiYuan's plugin storage with per-record LWW merge, 30-day tombstone GC, `sync-end` hot reload, and JSON backup import/export.

## Usage

1. Install **Personal Home** from the SiYuan Community Bazaar and enable it.
2. Click the home icon in the top bar or press `Alt+Shift+H` (`⌥⇧H`) to open the Personal Home tab (optional auto-open on startup in Settings).
3. Hover the top-center capsule to switch between **Overview**, **Notes**, **Journal & Calendar**, and **Plan & Habits**, or open **Theme** / **Refresh** / **Settings**.

## Development

```bash
pnpm install
pnpm type-check
pnpm test
pnpm build
```

## License

[MIT](./LICENSE)
