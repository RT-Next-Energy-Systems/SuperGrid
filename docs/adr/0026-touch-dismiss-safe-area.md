# 0026. 觸控裝置的關閉操作與 PWA 安全區

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/15 |
| 決策者 | 郭又寧 |
| 相關需求 | NFR-5（裝置版面）、docs/design-system/mobile-tablet.md、design.md 6.3 |
| 取代 | 無（補充 ADR 0016）；決定 1（`useOutsidePress`）與決定 2（原生 `<dialog>` 的 `closeOnBackdrop`）的實作已被 ADR 0045（Radix）取代，決定 3、4（安全區、觸控細節）仍有效 |

## 背景

2026/11/15 在 iPad 上回報兩個問題：按到某些按鈕後出現的選單或對話框「關不掉」；安裝成主畫面 App 後最上方被狀態列遮住。

- **關不掉：** 浮層（`Popover`）與快速選單（`PickerMenu`）只聽 `mousedown` 判斷「點外面」。iOS／iPadOS Safari 點在沒有點擊處理器的區域（背景、空白）時不會送出滑鼠事件，所以永遠收不到；而 iPad 沒有 Esc。指令面板、對話框、抽屜依賴原生 `<dialog>`，也只有 Esc 或內部按鈕能關，指令面板甚至沒有任何關閉按鈕。
- **被遮住：** `index.html` 的 `apple-mobile-web-app-status-bar-style` 是 `black-translucent`，安裝後內容會畫到狀態列底下。外框只有手機的頂列處理了 `env(safe-area-inset-top)`，平板與電腦版型沒有。

## 決策

1. **改用 pointer 事件。** `lib/dismiss.ts` 的 `useOutsidePress`：滑鼠在 `pointerdown` 就關；觸控在 `pointerup` 才關，而且手指移動不超過 10px（是點擊，不是捲動或拖曳）。做法參考 Radix UI `DismissableLayer`（MIT）與 Floating UI `useDismiss`（MIT），只參考作法，沒有複製程式碼。`Popover`、`PickerMenu` 都用它。
2. **原生 `<dialog>` 一律可以點背景關閉。** `closeOnBackdrop`：點擊的 target 是 dialog 本身且座標在它的範圍之外。套用在 `ConfirmDialog`、`Drawer`（有未儲存修改時走既有的確認）、`CommandPalette`。
3. **安全區。** `Shell` 外框加上 `env(safe-area-inset-top/left/right)`（平板與電腦版型另加下方），手機底部分頁列沿用自己的下方安全區；抽屜與手機側邊欄各自讓出上方。`index.css` 用 `body::before` 在安全區上方畫一條固定的深色（`#18181b`，同 manifest 的 `theme_color`），白色的狀態列文字在淺色與深色主題都看得見；沒有安全區（瀏覽器分頁、桌面）時高度為 0。登入頁一併處理。
4. **觸控細節。** 觸控裝置的可點擊元素加 `touch-action: manipulation`（沒有雙擊縮放與等待）；`overscroll-behavior: none` 避免橡皮筋捲動露出背景；關閉點擊高亮。

## 後果

### 正面
- iPad 上所有浮層、選單、對話框、抽屜都有不靠鍵盤的關閉方式。
- 安裝成 App 後頂端不再被狀態列遮住。

### 負面與風險
- 實體 iPad 無法在這台電腦驗證；本機只能用 Playwright 模擬觸控事件與 safe-area，實機檢查列在 docs/operations/manual-checklist.md。
- `black-translucent` 沿用：若之後想改成不透明狀態列，只要把 meta 改成 `black`，安全區會變成 0，上面的 CSS 不需要動。

## 考慮過的替代方案

- **把 meta 改成 `black`（狀態列不透明）：** 最簡單，但手機版頂列已經依 translucent 設計，且之後 iOS 對這個值的行為不一定穩定，沒採用。
- **引入 Radix UI 的 DismissableLayer：** 新增相依與樣式整合成本，只為了一個 hook，沒採用。

## 補充（2026/12/05，Issue #67）

iOS／iPadOS 26.1 起，`black-translucent` 的狀態列會被系統畫上半透明漸層遮罩，蓋住頁面頂端（iPad 上的 KiVo 專案頁可見）。依本 ADR 預留的退路改為不透明狀態列：`index.html` 直接拿掉 `apple-mobile-web-app-status-bar-style`（改成 `black` 在 iPadOS 上仍有遮罩），狀態列取頁面底色、頂端安全區為 0，`Shell` 與 `body::before` 的安全區 CSS 不需要改。規則寫在 docs/design-system/display-modes.md 3.3。
