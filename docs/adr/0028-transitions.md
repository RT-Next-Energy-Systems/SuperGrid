# ADR 0028：轉場動畫

狀態：採納

## 決策

- 引入 `tw-animate-css`（MIT，shadcn/ui 同系的 Tailwind v4 動畫工具）。進場與退場都做：浮層、確認對話框、指令面板、抽屜、通知、手機側邊抽屜與遮罩。元件掛 `data-state="open" | "closed"`（Radix 慣例），退場等動畫播完才移除（`lib/presence.ts`）。
- 換頁用瀏覽器內建的 View Transitions API（Web 標準，無額外相依）：只有 `#main`（`.page-slot`）參與，外框不動；專案內切分頁、知識庫換頁不算換頁。不支援時退回淡入。
- 依裝置調整（`index.css` 的 `--sg-dur`、`data-device`）：手機 220ms，往深層從右滑入 28px、回上層從左；平板 180ms，位移 14px；電腦 150ms，只淡入並上移 4px。
- 切換條（知識庫「全部／頁面／資料庫」、專案分頁、程式與電路檢視、資料庫的檢視分頁、各處的 Segmented）的選中底色或底線用 `useIndicator` 滑到新選項，不是瞬間跳過去。
- 平板可左右滑動側邊欄展開或收起（`lib/sidebar-swipe.ts`）：側邊欄寬度跟著手指在 52px 與 244px 之間走，放開時依距離與速度決定，只處理觸控，不影響垂直捲動。
- 目標是操作流暢，不是對齊 iOS：位移小、不做整頁推移、不做彈簧。
- `prefers-reduced-motion` 時全部關閉（CSS 與 `presence.ts`、`router.ts` 都處理）。
- 限制：瀏覽器的返回鍵（popstate）不播換頁轉場，只有 `navigate()` 觸發的會播。

## 授權

tw-animate-css 1.4.0，MIT。
