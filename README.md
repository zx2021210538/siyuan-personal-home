# Personal Home (`siyuan-personal-home`)

[简体中文](./README.zh-CN.md) | **English**

A calm, soft-neumorphic personal home tab for [SiYuan Note](https://github.com/siyuan-note/siyuan) — featuring an adaptive widescreen layout powered by CSS container queries, note analytics & heatmap, native read-only daily-note preview, a full-width single-screen desktop calendar linked with habits & tasks, a full SiYuan emoji picker, Notebook Navigator-style note browsing, and an independent Theme Studio.

![Personal Home Preview](./preview.png)

## Features

- **Adaptive Four-Tab Studio (`Overview` / `Notes` / `Journal & Calendar` / `Plan & Habits`)**: Fluid container-aware layout up to `1680px` that adapts gracefully to split panes; opens as a single-instance custom tab (`Alt+Shift+H` or one top-bar icon) without cluttering sidebar docks.
- **Soft Tactile Aesthetics & Independent Theme Studio**: Completely decoupled from SiYuan host colors, featuring subtle tinted shadows, top highlights, and recessed wells across 4 Light (default: Parchment) and 4 Dark built-in palettes plus a custom 6-color editor and optional SiYuan editor font inheritance.
- **Overview Dashboard (Stats, Heatmap, Today's Diary & Recent Notes)**: Shows total docs, words & blocks, 7-day activity, and annual diary days; clickable 53-week heatmap; native read-only `Protyle` preview for today's daily note (supporting AttributeView databases, embeds, callouts, and widgets); and a 6-card responsive recent notes grid.
- **Full-Width Single-Screen Desktop Calendar**: Equal viewport-locked rows fit 5- or 6-week months on one screen without scrolling, displaying diary badges, checked habit icons/names, and completed tasks directly inside each cell, with a Day Detail modal for full history & backfilling.
- **Notebook Navigator-Style Note Browser**: Switch between Recently Modified and Recently Read (1.5s dwell tracking), List & adaptive Grid views, date grouping, clickable `#tag` filtering, customizable preview lines (0–5, justify, first-line indent), and multi-ID hiding (notebooks and parent document subtrees).
- **Full-Lifecycle Habits & Due-Date-Free Tasks**: Powered by SiYuan's full built-in `window.siyuan.emojis` catalog (with Chinese/English search and custom image emojis); supports daily/weekly streaks, actual checked-in day count, backfill & duration logging, color editing, note unlinking, archive/restore, mirrored card-per-task layout, collapsible creation cards, inline editing, and two-step delete confirmations.
- **Sync-Friendly Private Storage**: Stores data in SiYuan's plugin storage with per-record LWW merge, 30-day tombstone GC, `sync-end` hot reload, and JSON backup import/export.

## Usage

1. Install **Personal Home** from the SiYuan Community Bazaar and enable it.
2. Click the home icon in the top bar or press `Alt+Shift+H` (`⌥⇧H`) to open the Personal Home tab (optional auto-open on startup in Settings).
3. Click **Theme** in the top-right bar to choose a preset or create your own palette, and click **Settings** to configure your diary notebook, hidden notebook/document IDs, or backups.

## Development

```bash
pnpm install
pnpm type-check
pnpm test
pnpm build
```

## License

[MIT](./LICENSE)
