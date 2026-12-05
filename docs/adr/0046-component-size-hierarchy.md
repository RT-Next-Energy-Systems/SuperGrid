# 0046. 元件尺寸階層：可見尺寸與 44px 點擊區分開

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/26 |
| 決策者 | 郭又寧 |
| 相關決策 | 修訂 ADR 0044 第 5 點（觸控目標 44px）：目標仍是 44px，但「可見尺寸」不再等於 44px；補充 ADR 0035、0045 |

## 背景

ADR 0044 把觸控目標定為 44px，實作成「所有按鈕、輸入框、下拉的最小高度 44px」。手機與平板上每個控制項的外觀都變成 44px，文字 14／16px 混用，勾選框與開關偏小，列內小選單與切換器過大，比例失衡（維持者回報多次）。查證 Primer、Radix Themes、Mantine、Material 3、Apple HIG、shadcn/ui（見 docs/design-system/component-sizing.md 第 2 節）：沒有任何一套把標準控制項的可見高度定在 44px；Primer 與 Material 都把 44／48px 當成「點擊區」，用透明延伸補。

## 決策

1. 新增 docs/design-system/component-sizing.md，定義 L／M／S／XS 四階層與 `--control-*` token；全站控制項尺寸只有這一份。
2. 觸控裝置：M 可見 40px、S 32px、L 48px、勾選框 20px、開關 42×24；M 文字 16px。
3. 按鈕、開關、勾選框、切換器的點擊區仍是 44px，用 `::after` 補（`.hit-ext`）。文字欄位與下拉無法用偽元素延伸，本身 40px，同列間距 ≥ 8px；這是對 ADR 0044 的唯一放寬。
4. M2 改為「點擊區 ≥ 44px（欄位與下拉 ≥ 40px）」，新增 M11（不變條件現在列在 docs/design-system/mobile-tablet.md 第 8 節，ADR 0047）；`responsive-guard.test.ts` 加入階層檢查。

## 後果

外觀較精緻、有主從；點擊區不變（按鈕類）。代價：欄位與下拉的目標比 44px 矮 4px；非 `.ctl` 的原始 `<button>` 仍維持 44px 最小高（舊規則），逐步遷移。
