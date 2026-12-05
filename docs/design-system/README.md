# SuperGrid 設計資料夾（給 KiVo 團隊的設計參考）

SuperGrid 的所有介面規範與設計資料都在這個資料夾（原本散在 `docs/`）。KiVo 設計時只要讀這裡。

## 讀的順序

| 順序 | 檔案 | 內容 |
|---|---|---|
| 1 | [`design.md`](design.md) | 設計原則、token、字型、版面、元件規則、專屬元件規格、文案、無障礙（總綱） |
| 2 | [`component-sizing.md`](component-sizing.md) | 按鈕、輸入框、切換器等元件尺寸階層（L／M／S／XS）與 44px 點擊區 |
| 3 | [`motion.md`](motion.md) | 展開、收合、開啟、關閉的動畫分類與時間 |
| 4 | [`display-modes.md`](display-modes.md) | 電腦、平板、手機三種顯示模式的版型、不變條件、元件排列（第 9 節） |
| 5 | [`mobile-tablet.md`](mobile-tablet.md) | 手機與平板的細節（觸控、鍵盤、安全區、摺疊裝置） |
| 6 | [`ui-kit/`](ui-kit/README.md) | **可直接複製的元件庫**：CSS、React 元件、預覽頁，以及 [版面、摺疊、按鈕排列](ui-kit/patterns.md) |

## 相關但在別處

| 檔案 | 內容 |
|---|---|
| [`../../DESIGN.md`](../../DESIGN.md) | 設計 token 與元件對照的速查（工具會讀） |
| [`../../.claude/rules/ux-guidelines.md`](../../.claude/rules/ux-guidelines.md) | 互動與狀態規範的速查 |
| [`../adr/`](../adr/README.md) | 設計決策紀錄（0014、0035、0043 至 0052 與介面有關） |

## 維護規則

- 改規範只改這個資料夾；檔案之間用相對連結。
- 自動檢查會讀這裡的文件（例如 `motion-guard.test.ts` 讀 `motion.md`、`responsive-guard.test.ts` 讀 `display-modes.md`），搬動檔案要同步改測試。
- 元件庫的 token 值與主程式 `apps/web/src/index.css` 一致，改主程式時同步改 `ui-kit/supergrid-ui.css`。
