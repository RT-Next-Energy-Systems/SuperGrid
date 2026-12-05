# ADR 0052：圖示改用 Solar、圓角與卡片階層

- 狀態：提議中
- 日期：2026-11-30
- 取代：docs/design-system/design.md 7 節原先的圖示庫（Carbon）

## 背景

維護者要求（issues #28、#32、#34）：全站圖示改為 Solar Icons、重新定義元件大小與圓角的統一規則。

## 決策

1. 圖示：`@solar-icons/react`（MIT）的 Linear 風格，唯一登錄處仍是 `components/app/glyphs.ts`；實心星號（取消收藏）使用 Bold 風格。移除 `@carbon/icons-react`。Solar 沒有完全對應的語意，選風格最接近者（例如公式用 `braces`、Σ 用 `calculator-minimalistic`）。
2. 圓角依元件階層決定（component-sizing.md 4.1）：小控制項 6、控制項 8、卡片 12（`rounded-card`）、底部面板頂角 16（`rounded-t-sheet`）。
3. 手機字級下限（display-modes.md）：`text-xs` 13px、`text-2xs` 12px。

## 後果

- 一次性視覺變動：全站圖示外觀改變，卡片圓角從 8 變 12。
- 新增圖示時只改 glyphs.ts 與 design.md 7.1。
